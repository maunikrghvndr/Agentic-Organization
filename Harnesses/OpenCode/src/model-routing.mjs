import { readFile } from 'node:fs/promises'

const MODEL_REFERENCE = /^([a-z0-9][a-z0-9_.-]*)\/([a-z0-9][a-z0-9_.:-]*)(?:#([a-z0-9][a-z0-9_.-]*))?$/i
const GO_ENDPOINTS = new Set([
  'https://opencode.ai/inference/go/anthropic/v1',
  'https://opencode.ai/inference/go/google/v1beta',
  'https://opencode.ai/inference/go/openai/v1',
])

function references(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].flatMap(([, value]) => {
    const match = MODEL_REFERENCE.exec(value)
    if (!match) return []
    const [, providerID, id, variant] = match
    return [{ providerID, id, ...(variant ? { variant } : {}) }]
  })
}

export function parseModelPairs(document, month) {
  return document.split(/\r?\n/).flatMap(line => {
    const cells = line.trim().split('|').slice(1, -1).map(cell => cell.trim())
    if (cells.length !== 7 || !cells[0].startsWith('OpenCode, ') || cells[1] !== month) return []
    const lead = references(cells[2])
    if (!lead.length) return []
    return [{ lead, worker: references(cells[3]), search: references(cells[5]) }]
  })
}

function bedrockModel(id) {
  const match = /^(?:(global|us-gov|us|eu|apac|au|ca|in|jp)\.)?([a-z0-9-]+)\.(.+)$/i.exec(id)
  if (!match) return undefined
  const [, region, publisher, model] = match
  return { region, publisher, model }
}

function onParentProvider(ref, parent) {
  if (parent.providerID === 'amazon-bedrock') {
    const active = bedrockModel(parent.id)
    if (!active) return undefined
    const target = ref.providerID === 'amazon-bedrock' ? bedrockModel(ref.id) : undefined
    if (target) {
      return target.region === active.region ? ref : undefined
    }
    if (ref.providerID !== active.publisher) return undefined
    return { ...ref, providerID: parent.providerID, id: [active.region, active.publisher, ref.id].filter(Boolean).join('.') }
  }
  return ref.providerID === parent.providerID ? ref : undefined
}

function sameGateway(parent, child) {
  const parentURL = parent.settings?.baseURL
  const childURL = child.settings?.baseURL
  // Go serves different model protocols at separate paths under the same subscription.
  if (parent.providerID === 'opencode-go' && GO_ENDPOINTS.has(parentURL) && GO_ENDPOINTS.has(childURL)) return true
  return child.package === parent.package && childURL === parentURL
}

function sameModel(left, right) {
  return left?.id === right?.id && left?.providerID === right?.providerID
}

export function selectChildModel({ document, month, parent, seat, available }) {
  const fallback = reason => ({ model: parent, reason })
  if (!parent) return fallback('OpenCode default inherited')
  const matches = parseModelPairs(document, month).filter(row =>
    [...row.lead, ...row.worker, ...row.search].some(ref => sameModel(onParentProvider(ref, parent), parent)))
  if (matches.length !== 1) return fallback('No unique current OpenCode model pair')

  const refs = seat === 'review' ? matches[0].lead.slice(0, 1) : matches[0].search
  const active = available.find(candidate => sameModel(candidate, parent))
  if (!active) return fallback('Session model is absent from the current catalog')
  for (const ref of refs) {
    const model = onParentProvider(ref, parent)
    if (!model) continue
    const entry = available.find(candidate => sameModel(candidate, model) && candidate.enabled && candidate.status !== 'deprecated')
    if (!entry || (model.variant && !entry.variants?.some(variant => variant.id === model.variant))) continue
    if (!sameGateway(active, entry)) continue
    return { model: sameModel(model, parent) && !model.variant ? parent : model, reason: `MODEL_PAIRS.md ${seat}` }
  }
  return fallback(`Recorded ${seat} model unavailable on the current provider route`)
}

export async function routeChildModel({ filename, parent, seat, listModels, date = new Date() }) {
  if (!filename || !parent) return { model: parent, reason: 'Session model inherited' }
  try {
    const document = await readFile(filename, 'utf8')
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    return selectChildModel({ document, month, parent, seat, available: await listModels() })
  } catch {
    return { model: parent, reason: 'Model pair or catalog could not be read' }
  }
}
