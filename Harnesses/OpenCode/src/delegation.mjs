import { lstat, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import {
  cooldownDuration, GO_BASE, GO_LEAD, GO_PROVIDER, goCandidates, isCapacityError, modelLabel,
  routeOrigin, routeRequest, ROUTE_STEPS, ROUTE_TIMEOUT_MS, WORK_SEATS, WORK_STEPS,
} from './go-policy.mjs'
import { observeGoUsage, providerBilling } from './task-usage.mjs'
import { HarnessProblem } from './problem.mjs'
import { displayText, fingerprint, git, redact, within } from './worktree.mjs'

const WRITE_ACTIONS = new Set(['edit', 'shell', 'bash', 'subagent'])
const READ_TOOLS = new Set(['read', 'glob', 'grep'])
const FREE_TOOLS = new Set(['read', 'glob'])
const MAX_PATHS = 8
const MAX_RESULT = 16_384
const MAX_BRIEF = 70_000
const PRIVATE_PATH = /(?:^|\/)(?:\.git(?:\/|$)|\.env(?:\.|\/|$))/
const CONFIG_PATHS = new Set([
  'agent.md', 'agents.md', 'claude.md', 'claude.local.md', 'gemini.md', 'skill.md', 'constitution.md',
  'lessons.md', 'shared_libraries.md', 'structure.md', 'model_pairs.md', 'mise.toml', 'lefthook.yml',
  'nuget.config', 'directory.build.props', 'directory.build.targets', 'pyproject.toml', 'build.rs', 'makefile',
  'justfile', 'taskfile.yml', 'taskfile.yaml', 'ruff.toml', 'mypy.ini', 'setup.cfg', 'setup.py',
])
const CONFIG_FOLDERS = new Set([
  'engineeringteam', 'lessons', 'memorytemplates', 'scripts', 'skills', 'router', 'harnesses',
  'agents', 'commands', 'hooks', 'prompts', 'node_modules', 'dist', 'bin', 'obj',
])
const CONFIG_NAME = /^(?:opencode\.jsonc?|package(?:-lock)?\.json|eslint\.config\..+|.*\.(?:lock|code-workspace|csproj|fsproj|vbproj|props|targets))$/i

export async function repoIdentity(common) {
  const info = await stat(common, { bigint: true })
  return `${info.dev}:${info.ino}`
}

function toolPath(input) {
  return input?.path ?? input?.filePath
}

function safePath(root, requested) {
  if (typeof requested !== 'string' || !requested || /[\x00-\x1f\x7f*?\[\]{}]/.test(requested)) return undefined
  const path = resolve(root, requested)
  if (!within(root, path) || PRIVATE_PATH.test(relative(root, path))) return undefined
  return path
}

function configurable(root, file) {
  const components = relative(root, file).toLowerCase().split('/')
  const name = components.at(-1)
  return components.some(part => part.startsWith('.')) ||
    components.slice(0, -1).some(part => CONFIG_FOLDERS.has(part)) ||
    CONFIG_PATHS.has(name) || CONFIG_NAME.test(name)
}

export async function workerTargets(root, paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > MAX_PATHS) throw new HarnessProblem('Name one to eight tracked files the worker may edit.')
  const targets = new Set()
  const hookDirectory = (await git(root, ['config', '--path', '--get', 'core.hooksPath']).catch(() => '')).trim()
  for (const requested of paths) {
    const path = safePath(root, requested)
    if (!path || isAbsolute(requested) || !await safeFile(root, path)) {
      throw new HarnessProblem('Worker targets must be existing regular files inside the worktree.')
    }
    if (configurable(root, path) || hookDirectory && within(resolve(root, hookDirectory), path)) {
      throw new HarnessProblem('The primary session owns protected instructions and configuration.')
    }
    const location = relative(root, path)
    await git(root, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', location])
      .catch(() => { throw new HarnessProblem('Worker targets must be tracked files.') })
    targets.add(path)
  }
  return targets
}

async function safeFile(root, file) {
  try {
    const info = await lstat(file)
    return safePath(root, file) === file && info.isFile() && info.nlink === 1 && await realpath(file) === file
  } catch {
    return false
  }
}

const label = seat => WORK_SEATS.includes(seat) ? 'worker' : seat.includes('review') ? 'review' : 'search'

function assistantText(messages) {
  return messages.findLast(message => message.type === 'assistant')?.content
    .filter(part => part.type === 'text').map(part => part.text).join('\n') ?? ''
}

async function wireModel(request) {
  try {
    const copy = request.clone()
    const encoding = copy.headers.get('content-encoding')
    if (encoding === undefined || encoding === null || encoding === 'identity') return (await copy.json()).model
    if (encoding !== 'gzip' || !copy.body) return undefined
    const decoded = new Response(copy.body.pipeThrough(new DecompressionStream('gzip')))
    return (await decoded.json()).model
  } catch {
    return undefined
  }
}

export async function installDelegation({ ctx, locate, listModels, usage, readonlyPermissions, go, verifying = () => false }) {
  const attempts = new Map()
  const launches = new Map()
  const writers = new Map()
  const cooldowns = new Map()

  function cooling(candidate) {
    const until = cooldowns.get(modelLabel(candidate.model)) ?? 0
    return until > Date.now()
  }

  async function allowsFree(common) {
    return go?.allProjects === true || Boolean(go?.freeSearch && Object.hasOwn(go.freeSearch, common) &&
      go.freeSearch[common] === await repoIdentity(common))
  }

  function capacity(attempt, error) {
    attempt.capacity = true
    cooldowns.set(modelLabel(attempt.route.model), Date.now() + cooldownDuration(error))
  }

  function goHttp(model, url) {
    return model.providerID === GO_PROVIDER && (
      url === GO_BASE + '/chat/completions' || url === GO_BASE + '/responses'
    )
  }

  async function trackSession(sessionID) {
    return usage.tracker(await ctx.session.get({ sessionID }))
  }

  function trackBilling(track, report) {
    return track(prior => ({
      ...prior,
      ...(report.allowance === undefined ? {} : {
        allowance: (prior.allowance ?? 0) + report.allowance,
        allowanceReports: (prior.allowanceReports ?? 0) + 1,
      }),
      ...(report.cash === undefined ? {} : {
        cash: (prior.cash ?? 0) + report.cash,
        cashReports: (prior.cashReports ?? 0) + 1,
      }),
    }))
  }

  async function trackRequest(event) {
    const track = await trackSession(event.sessionID)
    if (track) await track(prior => ({
      ...prior, goRequests: (prior.goRequests ?? 0) + 1,
    }))
  }

  await ctx.session.hook('model.request', async event => {
    const attempt = attempts.get(event.sessionID)
    if (!attempt) {
      if (event.agent === 'org-worker' || await ctx.storage.get(`guarded/${event.sessionID}`)) {
        throw new Error('This organization child has ended. Launch a new scoped child from the primary session.')
      }
    } else {
      if (!routeOrigin(attempt.route, event.baseURL) || modelLabel(attempt.route.model) !== modelLabel(event.model)) {
        throw new Error('The approved organization model route changed before dispatch.')
      }
      if (++attempt.requests > (attempt.paths ? WORK_STEPS : ROUTE_STEPS)) throw new Error('Organization child reached its request limit.')
    }
    if (event.kind !== 'primary') return
    try {
      const track = await trackSession(event.sessionID)
      if (track) await track(prior => ({
        ...prior, model: prior.model ?? event.model,
        mixed: Boolean(prior.mixed || prior.model && modelLabel(prior.model) !== modelLabel(event.model)),
      }))
    } catch {
      // Model accounting cannot change the original provider request.
    }
  })

  await ctx.session.hook('http.request', async event => {
    const attempt = attempts.get(event.sessionID)
    if (attempt) {
      if (!routeRequest(attempt.route, event.request.url)) throw new Error('The organization model request used an unexpected URL.')
      if (await wireModel(event.request) !== attempt.route.model.id) throw new Error('The organization model request used an unexpected model.')
      event.request = new Request(event.request, { redirect: 'error' })
    }
    if (!goHttp(event.model, event.request.url)) return
    await trackRequest(event).catch(() => {})
  })

  await ctx.session.hook('http.response', async event => {
    if (!goHttp(event.model, event.request.url) || !event.response.ok) return
    try {
      const track = await trackSession(event.sessionID)
      if (track) event.response = observeGoUsage(event.response, report => trackBilling(track, report))
    } catch {
      // Usage metadata is optional and gets an estimated or unavailable label.
    }
  })

  await ctx.session.hook('experimental.ws.handshake', event => {
    const attempt = attempts.get(event.sessionID)
    if (!attempt) return
    const expected = attempt.route.endpoint.replace(/^https:/, 'wss:') + '/responses'
    if (!attempt.route.transport.endsWith('/responses') || event.url !== expected) {
      throw new Error('The organization model used an unexpected WebSocket URL.')
    }
  })

  await ctx.session.hook('experimental.ws.send', async event => {
    const attempt = attempts.get(event.sessionID)
    if (!attempt && event.model.providerID !== GO_PROVIDER) return
    let frame
    try {
      frame = JSON.parse(event.frame)
    } catch {
      if (attempt) throw new Error('The organization model sent an unreadable WebSocket request.')
      return
    }
    if (attempt && frame?.type === 'response.create' && frame.model !== attempt.route.model.id) {
      throw new Error('The organization WebSocket request used an unexpected model.')
    }
    if (event.model.providerID !== GO_PROVIDER || frame?.type !== 'response.create') return
    try {
      await trackRequest(event)
    } catch {
      // Usage recording cannot change the original provider request.
    }
  })

  await ctx.session.hook('experimental.ws.receive', async event => {
    if (event.model.providerID !== GO_PROVIDER) return
    try {
      const response = JSON.parse(event.frame)
      if (response.type !== 'response.completed') return
      const report = providerBilling(response)
      const track = report && await trackSession(event.sessionID)
      if (track) await trackBilling(track, report)
    } catch {
      // Preserve the original provider response when usage is unavailable.
    }
  })

  await ctx.session.hook('retry', async event => {
    const attempt = attempts.get(event.sessionID)
    if (attempt) {
      event.decision = { retry: false }
      if (isCapacityError(event.error)) capacity(attempt, event.error)
    }
    try {
      const track = await usage.tracker(await ctx.session.get({ sessionID: event.sessionID }))
      if (track) await track(prior => ({ ...prior, retries: [...(prior.retries ?? []), {
        retry: event.decision.retry,
        kind: isCapacityError(event.error) ? 'capacity' : 'provider',
      }] }))
    } catch {
      // Retry handling still works when usage recording is unavailable.
    }
  })

  await ctx.permission.hook('evaluate', async event => {
    if (!writers.size || !WRITE_ACTIONS.has(event.action)) return
    const { root } = await locate(event.sessionID).catch(() => ({}))
    const writer = writers.get(root)
    if (writer && (event.sessionID !== writer.session || event.action !== 'edit')) event.effect = 'deny'
  })

  await ctx.session.hook('context', event => {
    if (attempts.get(event.sessionID)?.route.billing !== 'free') return
    for (const tool of Object.keys(event.tools)) {
      if (!FREE_TOOLS.has(tool)) delete event.tools[tool]
    }
  })

  await ctx.tool.hook('execute.before', async event => {
    const attempt = attempts.get(event.sessionID)
    if (event.agent === 'org-worker') {
      if (!attempt?.paths || writers.get(attempt.root)?.session !== event.sessionID) throw new Error('There is no active worker lease.')
      if (event.tool === 'edit') {
        const path = safePath(attempt.directory, toolPath(event.input))
        if (attempt.paths.has(path) && await safeFile(attempt.root, path)) return
      } else if (READ_TOOLS.has(event.tool)) return
      throw new Error('This tool or file is outside the worker’s approved scope.')
    }
    if (attempt?.route.billing === 'free') {
      if (!FREE_TOOLS.has(event.tool)) throw new Error('Free search may only read and list files in this repository.')
      const requested = toolPath(event.input) ?? (event.tool === 'glob' ? '.' : undefined)
      const path = safePath(attempt.directory, requested)
      if (!path || !safePath(attempt.root, path) || await realpath(path).catch(() => undefined) !== path) {
        throw new Error('Free search may only read paths inside the trusted worktree.')
      }
      if (event.tool === 'glob') {
        const pattern = event.input?.pattern
        if (typeof pattern !== 'string' || isAbsolute(pattern) || /[\\{}]/.test(pattern) || pattern.split('/').includes('..')) {
          throw new Error('Free search patterns must stay within the trusted worktree.')
        }
      }
    }
    if (writers.size && !READ_TOOLS.has(event.tool) && event.tool !== 'org_delegate') {
      const { root } = await locate(event.sessionID).catch(() => ({}))
      if (writers.has(root)) throw new Error('Wait for the active organization worker before using this tool in its worktree.')
    }
  })

  async function runCandidate({ session, root, seat, brief, route, paths, signal }) {
    const worker = Boolean(paths)
    const base = route.billing === 'free' ? [
      ...readonlyPermissions.filter(rule => FREE_TOOLS.has(rule.action) || rule.effect === 'deny'),
      { action: 'grep', resource: '*', effect: 'deny' },
      { action: 'external_directory', resource: '*', effect: 'deny' },
    ] : readonlyPermissions
    const permissions = worker ? [
      ...base,
      ...[...paths].flatMap(path => [path, relative(root, path)].map(resource => ({ action: 'edit', effect: 'allow', resource }))),
    ] : base
    const child = await ctx.session.create({
      parentID: session.id,
      location: { directory: root }, agent: worker ? 'org-worker' : 'org-readonly', permissions, model: route.model,
      title: `Organization ${label(seat)} · ${modelLabel(route.model)}`,
    })
    if (worker) writers.get(root).session = child.id
    const attempt = { route, paths, root, directory: root, requests: 0 }
    attempts.set(child.id, attempt)
    try {
      await ctx.storage.set(`guarded/${child.id}`, true)
      const track = await usage.tracker(child)
      if (track) await track(prior => ({ ...prior, model: route.model, billing: route.billing }))
      const options = { signal: AbortSignal.any([AbortSignal.timeout(ROUTE_TIMEOUT_MS), ...(signal ? [signal] : [])]) }
      const prompt = worker ? [
        'Implement only the supplied bounded phase. Edit only the named files. Report changes and remaining checks.',
        `Allowed files: ${[...paths].map(path => relative(root, path)).join(', ')}`, brief,
      ].join('\n\n') : brief
      try {
        await ctx.session.prompt({ sessionID: child.id, text: prompt }, options)
        await ctx.session.wait({ sessionID: child.id }, options)
      } catch (error) {
        await ctx.session.interrupt({ sessionID: child.id }).catch(() => {})
        throw error
      }
      const ended = await ctx.session.get({ sessionID: child.id })
      const messages = await ctx.session.context({ sessionID: child.id })
      const terminal = messages.findLast(message => message.type === 'idle' || message.type === 'assistant' && message.error)
      if (isCapacityError(terminal?.error) && !attempt.capacity) capacity(attempt, terminal.error)
      return {
        id: child.id, capacity: attempt.capacity && ended.outcome !== 'succeeded',
        outcome: ended.outcome, result: ended.outcome === 'succeeded' ? assistantText(messages).slice(0, MAX_RESULT) : '',
      }
    } finally {
      attempts.delete(child.id)
    }
  }

  async function dispatch({ sessionID, brief, seat, files, signal }) {
    if (typeof brief !== 'string' || !brief.trim() || brief.length > MAX_BRIEF) throw new HarnessProblem('Enter a brief within the organization child size limit.')
    const { session, root, common } = await locate(sessionID)
    if (session.parentID || session.fork || !['build', 'plan', undefined].includes(session.agent)) {
      throw new HarnessProblem('Launch organization children from a primary Build or Plan session.')
    }
    const main = session.model ?? (go ? GO_LEAD : undefined)
    if (!go || main?.providerID !== GO_PROVIDER) throw new HarnessProblem('Select the approved OpenCode Go lead to use this seat.')
    if (launches.has(sessionID)) throw new HarnessProblem('A routed child is already running for this session.')
    const worker = WORK_SEATS.includes(seat)
    if (worker && (session.agent !== 'build' || writers.has(root))) throw new HarnessProblem('Launch a worker from Build when this worktree has no active writer.')
    if (writers.has(root)) throw new HarnessProblem('Wait for the active worker before dispatching another child in this worktree.')
    launches.set(sessionID, root)
    const lease = {}
    const history = []
    try {
      const paths = worker ? await workerTargets(root, files) : undefined
      if (worker) {
        for (const path of paths) {
          await ctx.permission.assert({ sessionID, agent: session.agent, action: 'edit', resources: [path, relative(root, path)] })
        }
        if (writers.has(root) || verifying(root)) throw new HarnessProblem('Wait for the current worker or verification to finish.')
        writers.set(root, lease)
      }
      const author = await ctx.storage.get(`author/${sessionID}`)
      const lastAuthor = author && await fingerprint(root) === author.revision ? author.model : main
      const free = seat === 'search' && await allowsFree(common)
      const catalog = await listModels(session)
      const candidates = goCandidates({ seat, author: lastAuthor, free, catalog })
      if (!candidates.length) throw new HarnessProblem('No approved compatible model is currently available for this seat. Continue in the primary session.')
      let last
      for (const route of candidates) {
        const model = modelLabel(route.model)
        if (cooling(route)) {
          history.push(`${model} cooling down`)
          continue
        }
        signal?.throwIfAborted()
        const before = worker ? await fingerprint(root) : undefined
        last = await runCandidate({ session, root, seat, brief, route, paths, signal })
        history.push(`${model} ${last.capacity ? 'rate limited' : last.outcome ?? 'unfinished'}`)
        if (worker) {
          const revision = await fingerprint(root)
          if (revision !== before) await ctx.storage.set(`author/${sessionID}`, { revision, model: route.model })
        }
        if (seat === 'search' && route.billing === 'free' && last.capacity) continue
        return { text: last.id, model, routing: history.join(' → '), status: last.outcome ?? 'unknown', result: last.result }
      }
      return { text: last?.id ?? '', routing: history.join(' → '), status: 'limited', result: '' }
    } finally {
      if (history.length) await ctx.storage.set(`routing/${sessionID}`, history.join(' → ')).catch(() => {})
      if (writers.get(root) === lease) writers.delete(root)
      launches.delete(sessionID)
    }
  }

  async function searchPool({ session, common }) {
    if (!go || (session.model ?? GO_LEAD).providerID !== GO_PROVIDER) return
    if (!await allowsFree(common)) return 'Free search: off for this repository. Search uses Go.'
    const catalog = await listModels(session)
    const free = goCandidates({ seat: 'search', free: true, catalog }).filter(route => route.billing === 'free')
    const now = Date.now()
    return [free.length ? 'Free search pool:' : 'Free search: no approved free models currently available.', ...free.map(route => {
      const model = modelLabel(route.model)
      const seconds = Math.ceil(((cooldowns.get(model) ?? 0) - now) / 1_000)
      return `${model} · ${seconds > 0 ? `cooling down for ${seconds}s` : 'eligible'}`
    })].join('\n')
  }

  return { dispatch, searchPool, running: id => launches.has(id), writing: root => writers.has(root) }
}
