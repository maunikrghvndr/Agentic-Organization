import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { proofText, verifyWorktree } from '../src/verify.mjs'
import { displayText, fingerprint, git, redact, workingDiff, worktree } from '../src/worktree.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'agentic-worktree-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await git(root, ['init', '-q', '-b', 'codex/harness-test'])
  await writeFile(join(root, 'tracked.txt'), 'before\n')
  await git(root, ['add', 'tracked.txt'])
  await git(root, ['-c', 'user.name=Harness Test', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'])
  return (await worktree(root)).root
}

test('the verification identity moves with unstaged, staged and untracked code', async t => {
  const root = await fixture(t)
  const clean = await fingerprint(root)
  await writeFile(join(root, 'tracked.txt'), 'after\n')
  const changed = await fingerprint(root)
  assert.notEqual(changed, clean)
  await git(root, ['add', 'tracked.txt'])
  const staged = await fingerprint(root)
  assert.notEqual(staged, changed)
  await writeFile(join(root, 'new.txt'), 'new path\n')
  assert.notEqual(await fingerprint(root), staged)
  assert.match(await workingDiff(root), /\+after/)
  assert.match(await workingDiff(root), /\+new path/)
})

test('review captures untracked inputs while excluding tracked and untracked environment-file contents', async t => {
  const root = await fixture(t)
  await writeFile(join(root, '.env'), 'MODEL=local\n')
  await git(root, ['add', '.env'])
  await git(root, ['-c', 'user.name=Harness Test', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'track fixture environment'])
  await writeFile(join(root, '.env'), 'SECRET=tracked-fixture-only-data\n')
  await writeFile(join(root, '.env.local'), 'SECRET=fixture-only-data\n')
  await writeFile(join(root, 'new.txt'), 'review me\n')
  const diff = await workingDiff(root)
  assert.match(diff, /review me/)
  assert.doesNotMatch(diff, /fixture-only-data/)
})

test('verification records success and a genuine failure with command evidence', async t => {
  const root = await fixture(t)
  const run = async (command, name) => {
    const logDirectory = await mkdtemp(join(tmpdir(), `agentic-check-${name}-`))
    t.after(() => rm(logDirectory, { recursive: true, force: true }))
    return verifyWorktree({ directory: root, checks: [command], logDirectory })
  }
  const pass = await run([process.execPath, '-e', 'console.log("checked")'], 'pass')
  assert.equal(pass.status, 'verified')
  assert.equal(pass.revision, await fingerprint(root))
  assert.match(await readFile(pass.log, 'utf8'), /checked/)
  const fail = await run([process.execPath, '-e', 'process.exit(3)'], 'fail')
  assert.equal(fail.status, 'failed')
  assert.match(proofText(fail).text, /exit 3/)
})

test('checks that change the patch leave a stale result', async t => {
  const root = await fixture(t)
  const logDirectory = await mkdtemp(join(tmpdir(), 'agentic-check-edited-'))
  t.after(() => rm(logDirectory, { recursive: true, force: true }))
  const check = 'require("node:fs").writeFileSync("tracked.txt", "different")'
  const proof = await verifyWorktree({ directory: root, checks: [[process.execPath, '-e', check]], logDirectory })
  assert.equal(proof.status, 'stale')
  assert.equal(proof.results[0].exit, 0)
})

test('known credential values and terminal sequences are removed at their display boundaries', () => {
  const original = process.env.HARNESS_FIXTURE_TOKEN
  process.env.HARNESS_FIXTURE_TOKEN = 'fixture-credential'
  try {
    assert.equal(redact('value=fixture-credential'), 'value=[redacted]')
    assert.equal(displayText('\x1b[31mhello\x1b[0m'), 'hello')
  } finally {
    if (original === undefined) delete process.env.HARNESS_FIXTURE_TOKEN
    else process.env.HARNESS_FIXTURE_TOKEN = original
  }
})
