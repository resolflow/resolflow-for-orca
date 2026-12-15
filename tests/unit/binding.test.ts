// SPDX-License-Identifier: Apache-2.0
// ORCA-005: task ↔ workspace binding, worktree creation, receipts and reconciliation (T10–T15).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindingErrorCode, createBindingService, matchesCreated, type BindingDeps } from '../../src/binding/service.ts'
import { BINDINGS_KEY, createBindingStore, readStoreData, StoreVersionError } from '../../src/binding/store.ts'
import { createAgentHost, taskPrompt } from '../../src/host/agents.ts'
import { createWorkspaceHost, isLocalRow, workspaceKey as K, type HostCall } from '../../src/host/workspaces.ts'
import { defaultWorktreeName, isSafeWorktreeName } from '../../src/security/names.ts'
import { memoryStore } from './helpers.ts'

const PROJECT = 'a2b3ab62-ff4f-46eb-8568-e51b45f42b55'
const TASK = '3aceebe2-73e5-4831-b832-e9aca4e7aa99'
const TASK2 = 'd1c96b85-8b6a-4850-aea4-bcb4961f1514'

type Row = Record<string, unknown>

/** A fake Orca host. `create` decides what workspace.create does. */
function fakeOrca(options: { create?: (params: Row) => Promise<unknown> | unknown; launch?: (params: Row) => Promise<unknown> | unknown } = {}) {
  const agents: Row[] = []
  let launchCount = 0
  const projects: Row[] = [
    { id: 'repo:git1', name: 'orca-test-repo', kind: 'git', hostId: 'local', path: '/Users/me/orca-test-repo' },
    { id: 'repo:fold', name: '~', kind: 'folder', hostId: 'local', path: '/Users/me' },
    { id: 'repo:ssh', name: 'remote', kind: 'git', hostId: 'ssh:box', path: '/srv/remote' },
    { id: 'repo:wsl', name: 'wsl', kind: 'git', hostId: 'local', path: '\\\\wsl.localhost\\Ubuntu\\home\\me\\r' }
  ]
  const workspaces: Row[] = [
    { id: 'ws-main', kind: 'worktree', name: 'main', projectId: 'repo:git1', path: '/Users/me/orca-test-repo', branch: 'refs/heads/main', hostId: 'local' },
    { id: 'repo:fold::/Users/me', kind: 'folder', name: '~', projectId: 'repo:fold', path: '/Users/me', branch: null, hostId: 'local' },
    { id: 'ws-ssh', kind: 'worktree', name: 'r', projectId: 'repo:ssh', path: '/srv/remote', branch: 'main', hostId: 'ssh:box' },
    { id: 'ws-null', kind: 'folder', name: 'group', projectId: null, path: '/Users/me/group', branch: null, hostId: null }
  ]
  const calls: { method: string; params: Row }[] = []
  let createCount = 0
  const host: HostCall = async (method, params) => {
    calls.push({ method, params })
    if (method === 'project.list') return { projects: structuredClone(projects), truncated: false }
    if (method === 'workspace.list') return { workspaces: structuredClone(workspaces), truncated: false }
    if (method === 'workspace.open') {
      if (!workspaces.some((w) => w.id === params.workspaceId)) throw Object.assign(new Error('no'), { code: 'invalid_params' })
      return { opened: true }
    }
    if (method === 'workspace.create') {
      createCount += 1
      if (options.create) return options.create(params)
      const id = `ws-new-${createCount}`
      workspaces.push({ id, kind: 'worktree', name: params.name, projectId: params.projectId, path: `/wt/${params.name}`, branch: `refs/heads/${params.name}`, hostId: 'local' })
      return { workspaceId: id }
    }
    if (method === 'agents.list') {
      if (!workspaces.some((w) => w.id === params.workspaceId)) throw Object.assign(new Error('no'), { code: 'invalid_params' })
      return { agents: agents.filter((a) => a.workspaceId === params.workspaceId).map(({ workspaceId: _w, ...a }) => structuredClone(a)) }
    }
    if (method === 'agent.launch') {
      launchCount += 1
      if (options.launch) return options.launch(params)
      const terminalId = `term-${launchCount}`
      agents.push({ workspaceId: params.workspaceId, terminalId, agent: params.agent, state: 'working', stateStartedAt: Date.now(), sessionId: `sess-${launchCount}` })
      return { terminalId }
    }
    if (method === 'agent.resume') {
      const terminalId = `term-r${launchCount}`
      agents.push({ workspaceId: params.workspaceId, terminalId, agent: params.agent, state: 'working', stateStartedAt: Date.now(), sessionId: params.sessionId })
      return { terminalId, started: true }
    }
    if (method === 'terminal.focus') return { focused: true }
    throw Object.assign(new Error('unknown'), { code: 'unknown_method' })
  }
  return { host, calls, workspaces, agents, get createCount() { return createCount }, get launchCount() { return launchCount } }
}

