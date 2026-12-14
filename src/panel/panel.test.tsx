// SPDX-License-Identifier: Apache-2.0
// Mounts the panel with Orca's runtime and checks (`orca plugin test .`).
import { assert, mockHost, mount, test } from 'orca/testing'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { AppStatus, TaskListPage } from '../protocol/requests.ts'
import type { Result } from '../shared/result.ts'
import * as panel from './panel.tsx'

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

test('shows not-connected state, labelled sample tasks and host summary', async () => {
  const host = mockHost({ requests: { 'app.status': () => status, 'tasks.list': () => page } })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(view.find({ text: 'These are sample tasks. Nothing is sent to Resolflow Cloud yet.' }))
  // Untrusted task text reaches Orca's components unchanged, as a plain string prop
  // (components have no HTML rendering), never as markup or a command.
  assert.ok(JSON.stringify(view.tree()).includes(JSON.stringify('<b>Untrusted</b> $(rm -rf ~)')))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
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
      'tasks.list': () => page
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'The Resolflow plugin could not load. Try again.' }))
  fail = false
  await view.press({ text: 'Retry' })
  assert.equal(view.find({ text: 'The Resolflow plugin could not load. Try again.' }), null)
  await view.unmount()
})
