import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fingerprint, redact, run } from './worktree.mjs'

const CHECK_TIMEOUT_MS = 20 * 60 * 1000

export async function verifyWorktree({ directory, checks, logDirectory, signal }) {
  const revision = await fingerprint(directory)
  await mkdir(logDirectory, { recursive: true, mode: 0o700 })
  const log = join(logDirectory, 'verification.log')
  const results = []
  const output = []
  for (const [program, ...args] of checks) {
    signal?.throwIfAborted()
    const command = JSON.stringify([program, ...args])
    try {
      const result = await run(program, args, directory, { signal, timeout: CHECK_TIMEOUT_MS })
      output.push(command, result.stdout, result.stderr)
      results.push({ command, exit: 0 })
    } catch (error) {
      signal?.throwIfAborted()
      output.push(command, error.stdout ?? '', error.stderr ?? '', error.signal ?? String(error.code))
      results.push({ command, exit: Number.isInteger(error.code) ? error.code : null })
    }
  }
  await writeFile(log, redact(output.join('\n')), { flag: 'wx', mode: 0o600 })
  const unchanged = revision === await fingerprint(directory)
  const status = unchanged ? (results.every(result => result.exit === 0) ? 'verified' : 'failed') : 'stale'
  return { status, revision, log, results, recordedAt: new Date().toISOString() }
}

export function proofText(proof) {
  if (!proof) return { status: 'unverified', text: 'No verification result for this session.' }
  const checks = proof.results.map(({ command, exit }) => `${command} · exit ${exit ?? 'unavailable'}`)
  return { status: proof.status, text: [proof.status, proof.revision, ...checks, proof.log].join('\n') }
}
