import { randomUUID } from 'node:crypto'
import { GO_PROVIDER, modelLabel } from './go-policy.mjs'
import { HarnessProblem } from './problem.mjs'

const tokens = value => ({
  input: value?.input ?? 0,
  output: value?.output ?? 0,
  reasoning: value?.reasoning ?? 0,
  cacheRead: value?.cache?.read ?? 0,
  cacheWrite: value?.cache?.write ?? 0,
})

function difference(current, previous) {
  return Object.fromEntries(Object.entries(current).map(([name, amount]) =>
    [name, Math.max(0, amount - (previous?.[name] ?? 0))]))
}

const USAGE_LINE_LIMIT = 262_144

export function providerBilling(event) {
  const usage = event?.usage ?? event?.response?.usage
  const billing = usage?.opencode
  if (typeof billing?.billing_source !== 'string') return undefined
  const allowance = Number.isFinite(billing.allowance) && billing.allowance >= 0
  const cash = Number.isFinite(usage.cost) && usage.cost >= 0
  if (!allowance && !cash) return undefined
  return { ...(allowance ? { allowance: billing.allowance } : {}), ...(cash ? { cash: usage.cost } : {}) }
}

export function observeGoUsage(response, record) {
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return response
  const decoder = new TextDecoder()
  let buffer = ''
  let report
  let recorded = false
  let overflow = false
  function line(value) {
    if (!value.startsWith('data:')) return
    try {
      report = providerBilling(JSON.parse(value.slice(5).trimStart())) ?? report
    } catch {
      // Stream markers such as [DONE] carry no usage.
    }
  }
  async function recordOnce() {
    if (report && !recorded) {
      recorded = true
      await record(report).catch(() => {})
    }
  }
  const body = response.body.pipeThrough(new TransformStream({
    async transform(chunk, controller) {
      const parts = (buffer + decoder.decode(chunk, { stream: true })).split('\n')
      buffer = parts.pop()
      for (const part of parts) {
        if (!overflow && part.length <= USAGE_LINE_LIMIT) line(part)
        overflow = false
      }
      if (buffer.length > USAGE_LINE_LIMIT) {
        overflow = true
        buffer = ''
      }
      await recordOnce()
      controller.enqueue(chunk)
    },
    async flush() {
      if (!overflow) line(buffer + decoder.decode())
      await recordOnce()
    },
  }))
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
}

export function estimateUsage(usage, pricing) {
  const input = usage.input + usage.cacheRead + usage.cacheWrite
  const price = pricing?.filter(row => !row.tier || row.tier.type === 'context' && input > row.tier.size)
    .toSorted((a, b) => (b.tier?.size ?? -1) - (a.tier?.size ?? -1))[0]
  if (!price) return undefined
  const million = 1_000_000
  return (usage.input * price.input + (usage.output + usage.reasoning) * price.output +
    usage.cacheRead * price.cache.read + usage.cacheWrite * price.cache.write) / million
}

const after = (time, afterTime) => Number(new Date(time ?? 0)) > afterTime
const busy = session => after(session.time?.busy, Number(new Date(session.time?.idle ?? 0)))

