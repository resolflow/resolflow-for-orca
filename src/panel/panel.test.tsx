// SPDX-License-Identifier: Apache-2.0
// Mounts the panel with Orca's runtime and checks (`orca plugin test .`).
import { assert, mockHost, mount, test } from 'orca/testing'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { AppStatus, ConnectionView, TaskListPage, TaskSummary, TaskView } from '../protocol/requests.ts'
import type { Result } from '../shared/result.ts'
import * as panel from './panel.tsx'

const TOKEN = 'rf_test_token_aaaaaaaaaaaaaaaa'
const UNTRUSTED = '<b>Untrusted</b> $(rm -rf ~)'
const status = (secretProtection: 'os-keyring' | 'unavailable' = 'os-keyring'): Result<AppStatus> => ({
  ok: true,
  data: {
    pluginVersion: '0.1.0',
    host: { api: { major: 1, minor: 10 }, features: {}, secretProtection } as HostCapabilities,
    connection: { state: 'disconnected' }
  }
})
const task = (id: string, title: string): TaskSummary => ({ id, title, status: 'open', priority: 'high', type: 'feature', todoCount: 3, todosDone: 1, dueDate: null })
const page = (tasks: TaskSummary[], nextCursor: string | null = null): Result<TaskListPage> => ({ ok: true, data: { tasks, nextCursor, fetchedAt: 0, stale: false } })
const disconnected: Result<ConnectionView> = { ok: true, data: { state: 'disconnected' } }
const connected = (id = 'p1', name = 'Demo Project'): Result<ConnectionView> => ({
  ok: true,
  data: { state: 'connected', project: { id, name }, credential: 'keyring', connectedAt: '2026-12-15T00:00:00Z', verified: true }
})
const detail: Result<TaskView> = {
  ok: true,
  data: {
    task: { ...task('t1', UNTRUSTED), description: 'Line 1 <img src=x onerror=alert(1)>', milestone: 'M1', updatedAt: null, blockedBy: [], blocks: [] },
    link: 'https://app.resolflow.ai/dashboard',
    deepLink: false,
    projectName: 'Demo Project',
    fetchedAt: 0,
    stale: false
  }
}
const text = (view: { tree(): unknown }) => JSON.stringify(view.tree())

test('disconnected: connect form, no task list, no sample data', async () => {
  const host = mockHost({ requests: { 'app.status': () => status(), 'connection.status': () => disconnected } })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(view.find({ label: 'Project token' }))
  assert.ok(!text(view).includes('Sample'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('connected: real tasks listed, untrusted text stays a plain string', async () => {
  const host = mockHost({
    requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([task('t1', UNTRUSTED), task('t2', 'Second')]) }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Demo Project' }))
  assert.ok(text(view).includes(JSON.stringify(UNTRUSTED)))
  assert.ok(text(view).includes('Status: open · Priority: high · 1/3 todos'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('empty project shows an empty state', async () => {
  const host = mockHost({ requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([]) } })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('No tasks yet'))
  await view.unmount()
})

test('load more appends the next page', async () => {
  const seen: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => connected(),
      'tasks.list': (input) => {
        seen.push(input)
        return (input as { cursor?: string }).cursor === 'c2' ? page([task('t3', 'Third')]) : page([task('t1', 'First')], 'c2')
      }
    }
  })
  const view = await mount(panel, { host })
  await view.press({ text: 'Load more' })
  assert.ok(text(view).includes('"First"') && text(view).includes('"Third"'))
  assert.equal(view.find({ text: 'Load more' }), null)
  assert.deepEqual(seen, [{ refresh: false }, { cursor: 'c2' }])
  await view.unmount()
})

test('opening a task shows its detail as text and returns to the list', async () => {
  const host = mockHost({
    requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([task('t1', UNTRUSTED)]), 'tasks.get': () => detail }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: 't1' })
  assert.ok(view.find({ text: 'Line 1 <img src=x onerror=alert(1)>' }))
  assert.ok(view.find({ text: 'Open Resolflow' }))
  assert.ok(view.find({ text: 'Opens your Resolflow dashboard. Choose “Demo Project” in the project menu at the top to find this task.' }))
  assert.ok(view.find({ text: 'Read-only view. Changes happen in Resolflow or through your agent.' }))
  await view.press({ text: '← Tasks' })
  assert.equal(view.find({ text: 'Open Resolflow' }), null)
  assert.ok(text(view).includes('Status: open'))
  await view.unmount()
})

test('task list error offers retry', async () => {
  let fail = true
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => connected(),
      'tasks.list': () => (fail ? { ok: false, error: { code: 'network', message: 'x' } } : page([task('t1', 'Back online')]))
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Could not reach Resolflow. Check your connection and try again.' }))
  fail = false
  await view.press({ text: 'Retry' })
  assert.ok(text(view).includes('Back online'))
  await view.unmount()
})

test('connect: field masked and cleared, token never shown, tasks appear', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => disconnected,
      'connection.connect': (input) => {
        sent.push(input)
        return connected()
      },
      'tasks.list': () => page([task('t1', 'After connect')])
    }
  })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('"password"'), 'token input is a password field')
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.deepEqual(sent, [{ token: TOKEN, remember: true }])
  assert.equal(view.find({ label: 'Project token' }), null, 'form replaced by the connected card')
  assert.ok(text(view).includes('After connect'))
  assert.ok(!text(view).includes(TOKEN), 'token is not left anywhere in the panel')
  await view.unmount()
})

test('connect failure shows a recovery message, not a success', async () => {
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => disconnected,
      'connection.connect': () => ({ ok: false, error: { code: 'unauthorized', message: 'x' } })
    }
  })
  const view = await mount(panel, { host })
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.ok(view.find({ text: 'Resolflow did not accept this token. Check that it is current and was copied completely.' }))
  assert.ok(view.find({ text: 'Not connected' }))
  await view.unmount()
})

test('without an OS keyring the remember switch is replaced by a session-only notice', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status('unavailable'),
      'connection.status': () => disconnected,
      'connection.connect': (input) => {
        sent.push(input)
        return disconnected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'No OS keyring available: the token is kept only until Orca restarts.' }))
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.deepEqual(sent, [{ token: TOKEN, remember: false }])
  await view.unmount()
})

test('disconnect clears the tasks of the previous project', async () => {
  let current = connected()
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => current,
      'tasks.list': () => page([task('t1', 'Private task of A')]),
      'connection.disconnect': () => {
        current = disconnected
        return disconnected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('Private task of A'))
  await view.press({ text: 'Disconnect' })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(!text(view).includes('Private task of A'))
  await view.unmount()
})
