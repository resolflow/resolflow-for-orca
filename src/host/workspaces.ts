// SPDX-License-Identifier: Apache-2.0
// Orca workspace adapter: the only place that calls Orca's project/workspace methods.
//
// Policy (02-ARCHITECTURE-SRS §6):
// - Local desktop only. A row counts as local only when Orca records `hostId: 'local'` and its
//   path is not a Windows WSL share. SSH, paired runtimes, rows with no recorded host and anything
//   ambiguous are left out (fail closed). They are counted, so the panel can say why.
// - Structured host parameters only: nothing here builds a shell command or a path.
// - Paths never leave the worker: the panel gets ids, names and branches.

export type HostCall = (method: string, params: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<unknown>

export type LocalProject = { id: string; name: string; kind: 'git' | 'folder' }

export type LocalWorkspace = {
  /** The id `workspace.list` gives it: what `workspace.open` takes. */
  id: string
  name: string
  kind: 'worktree' | 'folder'
  projectId: string | null
  projectName: string | null
  /** Short branch name (`main`, not `refs/heads/main`), or null for a folder. */
  branch: string | null
}

export type LocalWorkspaces = {
  projects: LocalProject[]
  workspaces: LocalWorkspace[]
  /** Rows left out because they are not on this computer (SSH, runtime, WSL or unknown host). */
  excluded: number
  truncated: boolean
}

/** A failed host call, with Orca's error code (`capability_denied`, `timeout`, ...). */
export class HostError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'HostError'
    this.code = code
  }
}

const WSL_PATH = /^(\\\\|\/\/)wsl(\$|\.localhost)[\\/]/i
const MAX_ROWS = 500

export function isLocalRow(row: { hostId?: unknown; path?: unknown }): boolean {
  return row.hostId === 'local' && typeof row.path === 'string' && !WSL_PATH.test(row.path)
}

export function shortBranch(branch: unknown): string | null {
  if (typeof branch !== 'string' || branch.length === 0) return null
  return branch.replace(/^refs\/heads\//, '').slice(0, 200)
}

function text(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : ''
}

async function call(host: HostCall, method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  try {
    return await host(method, params, signal ? { signal } : undefined)
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'action_failed'
    throw new HostError(code, `Orca could not run ${method}`)
  }
}

export function createWorkspaceHost(host: HostCall) {
  return {
    /** Local projects and workspaces, for the picker. */
    async listLocal(signal?: AbortSignal): Promise<LocalWorkspaces> {
      const [projectAnswer, workspaceAnswer] = await Promise.all([
        call(host, 'project.list', {}, signal),
        call(host, 'workspace.list', {}, signal)
      ])
      const rawProjects = Array.isArray((projectAnswer as { projects?: unknown })?.projects) ? (projectAnswer as { projects: unknown[] }).projects : []
      const rawWorkspaces = Array.isArray((workspaceAnswer as { workspaces?: unknown })?.workspaces)
        ? (workspaceAnswer as { workspaces: unknown[] }).workspaces
        : []
      let excluded = 0
      const projects: LocalProject[] = []
      const projectNames = new Map<string, string>()
      for (const raw of rawProjects.slice(0, MAX_ROWS)) {
        const p = raw as Record<string, unknown>
        if (typeof p?.id !== 'string' || (p.kind !== 'git' && p.kind !== 'folder')) continue
        if (!isLocalRow(p)) {
          excluded += 1
          continue
        }
        if (p.hidden === true) continue
        const name = text(p.name) || 'Untitled project'
        projectNames.set(p.id, name)
        projects.push({ id: p.id, name, kind: p.kind })
      }
      const workspaces: LocalWorkspace[] = []
      for (const raw of rawWorkspaces.slice(0, MAX_ROWS)) {
        const w = raw as Record<string, unknown>
        if (typeof w?.id !== 'string' || (w.kind !== 'worktree' && w.kind !== 'folder')) continue
        if (!isLocalRow(w)) {
          excluded += 1
          continue
        }
        const projectId = typeof w.projectId === 'string' ? w.projectId : null
        workspaces.push({
          id: w.id,
          name: text(w.name) || 'Untitled workspace',
          kind: w.kind,
          projectId,
          projectName: (projectId && projectNames.get(projectId)) || text(w.project) || null,
          branch: shortBranch(w.branch)
        })
      }
      const truncated =
        (projectAnswer as { truncated?: unknown })?.truncated === true ||
        (workspaceAnswer as { truncated?: unknown })?.truncated === true ||
        rawProjects.length > MAX_ROWS ||
        rawWorkspaces.length > MAX_ROWS
      return { projects, workspaces, excluded, truncated }
    },

    /** One local workspace by id, or null when Orca no longer lists it (removed, or not local). */
    async findLocal(workspaceId: string, signal?: AbortSignal): Promise<LocalWorkspace | null> {
      const { workspaces } = await this.listLocal(signal)
      return workspaces.find((w) => w.id === workspaceId) ?? null
    },

    /** Shows the workspace in Orca, as a sidebar click does. */
    async open(workspaceId: string, signal?: AbortSignal): Promise<void> {
      await call(host, 'workspace.open', { workspaceId }, signal)
    },

    /**
     * Creates a new branch and worktree in a local Git project. Orca's own create hooks run as for
     * any create; no agent is started here (launch is a separate, later step).
     */
    async createWorktree(projectId: string, name: string, signal?: AbortSignal): Promise<{ workspaceId: string }> {
      const answer = (await call(host, 'workspace.create', { projectId, hostId: 'local', name }, signal)) as { workspaceId?: unknown }
      if (typeof answer?.workspaceId !== 'string' || answer.workspaceId.length === 0) {
        throw new HostError('action_failed', 'Orca did not return the new workspace id')
      }
      return { workspaceId: answer.workspaceId }
    }
  }
}

export type WorkspaceHost = ReturnType<typeof createWorkspaceHost>
