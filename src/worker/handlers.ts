// SPDX-License-Identifier: Apache-2.0
// Request handlers, written against small injected dependencies so they test in plain Node.
import { detectCapabilities, type HostProbe } from '../host/capabilities.ts'
import type { AppStatus, RequestName, TaskListPage } from '../protocol/requests.ts'
import { objectInput, optionalString } from '../protocol/validate.ts'
import { ok, type Result } from '../shared/result.ts'
import { SAMPLE_TASKS } from './fixtures.ts'
import type { Handler } from './router.ts'

export const PLUGIN_VERSION = '0.1.0'

export type HandlerDeps = { probe: HostProbe }

export function createHandlers({ probe }: HandlerDeps): Record<RequestName, Handler> {
  return {
    'app.status': async (input): Promise<Result<AppStatus>> => {
      objectInput(input, [])
      return ok({
        pluginVersion: PLUGIN_VERSION,
        host: await detectCapabilities(probe),
        connection: { state: 'disconnected' }
      })
    },
    'tasks.list': async (input): Promise<Result<TaskListPage>> => {
      const fields = objectInput(input, ['cursor'])
      optionalString(fields.cursor, 'cursor', { maxLength: 200, pattern: /^[\w.:=-]*$/ })
      return ok({ source: 'fixture', tasks: SAMPLE_TASKS.map((task) => ({ ...task })), nextCursor: null })
    }
  }
}