function harness(orca = fakeOrca(), { connected = true, stale = false } = {}) {
  const storage = memoryStore()
  const state = { generation: 1, connected, stale, taskExists: true, status: 'open', clock: Date.parse('2026-12-15T10:00:00Z') }
  const connection = {
    get generation() { return state.generation },
    async status() {
      return state.connected
        ? { state: 'connected', project: { id: PROJECT, name: 'Orca Plugin Demo' }, credential: 'keyring', connectedAt: '', verified: false }
        : { state: 'disconnected' }
    }
  } as unknown as BindingDeps['connection']
  const tasks = {
    async get(id: string) {
      if (!state.taskExists) throw Object.assign(new Error('Task not found'), { code: 'not_found' })
      return { task: { id, status: state.status }, stale: state.stale }
    }
  } as unknown as BindingDeps['tasks']
  let n = 0
  const service = createBindingService({
    store: createBindingStore(storage),
    host: createWorkspaceHost(orca.host),
    agents: createAgentHost(orca.host),
    connection,
    tasks,
    now: () => new Date(state.clock),
    newId: () => `op-${++n}`
  })
  return { service, storage, orca, state }
}

test('names: safe worktree names only; default comes from the task id', () => {
  assert.equal(defaultWorktreeName(TASK), 'rf-3aceebe2')
  for (const ok of ['rf-3aceebe2', 'feature_1', 'a.b-c']) assert.ok(isSafeWorktreeName(ok), ok)
  for (const bad of ['', '-x', '.x', 'a..b', 'x.lock', 'x.', 'a/b', 'a b', '$(rm -rf ~)', 'a;b', 'x'.repeat(61), 'naïve']) {
    assert.ok(!isSafeWorktreeName(bad), bad)
  }
})

test('T15: only local rows are offered; SSH, WSL and unknown hosts are excluded and counted', async () => {
  const { service } = harness()
  const choices = await service.choices()
  assert.deepEqual(choices.projects.map((p) => p.id), ['repo:git1', 'repo:fold'])
  assert.deepEqual(choices.workspaces.map((w) => w.key), [await K('ws-main'), await K('repo:fold::/Users/me')])
  assert.ok(choices.workspaces.every((w) => /^w_[0-9a-f]{32}$/.test(w.key)))
  assert.equal(choices.excluded, 4)
  assert.equal(choices.workspaces[0].branch, 'main')
  assert.equal(JSON.stringify(choices).includes('/Users/me'), false, 'no paths reach the panel')
  assert.ok(!isLocalRow({ hostId: 'local', path: '//wsl$/Ubuntu/x' }))
})

