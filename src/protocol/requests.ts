// SPDX-License-Identifier: Apache-2.0
// The panel <-> worker contract, declared once: the panel and the worker both import this file.
// Names here are internal to the plugin; they are not Orca methods or Resolflow Cloud endpoints.
import type { Result } from '../shared/result.ts'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { ConnectionView } from '../worker/connection.ts'
import type { TaskDetail, TaskPlaybook, TaskSummary } from '../connector/dto.ts'
import type { BindingView, LocalChoices } from '../binding/service.ts'

export type { BindingView, ConnectionView, LocalChoices, TaskDetail, TaskPlaybook, TaskSummary }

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
  /** The connected project's id (from the verified token). */
  projectId: string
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
  'connection.disconnect',
  'workspaces.choices',
  'binding.get',
  'binding.link',
  'binding.create',
  'binding.reconcile',
  'binding.dismiss',
  'binding.open',
  'binding.unlink',
  'agent.launch',
  'agent.focus',
  'agent.resume'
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
    /** Local Orca projects and workspaces (this computer only, no paths) for the binding picker. */
    'workspaces.choices': { output: Result<LocalChoices> }
    /** The task's local workspace link and any unfinished worktree creation. */
    'binding.get': { input: { taskId: string }; output: Result<BindingView> }
    /** Links an existing local workspace the person picked to the task. */
    'binding.link': { input: { taskId: string; workspaceKey: string }; output: Result<BindingView> }
    /** Creates a Git worktree in a local project under an approved name and links it. */
    'binding.create': { input: { taskId: string; projectId: string; name: string }; output: Result<BindingView> }
    /** Settles a creation whose outcome is unknown, without creating anything. */
    'binding.reconcile': { input: { taskId: string }; output: Result<BindingView> }
    /** Forgets a failed creation receipt. */
    'binding.dismiss': { input: { taskId: string }; output: Result<BindingView> }
    /** Shows the linked workspace in Orca. */
    'binding.open': { input: { taskId: string }; output: Result<BindingView> }
    /** Forgets the link; the workspace stays. */
    'binding.unlink': { input: { taskId: string }; output: Result<BindingView> }
    /**
     * Starts a supported agent in the task's workspace with a fixed prompt holding the task and
     * project ids only. `setupConfirmed`: the person confirmed the agent's own Resolflow MCP setup.
     */
    'agent.launch': { input: { taskId: string; agent: string; setupConfirmed: boolean }; output: Result<BindingView> }
    /** Shows the task's running agent terminal. */
    'agent.focus': { input: { taskId: string }; output: Result<BindingView> }
    /** Resumes the task's stopped agent session by its recorded session id. */
    'agent.resume': { input: { taskId: string }; output: Result<BindingView> }
  }
}
