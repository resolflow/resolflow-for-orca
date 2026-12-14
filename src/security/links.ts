// SPDX-License-Identifier: Apache-2.0
// Links the panel may open in the browser. Built from a fixed origin and validated ids only:
// never from a URL that came from Cloud, task text or the user. No credentials or query data
// beyond the ids, and opened only from a user gesture (shell.openExternal is panel-only).
export const APP_ORIGIN = 'https://app.resolflow.ai'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UTM = 'utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch'

/**
 * The verified task route (2026-12-15) is /workspaces/{workspace}/projects/{project}?taskId={task}.
 * MCP does not expose the workspace id yet (INT-001), so without it we open the dashboard.
 */
export function taskLink(ids: { workspaceId?: string | null; projectId: string; taskId: string }): string {
  if (ids.workspaceId && UUID.test(ids.workspaceId) && UUID.test(ids.projectId) && UUID.test(ids.taskId)) {
    return `${APP_ORIGIN}/workspaces/${ids.workspaceId}/projects/${ids.projectId}?taskId=${ids.taskId}&${UTM}`
  }
  return `${APP_ORIGIN}/dashboard?${UTM}`
}

/** Last line of defence before shell.openExternal: only our origin, https, no credentials. */
export function isTrustedLink(link: string): boolean {
  try {
    const url = new URL(link)
    return url.protocol === 'https:' && url.origin === APP_ORIGIN && !url.username && !url.password
  } catch {
    return false
  }
}
