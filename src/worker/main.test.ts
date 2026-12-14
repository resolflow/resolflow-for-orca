// SPDX-License-Identifier: Apache-2.0
// Runs activate(orca) over Orca's own mock host (`orca plugin test .`).
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './main.ts'

const hasCode = (code: string) => (error: unknown) => (error as { code?: string }).code === code

test('app.status reports host capabilities with only the granted ones available', async () => {
  const host = mockHost({
    capabilities: ['storage:own', 'secrets:own'],
    results: { 'secrets.protection': { status: 'os-keyring' } }
  })
  const worker = await mountWorker(main, { host })
  const answer = await worker.request('app.status')
  assert.equal(answer.ok, true)
  if (!answer.ok) return
  assert.equal(answer.data.connection.state, 'disconnected')
  assert.equal(answer.data.host.secretProtection, 'os-keyring')
  assert.equal(answer.data.host.features.secretStore, 'available')
  assert.equal(answer.data.host.features.launchAgent, 'not_granted')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('tasks.list returns labelled sample data and refuses unknown fields', async () => {
  const worker = await mountWorker(main, { host: mockHost({ capabilities: ['storage:own', 'secrets:own'] }) })
  const answer = await worker.request('tasks.list', {})
  assert.equal(answer.ok, true)
  if (answer.ok) {
    assert.equal(answer.data.source, 'fixture')
    assert.equal(answer.data.tasks.length, 3)
  }
  await assert.rejects(worker.request('tasks.list', { cursor: 'ok', extra: 1 } as never), hasCode('invalid_params'))
  await worker.deactivate()
})

test('an unknown request name is refused', async () => {
  const worker = await mountWorker(main, { host: mockHost({ capabilities: ['storage:own', 'secrets:own'] }) })
  await assert.rejects(worker.request('connection.dump' as never), hasCode('unknown_method'))
  await worker.deactivate()
})