test('T10: link an existing workspace, open it, and the link survives a restart', async () => {
  const orca = fakeOrca()
  const { service, storage, state } = harness(orca)
  const view = await service.link(TASK, await K('ws-main'))
  assert.equal(view.binding?.state, 'linked')
  assert.equal(view.binding?.branch, 'main')
  assert.equal(view.binding?.origin, 'linked')

  // Restart: a new service over the same storage.
  const again = createBindingService({
    store: createBindingStore(storage),
    host: createWorkspaceHost(orca.host),
    connection: { get generation() { return state.generation }, status: async () => ({ state: 'connected', project: { id: PROJECT, name: 'x' } }) } as never,
    tasks: { get: async () => ({ stale: false }) } as never
  })
  const restored = await again.view(TASK)
  assert.equal(restored.binding?.workspaceKey, await K('ws-main'))
  await again.open(TASK)
  assert.deepEqual(orca.calls.filter((c) => c.method === 'workspace.open').map((c) => c.params), [{ workspaceId: 'ws-main' }])

  const stored = JSON.stringify(storage.data.get(BINDINGS_KEY))
  for (const forbidden of ['/Users/me', 'token', 'description']) assert.equal(stored.includes(forbidden), false, forbidden)
})

test('link: one workspace cannot serve two tasks; remote or unknown ids are refused', async () => {
  const { service } = harness()
  await service.link(TASK, await K('ws-main'))
  await assert.rejects(service.link(TASK2, await K('ws-main')), { code: 'conflict' })
  await assert.rejects(service.link(TASK2, await K('ws-ssh')), { code: 'not_found' })
  await assert.rejects(service.link(TASK2, await K('ws-gone')), { code: 'not_found' })
  await assert.rejects(service.link(TASK, await K('repo:fold::/Users/me')), { code: 'conflict' }, 'already linked: unlink first')
  const keyMain = await K('ws-main')
  const choices = await service.choices()
  assert.equal(choices.workspaces.find((w) => w.key === keyMain)?.boundTaskId, TASK)
})

test('mutations re-check Cloud: disconnected, task gone or stale answer refuse to act', async () => {
  const a = harness(fakeOrca(), { connected: false })
  await assert.rejects(a.service.link(TASK, await K('ws-main')), { code: 'disconnected' })
  const b = harness(fakeOrca(), { stale: true })
  await assert.rejects(b.service.create(TASK, 'repo:git1', 'rf-x'), { code: 'network' })
  assert.equal(b.orca.createCount, 0)
  const c = harness()
  c.state.taskExists = false
  await assert.rejects(c.service.link(TASK, await K('ws-main')), { code: 'not_found' })
})

test('T11: create a worktree with structured params and link it', async () => {
  const { service, orca } = harness()
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding?.state, 'linked')
  assert.equal(view.binding?.origin, 'plugin')
  assert.equal(view.binding?.branch, 'rf-3aceebe2')
  assert.equal(view.operation, null)
  const create = orca.calls.find((c) => c.method === 'workspace.create')
  assert.deepEqual(create?.params, { projectId: 'repo:git1', hostId: 'local', name: 'rf-3aceebe2' })
  assert.equal(orca.calls.some((c) => c.method === 'workspace.open'), false, 'creating does not open or launch')
})

test('create refuses unsafe names, folders, remote projects and existing names', async () => {
  const { service, orca } = harness()
  await assert.rejects(service.create(TASK, 'repo:git1', 'a;rm -rf'), { code: 'invalid_input' })
  await assert.rejects(service.create(TASK, 'repo:fold', 'rf-x'), { code: 'unsupported' })
  await assert.rejects(service.create(TASK, 'repo:ssh', 'rf-x'), { code: 'not_found' })
  await assert.rejects(service.create(TASK, 'repo:git1', 'main'), { code: 'conflict' })
  assert.equal(orca.createCount, 0)
})

test('T12: a double click creates one worktree', async () => {
  let release: () => void = () => undefined
  const orca = fakeOrca({
    create: (params) =>
      new Promise((resolve) => {
        release = () => {
          orca.workspaces.push({ id: 'ws-one', kind: 'worktree', name: params.name, projectId: params.projectId, path: '/wt', branch: `refs/heads/${params.name}`, hostId: 'local' })
          resolve({ workspaceId: 'ws-one' })
        }
      })
  })
  const { service } = harness(orca)
  const first = service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  await new Promise((r) => setTimeout(r, 10))
  await assert.rejects(service.create(TASK, 'repo:git1', 'rf-3aceebe2'), { code: 'busy' })
  release()
  assert.equal((await first).binding?.workspaceKey, await K('ws-one'))
  await assert.rejects(service.create(TASK, 'repo:git1', 'rf-3aceebe2'), { code: 'conflict' }, 'third click after success')
  assert.equal(orca.createCount, 1)
})

