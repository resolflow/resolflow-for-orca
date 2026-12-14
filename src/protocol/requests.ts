// SPDX-License-Identifier: Apache-2.0
// The panel <-> worker contract, declared once: the panel and the worker both import this file.
// Names here are internal to the plugin; they are not Orca methods or Resolflow Cloud endpoints.
import type { Result } from '../shared/result.ts'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { ConnectionView } from '../worker/connection.ts'

export type { ConnectionView }

export type TaskSummary = {
  id: string
  title: string
  /** Raw Cloud status, never remapped. */
  status: string
  priority: string | null
}

export type TaskListPage = {
  /** `fixture` until the Cloud connector lands (ORCA-003/004); the panel labels it. */
  source: 'fixture' | 'cloud'
  tasks: TaskSummary[]
  nextCursor: string | null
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
    /** One bounded page of tasks. */
    'tasks.list': { input: { cursor?: string }; output: Result<TaskListPage> }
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
