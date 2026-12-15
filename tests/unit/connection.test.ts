// SPDX-License-Identifier: Apache-2.0
// Connection lifecycle: connect, remember, restart, revoke, switch and stale answers. FIXTURE ONLY.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CloudError, createCloudClient } from '../../src/connector/client.ts'
import { createCredentialVault, isPlausibleToken, TOKEN_SECRET_KEY } from '../../src/security/credentials.ts'
import { CONNECTION_KEY, createConnectionManager } from '../../src/worker/connection.ts'
import { fakeCloud, memorySecrets, memoryStore, project, TOKEN_A, TOKEN_B } from './helpers.ts'

type Protection = 'os-keyring' | 'unavailable' | 'unknown'

function setup(reply: Parameters<typeof fakeCloud>[0], protection: Protection = 'os-keyring') {
  const cloud = fakeCloud(reply)
  const secrets = memorySecrets()
  const storage = memoryStore()
  const make = () =>
    createConnectionManager({
      vault: createCredentialVault(secrets, async () => protection),
      storage,
      createClient: (token) => createCloudClient({ token, fetchImpl: cloud.fetchImpl }),
      now: () => new Date('2026-12-15T00:00:00Z')
    })
  return { cloud, secrets, storage, manager: make(), restart: make }
}

const byToken = (tool: string, token: string) => {
  if (token === TOKEN_A) return { result: project('proj-a', 'Project A') }
  if (token === TOKEN_B) return { result: project('proj-b', 'Project B') }
  return { error: { code: -32001, message: 'Authorization required' } }
}

test('token shape check', () => {
  assert.equal(isPlausibleToken(TOKEN_A), true)
  assert.equal(isPlausibleToken('short'), false)
  assert.equal(isPlausibleToken('has space in the middle 1234567'), false)
})

test('T03: valid token connects, project comes from Cloud, token only in the keyring', async () => {
  const { manager, secrets, storage } = setup(byToken)
  const view = await manager.connect(TOKEN_A, true)
  assert.equal(view.state, 'connected')
  assert.deepEqual(view.state === 'connected' && view.project, { id: 'proj-a', name: 'Project A' })
  assert.equal(secrets.data.get(TOKEN_SECRET_KEY), TOKEN_A)
  assert.ok(!JSON.stringify([...storage.data.values()]).includes(TOKEN_A), 'token never in plugin storage')
  assert.ok(!JSON.stringify(view).includes(TOKEN_A), 'token never returned')
})

test('T03: remembered connection survives a worker restart', async () => {
  const { manager, restart } = setup(byToken)
  await manager.connect(TOKEN_A, true)
  const after = await restart().status({ verify: true })
  assert.equal(after.state, 'connected')
  assert.equal(after.state === 'connected' && after.verified, true)
})

test('T04: invalid token is refused and nothing is stored', async () => {
  const { manager, secrets, storage } = setup(byToken)
  await assert.rejects(manager.connect('rf_wrong_token_cccccccccccc', true), (e: unknown) => e instanceof CloudError && e.code === 'unauthorized')
  assert.equal(secrets.data.size, 0)
  assert.equal(storage.data.size, 0)
  assert.deepEqual(await manager.status(), { state: 'disconnected' })
})

test('T04: a token revoked later ends the connection on the next check', async () => {
  let revoked = false
  const { manager, secrets } = setup((tool, token) => (revoked ? { error: { code: -32001, message: 'revoked' } } : byToken(tool, token)))
  await manager.connect(TOKEN_A, true)
  revoked = true
  assert.deepEqual(await manager.status({ verify: true }), { state: 'disconnected', reason: 'revoked' })
  assert.equal(secrets.data.size, 0)
})

test('T06: without an OS keyring the token is session-only, never written to disk', async () => {
  const { manager, secrets, storage, restart } = setup(byToken, 'unavailable')
  const view = await manager.connect(TOKEN_A, true)
  assert.equal(view.state === 'connected' && view.credential, 'session')
  assert.equal(secrets.data.size, 0)
  assert.ok(!JSON.stringify([...storage.data.values()]).includes(TOKEN_A))
  assert.deepEqual(await restart().status(), { state: 'disconnected', reason: 'session_ended' })
})

