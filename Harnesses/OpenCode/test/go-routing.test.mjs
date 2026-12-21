import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { installDelegation, repoIdentity, workerTargets } from '../src/delegation.mjs'
import { GO_LEAD, GO_PLAN, goCandidates, modelLabel } from '../src/go-policy.mjs'
import { git } from '../src/worktree.mjs'

const compatible = '@opencode/ai/providers/openai-compatible'
const responses = '@opencode/ai/providers/openai/responses'
const catalogItem = (id, { free = false, variants = ['low', 'high', 'max'], transport = compatible, status = 'active' } = {}) => ({
  id, modelID: id, providerID: free ? 'opencode' : 'opencode-go', enabled: true, status, package: transport,
  settings: { baseURL: `https://opencode.ai/inference/${free ? '' : 'go/'}openai/v1` },
  capabilities: { tools: true, input: ['text'], output: ['text'] },
  variants: variants.map(id => ({ id })),
  cost: [{ input: free ? 0 : 1, output: free ? 0 : 1, cache: { read: 0, write: 0 } }],
})

const catalog = [
  catalogItem('kimi-k3.1-pro'),
  catalogItem('glm-5.3'),
  catalogItem('deepseek-v4.1-flash', { transport: responses }),
  catalogItem('minimax-m4', { variants: ['high', 'xhigh', 'max'] }),
  catalogItem('deepseek-v4.1-flash-free', { free: true }),
  catalogItem('muse-ember-1.1-free', { free: true, transport: responses }),
  catalogItem('hy4-flash-free', { free: true, variants: ['none', 'high'] }),
  catalogItem('subq-savant-1.4-free', { free: true, transport: compatible + '/responses', status: 'beta' }),
]

test('Go selects the reviewed models, variants and separate author families', () => {
  const model = (seat, author = GO_LEAD) => modelLabel(goCandidates({ catalog, seat, author })[0]?.model)
  assert.equal(modelLabel(GO_LEAD), 'opencode-go/kimi-k3.1-pro#high')
  assert.equal(modelLabel(GO_PLAN), 'opencode-go/kimi-k3.1-pro#max')
  assert.equal(model('standard'), 'opencode-go/glm-5.3#max')
  assert.equal(model('routine'), 'opencode-go/deepseek-v4.1-flash#high')
  assert.equal(model('routine-review'), 'opencode-go/deepseek-v4.1-flash#high')
  assert.equal(model('routine-review', { id: 'deepseek-v4.1-flash' }), 'opencode-go/kimi-k3.1-pro#high')
  assert.equal(model('review'), 'opencode-go/minimax-m4#xhigh')
  assert.equal(model('review', { id: 'glm-5.3' }), 'opencode-go/kimi-k3.1-pro#max')
  assert.equal(goCandidates({ seat: 'critical', catalog }).length, 0)
})

test('free search skips incorrect model, endpoint, price and tools, and private search stays on Go', () => {
  const candidates = (list, free) => goCandidates({ seat: 'search', free, catalog: list }).map(({ model }) => model.id)
  assert.deepEqual(candidates(catalog, false), ['deepseek-v4.1-flash'])
  assert.deepEqual(candidates(catalog, true), [
    'deepseek-v4.1-flash-free', 'muse-ember-1.1-free', 'hy4-flash-free',
    'subq-savant-1.4-free', 'deepseek-v4.1-flash',
  ])
  assert.deepEqual(goCandidates({ seat: 'search', free: true, catalog }).map(({ model }) => model.variant),
    ['high', 'high', 'high', 'high', 'high'])
  const untrusted = structuredClone(catalog)
  untrusted[4].modelID = 'deepseek-v4.1-flash'
  untrusted[5].settings.baseURL += '.evil.test'
  untrusted[6].cost[0].cache.read = 0.0001
  untrusted[7].capabilities.tools = false
  assert.deepEqual(candidates(untrusted, true), ['deepseek-v4.1-flash'])
  const override = structuredClone(catalog)
  override[5].variants.find(variant => variant.id === 'high').body = { model: 'metered-model' }
  assert.equal(candidates(override, true).includes('muse-ember-1.1-free'), false)
})

