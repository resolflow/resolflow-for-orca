// SPDX-License-Identifier: Apache-2.0
// The panel <-> worker contract, declared once: the panel and the worker both import this file.
// Names here are internal to the plugin; they are not Orca methods or Resolflow Cloud endpoints.
import type { Result } from '../shared/result.ts'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { ConnectionView } from '../worker/connection.ts'
import type { TaskDetail, TaskSummary } from '../connector/dto.ts'

export type { ConnectionView, TaskDetail, TaskSummary }

export type TaskListPage = {
  tasks: TaskSummary[]
  nextCursor: string | null
  /** When Cloud produced this page (ms since epoch). */
  fetchedAt: number
  /** True when Cloud could not be reached and this is the last page we had. */
  stale: boolean
}

export type TaskView = {
  task: TaskDetail
  link: string
  /** True when `link` opens the task itself; false when it opens the dashboard (no workspace id yet). */
  deepLink: boolean
  /** The connected project's name, for the "choose this project" hint. */
  projectName: string
  fetchedAt: number
  stale: boolean
}

export type AppStatus = {
  pluginVersion: string
  host: HostCapabilities
  connection: ConnectionView
}

/** Every request the worker answers. Anything else is refused with `unknown_method`. */
export const REQUEST_NAMES = [
  'app.status',
  'tasks.list',
  'tasks.get',
  'connection.status',
  'connection.connect',
  'connection.disconnect'
] as const
export type RequestName = (typeof REQUEST_NAMES)[number]

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginRequests {
    /** Plugin version, detected host capabilities and connection state. */
    'app.status': { output: Result<AppStatus> }
    /** One bounded page of the connected project's tasks (read-only). `refresh` skips the cache. */
    'tasks.list': { input: { cursor?: string; refresh?: boolean }; output: Result<TaskListPage> }
    /** One task of the connected project, with a trusted link to open it in Resolflow. */
    'tasks.get': { input: { id: string; refresh?: boolean }; output: Result<TaskView> }
    /** Current connection; `verify` re-checks the token and project with Cloud. */
    'connection.status': { input: { verify?: boolean }; output: Result<ConnectionView> }
    /**
     * Validates a project token with Cloud, then stores it (OS keyring when `remember` and
     * available, otherwise memory only). The token is never sent back to the panel.
     */
    'connection.connect': { input: { token: string; remember: boolean }; output: Result<ConnectionView> }
    /** Forgets the token and connection metadata. */
    'connection.disconnect': { output: Result<ConnectionView> }
  }
}
