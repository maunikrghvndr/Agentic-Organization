import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout } from 'node:timers/promises'
import jsonc from 'jsonc-parser'
import { repoIdentity } from './src/delegation.mjs'
import { GO_LEAD, GO_PLAN, modelLabel } from './src/go-policy.mjs'
import { managedServer, worktreeLaunchArgs } from './src/launcher.mjs'
import { git, run, worktree } from './src/worktree.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const library = resolve(root, '../..')
const config = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'opencode')
const managed = join(config, 'agentic-organization')
const journal = join(managed, 'current.json')
const files = ['opencode.jsonc', 'dcp.jsonc']
const pluginIDs = ['opencode-dcp', 'subagents-control', 'agentic-organization']
const OPENCODE_VERSION = '2.2.6'
const WORKER_DESCRIPTION = 'Single writer for a bounded Agentic Organization phase'
const ACTIVATION_ATTEMPTS = 60
const ACTIVATION_DELAY_MS = 1000

async function readOptional(path) {
  try {
    if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file at ${path}.`)
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

function parse(source, label) {
  const errors = []
  const parsed = jsonc.parse(source, errors, { allowTrailingComma: true })
  if (errors.length || !parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error(`${label} must be a valid JSON/JSONC object.`)
  }
  return parsed
}

const readJSON = async path => parse(await readFile(path, 'utf8'), path)
const format = value => JSON.stringify(value, null, 2) + '\n'
const digest = value => createHash('sha256').update(value).digest('hex')
const pluginRef = entry => typeof entry === 'string' ? entry : entry.package
const packageName = ref => ref.lastIndexOf('@') > 0 ? ref.slice(0, ref.lastIndexOf('@')) : ref
const unique = entries => [...new Map(entries.map(entry => [JSON.stringify(entry), entry])).values()]

function update(source, values) {
  return Object.entries(values).reduce((document, [key, value]) =>
    jsonc.applyEdits(document, jsonc.modify(document, [key], value, {
      formattingOptions: { insertSpaces: true, tabSize: 2 },
    })), source)
}

async function atomic(path, source) {
  const temporary = await mkdtemp(join(dirname(path), '.agentic-write-'))
  try {
    if (source === undefined) {
      await rm(path, { force: true })
      return
    }
    const candidate = join(temporary, 'config')
    await writeFile(candidate, source, { mode: 0o600, flag: 'wx' })
    await rename(candidate, path)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

async function compile(release, stateDirectory, existing, compactOutput, routing) {
  const base = await readJSON(join(root, 'config/opencode.json'))
  const projects = await readJSON(join(root, 'config/projects.json'))
  const canonicalLibrary = await realpath(library)
  const registrations = { [canonicalLibrary]: projects.libraryChecks, ...projects.repositories }
  const repositories = Object.create(null)
  for (const [directory, commands] of Object.entries(registrations)) {
    if (!Array.isArray(commands) || commands.length === 0
      || commands.some(args => !Array.isArray(args) || !args.length || args.some(arg => typeof arg !== 'string' || !arg || arg.includes('\0')))) {
      throw new Error(`Each project needs explicit non-empty argv arrays. Check ${directory}.`)
    }
    const { common } = await worktree(resolve(canonicalLibrary, directory))
    repositories[common] = commands.map(([program, ...args]) => [program === 'node' ? process.execPath : program, ...args])
  }
  const external = { action: 'external_directory', resource: `${canonicalLibrary}/*`, effect: 'allow' }
  base.permissions.push(external, { action: 'edit', resource: external.resource, effect: 'ask' })
  base.agents['org-readonly'].permissions.push(external)
  let go
  if (routing.enabled) {
    const freeSearch = Object.create(null)
    for (const directory of routing.freeSearch) {
      const { common } = await worktree(directory)
      if (!Object.hasOwn(repositories, common)) throw new Error('Free search requires an explicitly registered project.')
      freeSearch[common] = await repoIdentity(common)
    }
    go = { freeSearch, allProjects: routing.allProjects }
    base.model = modelLabel(GO_LEAD)
    base.agents.build.model = base.model
    base.agents.plan.model = modelLabel(GO_PLAN)
    base.agents['org-worker'] = {
      description: WORKER_DESCRIPTION,
      mode: 'subagent',
      permissions: base.agents['org-readonly'].permissions,
    }
  }
  base.plugins.push({ package: release, options: {
    stateDirectory, repositories, compactOutput, readonlyPermissions: base.agents['org-readonly'].permissions,
    modelPairsPath: join(canonicalLibrary, 'MODEL_PAIRS.md'),
    ...(go ? { go } : {}),
  } })

  const current = parse(existing[0] ?? '{}', 'OpenCode user config')
  const pluginBase = base.plugins.map(pluginRef)
  const previous = (current.plugins ?? []).filter(entry => {
    const ref = pluginRef(entry)
    return typeof ref === 'string' && !ref.startsWith(join(managed, 'release-'))
      && !pluginBase.some(wanted => packageName(wanted) === packageName(ref))
  })
  const agents = { ...current.agents }
  if (!go && agents['org-worker']?.description === WORKER_DESCRIPTION) delete agents['org-worker']
  for (const [name, agent] of Object.entries(base.agents)) {
    agents[name] = {
      ...agents[name],
      ...agent,
      permissions: unique([...(agents[name]?.permissions ?? []), ...agent.permissions]),
    }
  }
  const merged = update(existing[0] ?? '{}\n', {
    $schema: current.$schema ?? base.$schema,
    default_agent: base.default_agent,
    plugins: [...previous, ...base.plugins],
    permissions: unique([...(current.permissions ?? []), ...base.permissions]),
    agents,
    ...(go ? { model: base.model } : {}),
  })
  const dcpBase = await readJSON(join(root, 'config/dcp.json'))
  const dcp = parse(existing[1] ?? '{}', 'DCP config')
  const dcpSource = update(existing[1] ?? '{}\n', {
    ...dcpBase,
    manualMode: { ...dcp.manualMode, ...dcpBase.manualMode },
  })
  parse(merged, 'Rendered OpenCode config')
  parse(dcpSource, 'Rendered DCP config')
  return { staged: [format(base), dcpSource], merged: [merged, dcpSource] }
}

async function plugins(directory, options = {}) {
  const response = await run(options.binary ?? 'opencode', ['api', 'GET', '/api/plugin'], directory, { env: options.env, timeout: 10_000 })
  return JSON.parse(response.stdout).data
}

function assertActive(items) {
  for (const id of pluginIDs) {
    const item = items.find(plugin => plugin.id === id)
    if (!item || item.state.status !== 'active' || !item.features.tui) {
      const failure = item?.state.status === 'failed' ? ` (${item.state.error})` : ''
      throw new Error(`OpenCode did not load ${id} with its TUI entry point.${failure}`)
    }
  }
}

async function readyPlugins(directory, options) {
  let result = []
  for (let attempt = 0; attempt < ACTIVATION_ATTEMPTS; attempt++) {
    result = await plugins(directory, options)
    if (pluginIDs.every(id => result.some(plugin => plugin.id === id))) break
    await setTimeout(ACTIVATION_DELAY_MS)
  }
  assertActive(result)
  return result
}

async function checkAgent(directory, { binary = 'opencode', env } = {}) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = await run(binary, ['debug', 'agents'], directory, { env, timeout: 10_000 })
    const profile = JSON.parse(result.stdout).find(agent => agent.id === 'org-readonly')
    if (profile?.mode === 'subagent') {
      const rules = profile.permissions
      const defaultDeny = rules.findLastIndex(rule => rule.action === '*' && rule.resource === '*' && rule.effect === 'deny')
      const reads = rules.findLastIndex(rule => rule.action === 'read' && rule.resource === '*' && rule.effect === 'allow')
      if (defaultDeny !== -1 && reads > defaultDeny && rules.slice(defaultDeny + 1)
        .every(rule => rule.effect === 'deny' || ['read', 'glob', 'grep', 'external_directory'].includes(rule.action))) return
      throw new Error('The effective read-only child profile exposes unexpected permissions.')
    }
    await setTimeout(ACTIVATION_DELAY_MS)
  }
  throw new Error('OpenCode did not expose the read-only child profile.')
}

async function freePort() {
  const server = createServer()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(error => error ? reject(error) : resolve(port))
    })
  })
}

async function validate(staged, release, binary = 'opencode') {
  const scratch = await mkdtemp(join(tmpdir(), 'agentic-opencode-check-'))
  const env = { ...process.env,
    XDG_CONFIG_HOME: join(scratch, 'config'), XDG_DATA_HOME: join(scratch, 'data'),
    XDG_STATE_HOME: join(scratch, 'state'), XDG_CACHE_HOME: join(managed, 'validation-cache'),
  }
  for (const name of ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR', 'OPENCODE_CONFIG_CONTENT', 'OPENCODE_SERVER']) delete env[name]
  let serviceConfigured = false
  try {
    const location = join(env.XDG_CONFIG_HOME, 'opencode')
    await mkdir(location, { recursive: true, mode: 0o700 })
    for (const [index, name] of files.entries()) await writeFile(join(location, name), staged[index], { mode: 0o600 })
    await run(binary, ['service', 'set', 'port', String(await freePort())], scratch, { env })
    serviceConfigured = true
    const result = await readyPlugins(scratch, { binary, env })
    await checkAgent(scratch, { binary, env })
    if (!result.some(item => item.source.type === 'local' && item.source.path === release)) {
      throw new Error('OpenCode did not load the candidate release from its pinned path.')
    }
    console.log('Validated OpenCode config, read-only profile, and three plugin entry points.')
  } finally {
    if (serviceConfigured) await run(binary, ['service', 'stop'], scratch, { env, timeout: 10_000 }).catch(() => {})
    await rm(scratch, { recursive: true, force: true })
  }
}

function routingOptions(args) {
  const enabled = args[0] === '--go'
  const freeSearch = []
  let allProjects = false
  for (let index = enabled ? 1 : 0; index < args.length; index++) {
    if (enabled && args[index] === '--free-search-all') {
      allProjects = true
    } else if (enabled && args[index] === '--free-search' && args[index + 1] && isAbsolute(args[index + 1])) {
      freeSearch.push(args[++index])
    } else {
      throw new Error('Usage: npm run setup -- install [--go [--free-search-all] [--free-search /absolute/registered/repository]...]')
    }
  }
  return { enabled, freeSearch, allProjects }
}

async function install(routing) {
  const installed = await run('opencode', ['--version'], root)
  if (!installed.stdout.trim().endsWith(`v${OPENCODE_VERSION}`)) {
    throw new Error(`This harness targets OpenCode ${OPENCODE_VERSION}. Revalidate the pins before changing versions.`)
  }
  const existing = await Promise.all(files.map(name => readOptional(join(config, name))))
  const release = await mkdtemp(join(managed, 'release-'))
  const stateDirectory = join(managed, 'state')
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  for (const name of ['package.json', 'package-lock.json', 'src']) {
    await cp(join(root, name), join(release, name), { recursive: true })
  }
  await run('npm', ['ci', '--ignore-scripts', '--legacy-peer-deps', '--omit=dev'], release)
  const previousPlugins = await plugins(root)
  const hasOutputHook = previousPlugins.some(plugin => plugin.id === 'code-harness' && plugin.state.status === 'active')
  const candidate = await compile(release, stateDirectory, existing, !hasOutputHook, routing)
  await validate(candidate.staged, release)
  if (process.env.AGENTIC_OPENCODE_SERVER_BINARY) {
    await validate(candidate.staged, release, process.env.AGENTIC_OPENCODE_SERVER_BINARY)
  }

  const backup = await mkdtemp(join(managed, 'backup-'))
  for (const [index, name] of files.entries()) {
    if (existing[index] !== undefined) await writeFile(join(backup, name), existing[index], { mode: 0o600, flag: 'wx' })
  }
  // Recheck before replacing either config, in case a user edited it while verification ran.
  for (const [index, name] of files.entries()) {
    if (existing[index] !== await readOptional(join(config, name))) throw new Error(`${name} changed during validation. Re-run setup.`)
  }
  try {
    for (const [index, name] of files.entries()) await atomic(join(config, name), candidate.merged[index])
    await run('opencode', ['reload'], root)
    await readyPlugins(root)
    await checkAgent(root)
    await atomic(journal, format({ backup, release, installed: candidate.merged.map(digest) }))
  } catch (error) {
    for (const [index, name] of files.entries()) await atomic(join(config, name), existing[index])
    await run('opencode', ['reload'], root).catch(() => {})
    throw error
  }
  console.log(`Activated Agentic Organization in ${config}. Backup: ${backup}`)
}

async function rollback() {
  const { backup, installed } = await readJSON(journal)
  if (dirname(backup) !== managed || !backup.startsWith(join(managed, 'backup-'))) throw new Error('Invalid rollback directory.')
  const live = await Promise.all(files.map(name => readOptional(join(config, name))))
  if (live.some((value, index) => value === undefined || digest(value) !== installed[index])) {
    throw new Error('A live config changed after setup. Restore the desired portions manually from the backup.')
  }
  const originals = await Promise.all(files.map(name => readOptional(join(backup, name))))
  try {
    for (const [index, name] of files.entries()) await atomic(join(config, name), originals[index])
    await run('opencode', ['reload'], root)
  } catch (error) {
    for (const [index, name] of files.entries()) await atomic(join(config, name), live[index])
    await run('opencode', ['reload'], root).catch(() => {})
    throw error
  }
  await rm(journal)
  console.log(`Restored OpenCode configuration from ${backup}.`)
}

async function start([branch, base]) {
  if (!branch || !base) throw new Error('Usage: npm run setup -- start <branch> <recorded-base>')
  await git(process.cwd(), ['check-ref-format', '--branch', branch])
  const revision = (await git(process.cwd(), ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`])).trim()
  launch('wt', worktreeLaunchArgs(branch, revision, process.execPath, fileURLToPath(import.meta.url)))
}

function launch(program, args, env = process.env) {
  const result = spawnSync(program, args, {
    stdio: 'inherit',
    env,
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}

async function connect() {
  const status = await run('opencode', ['service', 'status'], process.cwd(), { timeout: 5000 })
  const state = status.stdout.trim()
  if (state === 'stopped') return launch('opencode', [])
  const server = managedServer(status.stdout)
  if (!server) throw new Error('Could not identify the local OpenCode service. Connect to it explicitly.')
  const serviceConfig = await readOptional(join(config, 'service.json'))
  const password = serviceConfig ? parse(serviceConfig, 'OpenCode service configuration').password : undefined
  const env = typeof password === 'string' && password
    ? { ...process.env, OPENCODE_PASSWORD: password }
    : process.env
  launch('opencode', ['--server', server], env)
}

const [command = 'install', ...args] = process.argv.slice(2)
try {
  if (command === 'start') await start(args)
  else if (command === 'connect') await connect()
  else {
    if (command !== 'install' && command !== 'rollback') throw new Error('Use install, rollback, or start.')
    await mkdir(managed, { recursive: true, mode: 0o700 })
    const lock = join(managed, 'install-lock')
    await mkdir(lock)
    try {
      await (command === 'install' ? install(routingOptions(args)) : rollback())
    } finally {
      await rmdir(lock)
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message.split('\n')[0] : 'OpenCode setup failed.')
  process.exitCode = 1
}