test('T13: a timeout after Orca created the worktree is adopted, not recreated', async () => {
  const orca = fakeOrca({
    create: (params) => {
      orca.workspaces.push({ id: 'ws-late', kind: 'worktree', name: params.name, projectId: params.projectId, path: '/wt', branch: `refs/heads/${params.name}`, hostId: 'local' })
      throw Object.assign(new Error('slow'), { code: 'timeout' })
    }
  })
  const { service } = harness(orca)
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding?.workspaceKey, await K('ws-late'))
  assert.equal(view.operation, null)
  assert.equal(orca.createCount, 1)
})

test('T13: an unconfirmed creation stays unknown until the person checks; no automatic retry', async () => {
  let appear = false
  const orca = fakeOrca({ create: () => { throw Object.assign(new Error('slow'), { code: 'timeout' }) } })
  const { service } = harness(orca)
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding, null)
  assert.equal(view.operation?.phase, 'unknown')
  assert.equal(view.operation?.errorCode, 'timeout')
  await assert.rejects(service.create(TASK, 'repo:git1', 'rf-3aceebe2'), { code: 'conflict' }, 'must reconcile first')
  await assert.rejects(service.link(TASK, await K('ws-main')), { code: 'conflict' })
  await assert.rejects(service.dismiss(TASK), { code: 'conflict' })

  // Orca finishes later; reconcile adopts it without calling create again.
  appear = true
  if (appear) orca.workspaces.push({ id: 'ws-late', kind: 'worktree', name: 'rf-3aceebe2', projectId: 'repo:git1', path: '/wt', branch: 'refs/heads/rf-3aceebe2', hostId: 'local' })
  const settled = await service.reconcile(TASK)
  assert.equal(settled.binding?.workspaceKey, await K('ws-late'))
  assert.equal(settled.operation, null)
  assert.equal(orca.createCount, 1)
})

test('T13: reconcile with nothing created marks it failed; the person may then create again', async () => {
  let fail = true
  const orca = fakeOrca({
    create: (params) => {
      if (fail) throw Object.assign(new Error('slow'), { code: 'timeout' })
      orca.workspaces.push({ id: 'ws-2', kind: 'worktree', name: params.name, projectId: params.projectId, path: '/wt', branch: `refs/heads/${params.name}`, hostId: 'local' })
      return { workspaceId: 'ws-2' }
    }
  })
  const { service } = harness(orca)
  await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  const settled = await service.reconcile(TASK)
  assert.equal(settled.operation?.phase, 'failed')
  assert.equal(orca.createCount, 1)
  fail = false
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding?.workspaceKey, await K('ws-2'))
  assert.equal(orca.createCount, 2)
})

test('a definite host refusal is recorded as failed and can be dismissed', async () => {
  const orca = fakeOrca({ create: () => { throw Object.assign(new Error('no'), { code: 'capability_denied' }) } })
  const { service } = harness(orca)
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.operation?.phase, 'failed')
  assert.equal(view.operation?.errorCode, 'capability_denied')
  assert.equal((await service.dismiss(TASK)).operation, null)
})

test('T13: a worker stopped mid-call leaves `executing`, which reads back as unknown', async () => {
  const orca = fakeOrca()
  const { service, storage } = harness(orca)
  const store = createBindingStore(storage)
  await store.saveOperation({
    schemaVersion: 1, id: 'op-x', kind: 'create-workspace', cloudProjectId: PROJECT, taskId: TASK,
    orcaProjectId: 'repo:git1', name: 'rf-3aceebe2', phase: 'executing', createdAt: 't', updatedAt: 't'
  })
  const view = await service.view(TASK)
  assert.equal(view.operation?.phase, 'unknown')
  await assert.rejects(service.create(TASK, 'repo:git1', 'rf-3aceebe2'), { code: 'conflict' })
  assert.equal(orca.createCount, 0)
})

