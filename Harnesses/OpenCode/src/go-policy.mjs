const COMPATIBLE = '@opencode/ai/providers/openai-compatible'
const RESPONSES = '@opencode/ai/providers/openai/responses'
const GO = 'opencode-go'
const FREE = 'opencode'
const GO_URL = 'https://opencode.ai/inference/go/openai/v1'
const FREE_URL = 'https://opencode.ai/inference/openai/v1'

const route = (providerID, id, variant, transport = COMPATIBLE) => ({
  model: { providerID, id, variant },
  endpoint: providerID === GO ? GO_URL : FREE_URL,
  transport,
  billing: providerID === GO ? 'go' : 'free',
})

const lead = route(GO, 'kimi-k3.1-pro', 'high')
const deepLead = route(GO, lead.model.id, 'max')
const reviewer = route(GO, 'minimax-m4', 'xhigh')
const standard = route(GO, 'glm-5.3', 'max')
const routine = route(GO, 'deepseek-v4.1-flash', 'high', RESPONSES)
const freeSearch = [
  route(FREE, 'deepseek-v4.1-flash-free', 'high'),
  route(FREE, 'muse-ember-1.1-free', 'high', RESPONSES),
  route(FREE, 'hy4-flash-free', 'high'),
  { ...route(FREE, 'subq-savant-1.4-free', 'high', `${COMPATIBLE}/responses`), beta: true },
]

export const WORK_SEATS = ['standard', 'routine']
export const GO_LEAD = lead.model
export const GO_PLAN = deepLead.model
export const GO_PROVIDER = GO
export const GO_BASE = GO_URL
export const ROUTE_TIMEOUT_MS = 2 * 60 * 1000
export const ROUTE_STEPS = 12
export const WORK_STEPS = 20

export function modelLabel(model) {
  return model ? `${model.providerID}/${model.id}${model.variant ? '#' + model.variant : ''}` : 'OpenCode default'
}

function sameFamily(author, candidate) {
  if (!author) return false
  const family = ({ 'kimi-k3.1-pro': 'kimi', 'minimax-m4': 'minimax', 'deepseek-v4.1-flash': 'deepseek' })[candidate.model.id]
  return author.id === candidate.model.id || Boolean(family && author.id.startsWith(family + '-'))
}

function checkedRoute(candidate, catalog) {
  const { model, endpoint, transport, billing } = candidate
  return catalog.some(entry => entry.providerID === model.providerID && entry.id === model.id &&
    entry.modelID === model.id && entry.enabled === true && (entry.status === 'active' || candidate.beta && entry.status === 'beta') &&
    entry.package === transport && entry.settings?.baseURL === endpoint &&
    [entry.body?.model, entry.settings?.body?.model].every(value => value === undefined || value === model.id) &&
    entry.capabilities?.tools === true && entry.capabilities.input?.includes('text') &&
    entry.capabilities.output?.includes('text') &&
    entry.variants?.some(({ id, settings, body }) => id === model.variant &&
      (settings?.baseURL === undefined || settings.baseURL === endpoint) &&
      [body?.model, settings?.body?.model].every(value => value === undefined || value === model.id)) &&
    entry.cost?.length > 0 && entry.cost.every(({ input, output, cache }) =>
      [input, output, cache?.read, cache?.write].every(value => Number.isFinite(value) && value >= 0) &&
      (billing === 'free' ? input === 0 && output === 0 && cache.read === 0 && cache.write === 0 : input > 0 && output > 0)))
}

export function goCandidates({ seat, author, free, catalog }) {
  let candidates
  switch (seat) {
    case 'search': candidates = [...(free ? freeSearch : []), routine]; break
    case 'review': candidates = [deepLead, reviewer].filter(model => !sameFamily(author, model)).slice(0, 1); break
    case 'routine-review': candidates = [routine, lead].filter(model => !sameFamily(author, model)).slice(0, 1); break
    case 'standard': candidates = [standard]; break
    case 'routine': candidates = [routine]; break
    default: return []
  }
  return candidates.filter(candidate => checkedRoute(candidate, catalog))
}

export function routeOrigin(candidate, url) {
  return url === candidate.endpoint
}

export function routeRequest(candidate, url) {
  return url === candidate.endpoint + (candidate.transport.endsWith('/responses') ? '/responses' : '/chat/completions')
}

export function isCapacityError(error) {
  return error?.type === 'provider.free-limit' || error?.type === 'provider.rate-limit' || error?.status === 429
}

export function cooldownDuration(error) {
  const hint = Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : 60_000
  return Math.max(5_000, Math.min(hint, 15 * 60_000))
}
