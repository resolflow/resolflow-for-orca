// SPDX-License-Identifier: Apache-2.0
// `orca plugin check` / `orca plugin shot --scenario` renders of the panel with real captured data.
import { defineCheck, type MockRequests } from 'orca/testing'
import { DEMO_SNAPSHOT } from './demo-snapshot.ts'

const answer = (key: string) => () => DEMO_SNAPSHOT[key] as never
const PROJECT = 'a2b3ab62-ff4f-46eb-8568-e51b45f42b55'
const FEATURE = '408540b7-b739-40cb-bd6c-d7e31885feab'
const BUG = 'ba52d047-be62-4a50-ac2a-e64769ea5938'

const requests: MockRequests = {
  'app.status': answer('app.status'),
  'connection.status': answer('connection.status'),
  'tasks.list': answer('tasks.list'),
  'workspaces.choices': answer('workspaces.choices'),
  'tasks.get': (input: { id: string }) => DEMO_SNAPSHOT[`tasks.get:${input.id}`] as never,
  'binding.get': (input: { taskId: string }) => DEMO_SNAPSHOT[`binding.get:${input.taskId}`] as never
}

/** The feature task before anyone started on it: no worktree, no agent. */
const notStarted: MockRequests = {
  ...requests,
  'tasks.get': () => DEMO_SNAPSHOT[`tasks.get:${FEATURE}`] as never,
  'binding.get': () =>
    ({ ok: true, data: { taskId: FEATURE, local: { state: 'not_linked', canLaunch: false, canFocus: false, canResume: false }, binding: null, operation: null } }) as never
}
const disconnected: MockRequests = { ...requests, 'connection.status': () => ({ ok: true, data: { state: 'disconnected' } }) as never }

export default defineCheck({
  list: { requests },
  feature: { requests, persisted: { plugin: { lastOpened: { projectId: PROJECT, taskId: FEATURE } } } },
  bug: { requests, persisted: { plugin: { lastOpened: { projectId: PROJECT, taskId: BUG } } } },
  start: { requests: notStarted, persisted: { plugin: { lastOpened: { projectId: PROJECT, taskId: FEATURE } } } },
  connect: { requests: disconnected }
})