test('T14: a removed workspace shows as missing; open does not recreate; unlink keeps files', async () => {
  const orca = fakeOrca()
  const { service } = harness(orca)
  await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  orca.workspaces.splice(orca.workspaces.findIndex((w) => w.id === 'ws-new-1'), 1)
  const view = await service.view(TASK)
  assert.equal(view.binding?.state, 'missing')
  const opened = await service.open(TASK)
  assert.equal(opened.binding?.state, 'missing')
  assert.equal(orca.calls.some((c) => c.method === 'workspace.open'), false)
  assert.equal(orca.createCount, 1)
  // Rebind to another workspace is allowed once the old one is missing.
  assert.equal((await service.link(TASK, await K('ws-main'))).binding?.workspaceKey, await K('ws-main'))
  assert.equal((await service.unlink(TASK)).binding, null)
  assert.ok(orca.calls.every((c) => ['project.list', 'workspace.list', 'workspace.create', 'workspace.open'].includes(c.method)), 'no removal calls')
})

test('bindings belong to the Cloud project: another project sees none', async () => {
  const { service, storage } = harness()
  await service.link(TASK, await K('ws-main'))
  const store = createBindingStore(storage)
  assert.equal((await store.get('other-project', TASK)).binding, null)
  assert.equal((await store.get(PROJECT, TASK)).binding?.workspaceKey, await K('ws-main'))
})

test('store: malformed rows are dropped; data from a newer version is never overwritten', async () => {
  const data = readStoreData({
    schemaVersion: 1,
    bindings: { wrongkey: { schemaVersion: 1, cloudProjectId: 'p', taskId: 't', hostId: 'local', workspaceKey: 'w_' + '0'.repeat(32), origin: 'linked' }, 'p:t:local': { nope: 1 } },
    operations: {}
  })
  assert.deepEqual(data.bindings, {})
  assert.throws(() => readStoreData({ schemaVersion: 2 }), StoreVersionError)
  const storage = memoryStore()
  await storage.set(BINDINGS_KEY, { schemaVersion: 2, future: true })
  await assert.rejects(createBindingStore(storage).removeBinding('p', 't'), StoreVersionError)
  assert.deepEqual(storage.data.get(BINDINGS_KEY), { schemaVersion: 2, future: true })
})

test('matchesCreated: by name or branch within the same project only', () => {
  const w = { key: 'w_x', kind: 'worktree' as const, name: 'other', projectId: 'repo:git1', projectName: null, branch: 'user/rf-1' }
  assert.ok(matchesCreated(w, 'repo:git1', 'rf-1'))
  assert.ok(!matchesCreated(w, 'repo:other', 'rf-1'))
  assert.ok(!matchesCreated({ ...w, kind: 'folder' }, 'repo:git1', 'rf-1'))
  assert.ok(!matchesCreated({ ...w, branch: 'feature/x/rf-1' }, 'repo:git1', 'rf-1'), 'one prefix segment only')
  assert.ok(!matchesCreated({ ...w, branch: 'feature/rf-10' }, 'repo:git1', 'rf-1'))
})

test('folder workspaces whose Orca id holds a path: the path never reaches the panel or storage', async () => {
  const { service, storage, orca } = harness()
  const view = await service.link(TASK, await K('repo:fold::/Users/me'))
  assert.equal(view.binding?.state, 'linked')
  assert.equal(JSON.stringify(view).includes('/Users/me'), false)
  assert.equal(JSON.stringify(storage.data.get(BINDINGS_KEY)).includes('/Users/me'), false)
  await service.open(TASK)
  assert.deepEqual(orca.calls.filter((c) => c.method === 'workspace.open').map((c) => c.params), [{ workspaceId: 'repo:fold::/Users/me' }])
})

// ---- ORCA-006: agents ----

test('prompt: fixed template with the verified ids only; anything else is refused', () => {
  const prompt = taskPrompt(TASK, PROJECT)
  assert.ok(prompt.includes(TASK) && prompt.includes(PROJECT))
  assert.ok(prompt.includes('get_task_by_id'))
  assert.throws(() => taskPrompt('x; rm -rf ~', PROJECT))
  assert.throws(() => taskPrompt(TASK, 'a b'))
})

