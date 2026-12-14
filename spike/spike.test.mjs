// SPIKE (ORCA-001) — FIXTURE ONLY. Fake Orca host + fake Cloud. Not a real host or Cloud test.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import activate from './worker.mjs'

function fakeOrca({ minor = 10, protection = 'os-keyring', methods = ['secrets.protection', 'workspace.create', 'agent.resume'] } = {}) {
  const handlers = new Map()
  const secrets = new Map()
  const storage = new Map()
  return {
    api: { major: 1, minor },
    host: {
      has: (m) => methods.includes(m),
      call: async (m) => {
        if (m === 'secrets.protection') return { status: protection }
        throw Object.assign(new Error('unknown'), { code: 'unknown_method' })
      }
    },
    panels: { handle: (name, fn) => handlers.set(name, fn), post() {} },
    secrets: { get: async (k) => secrets.get(k) ?? null, set: async (k, v) => secrets.set(k, v), delete: async (k) => secrets.delete(k) },
    storage: { get: async (k) => storage.get(k) ?? null, set: async (k, v) => storage.set(k, v) },
    request: (name, input) => handlers.get(name)(input, { panel: { id: 'p1' }, signal: new AbortController().signal }),
    _secrets: secrets,
    _storage: storage
  }
}

const FIXTURE_TOKEN = 'rf_fixture_token_000000'
function fakeCloud(byTool) {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, headers: init.headers, redirect: init.redirect, body: JSON.parse(init.body) })
    const { name } = JSON.parse(init.body).params
    const reply = byTool[name]
    const payload = reply.error ? { jsonrpc: '2.0', id: 1, error: reply.error } : { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(reply) }] } }
    return { status: 201, json: async () => payload }
  }
  return { fetchImpl, seen }
}

test('capability detection reports host API and secret protection', async () => {
  const orca = fakeOrca({ minor: 8, protection: 'unavailable', methods: ['secrets.protection'] })
  await activate(orca)
  const caps = await orca.request('host.capabilities')
  assert.deepEqual(caps, { api: { major: 1, minor: 8 }, workspaceCreate: false, agentResume: false, agentsListByWorkspace: false, secretProtection: 'unavailable' })
})

test('valid token: project identity returned, token stored only in secrets, never in storage', async () => {
  const orca = fakeOrca()
  const cloud = fakeCloud({ get_project_context: { success: true, project: { id: 'proj-1', name: 'Fixture' } } })
  await activate(orca, { fetchImpl: cloud.fetchImpl })
  const res = await orca.request('connection.validate', { token: FIXTURE_TOKEN, persist: true })
  assert.deepEqual(res, { ok: true, project: { id: 'proj-1', name: 'Fixture' }, stored: true })
  assert.equal(orca._secrets.get('resolflow.token'), FIXTURE_TOKEN)
  assert.ok(!JSON.stringify([...orca._storage.values()]).includes(FIXTURE_TOKEN))
  assert.equal(cloud.seen[0].redirect, 'error')
  assert.equal(cloud.seen[0].headers.Authorization, `Bearer ${FIXTURE_TOKEN}`)
})

test('keyring unavailable: no plaintext fallback, session-only token', async () => {
  const orca = fakeOrca({ protection: 'unavailable' })
  const cloud = fakeCloud({ get_project_context: { project: { id: 'p', name: 'n' } }, list_tasks: { tasks: [], next_cursor: null } })
  await activate(orca, { fetchImpl: cloud.fetchImpl })
  const res = await orca.request('connection.validate', { token: FIXTURE_TOKEN, persist: true })
  assert.equal(res.stored, false)
  assert.equal(orca._secrets.size, 0)
  assert.deepEqual(await orca.request('tasks.list', {}), { ok: true, tasks: [], nextCursor: null })
})

test('unauthorized JSON-RPC error (HTTP 201) maps to typed error, nothing stored', async () => {
  const orca = fakeOrca()
  const cloud = fakeCloud({ get_project_context: { error: { code: -32001, message: 'Authorization required' } } })
  await activate(orca, { fetchImpl: cloud.fetchImpl })
  assert.deepEqual(await orca.request('connection.validate', { token: FIXTURE_TOKEN, persist: true }), { ok: false, error: 'unauthorized' })
  assert.equal(orca._secrets.size, 0)
})

test('tasks.list while disconnected never calls Cloud', async () => {
  const orca = fakeOrca()
  const cloud = fakeCloud({})
  await activate(orca, { fetchImpl: cloud.fetchImpl })
  assert.deepEqual(await orca.request('tasks.list', {}), { ok: false, error: 'disconnected' })
  assert.equal(cloud.seen.length, 0)
})

test('task text is passed as plain data, bounded fields only', async () => {
  const orca = fakeOrca()
  const evil = '<img src=x onerror=alert(1)> $(rm -rf ~)'
  const cloud = fakeCloud({ get_project_context: { project: { id: 'p', name: 'n' } }, list_tasks: { tasks: [{ id: 't1', title: evil, status: 'open', priority: 'high', description: 'secret body' }], next_cursor: 'c2' } })
  await activate(orca, { fetchImpl: cloud.fetchImpl })
  await orca.request('connection.validate', { token: FIXTURE_TOKEN, persist: true })
  const res = await orca.request('tasks.list', {})
  assert.deepEqual(res.tasks[0], { id: 't1', title: evil, status: 'open', priority: 'high' })
  assert.equal(res.nextCursor, 'c2')
})
