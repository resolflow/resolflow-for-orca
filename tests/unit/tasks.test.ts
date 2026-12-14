// SPDX-License-Identifier: Apache-2.0
// Task reading: parsing, pagination bounds, connection-scoped cache, offline, links. FIXTURE ONLY.
// Shapes mirror live list_tasks / get_task_by_id answers observed on 2026-12-15.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CloudError, createCloudClient } from '../../src/connector/client.ts'
import { parseTaskDetail, parseTaskPage } from '../../src/connector/dto.ts'
import { createCredentialVault } from '../../src/security/credentials.ts'
import { isTrustedLink, taskLink } from '../../src/security/links.ts'
import { createConnectionManager } from '../../src/worker/connection.ts'
import { createTaskReader, FRESH_MS, PAGE_SIZE } from '../../src/worker/tasks.ts'
import { fakeCloud, memorySecrets, memoryStore, project, TOKEN_A, TOKEN_B } from './helpers.ts'

const P_A = '11111111-1111-4111-8111-111111111111'
const P_B = '22222222-2222-4222-8222-222222222222'
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001'

const row = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  description: 'long text',
  type: 'feature',
  priority: 'high',
  status: 'open',
  todoCount: 3,
  todosDone: 1,
  due_date: null,
  ...extra
})

const detail = (projectId: string, extra: Record<string, unknown> = {}) => ({
  success: true,
  task: {
    ...row(T1, 'Fix login'),
    description: 'Line 1\nLine 2 <script>alert(1)</script>',
    project: { id: projectId, name: 'x' },
    milestone: { id: 'm', name: 'M1', date: '2026-12-22' },
    updatedAt: '2026-12-14T18:34:15.827Z',
    blocked_by: [{ dependency_id: 'd', task_id: 'bbbbbbbb-0000-4000-8000-000000000002', title: 'Design', status: 'done' }],
    blocks: [],
    ...extra
  },
  todo_progress: { total: 5, done: 4 }
})

test('parseTaskPage keeps allowlisted fields, skips malformed rows, bounds the page', () => {
  const page = parseTaskPage(
    {
      tasks: [row(T1, 'Fix login', { secret: 'x' }), { id: '../evil', title: 'x', status: 'open' }, row('t2', '', {}), ...Array.from({ length: 40 }, (_, i) => row(`t${i + 10}`, `T${i}`))],
      next_cursor: 'MjAyNi0xMi0xNFQ='
    },
    PAGE_SIZE
  )
  assert.equal(page.tasks.length, PAGE_SIZE - 2)
  assert.deepEqual(page.tasks[0], { id: T1, title: 'Fix login', status: 'open', priority: 'high', type: 'feature', todoCount: 3, todosDone: 1, dueDate: null })
  assert.equal(page.nextCursor, 'MjAyNi0xMi0xNFQ=')
  assert.equal(parseTaskPage({ tasks: [], next_cursor: 'bad cursor with spaces' }, 25).nextCursor, null)
  assert.throws(() => parseTaskPage({ nope: 1 }, 25), CloudError)
})

test('parseTaskDetail keeps text as text and refuses tasks of another project', () => {
  const t = parseTaskDetail(detail(P_A), P_A)
  assert.equal(t.description, 'Line 1\nLine 2 <script>alert(1)</script>')
  assert.equal(t.todoCount, 5)
  assert.equal(t.todosDone, 4)
  assert.equal(t.milestone, 'M1')
  assert.deepEqual(t.blockedBy, [{ id: 'bbbbbbbb-0000-4000-8000-000000000002', title: 'Design', status: 'done' }])
  assert.throws(() => parseTaskDetail(detail(P_B), P_A), (e: unknown) => e instanceof CloudError && e.code === 'forbidden')
  assert.throws(() => parseTaskDetail({ success: false }, P_A), (e: unknown) => e instanceof CloudError && e.code === 'not_found')
  const long = parseTaskDetail(detail(P_A, { description: 'x'.repeat(20_000) }), P_A)
  assert.ok((long.description ?? '').length <= 8_001)
})