test('T16: start Claude Code in the bound workspace with the fixed prompt; status follows Orca', async () => {
  const { service, orca, storage } = harness()
  await service.link(TASK, await K('ws-main'))
  assert.equal((await service.view(TASK)).local.state, 'idle')
  await assert.rejects(service.launch(TASK, 'claude', false), { code: 'invalid_input' }, 'setup must be confirmed')
  await assert.rejects(service.launch(TASK, 'cursor', true), { code: 'unsupported' })
  const view = await service.launch(TASK, 'claude', true)
  assert.equal(view.local.state, 'running')
  assert.equal(view.local.canFocus, true)
  const launch = orca.calls.find((c) => c.method === 'agent.launch')
  assert.deepEqual(launch?.params, { workspaceId: 'ws-main', agent: 'claude', prompt: taskPrompt(TASK, PROJECT) })
  // The agent's own session id is learned and stored for a later resume; no task text stored.
  const stored = JSON.stringify(storage.data.get(BINDINGS_KEY))
  assert.ok(stored.includes('sess-1') && stored.includes('term-1'))
  assert.equal(stored.includes('Work on Resolflow'), false)
  orca.agents[0].state = 'blocked'
  assert.equal((await service.view(TASK)).local.state, 'waiting')
})

test('T18: a running agent is focused, not launched again; a stopped one is resumed by session id', async () => {
  const { service, orca } = harness()
  await service.link(TASK, await K('ws-main'))
  await service.launch(TASK, 'claude', true)
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'conflict' })
  await assert.rejects(service.resume(TASK), { code: 'conflict' })
  await service.focus(TASK)
  assert.deepEqual(orca.calls.filter((c) => c.method === 'terminal.focus').map((c) => c.params), [{ terminalId: 'term-1' }])
  assert.equal(orca.launchCount, 1)

  orca.agents.splice(0)
  // Orca had listed the terminal, so its disappearance means ended at once (no launch grace).
  const ended = await service.view(TASK)
  assert.equal(ended.local.state, 'ended')
  assert.equal(ended.local.canResume, true)
  const resumed = await service.resume(TASK)
  assert.equal(resumed.local.state, 'running')
  assert.deepEqual(orca.calls.find((c) => c.method === 'agent.resume')?.params, { workspaceId: 'ws-main', agent: 'claude', sessionId: 'sess-1' })
  assert.equal(orca.launchCount, 1, 'resume is not a fresh launch')
})

test('T18: no resume without a known session id; a new launch is offered instead', async () => {
  const orca = fakeOrca({ launch: () => ({ terminalId: 'term-x' }) })
  const { service, state } = harness(orca)
  await service.link(TASK, await K('ws-main'))
  await service.launch(TASK, 'claude', true)
  state.clock += 61_000
  const view = await service.view(TASK)
  assert.equal(view.local.state, 'ended', 'Orca does not list the terminal')
  assert.equal(view.local.canResume, false)
  assert.equal(view.local.canLaunch, true)
  await assert.rejects(service.resume(TASK), { code: 'not_found' })
})

test('T12/T18: a double click starts one agent', async () => {
  let release: () => void = () => undefined
  const orca = fakeOrca({
    launch: (params) =>
      new Promise((resolve) => {
        release = () => {
          orca.agents.push({ workspaceId: params.workspaceId, terminalId: 'term-1', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: null })
          resolve({ terminalId: 'term-1' })
        }
      })
  })
  const { service } = harness(orca)
  await service.link(TASK, await K('ws-main'))
  const first = service.launch(TASK, 'claude', true)
  await new Promise((r) => setTimeout(r, 10))
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'busy' })
  release()
  assert.equal((await first).local.state, 'running')
  assert.equal(orca.launchCount, 1)
})

test('T17: closed task, unlinked task or missing workspace refuse to start; no Cloud write exists', async () => {
  const { service, state, orca } = harness()
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'not_found' })
  await service.link(TASK, await K('ws-main'))
  state.status = 'done'
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'conflict' })
  state.status = 'open'
  orca.workspaces.splice(0, 1)
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'not_found' })
  assert.equal(orca.launchCount, 0)
})