export function summarizeTask({ sessions, baselines, tracked, catalog, startedAt }) {
  const records = []
  for (const session of sessions) {
    const prior = baselines[session.id]
    const stamp = tracked[session.id] ?? {}
    const usage = difference(tokens(session.tokens), prior?.tokens)
    const cost = Number.isFinite(session.cost) && session.cost >= (prior?.cost ?? 0)
      ? session.cost - (prior?.cost ?? 0) : undefined
    const executed = after(session.time?.idle, startedAt) || Object.values(usage).some(Boolean) || cost > 0
    if (!executed && !stamp.retries?.length) continue
    const model = stamp.model ?? session.model
    const price = catalog.find(entry => entry.providerID === model?.providerID && entry.id === model?.id)?.cost
    const estimate = estimateUsage(usage, price)
    const changedModel = stamp.mixed || prior?.model && prior.model !== modelLabel(model) ||
      stamp.model && session.model && modelLabel(stamp.model) !== modelLabel(session.model)
    const billing = changedModel ? 'unknown' : stamp.billing ?? (model?.providerID === GO_PROVIDER ? 'go' : 'other')
    const record = {
      session: session.id, model: modelLabel(model), usage, billing,
      retries: stamp.retries?.length ?? 0, outcome: session.outcome ?? 'unknown',
    }
    if (stamp.cashReports) record.cash = stamp.cash
    if (billing === 'free' && cost === 0) record.cash = 0
    if (stamp.allowanceReports) record.allowance = stamp.allowance
    record.goRequests = stamp.goRequests ?? 0
    record.cashIncomplete = Boolean(changedModel) || (stamp.goRequests ?? 0) !== (stamp.cashReports ?? 0)
    record.allowanceIncomplete = Boolean(changedModel) || (stamp.goRequests ?? 0) !== (stamp.allowanceReports ?? 0)
    if (billing === 'go' && !stamp.allowanceReports && estimate !== undefined) record.allowanceEstimate = estimate
    if (billing === 'other' && estimate !== undefined) record.listEstimate = estimate
    records.push(record)
  }
  const total = field => records.reduce((sum, row) => sum + (row[field] ?? 0), 0)
  return {
    records, cash: total('cash'), allowance: total('allowance'),
    allowanceEstimate: total('allowanceEstimate'), listEstimate: total('listEstimate'),
    unknownCash: records.filter(row => row.cash === undefined || row.cashIncomplete || row.retries || row.outcome !== 'succeeded').length,
    unknownAllowance: records.filter(row => (row.billing === 'go' || row.goRequests || row.allowance !== undefined) &&
      (row.allowance === undefined || row.allowanceIncomplete || row.retries ||
      row.outcome !== 'succeeded')).length,
    failures: records.filter(row => row.outcome !== 'succeeded').length,
    retries: total('retries'),
  }
}

const dollars = value => `$${value.toFixed(6)}`

export function receiptText(receipt) {
  const { label, usage } = receipt
  const covered = field => usage.records.some(row => row[field] !== undefined)
  return [
    `Completed task: ${label}`,
    `Cash charged (reported): ${covered('cash') ? dollars(usage.cash) : 'unavailable'}`,
    `Go allowance (reported): ${covered('allowance') ? dollars(usage.allowance) : 'unavailable'}`,
    `Go requests without allowance data (list-price estimate): ${covered('allowanceEstimate') ? dollars(usage.allowanceEstimate) : 'unavailable'}`,
    `Other models (list-price estimate): ${covered('listEstimate') ? dollars(usage.listEstimate) : 'unavailable'}`,
    `${usage.records.length} sessions, ${usage.failures} failed/interrupted, ${usage.retries} retry decisions`,
    `Incomplete cost: ${usage.unknownCash} cash / ${usage.unknownAllowance} Go allowance session records`,
    ...usage.records.map(row => `${row.model} · ${row.billing} · ${row.outcome} · ${Object.values(row.usage)
      .reduce((sum, value) => sum + value, 0)} tokens`),
  ].join('\n')
}