test('a capacity retry decision starts the next free child once and records cooling in the session fixture', async t => {
  const root = await mkdtemp(join(tmpdir(), 'organization-route-'))
  t.after(() => rm(root, { force: true, recursive: true }))
  const session = { id: 'parent', agent: 'build', location: { directory: root }, model: GO_LEAD }
  const sessions = new Map([[session.id, session]])
  const sent = []
  const storage = new Map()
  const hooks = {}
  const ctx = {
    storage: { get: async key => storage.get(key), set: async (key, value) => storage.set(key, value) },
    permission: { hook: async () => {} },
    tool: { hook: async (kind, handler) => { hooks[kind] = handler } },
    session: {
      hook: async (kind, handler) => { hooks[kind] = handler },
      get: async ({ sessionID }) => sessions.get(sessionID),
      create: async input => {
        const child = { id: 'child-' + sessions.size, ...input }
        sessions.set(child.id, child)
        return child
      },
      async prompt({ sessionID }) {
        const child = sessions.get(sessionID)
        const candidate = catalog.find(item => item.id === child.model.id)
        sent.push(modelLabel(child.model))
        await hooks['model.request']({ sessionID, model: child.model, baseURL: candidate.settings.baseURL })
        const endpoint = candidate.settings.baseURL + (candidate.package === responses ? '/responses' : '/chat/completions')
        const request = model => new Request(endpoint, { method: 'POST', body: JSON.stringify({ model }) })
        await assert.rejects(hooks['http.request']({ sessionID, model: child.model, request: request('metered') }), /unexpected model/)
        await hooks['http.request']({ sessionID, model: child.model, request: request(child.model.id) })
        const zipped = model => new Request(endpoint, {
          method: 'POST', headers: { 'content-encoding': 'gzip' }, body: gzipSync(JSON.stringify({ model })),
        })
        await assert.rejects(hooks['http.request']({ sessionID, model: child.model, request: zipped('metered') }), /unexpected model/)
        await hooks['http.request']({ sessionID, model: child.model, request: zipped(child.model.id) })
        await assert.rejects(hooks['execute.before']({ sessionID, tool: 'edit', input: { path: root } }), /only read/)
        await assert.rejects(hooks['execute.before']({ sessionID, tool: 'grep', input: { path: root } }), /only read/)
        await assert.rejects(hooks['execute.before']({ sessionID, tool: 'read', input: { path: '/outside' } }), /trusted worktree/)
        await assert.rejects(hooks['execute.before']({ sessionID, tool: 'glob', input: { pattern: '../*.md' } }), /trusted worktree/)
        if (sent.length === 1) {
          const event = { sessionID, error: { type: 'provider.free-limit', status: 429 }, decision: { retry: true } }
          await hooks.retry(event)
          assert.deepEqual(event.decision, { retry: false })
          child.outcome = 'failed'
        } else child.outcome = 'succeeded'
      },
      wait: async () => {},
      context: async () => [{ type: 'assistant', content: [{ type: 'text', text: 'Read-only finding' }] }],
    },
  }
  const lanes = await installDelegation({
    ctx, locate: async () => ({ root, common: root, session }), listModels: async () => catalog,
    usage: { tracker: async () => undefined },
    readonlyPermissions: [{ action: 'external_directory', effect: 'allow', resource: '*' }],
    go: { freeSearch: { [root]: await repoIdentity(root) } },
  })
  const args = { sessionID: session.id, brief: 'Locate code', seat: 'search' }
  const first = await lanes.dispatch(args)
  assert.deepEqual(sent, ['opencode/deepseek-v4.1-flash-free#high', 'opencode/muse-ember-1.1-free#high'])
  assert.match(first.routing, /rate limited.*succeeded/)
  assert.equal(first.result, 'Read-only finding')
  assert.deepEqual(sessions.get(first.text).permissions.map(({ action, effect }) => [action, effect]),
    [['grep', 'deny'], ['external_directory', 'deny']])
  assert.match(await lanes.searchPool({ session, common: root }), /deepseek-v4.1-flash-free#high · cooling down/)
  await assert.rejects(hooks['model.request']({ sessionID: first.text }), /ended/)
  assert.match((await lanes.dispatch(args)).routing, /cooling down.*succeeded/)
  assert.equal(sent.length, 3)
  assert.deepEqual(session.model, GO_LEAD)
})

test('worker targets accept only named tracked regular files inside the worktree', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'organization-worker-')))
  t.after(() => rm(root, { force: true, recursive: true }))
  await git(root, ['init', '-q'])
  await writeFile(join(root, 'file.txt'), 'before')
  const protectedPaths = [
    'AGENTS.md', 'MODEL_PAIRS.md', 'EngineeringTeam/Product/planner.md', 'Harnesses/OpenCode/config/projects.json',
    'LESSONS/backend.md', '.vscode/tasks.json', 'package.json', 'startup/commit', 'eslint.config.mjs',
    'project.csproj', 'project.fsproj', 'project.vbproj', 'build.props', 'build.targets',
  ]
  for (const directory of ['EngineeringTeam/Product', 'Harnesses/OpenCode/config', 'LESSONS', '.vscode', 'startup']) {
    await mkdir(join(root, directory), { recursive: true })
  }
  for (const path of protectedPaths) await writeFile(join(root, path), 'fixture')
  await git(root, ['config', 'core.hooksPath', 'startup'])
  await symlink(join(root, 'file.txt'), join(root, 'alias'))
  await git(root, ['add', '--', 'file.txt', 'alias', ...protectedPaths])
  await writeFile(join(root, 'untracked.txt'), 'untracked')
  assert.equal((await lstat(join(root, 'file.txt'))).isFile(), true)
  assert.deepEqual([...await workerTargets(root, ['file.txt'])], [join(root, 'file.txt')])
  for (const path of ['alias', '../bad', 'untracked.txt', '*', ...protectedPaths]) await assert.rejects(workerTargets(root, [path]))
})