test('T19: the agent ending only changes local status', async () => {
  const { service, orca, state } = harness()
  await service.link(TASK, await K('ws-main'))
  await service.launch(TASK, 'claude', true)
  orca.agents[0].state = 'done'
  const done = await service.view(TASK)
  assert.equal(done.local.state, 'waiting')
  assert.equal(done.local.agentState, 'done')
  orca.agents.splice(0)
  state.clock += 61_000
  assert.equal((await service.view(TASK)).local.state, 'ended')
  assert.ok(orca.calls.every((c) => !['agent.launch'].includes(c.method) || c.params.agent === 'claude'))
})

test('T13 for agents: an unconfirmed start is checked, adopted only when unambiguous', async () => {
  const orca = fakeOrca({ launch: () => { throw Object.assign(new Error('slow'), { code: 'timeout' }) } })
  const { service } = harness(orca)
  await service.link(TASK, await K('ws-main'))
  const view = await service.launch(TASK, 'claude', true)
  assert.equal(view.local.state, 'unknown')
  assert.equal(view.operation?.kind, 'launch-agent')
  await assert.rejects(service.launch(TASK, 'claude', true), { code: 'conflict' })
  orca.agents.push({ workspaceId: 'ws-main', terminalId: 'term-late', agent: 'claude', state: 'working', stateStartedAt: Date.parse('2026-12-15T10:00:01Z'), sessionId: null })
  // An older agent of the same kind does not count as ours.
  orca.agents.push({ workspaceId: 'ws-main', terminalId: 'term-old', agent: 'claude', state: 'done', stateStartedAt: Date.parse('2026-12-15T09:00:00Z'), sessionId: null })
  const settled = await service.reconcile(TASK)
  assert.equal(settled.local.state, 'running')
  assert.equal(settled.operation, null)
  assert.equal(orca.launchCount, 1)
})

test('agent access not granted: local status is unknown with the reason, nothing breaks', async () => {
  const orca = fakeOrca()
  const base = orca.host
  const denied: HostCall = async (method, params) => {
    if (method === 'agents.list') throw Object.assign(new Error('no'), { code: 'capability_denied' })
    return base(method, params)
  }
  const { service } = harness({ ...orca, host: denied })
  await service.link(TASK, await K('ws-main'))
  // Without agent:read the plugin cannot tell a new terminal from an existing one: refuse to launch.
  await assert.rejects(service.launch(TASK, 'claude', true), (e: unknown) => bindingErrorCode(e) === 'capability_denied')
  assert.equal(orca.calls.filter((c) => c.method === 'agent.launch').length, 0)
  const view = await service.view(TASK)
  assert.equal(view.local.state, 'idle')
})

test('launch grace applies only until Orca first lists the terminal', async () => {
  let listed = false
  const orca = fakeOrca({ launch: (params) => {
    if (listed) orca.agents.push({ workspaceId: params.workspaceId, terminalId: 'term-g', agent: 'claude', state: 'working', stateStartedAt: 0, sessionId: 's-g' })
    return { terminalId: 'term-g' }
  } })
  const { service } = harness(orca)
  await service.link(TASK, await K('ws-main'))
  assert.equal((await service.launch(TASK, 'claude', true)).local.state, 'launching', 'not listed yet')
  orca.agents.push({ workspaceId: 'ws-main', terminalId: 'term-g', agent: 'claude', state: 'working', stateStartedAt: 0, sessionId: 's-g' })
  assert.equal((await service.view(TASK)).local.state, 'running')
  orca.agents.splice(0)
  const ended = await service.view(TASK)
  assert.equal(ended.local.state, 'ended', 'seen once, then gone: ended even inside 60 s')
  assert.equal(ended.local.canResume, true)
  listed = true
})