export function taskUsage({ ctx, locate, freshProof, listModels, executing }) {
  const edits = new Set()
  const pending = new Map()
  const key = sessionID => `task/${sessionID}`

  async function primary(sessionID) {
    const location = await locate(sessionID)
    if (location.session.parentID || location.session.fork || !['build', undefined].includes(location.session.agent)) {
      throw new HarnessProblem('Track a task from its primary Build session.')
    }
    return location
  }

  async function descendants(session) {
    const sessions = [session]
    for (const { id } of sessions) {
      let cursor
      do {
        const page = await ctx.session.list({ parentID: id, limit: 100, ...(cursor ? { cursor } : {}) })
        sessions.push(...page.data)
        cursor = page.data.length ? page.cursor?.next : undefined
      } while (cursor)
    }
    return sessions
  }

  async function update(sessionID, action) {
    if (edits.has(sessionID)) throw new HarnessProblem('A task transition is already running.')
    edits.add(sessionID)
    try {
      return await action(await ctx.storage.get(key(sessionID)) ?? {})
    } finally {
      edits.delete(sessionID)
    }
  }

  return {
    async start({ sessionID, label }) {
      return update(sessionID, async state => {
        if (!label.trim()) throw new HarnessProblem('Enter a short task label.')
        if (state.active) throw new HarnessProblem('This session already has an open task.')
        const { session } = await primary(sessionID)
        const sessions = await descendants(session)
        if (executing(sessionID) || sessions.some(busy)) throw new HarnessProblem('Wait for the session and its children to finish.')
        const startedAt = Date.now()
        const active = {
          id: randomUUID(), label: label.trim(), startedAt,
          baselines: Object.fromEntries(sessions.map(item => [item.id, {
            tokens: tokens(item.tokens), cost: item.cost ?? 0, model: item.model ? modelLabel(item.model) : null,
          }])),
        }
        await ctx.storage.set(key(sessionID), { ...state, active })
        return { text: `Started task: ${active.label}` }
      })
    },
    async complete({ sessionID }) {
      return update(sessionID, async state => {
        const { session, root } = await primary(sessionID)
        if (!state.active) {
          if (state.last) return { text: receiptText(state.last) }
          throw new HarnessProblem('Start a task before marking it complete.')
        }
        const { id, label, baselines, startedAt } = state.active
        const sessions = await descendants(session)
        if (executing(sessionID) || sessions.some(busy)) throw new HarnessProblem('Wait for the session and its children to finish.')
        const proof = await freshProof(sessionID, root)
        if (proof?.status !== 'verified' || !after(proof.recordedAt, startedAt)) {
          throw new HarnessProblem('Run /verify for this task on the current patch before completing it.')
        }
        const catalog = await listModels(session).catch(() => [])
        const tracked = Object.fromEntries(await Promise.all(sessions.map(async item =>
          [item.id, await ctx.storage.get(`usage/${id}/${item.id}`) ?? {}])))
        const usage = summarizeTask({ sessions, baselines, tracked, catalog, startedAt })
        if (!usage.records.length) throw new HarnessProblem('No completed session activity was recorded for this task.')
        const current = await freshProof(sessionID, root)
        const parent = await ctx.session.get({ sessionID })
        if (current?.status !== 'verified' || current.revision !== proof.revision || current.recordedAt !== proof.recordedAt ||
          parent.time?.busy !== session.time?.busy || busy(parent) || executing(sessionID)) {
          throw new HarnessProblem('The patch or session changed. Re-verify before completing the task.')
        }
        const receipt = { id, label, usage, finishedAt: Date.now(), revision: proof.revision }
        await ctx.storage.set(`task-receipt/${id}`, receipt)
        await ctx.storage.set(key(sessionID), { last: receipt })
        return { text: receiptText(receipt) }
      })
    },
    async status(sessionID) {
      const state = await ctx.storage.get(key(sessionID))
      return [state?.active && `Open task: ${state.active.label}`, state?.last && receiptText(state.last)]
        .filter(Boolean).join('\n')
    },
    async tracker(session) {
      let parent = session
      while (parent.parentID) parent = await ctx.session.get({ sessionID: parent.parentID })
      const state = await ctx.storage.get(key(parent.id))
      if (!state?.active) return
      const stamp = `usage/${state.active.id}/${session.id}`
      return async update => {
        const previous = pending.get(stamp) ?? Promise.resolve()
        const operation = previous.catch(() => {}).then(async () => {
          const prior = await ctx.storage.get(stamp) ?? {}
          await ctx.storage.set(stamp, update(prior))
        })
        pending.set(stamp, operation)
        try {
          await operation
        } finally {
          if (pending.get(stamp) === operation) pending.delete(stamp)
        }
      }
    },
  }
}
