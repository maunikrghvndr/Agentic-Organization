import assert from 'node:assert/strict'
import test from 'node:test'
import { GO_LEAD } from '../src/go-policy.mjs'
import { observeGoUsage, summarizeTask, taskUsage } from '../src/task-usage.mjs'

test('provider allowance is recorded even when the stream consumer cancels before EOF', async () => {
  const encoder = new TextEncoder()
  const recorded = []
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data:{"response":{"usage":{"cost":0,"opencode":{"billing_source":"go-plus",'))
      controller.enqueue(encoder.encode('"allowance":0.0123}}}}\n\ndata: [DONE]\n\n'))
      // The API consumer can stop at [DONE] while the underlying connection remains open.
    },
  })
  const response = observeGoUsage(new Response(source, { headers: { 'content-type': 'text/event-stream' } }),
    async usage => recorded.push(usage))
  const reader = response.body.getReader()
  await reader.read()
  await reader.read()
  await reader.cancel()
  assert.deepEqual(recorded, [{ allowance: 0.0123, cash: 0 }])
})

test('receipt keeps reported allowance, free, charged and incomplete usage distinct', () => {
  const go = { id: 'lead', model: GO_LEAD, cost: 0.025, tokens: { input: 50, output: 14, reasoning: 8 }, outcome: 'succeeded' }
  const free = { id: 'child', model: { providerID: 'opencode', id: 'free' }, cost: 0, tokens: { input: 20 }, outcome: 'failed' }
  const missing = { id: 'missing', model: { providerID: 'somewhere', id: 'unknown' }, tokens: { input: 10 }, outcome: 'succeeded' }
  const usage = summarizeTask({
    sessions: [go, free, missing], baselines: { lead: { cost: 0, model: null, tokens: { input: 20 } } }, catalog: [],
    tracked: { lead: { cash: 0.025, cashReports: 1, allowance: 0.023, allowanceReports: 1, goRequests: 1 },
      child: { billing: 'free', retries: [{}] } },
    startedAt: 0,
  })
  assert.equal(usage.records[0].usage.input, 30)
  assert.equal(usage.cash, 0.025)
  assert.equal(usage.allowance, 0.023)
  assert.equal(usage.unknownCash, 2)
  assert.equal(usage.unknownAllowance, 0)
  assert.equal(usage.failures, 1)
  assert.equal(usage.retries, 1)
})

test('a model selection made during a task leaves billed usage visibly incomplete', () => {
  const usage = summarizeTask({
    sessions: [{ id: 'lead', model: { providerID: 'elsewhere', id: 'changed' }, cost: 7, tokens: { input: 5 } }],
    baselines: {}, catalog: [], startedAt: 0,
    tracked: { lead: { model: GO_LEAD, allowance: 0.023, allowanceReports: 1, goRequests: 1 } },
  })
  assert.equal(usage.records[0].billing, 'unknown')
  assert.equal(usage.unknownCash, 1)
  assert.equal(usage.unknownAllowance, 1)
  assert.equal(usage.cash, 0)

  const lostReport = summarizeTask({
    sessions: [{ id: 'lead', model: { providerID: 'elsewhere', id: 'changed' }, cost: 7, tokens: { input: 5 } }],
    baselines: {}, catalog: [], startedAt: 0,
    tracked: { lead: { model: GO_LEAD, goRequests: 1 } },
  })
  assert.equal(lostReport.unknownAllowance, 1)
})

test('completion requires fresh proof and settled children and is idempotent thereafter', async () => {
  const values = new Map()
  const now = Date.now()
  const parent = { id: 'root', agent: 'build', model: GO_LEAD, cost: 0, time: { busy: now - 1000, idle: now - 500 } }
  const child = { id: 'child', agent: 'org-readonly', parentID: 'root', model: GO_LEAD, cost: 0 }
  let proof = { status: 'verified', revision: 'old', recordedAt: now - 500 }
  let childPresent = false
  const ctx = {
    storage: { get: async key => values.get(key), set: async (key, value) => values.set(key, value) },
    session: {
      get: async () => parent,
      list: async ({ parentID, cursor }) => ({
        data: childPresent && parentID === 'root' && !cursor ? [child] : [],
        cursor: { next: childPresent && parentID === 'root' && !cursor ? 'after' : undefined },
      }),
    },
  }
  const usage = taskUsage({
    ctx, locate: async () => ({ root: '/scratch', session: parent }), freshProof: async () => proof,
    listModels: async () => [], executing: () => false,
  })
  const sessionID = 'root'
  await usage.start({ sessionID, label: 'Implement a change' })
  await assert.rejects(usage.complete({ sessionID }), /Run \/verify/)
  const startedAt = values.get('task/root').active.startedAt
  childPresent = true
  child.time = { busy: startedAt + 1 }
  proof = { status: 'verified', revision: 'new', recordedAt: startedAt + 5 }
  await assert.rejects(usage.complete({ sessionID }), /Wait for/)
  child.time.idle = startedAt + 7
  child.outcome = 'failed'
  const receipt = await usage.complete({ sessionID })
  assert.match(receipt.text, /1 sessions, 1 failed/)
  assert.deepEqual(await usage.complete({ sessionID }), receipt)
  assert.equal([...values.keys()].filter(key => key.startsWith('task-receipt/')).length, 1)
})
