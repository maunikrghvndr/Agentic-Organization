import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseModelPairs, routeChildModel, selectChildModel } from '../src/model-routing.mjs'

const month = '2026-12'
const record = [
  '| Host, lead provider | Month | Lead | Worker | Worker on another provider | Search | How it was checked |',
  '| OpenCode, Anthropic | 2026-12 | `anthropic/claude-fable-5-2` or `anthropic/claude-opus-5-5` | `anthropic/claude-sonnet-5-5` | none | `anthropic/claude-haiku-5-5` | fixture |',
  '| OpenCode, OpenAI | 2026-12 | `openai/gpt-6.3-astra` | `openai/gpt-6.2-sol` | none | `openai/gpt-6-luna` | fixture |',
].join('\n')
const model = (providerID, id, extra) => ({ providerID, id, ...extra })
const enabled = (...refs) => refs.map(ref => ({ ...ref, enabled: true, status: 'active' }))
const route = (parent, seat, available, document = record, when = month) =>
  selectChildModel({ document, month: when, parent, seat, available })
const pair = (lead, worker, search, otherWorker = 'none') => [
  '| Host, lead provider | Month | Lead | Worker | Worker on another provider | Search | How it was checked |',
  `| OpenCode, fixture | ${month} | ${lead} | ${worker} | ${otherWorker} | ${search} | fixture |`,
].join('\n')

test('the recorded weaker session model stays fixed while search and review pick distinct seats', () => {
  const parent = model('anthropic', 'claude-opus-5-5', { variant: 'default' })
  const before = { ...parent }
  const search = model('anthropic', 'claude-haiku-5-5')
  const strong = model('anthropic', 'claude-fable-5-2')
  const catalog = enabled(parent, search, strong)
  assert.deepEqual(route(parent, 'search', catalog).model, search)
  assert.deepEqual(route(parent, 'review', catalog).model, strong)
  assert.deepEqual(parent, before)
})

test('Bedrock keeps the region and accepts an explicit model from a different publisher', () => {
  const parent = model('amazon-bedrock', 'us.anthropic.claude-opus-5-5')
  const search = model('amazon-bedrock', 'us.anthropic.claude-haiku-5-5')
  const otherRegion = model('amazon-bedrock', 'global.anthropic.claude-haiku-5-5')
  const direct = model('anthropic', 'claude-haiku-5-5')
  assert.deepEqual(route(parent, 'search', enabled(parent, search, otherRegion, direct)).model, search)
  assert.deepEqual(route(parent, 'search', enabled(parent, otherRegion, direct)).model, parent)

  const openai = model('amazon-bedrock', 'openai.gpt-6.2-sol')
  const lead = model('amazon-bedrock', 'openai.gpt-6.3-astra')
  assert.deepEqual(route(openai, 'review', enabled(openai, lead)).model, lead)

  const otherPublisher = model('amazon-bedrock', 'us.openai.gpt-6.3-astra')
  const mixed = pair('`amazon-bedrock/us.openai.gpt-6.3-astra` or `anthropic/claude-opus-5-5`', 'none', 'none')
  assert.deepEqual(route(parent, 'review', enabled(parent, otherPublisher), mixed).model, otherPublisher)
})

test('Go routes search and review across families and native Go endpoints', () => {
  const parent = model('opencode-go', 'glm-5.4', { variant: 'high' })
  const search = model('opencode-go', 'claude-haiku-5-5')
  const reviewer = model('opencode-go', 'kimi-k3.1-pro')
  const pairs = pair('`opencode-go/kimi-k3.1-pro` or `opencode-go/glm-5.4`', 'none', '`opencode-go/claude-haiku-5-5`')
  const openAI = { package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: 'https://opencode.ai/inference/go/openai/v1' } }
  const anthropic = { package: '@opencode/ai/providers/anthropic', settings: { baseURL: 'https://opencode.ai/inference/go/anthropic/v1' } }
  const catalog = enabled({ ...parent, ...openAI }, { ...search, ...anthropic }, { ...reviewer, ...openAI })
  assert.deepEqual(route(parent, 'search', catalog, pairs).model, search)
  assert.deepEqual(route(parent, 'review', catalog, pairs).model, reviewer)
  assert.equal(parent.variant, 'high')
})