test('review F1: a definite create failure never adopts a same-named worktree that shows up', async () => {
  const orca = fakeOrca({
    create: (params) => {
      orca.workspaces.push({ id: 'ws-user', kind: 'worktree', name: params.name, projectId: params.projectId, path: '/wt/u', branch: `refs/heads/${params.name}`, hostId: 'local' })
      throw Object.assign(new Error('exists'), { code: 'conflict' })
    }
  })
  const { service } = harness(orca)
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding, null)
  assert.equal(view.operation?.phase, 'failed')
  assert.equal(view.operation?.errorCode, 'conflict')
})

test('review F1: an unconfirmed create with two candidate worktrees is ambiguous, not adopted', async () => {
  const orca = fakeOrca({
    create: (params) => {
      orca.workspaces.push({ id: 'ws-a', kind: 'worktree', name: params.name, projectId: params.projectId, path: '/wt/a', branch: 'x', hostId: 'local' })
      orca.workspaces.push({ id: 'ws-b', kind: 'worktree', name: 'other', projectId: params.projectId, path: '/wt/b', branch: `someone/${params.name}`, hostId: 'local' })
      throw Object.assign(new Error('slow'), { code: 'timeout' })
    }
  })
  const { service } = harness(orca)
  const view = await service.create(TASK, 'repo:git1', 'rf-3aceebe2')
  assert.equal(view.binding, null)
  assert.equal(view.operation?.phase, 'unknown')
  const settled = await service.reconcile(TASK)
  assert.equal(settled.binding, null)
  assert.equal(settled.operation?.errorCode, 'ambiguous')
})

test('review F6: reconcile never adopts an agent that was already open before the launch', async () => {
  const orca = fakeOrca({ launch: () => { throw Object.assign(new Error('slow'), { code: 'timeout' }) } })
  orca.agents.push({ workspaceId: 'ws-main', terminalId: 'term-mine', agent: 'claude', state: 'done', stateStartedAt: Date.parse('2026-12-15T09:00:00Z'), sessionId: 'user-own' })
  const { service } = harness(orca)
  await service.link(TASK, await K('ws-main'))
  await service.launch(TASK, 'claude', true)
  // The person's own agent changes state after our request: still not ours.
  orca.agents[0].stateStartedAt = Date.parse('2026-12-15T10:00:02Z')
  orca.agents[0].state = 'working'
  const settled = await service.reconcile(TASK)
  assert.equal(settled.local.canFocus, false)
  assert.equal(settled.operation?.phase, 'failed')
})

test('review F3/F4: session writes are compare-and-set and validated; a bad session never costs the link', async () => {
  const storage = memoryStore()
  const store = createBindingStore(storage)
  const binding = { schemaVersion: 1 as const, cloudProjectId: 'p', taskId: 't', hostId: 'local' as const, workspaceKey: `w_${'a'.repeat(32)}`, orcaProjectId: 'o', origin: 'linked' as const, linkedAt: '2026-12-15T10:00:00Z' }
  await store.saveBinding(binding)
  const newer = { agent: 'claude' as const, terminalId: 'term-new', startedAt: '2026-12-15T10:05:00Z', via: 'resume' as const }
  assert.equal(await store.setSession('p', 't', newer), true)
  // A status read that saw the older session must not overwrite the newer one.
  const stale = { agent: 'claude' as const, terminalId: 'term-old', startedAt: '2026-12-15T10:00:00Z', via: 'launch' as const }
  assert.equal(await store.setSession('p', 't', { ...stale, listedAt: 'x' }, stale), false)
  assert.equal((await store.get('p', 't')).binding?.session?.terminalId, 'term-new')
  await assert.rejects(store.setSession('p', 't', { ...newer, terminalId: 'bad id; rm -rf' }))
  // Malformed session on disk (e.g. a future Orca id format): binding kept, session dropped.
  const raw = structuredClone(storage.data.get(BINDINGS_KEY)) as { bindings: Record<string, { session?: { terminalId: string } }> }
  Object.values(raw.bindings)[0].session = { terminalId: 'a b' }
  const data = readStoreData(raw)
  assert.equal(Object.keys(data.bindings).length, 1)
  assert.equal(Object.values(data.bindings)[0].session, undefined)
})
