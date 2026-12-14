// SPDX-License-Identifier: Apache-2.0
// Mounts the panel with Orca's runtime and checks (`orca plugin test .`).
import { assert, mockHost, mount, test } from 'orca/testing'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { AppStatus, ConnectionView, TaskListPage } from '../protocol/requests.ts'
import type { Result } from '../shared/result.ts'
import * as panel from './panel.tsx'

const TOKEN = 'rf_test_token_aaaaaaaaaaaaaaaa'
const status: Result<AppStatus> = {
  ok: true,
  data: {
    pluginVersion: '0.1.0',
    host: { api: { major: 1, minor: 10 }, features: {}, secretProtection: 'os-keyring' } as HostCapabilities,
    connection: { state: 'disconnected' }
  }
}
const page: Result<TaskListPage> = {
  ok: true,
  data: { source: 'fixture', nextCursor: null, tasks: [{ id: 't1', title: '<b>Untrusted</b> $(rm -rf ~)', status: 'open', priority: 'high' }] }
}
const disconnected: Result<ConnectionView> = { ok: true, data: { state: 'disconnected' } }
const connected: Result<ConnectionView> = {
  ok: true,
  data: { state: 'connected', project: { id: 'p1', name: 'Demo Project' }, credential: 'keyring', connectedAt: '2026-12-15T00:00:00Z', verified: true }
}
const text = (view: { tree(): unknown }) => JSON.stringify(view.tree())

test('shows not-connected state, labelled sample tasks and host summary', async () => {
  const host = mockHost({ requests: { 'app.status': () => status, 'tasks.list': () => page, 'connection.status': () => disconnected } })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(view.find({ text: 'These are sample tasks. Nothing is sent to Resolflow Cloud yet.' }))
  // Untrusted task text reaches Orca's components unchanged, as a plain string prop
  // (components have no HTML rendering), never as markup or a command.
  assert.ok(text(view).includes(JSON.stringify('<b>Untrusted</b> $(rm -rf ~)')))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('connect: field is masked and cleared, token never shown, project appears', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status,
      'tasks.list': () => page,
      'connection.status': () => disconnected,
      'connection.connect': (input) => {
        sent.push(input)
        return connected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('"password"'), 'token input is a password field')
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.deepEqual(sent, [{ token: TOKEN, remember: true }])
  assert.equal(view.find({ label: 'Project token' }), null, 'form replaced by the connected card')
  assert.ok(view.find({ text: 'Demo Project' }))
  assert.ok(view.find({ text: 'Connected' }))
  assert.ok(!text(view).includes(TOKEN), 'token is not left anywhere in the panel')
  await view.unmount()
})

test('connect failure shows a recovery message, not a success', async () => {
  const host = mockHost({
    requests: {
      'app.status': () => status,
      'tasks.list': () => page,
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
  const noKeyring: Result<AppStatus> = { ok: true, data: { ...(status.ok ? status.data : ({} as AppStatus)), host: { api: { major: 1, minor: 10 }, features: {}, secretProtection: 'unavailable' } as HostCapabilities } }
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => noKeyring,
      'tasks.list': () => page,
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

test('connected panel offers disconnect, which returns to the form', async () => {
  let current = connected
  const host = mockHost({
    requests: {
      'app.status': () => status,
      'tasks.list': () => page,
      'connection.status': () => current,
      'connection.disconnect': () => {
        current = disconnected
        return disconnected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Demo Project' }))
  await view.press({ text: 'Disconnect' })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.equal(view.find({ text: 'Demo Project' }), null)
  await view.unmount()
})

test('worker failure shows an error with a working retry', async () => {
  let fail = true
  const host = mockHost({
    requests: {
      'app.status': () => {
        if (fail) throw Object.assign(new Error('x'), { code: 'action_failed' })
        return status
      },
      'tasks.list': () => page,
      'connection.status': () => disconnected
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'The Resolflow plugin could not load. Try again.' }))
  fail = false
  await view.press({ text: 'Retry' })
  assert.equal(view.find({ text: 'The Resolflow plugin could not load. Try again.' }), null)
  await view.unmount()
})