test('a row cannot route through another provider or an unrelated endpoint', () => {
  const parent = model('opencode-go', 'glm-5.4')
  const otherProvider = model('opencode', 'glm-5.3-flash')
  const search = model('opencode-go', 'glm-5.3-flash')
  const pairs = pair('`opencode-go/glm-5.4`', 'none',
    '`opencode/glm-5.3-flash` or `opencode-go/glm-5.3-flash`')
  const trustedParent = { ...parent, settings: { baseURL: 'http://127.0.0.1:18000' } }
  const otherEndpoint = { ...search, settings: { baseURL: 'http://127.0.0.1:18001' } }
  assert.deepEqual(route(parent, 'search', enabled(trustedParent, otherProvider, otherEndpoint), pairs).model, parent)
  const sameEndpoint = { ...search, settings: trustedParent.settings }
  assert.deepEqual(route(parent, 'search', enabled(trustedParent, sameEndpoint), pairs).model, search)

  const goParent = { ...parent, settings: { baseURL: 'https://opencode.ai/inference/go/openai/v1' } }
  const outsideGo = { ...search, settings: { baseURL: 'https://opencode.ai/inference/anthropic/v1' } }
  const outsideOrigin = { ...search, settings: { baseURL: 'https://opencode.ai.example.com/inference/go/anthropic/v1' } }
  for (const unsafe of [outsideGo, outsideOrigin]) {
    assert.deepEqual(route(parent, 'search', enabled(goParent, unsafe), pairs).model, parent)
  }
})

test('missing, stale, and ambiguous rows keep the parent model', () => {
  const parent = model('anthropic', 'claude-opus-5-5')
  const strong = model('anthropic', 'claude-fable-5-2')
  const catalog = enabled(parent, strong)
  assert.deepEqual(route(parent, 'review', catalog, record, '2000-01').model, parent)
  assert.deepEqual(route(parent, 'review', catalog, '').model, parent)
  assert.deepEqual(route(parent, 'review', catalog, record + '\n' + record).model, parent)
  assert.equal(parseModelPairs(record, '2000-01').length, 0)
})

test('review never silently drops to a weaker lead when the strong one is unavailable', () => {
  const parent = model('anthropic', 'claude-sonnet-5-5')
  const cheaperLead = model('anthropic', 'claude-opus-5-5')
  const result = route(parent, 'review', enabled(parent, cheaperLead))
  assert.deepEqual(result.model, parent)
  assert.match(result.reason, /unavailable/)
})

test('only an offered variant can override the parent setting', () => {
  const parent = model('local-mlx', 'qwen36', { variant: 'medium' })
  const search = model('local-mlx', 'qwen36', { variant: 'low' })
  const pairs = pair('`local-mlx/qwen36`', 'none', '`local-mlx/qwen36#low`')
  assert.deepEqual(route(parent, 'search', enabled(parent), pairs).model, parent)
  assert.deepEqual(route(parent, 'search', enabled({ ...parent, variants: [{ id: 'low' }] }), pairs).model, search)
})

test('the trusted model-pairs file is read at dispatch and catalog failure has a visible fallback', async t => {
  const parent = model('anthropic', 'claude-opus-5-5')
  const strong = model('anthropic', 'claude-fable-5-2')
  const date = new Date(month + '-15T12:00:00')
  const directory = await mkdtemp(join(tmpdir(), 'model-pairs-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filename = join(directory, 'MODEL_PAIRS.md')
  const choose = async listModels => routeChildModel({ filename, parent, seat: 'review', listModels, date })
  await writeFile(filename, record)
  assert.deepEqual((await choose(async () => enabled(parent, strong))).model, strong)
  const failed = await choose(async () => { throw new Error('offline') })
  assert.deepEqual(failed.model, parent)
  assert.match(failed.reason, /could not be read/)
  await writeFile(filename, record.replaceAll(month, '2000-01'))
  assert.deepEqual((await choose(async () => enabled(parent, strong))).model, parent)
})
