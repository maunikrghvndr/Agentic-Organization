import { Rpc } from '@opencode/plugin/rpc'

const text = { type: 'string' }
const sessionID = { type: 'string', maxLength: 128 }
const input = (properties = {}) => ({
  type: 'object',
  properties: { sessionID, ...properties },
  required: ['sessionID', ...Object.keys(properties)],
  additionalProperties: false,
})
const output = {
  type: 'object',
  properties: { text, status: text, model: text, routing: text, result: text },
  required: ['text'],
  additionalProperties: false,
}

export const Harness = Rpc.define({
  id: 'agentic-organization',
  events: {},
  methods: {
    status: { input: input(), output },
    verify: { input: input(), output },
    autoVerify: { input: input({ enabled: { type: 'boolean' } }), output },
    files: { input: input(), output },
    diff: { input: input(), output },
    github: { input: input(), output },
    delegate: {
      input: {
        ...input({
          brief: { type: 'string', maxLength: 70000 },
          seat: { type: 'string', enum: ['search', 'review', 'routine-review', 'standard', 'routine'] },
          files: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 500 } },
        }),
        required: ['sessionID', 'brief'],
      },
      output,
    },
    taskStart: { input: input({ label: { type: 'string', maxLength: 160 } }), output },
    taskComplete: { input: input(), output },
    review: { input: input({
      scope: { type: 'string', enum: ['worktree', 'range', 'pr'] },
      ref: { type: 'string', maxLength: 500 },
    }), output },
    parent: { input: input(), output },
  },
})
