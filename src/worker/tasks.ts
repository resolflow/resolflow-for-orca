// SPDX-License-Identifier: Apache-2.0
// Read-only task access for the connected project. One Cloud call per request, bounded page size,
// and a small cache that belongs to one connection: any connect/disconnect (new generation)
// makes every cached entry unusable, so another project's tasks can never be shown.
import { CloudError } from '../connector/client.ts'
import { parseTaskDetail, parseTaskPage } from '../connector/dto.ts'
import type { TaskListPage, TaskView } from '../protocol/requests.ts'
import { taskLink } from '../security/links.ts'
import type { ConnectionManager } from './connection.ts'

export const PAGE_SIZE = 25
export const FRESH_MS = 60_000
const MAX_ENTRIES = 50

type Entry<T> = { generation: number; at: number; value: T }

const OFFLINE: readonly string[] = ['network', 'timeout', 'rate_limited']

export function createTaskReader(connection: ConnectionManager, now: () => number = Date.now) {
  const cache = new Map<string, Entry<unknown>>()

  function remember<T>(key: string, generation: number, value: T): T {
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string)
    cache.set(key, { generation, at: now(), value })
    return value
  }

  async function cached<T extends { fetchedAt: number; stale: boolean }>(
    key: string,
    refresh: boolean,
    load: Parameters<ConnectionManager['withClient']>[0]
  ): Promise<T> {
    // Another connection's answers are never served; drop them so old task text leaves memory too.
    for (const [k, entry] of cache) if (entry.generation !== connection.generation) cache.delete(k)
    const hit = cache.get(key) as Entry<T> | undefined
    const usable = hit && hit.generation === connection.generation ? hit : undefined
    if (usable && !refresh && now() - usable.at < FRESH_MS) return usable.value
    try {
      const value = (await connection.withClient(load)) as T
      return remember(key, connection.generation, value)
    } catch (error) {
      // Offline: show the last answer for this same connection, clearly marked stale.
      if (usable && error instanceof CloudError && OFFLINE.includes(error.code) && usable.generation === connection.generation) {
        return { ...usable.value, stale: true }
      }
      throw error
    }
  }

  return {
    list(cursor: string | undefined, refresh: boolean): Promise<TaskListPage> {
      return cached<TaskListPage>(`list:${cursor ?? ''}`, refresh, async (client) => {
        const args: Record<string, unknown> = { limit: PAGE_SIZE }
        if (cursor) args.cursor = cursor
        const page = parseTaskPage(await client.callTool('list_tasks', args), PAGE_SIZE)
        return { ...page, fetchedAt: now(), stale: false }
      })
    },

    get(id: string, refresh: boolean): Promise<TaskView> {
      return cached<TaskView>(`task:${id}`, refresh, async (client, project) => {
        const task = parseTaskDetail(await client.callTool('get_task_by_id', { task_id: id }), project.id)
        const link = taskLink({ projectId: project.id, taskId: task.id })
        return { task, link, deepLink: !link.includes('/dashboard?'), projectId: project.id, projectName: project.name, fetchedAt: now(), stale: false }
      })
    }
  }
}

export type TaskReader = ReturnType<typeof createTaskReader>
