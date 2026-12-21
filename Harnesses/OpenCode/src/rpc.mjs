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
  properties: { text, status: text },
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
    delegate: { input: input({ brief: { type: 'string', maxLength: 70000 } }), output },
    review: { input: input({
      scope: { type: 'string', enum: ['worktree', 'range', 'pr'] },
      ref: { type: 'string', maxLength: 500 },
    }), output },
    parent: { input: input(), output },
  },
})
