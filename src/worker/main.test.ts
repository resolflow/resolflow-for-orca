// SPDX-License-Identifier: Apache-2.0
// Runs activate(orca) over Orca's own mock host (`orca plugin test .`). No network: only paths
// that never reach Cloud are exercised here; Cloud paths are covered in tests/unit with a fake.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './main.ts'

const CAPS = ['storage:own', 'secrets:own']
const hasCode = (code: string) => (error: unknown) => (error as { code?: string }).code === code

test('app.status reports host capabilities with only the granted ones available', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const answer = await worker.request('app.status')
  assert.equal(answer.ok, true)
  if (!answer.ok) return
  assert.deepEqual(answer.data.connection, { state: 'disconnected' })
  assert.equal(answer.data.host.secretProtection, 'os-keyring')
  assert.equal(answer.data.host.features.secretStore, 'available')
  assert.equal(answer.data.host.features.launchAgent, 'not_granted')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('tasks are refused until a project is connected, and inputs are validated', async () => {
  const worker = await mountWorker(main, { host: mockHost({ capabilities: CAPS }) })
  assert.deepEqual(await worker.request('tasks.list', {}), { ok: false, error: { code: 'disconnected', message: 'Connect a Resolflow project first' } })
  assert.deepEqual(await worker.request('tasks.get', { id: 'abc' }), { ok: false, error: { code: 'disconnected', message: 'Connect a Resolflow project first' } })
  await assert.rejects(worker.request('tasks.list', { cursor: 'ok', extra: 1 } as never), hasCode('invalid_params'))
  await assert.rejects(worker.request('tasks.list', { cursor: 'has space' }), hasCode('invalid_params'))
  await assert.rejects(worker.request('tasks.get', { id: '../../etc/passwd' }), hasCode('invalid_params'))
  await assert.rejects(worker.request('tasks.get', {} as never), hasCode('invalid_params'))
  await worker.deactivate()
})

test('an unknown request name is refused', async () => {
  const worker = await mountWorker(main, { host: mockHost({ capabilities: CAPS }) })
  await assert.rejects(worker.request('connection.dump' as never), hasCode('unknown_method'))
  await worker.deactivate()
})

test('connect refuses a malformed token without contacting Cloud or storing anything', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const answer = await worker.request('connection.connect', { token: 'not a token', remember: true })
  assert.deepEqual(answer, { ok: false, error: { code: 'invalid_input', message: 'That does not look like a Resolflow project token' } })
  assert.deepEqual(host.data().secrets, {})
  assert.deepEqual(host.data().storage, {})
  await assert.rejects(worker.request('connection.connect', { token: 'x'.repeat(20), remember: 'yes' } as never), hasCode('invalid_params'))
  await worker.deactivate()
})

test('a session-only connection from before a restart is reported as ended and cleaned up', async () => {
  const stored = { schemaVersion: 1, project: { id: 'p1', name: 'Demo' }, credential: 'session', connectedAt: '2026-12-15T00:00:00Z' }
  const host = mockHost({ capabilities: CAPS, storage: { 'connection.v1': stored } })
  const worker = await mountWorker(main, { host })
  const answer = await worker.request('connection.status', {})
  assert.deepEqual(answer, { ok: true, data: { state: 'disconnected', reason: 'session_ended' } })
  assert.deepEqual(host.data().storage, {})
  await worker.deactivate()
})

test('disconnect removes the stored token and connection', async () => {
  const stored = { schemaVersion: 1, project: { id: 'p1', name: 'Demo' }, credential: 'keyring', connectedAt: '2026-12-15T00:00:00Z' }
  const host = mockHost({
    capabilities: CAPS,
    storage: { 'connection.v1': stored },
    secrets: { 'resolflow.projectToken.v1': 'rf_test_token_aaaaaaaaaaaaaaaa' }
  })
  const worker = await mountWorker(main, { host })
  const before = await worker.request('connection.status', {})
  assert.equal(before.ok && before.data.state, 'connected')
  assert.deepEqual(await worker.request('connection.disconnect'), { ok: true, data: { state: 'disconnected' } })
  assert.deepEqual(host.data().secrets, {})
  assert.deepEqual(host.data().storage, {})
  await worker.deactivate()
})
