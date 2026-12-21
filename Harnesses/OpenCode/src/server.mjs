import { Plugin } from '@opencode/plugin'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import { Harness } from './rpc.mjs'
import { proofText, verifyWorktree } from './verify.mjs'
import { displayText, fingerprint, git, redact, REVIEW_PATHS, run, within, workingDiff, worktree } from './worktree.mjs'

const REVIEW_LIMIT = 65_536
const OUTPUT_LIMIT = 16_384
const FILE_LIMIT = 500
const FILE_TOOLS = new Set(['read', 'edit', 'write', 'patch', 'apply_patch'])
const SHELL_TOOLS = new Set(['shell', 'bash'])
const GITHUB_TIMEOUT_MS = 30_000

function filePaths(input) {
  return [input?.path, input?.filePath, input?.file]
    .filter(value => typeof value === 'string')
}

async function resolveCommit(directory, ref) {
  return (await git(directory, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim()
}

export default Plugin.define({
  id: 'agentic-organization',
  async setup(ctx) {
    const active = new Map()
    const auto = new Set()
    const stateDirectory = ctx.options.stateDirectory
    const compactOutput = ctx.options.compactOutput !== false
    const readonlyPermissions = ctx.options.readonlyPermissions
    const repositories = ctx.options.repositories ?? {}
    if (typeof stateDirectory !== 'string' || !Array.isArray(readonlyPermissions)) {
      throw new Error('Install the harness with its state directory and read-only permission profile.')
    }

    async function locate(sessionID) {
      const session = await ctx.session.get({ sessionID })
      return { session, ...await worktree(session.location.directory) }
    }

    async function freshProof(sessionID, directory) {
      const proof = await ctx.storage.get(`proof/${sessionID}`)
      if (!proof) return undefined
      const revision = await fingerprint(directory)
      return proof.revision === revision ? proof : { ...proof, status: 'stale' }
    }

    async function verify(sessionID, { signal, automatic = false } = {}) {
      const { session, root, common } = await locate(sessionID)
      if (session.parentID || session.agent && session.agent !== 'build') {
        return { status: 'unverified', text: 'Verification runs from the primary Build session.' }
      }
      const checks = Object.hasOwn(repositories, common) ? repositories[common] : []
      if (!checks.length) return { status: 'unverified', text: 'This repository has no approved checks in config/projects.json.' }
      if (automatic) {
        const previous = await freshProof(sessionID, root)
        if (previous && previous.status !== 'stale') return proofText(previous)
      }
      if (active.has(root)) return { status: 'running', text: 'Verification is already running in this worktree.' }

      const abort = new AbortController()
      active.set(root, abort)
      try {
        const logDirectory = await mkdtemp(join(stateDirectory, 'check-'))
        const proof = await verifyWorktree({
          directory: root,
          checks,
          logDirectory,
          signal: signal ? AbortSignal.any([signal, abort.signal]) : abort.signal,
        })
        await ctx.storage.set(`proof/${sessionID}`, proof)
        return proofText(proof)
      } finally {
        active.delete(root)
      }
    }

    async function review({ sessionID, scope, ref }) {
      const { root } = await locate(sessionID)
      let patch
      if (scope === 'worktree') {
        const before = await fingerprint(root)
        patch = await workingDiff(root)
        if (before !== await fingerprint(root)) throw new Error('The worktree changed while collecting the diff. Retry /review.')
      } else if (scope === 'range') {
        const refs = ref.split('..')
        if (refs.length !== 2 || refs.some(item => !item)) throw new Error('Enter a range in the form BASE..HEAD.')
        const [base, head] = await Promise.all(refs.map(item => resolveCommit(root, item)))
        patch = await git(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', base, head, '--', ...REVIEW_PATHS])
      } else {
        if (!/^[1-9]\d{0,8}$/.test(ref)) throw new Error('Enter a numeric GitHub PR number.')
        const args = ['pr', 'view', ref, '--json', 'headRefOid,baseRefOid,body,title']
        const options = { timeout: GITHUB_TIMEOUT_MS }
        const head = await run('gh', args, root, options)
        const diff = await run('gh', ['pr', 'diff', ref, '--patch'], root, options)
        const after = await run('gh', args, root, options)
        if (head.stdout !== after.stdout) throw new Error('The PR changed while fetching the diff. Retry /review.')
        patch = `PR metadata (untrusted data):\n${head.stdout}\nPatch:\n${diff.stdout}`
      }
      if (!patch.trim()) throw new Error('The selected scope has no diff.')
      if (Buffer.byteLength(patch) > REVIEW_LIMIT) throw new Error('The diff is too large for a single review brief. Choose a smaller range.')
      return { text: redact(displayText(patch)) }
    }

    await ctx.rpc.register(Harness, {
      verify: ({ sessionID }, request) => verify(sessionID, { signal: request.signal }),
      async autoVerify({ sessionID, enabled }) {
        const { session, common } = await locate(sessionID)
        if (session.parentID || session.agent && session.agent !== 'build') throw new Error('Use the primary Build session.')
        if (enabled && !Object.hasOwn(repositories, common)) throw new Error('Configure approved repository checks before enabling automatic verification.')
        if (enabled) auto.add(sessionID)
        else auto.delete(sessionID)
        return { text: enabled ? 'Auto-verification enabled for this session.' : 'Auto-verification disabled for this session.' }
      },
      async status({ sessionID }) {
        const { session, root } = await locate(sessionID)
        const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()
        const report = proofText(await freshProof(sessionID, root))
        const children = await ctx.session.list({ parentID: sessionID, limit: 20 })
        const activity = children.data.map(child => `${child.title ?? child.id} (${child.outcome ?? 'active'})`).join(', ')
        return {
          status: active.has(root) ? 'running' : report.status,
          text: [session.title ?? sessionID, `${basename(root)} · ${branch}`, activity && `Children: ${activity}`,
            `Auto-verification: ${auto.has(sessionID) ? 'on' : 'off'}`, report.text].filter(Boolean).join('\n'),
        }
      },
      async files({ sessionID }) {
        const { root } = await locate(sessionID)
        const observed = await ctx.storage.get(`files/${sessionID}`) ?? {}
        const changed = (await git(root, ['diff', '--name-only', '-z', 'HEAD', '--'])).split('\0').filter(Boolean)
        return { text: [...new Set([...Object.keys(observed), ...changed])].sort()
          .map(file => `${changed.includes(file) ? 'changed' : observed[file]}  ${displayText(file)}`).join('\n') || 'No files observed yet.' }
      },
      async diff({ sessionID }) {
        const { root } = await locate(sessionID)
        return { text: displayText(await workingDiff(root)) || 'No change to display.' }
      },
      async github({ sessionID }) {
        const { root } = await locate(sessionID)
        const fields = 'number,title,url,state,reviewDecision,mergeStateStatus,statusCheckRollup'
        const response = await run('gh', ['pr', 'view', '--json', fields], root, { timeout: GITHUB_TIMEOUT_MS })
        const pr = JSON.parse(response.stdout)
        const checks = pr.statusCheckRollup.map(check =>
          [check.name ?? check.context, check.conclusion || check.state || check.status].filter(Boolean).join(' · '))
        return { text: displayText([`#${pr.number} ${pr.title}`, pr.url, pr.state, pr.reviewDecision,
          pr.mergeStateStatus, ...checks].filter(Boolean).join('\n')) }
      },
      review,
      async delegate({ sessionID, brief }) {
        const { session } = await locate(sessionID)
        if (session.parentID || !['build', 'plan', undefined].includes(session.agent)) {
          throw new Error('Launch read-only children from a primary Build or Plan session.')
        }
        if (!brief.trim()) throw new Error('Enter a brief for the read-only child.')
        const child = await ctx.session.create({
          parentID: sessionID,
          location: session.location,
          agent: 'org-readonly',
          permissions: readonlyPermissions,
          model: session.model,
          title: 'Organization read-only task',
        })
        await ctx.session.prompt({ sessionID: child.id, text: brief })
        return { text: child.id }
      },
      async parent({ sessionID }) {
        const { session } = await locate(sessionID)
        return { text: session.fork?.sessionID ?? session.parentID ?? '' }
      },
    })

    await ctx.tool.hook('execute.after', async event => {
      if (event.status !== 'completed' || !FILE_TOOLS.has(event.tool) && !SHELL_TOOLS.has(event.tool)) return
      try {
        if (FILE_TOOLS.has(event.tool)) {
          const { root, session } = await locate(event.sessionID)
          const names = filePaths(event.input)
            .map(path => resolve(session.location.directory, path))
            .filter(path => within(root, path))
            .map(path => relative(root, path))
            .filter(path => path && !/(^|\/)\.env(\.|$)/.test(path))
          if (names.length) {
            const observed = await ctx.storage.get(`files/${event.sessionID}`) ?? {}
            const entries = Object.entries({ ...observed, ...Object.fromEntries(names.map(path => [path, event.tool])) })
            await ctx.storage.set(`files/${event.sessionID}`, Object.fromEntries(entries.slice(-FILE_LIMIT)))
          }
        }
        const original = event.result.content
        const content = typeof original === 'string' ? original
          : original?.every(part => part.type === 'text') ? original.map(part => part.text).join('\n') : ''
        if (compactOutput && SHELL_TOOLS.has(event.tool) && content.length > OUTPUT_LIMIT) {
          const folder = await mkdtemp(join(stateDirectory, 'output-'))
          const filename = join(folder, 'tool-output.log')
          await writeFile(filename, redact(content), { flag: 'wx', mode: 0o600 })
          const preview = [content.slice(0, OUTPUT_LIMIT / 2), content.slice(-OUTPUT_LIMIT / 2)].join('\n…\n')
          const text = `${redact(preview)}\nFull captured output: ${filename}`
          event.result = { ...event.result, content: typeof original === 'string' ? text : [{ type: 'text', text }] }
        }
      } catch {
        // File tracking and display compaction are optional observations.
      }
    })

    await ctx.session.hook('experimental.idle', async ({ sessionID, background }) => {
      if (background.length || !auto.has(sessionID)) return
      try {
        await verify(sessionID, { automatic: true })
      } catch {
        // The explicit verifier can surface failures without failing the user's turn.
      }
    })

    return () => {
      for (const controller of active.values()) controller.abort()
    }
  },
})