test('remember=false keeps the token in memory only even with a keyring', async () => {
  const { manager, secrets } = setup(byToken)
  const view = await manager.connect(TOKEN_A, false)
  assert.equal(view.state === 'connected' && view.credential, 'session')
  assert.equal(secrets.data.size, 0)
})

test('disconnect deletes the secret and the connection metadata', async () => {
  const { manager, secrets, storage } = setup(byToken)
  await manager.connect(TOKEN_A, true)
  assert.deepEqual(await manager.disconnect(), { state: 'disconnected' })
  assert.equal(secrets.data.size, 0)
  assert.equal(storage.data.has(CONNECTION_KEY), false)
})

test('switching projects replaces the credential; a failed switch keeps the old connection', async () => {
  const { manager, secrets } = setup(byToken)
  await manager.connect(TOKEN_A, true)
  await assert.rejects(manager.connect('rf_wrong_token_cccccccccccc', true))
  const still = await manager.status()
  assert.equal(still.state === 'connected' && still.project.id, 'proj-a')
  await manager.connect(TOKEN_B, true)
  const now = await manager.status()
  assert.equal(now.state === 'connected' && now.project.id, 'proj-b')
  assert.equal(secrets.data.get(TOKEN_SECRET_KEY), TOKEN_B)
})

test('T05: a token that now reports a different project is disconnected', async () => {
  let swapped = false
  const { manager } = setup((tool, token) => (swapped ? { result: project('proj-x', 'Other') } : byToken(tool, token)))
  await manager.connect(TOKEN_A, true)
  swapped = true
  assert.deepEqual(await manager.status({ verify: true }), { state: 'disconnected', reason: 'project_changed' })
})

test('T07: an answer that arrives after disconnect is dropped', async () => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  const { manager } = setup(async (tool, token) => {
    if (tool === 'list_tasks') {
      await gate
      return { result: { tasks: [{ id: 'secret-task' }] } }
    }
    return byToken(tool, token)
  })
  await manager.connect(TOKEN_A, true)
  const read = manager.withClient((client) => client.callTool('list_tasks'))
  await manager.disconnect()
  release()
  await assert.rejects(read, (e: unknown) => e instanceof CloudError && e.code === 'cancelled')
})

test('offline: a network failure keeps the connection and reports offline', async () => {
  let down = false
  const { manager } = setup((tool, token) => (down ? { throws: 'network' } : byToken(tool, token)))
  await manager.connect(TOKEN_A, true)
  down = true
  const view = await manager.status({ verify: true })
  assert.equal(view.state, 'offline')
})

test('withClient refuses to run without a connection', async () => {
  const { manager, cloud } = setup(byToken)
  await assert.rejects(manager.withClient((client) => client.callTool('list_tasks')), (e: unknown) => e instanceof CloudError && e.code === 'disconnected')
  assert.equal(cloud.calls.length, 0)
})

test('review F5: a keyring read error keeps the saved token and connection', async () => {
  const { secrets, storage, manager, restart } = setup(byToken)
  await manager.connect(TOKEN_A, true)
  const realGet = secrets.get
  secrets.get = async () => { throw new Error('keychain locked') }
  const later = restart()
  await assert.rejects(later.status(), (e: unknown) => e instanceof CloudError && e.code === 'unknown' && !String((e as Error).message).includes(TOKEN_A))
  assert.equal(secrets.data.get(TOKEN_SECRET_KEY), TOKEN_A, 'token not deleted')
  assert.ok(storage.data.get(CONNECTION_KEY), 'connection kept')
  secrets.get = realGet
  assert.equal((await later.status()).state, 'connected')
})

test('review F7: a verify started during a project switch never wipes the new token', async () => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((r) => { release = r })
  const { secrets, manager } = setup(async (tool, token) => {
    if (token === TOKEN_B) await gate
    return byToken(tool, token)
  })
  await manager.connect(TOKEN_A, true)
  const switching = manager.connect(TOKEN_B, true)
  const verifying = manager.status({ verify: true })
  release()
  const switched = await switching
  assert.equal(switched.state, 'connected')
  const checked = await verifying
  assert.equal(checked.state, 'connected')
  assert.equal(secrets.data.get(TOKEN_SECRET_KEY), TOKEN_B)
  assert.equal((await manager.status()).state, 'connected')
})