test('task links use the fixed origin and validated ids only', () => {
  const ws = '33333333-3333-4333-8333-333333333333'
  assert.equal(
    taskLink({ workspaceId: ws, projectId: P_A, taskId: T1 }),
    `https://app.resolflow.ai/workspaces/${ws}/projects/${P_A}?taskId=${T1}&utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch`
  )
  // Without a workspace id (MCP does not expose it yet) or with odd ids: the dashboard.
  assert.match(taskLink({ projectId: P_A, taskId: T1 }), /^https:\/\/app\.resolflow\.ai\/dashboard\?/)
  assert.match(taskLink({ workspaceId: ws, projectId: P_A, taskId: '../../evil' }), /\/dashboard\?/)
  for (const bad of ['http://app.resolflow.ai/x', 'https://app.resolflow.ai.evil.com/', 'javascript:alert(1)', 'https://u:p@app.resolflow.ai/', 'file:///etc/passwd']) {
    assert.equal(isTrustedLink(bad), false, bad)
  }
  assert.equal(isTrustedLink(taskLink({ projectId: P_A, taskId: T1 })), true)
})

function setup(reply: Parameters<typeof fakeCloud>[0]) {
  const cloud = fakeCloud(reply)
  let clock = 1_000_000
  const connection = createConnectionManager({
    vault: createCredentialVault(memorySecrets(), async () => 'os-keyring'),
    storage: memoryStore(),
    createClient: (token) => createCloudClient({ token, fetchImpl: cloud.fetchImpl })
  })
  const reader = createTaskReader(connection, () => clock)
  return { cloud, connection, reader, tick: (ms: number) => (clock += ms) }
}

const byProject = (tasksA: unknown[], tasksB: unknown[]) => (tool: string, token: string) => {
  const isA = token === TOKEN_A
  if (tool === 'get_project_context') return { result: project(isA ? P_A : P_B, isA ? 'A' : 'B') }
  if (tool === 'list_tasks') return { result: { tasks: isA ? tasksA : tasksB, next_cursor: null } }
  if (tool === 'get_task_by_id') return { result: detail(isA ? P_A : P_B) }
  return { error: { code: -32601, message: 'no' } }
}

test('list sends a bounded read call, caches for a minute, refresh bypasses the cache', async () => {
  const { cloud, connection, reader, tick } = setup(byProject([row(T1, 'A1')], []))
  await connection.connect(TOKEN_A, true)
  const first = await reader.list(undefined, false)
  assert.equal(first.tasks[0].title, 'A1')
  const call = cloud.calls.find((c) => c.body.params.name === 'list_tasks')
  assert.deepEqual(call?.body.params.arguments, { limit: PAGE_SIZE })
  await reader.list(undefined, false)
  assert.equal(cloud.calls.filter((c) => c.body.params.name === 'list_tasks').length, 1)
  tick(FRESH_MS + 1)
  await reader.list(undefined, false)
  await reader.list(undefined, true)
  assert.equal(cloud.calls.filter((c) => c.body.params.name === 'list_tasks').length, 3)
  assert.ok(cloud.calls.every((c) => ['get_project_context', 'list_tasks'].includes(c.body.params.name)), 'reads only')
})

test('switching project never serves the previous project from cache', async () => {
  const { connection, reader } = setup(byProject([row(T1, 'Secret of A')], [row('b1', 'B task')]))
  await connection.connect(TOKEN_A, true)
  assert.equal((await reader.list(undefined, false)).tasks[0].title, 'Secret of A')
  await connection.connect(TOKEN_B, true)
  const after = await reader.list(undefined, false)
  assert.deepEqual(after.tasks.map((t) => t.title), ['B task'])
})

test('offline: the last page of the same connection comes back marked stale', async () => {
  let down = false
  const base = byProject([row(T1, 'A1')], [])
  const { connection, reader, tick } = setup((tool, token) => (down && tool === 'list_tasks' ? { throws: 'network' } : base(tool, token)))
  await connection.connect(TOKEN_A, true)
  await reader.list(undefined, false)
  down = true
  tick(FRESH_MS + 1)
  const page = await reader.list(undefined, false)
  assert.equal(page.stale, true)
  assert.equal(page.tasks[0].title, 'A1')
  // Nothing cached for another cursor: the error comes through.
  await assert.rejects(reader.list('other', false), (e: unknown) => e instanceof CloudError && e.code === 'network')
})

test('get returns the detail with a trusted link; disconnected refuses', async () => {
  const { connection, reader } = setup(byProject([], []))
  await assert.rejects(reader.get(T1, false), (e: unknown) => e instanceof CloudError && e.code === 'disconnected')
  await connection.connect(TOKEN_A, true)
  const view = await reader.get(T1, false)
  assert.equal(view.task.id, T1)
  assert.equal(isTrustedLink(view.link), true)
  assert.equal(view.deepLink, false)
  assert.equal(view.projectName, 'A')
})
