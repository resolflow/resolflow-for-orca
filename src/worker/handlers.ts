// SPDX-License-Identifier: Apache-2.0
// Request handlers, written against small injected dependencies so they test in plain Node.
import { CloudError } from '../connector/client.ts'
import { detectCapabilities, type HostProbe } from '../host/capabilities.ts'
import type { AppStatus, ConnectionView, RequestName, TaskListPage, TaskView } from '../protocol/requests.ts'
import { objectInput, optionalString, requiredString, ValidationError } from '../protocol/validate.ts'
import { isPlausibleToken } from '../security/credentials.ts'
import { fail, ok, type Result } from '../shared/result.ts'
import type { ConnectionManager } from './connection.ts'
import type { Handler } from './router.ts'
import type { TaskReader } from './tasks.ts'

export const PLUGIN_VERSION = '0.1.0'

export type HandlerDeps = { probe: HostProbe; connection: ConnectionManager; tasks: TaskReader }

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

export function createHandlers({ probe, connection, tasks }: HandlerDeps): Record<RequestName, Handler> {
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
    }
  }
}
