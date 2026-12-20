// SPDX-License-Identifier: Apache-2.0
// Request handlers, written against small injected dependencies so they test in plain Node.
import { bindingErrorCode, type BindingService } from '../binding/service.ts'
import { CloudError } from '../connector/client.ts'
import { WORKSPACE_KEY } from '../host/workspaces.ts'
import { detectCapabilities, type HostProbe } from '../host/capabilities.ts'
import type { AppStatus, BindingView, ConnectionView, LocalChoices, RequestName, TaskListPage, TaskView } from '../protocol/requests.ts'
import { objectInput, optionalString, requiredString, ValidationError } from '../protocol/validate.ts'
import { isPlausibleToken } from '../security/credentials.ts'
import { fail, ok, type ErrorCode, type Result } from '../shared/result.ts'
import type { ConnectionManager } from './connection.ts'
import type { Handler } from './router.ts'
import type { TaskReader } from './tasks.ts'

export const PLUGIN_VERSION = '0.1.1'

export type HandlerDeps = { probe: HostProbe; connection: ConnectionManager; tasks: TaskReader; binding: BindingService }

const TASK_ID = { maxLength: 64, pattern: /^[A-Za-z0-9_-]+$/ }
const HOST_ID = { maxLength: 300, pattern: /^[A-Za-z0-9_:.\/-]+$/ }

/** Binding work: expected failures (service, host, Cloud) become data; anything else is a bug. */
async function bindingResult<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await work())
  } catch (error) {
    const code = bindingErrorCode(error)
    if (code) return fail(code as ErrorCode, (error as Error).message)
    throw error
  }
}

function taskIdOf(input: unknown, extra: readonly string[] = []): { fields: Record<string, unknown>; taskId: string } {
  const fields = objectInput(input, ['taskId', ...extra])
  return { fields, taskId: requiredString(fields.taskId, 'taskId', TASK_ID) }
}

/** Expected Cloud failures become data the panel can act on; anything else is a bug. */
async function cloudResult<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await work())
  } catch (error) {
    if (error instanceof CloudError) return fail(error.code, error.message)
    throw error
  }
}

function flag(value: unknown, name: string): boolean {
  if (value === undefined) return false
  if (typeof value !== 'boolean') throw new ValidationError(`${name} must be a boolean`)
  return value
}

export function createHandlers({ probe, connection, tasks, binding }: HandlerDeps): Record<RequestName, Handler> {
  return {
    'app.status': async (input): Promise<Result<AppStatus>> => {
      objectInput(input, [])
      return ok({
        pluginVersion: PLUGIN_VERSION,
        host: await detectCapabilities(probe),
        connection: await connection.status()
      })
    },

    'tasks.list': async (input): Promise<Result<TaskListPage>> => {
      const fields = objectInput(input, ['cursor', 'refresh'])
      const cursor = optionalString(fields.cursor, 'cursor', { maxLength: 512, pattern: /^[A-Za-z0-9+/=_.:-]*$/ })
      return cloudResult(() => tasks.list(cursor || undefined, flag(fields.refresh, 'refresh')))
    },

    'tasks.get': async (input): Promise<Result<TaskView>> => {
      const fields = objectInput(input, ['id', 'refresh'])
      const id = requiredString(fields.id, 'id', { maxLength: 64, pattern: /^[A-Za-z0-9_-]+$/ })
      return cloudResult(() => tasks.get(id, flag(fields.refresh, 'refresh')))
    },

    'connection.status': async (input, { signal }): Promise<Result<ConnectionView>> => {
      const fields = objectInput(input, ['verify'])
      if (fields.verify !== undefined && typeof fields.verify !== 'boolean') throw new ValidationError('verify must be a boolean')
      return cloudResult(() => connection.status({ verify: fields.verify === true, signal }))
    },

    'connection.connect': async (input, { signal }): Promise<Result<ConnectionView>> => {
      const fields = objectInput(input, ['token', 'remember'])
      // Never echo the token: validation messages name the field only.
      if (typeof fields.token !== 'string' || !isPlausibleToken(fields.token.trim())) {
        return fail('invalid_input', 'That does not look like a Resolflow project token')
      }
      if (typeof fields.remember !== 'boolean') throw new ValidationError('remember must be a boolean')
      const token = fields.token.trim()
      return cloudResult(() => connection.connect(token, fields.remember as boolean, signal))
    },

    'connection.disconnect': async (input): Promise<Result<ConnectionView>> => {
      objectInput(input, [])
      return ok(await connection.disconnect())
    },

    'workspaces.choices': async (input): Promise<Result<LocalChoices>> => {
      objectInput(input, [])
      return bindingResult(() => binding.choices())
    },

    'binding.get': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.view(taskIdOf(input).taskId)),

    'binding.link': async (input): Promise<Result<BindingView>> => {
      const { fields, taskId } = taskIdOf(input, ['workspaceKey'])
      const workspaceKey = requiredString(fields.workspaceKey, 'workspaceKey', { maxLength: 40, pattern: WORKSPACE_KEY })
      return bindingResult(() => binding.link(taskId, workspaceKey))
    },

    'binding.create': async (input): Promise<Result<BindingView>> => {
      const { fields, taskId } = taskIdOf(input, ['projectId', 'name'])
      const projectId = requiredString(fields.projectId, 'projectId', HOST_ID)
      // The name is checked by the service (isSafeWorktreeName); here only its type and size.
      const name = requiredString(fields.name, 'name', { maxLength: 60 })
      return bindingResult(() => binding.create(taskId, projectId, name))
    },

    'binding.reconcile': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.reconcile(taskIdOf(input).taskId)),
    'binding.dismiss': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.dismiss(taskIdOf(input).taskId)),
    'binding.open': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.open(taskIdOf(input).taskId)),
    'binding.unlink': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.unlink(taskIdOf(input).taskId)),

    'agent.launch': async (input): Promise<Result<BindingView>> => {
      const { fields, taskId } = taskIdOf(input, ['agent', 'setupConfirmed'])
      const agent = requiredString(fields.agent, 'agent', { maxLength: 20, pattern: /^[a-z0-9-]+$/ })
      return bindingResult(() => binding.launch(taskId, agent, flag(fields.setupConfirmed, 'setupConfirmed')))
    },
    'agent.focus': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.focus(taskIdOf(input).taskId)),
    'agent.resume': async (input): Promise<Result<BindingView>> => bindingResult(() => binding.resume(taskIdOf(input).taskId))
  }
}
