import assert from 'node:assert/strict'
import test from 'node:test'
import { managedServer, worktreeLaunchArgs } from '../src/launcher.mjs'

test('the launcher accepts only local service origins without embedded credentials', () => {
  assert.equal(managedServer('http://127.0.0.1:49374\n'), 'http://127.0.0.1:49374')
  assert.equal(managedServer('http://[::1]:49374'), 'http://[::1]:49374')
  for (const invalid of [
    '', 'http://example.invalid:49374', 'http://user:secret@127.0.0.1:49374',
    'http://127.0.0.1:49374/?token=hidden', 'http://127.0.0.1:49374/other',
  ]) assert.equal(managedServer(invalid), undefined)
})

test('Worktrunk only receives the launcher path and resolves the server after running its hooks', () => {
  assert.deepEqual(worktreeLaunchArgs('codex/example', 'fixture-ref', '/path to/node', '/repo/setup.mjs'), [
    'switch', '--create', '--base', 'fixture-ref', '--execute', '/path to/node',
    'codex/example', '--', '/repo/setup.mjs', 'connect',
  ])
})
