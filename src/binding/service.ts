// SPDX-License-Identifier: Apache-2.0
// Task ↔ local workspace binding (FR-05/FR-06).
//
// Rules this file enforces:
// - Every mutation starts with a person's click in the panel and is re-checked here: the
//   connection is current, Cloud still returns the task for this project (fresh, not cached), and
//   the Orca target is a local workspace/project Orca lists right now.
// - One operation per task at a time (single-flight). A second click while one runs gets `busy`.
// - Worktree creation persists an `executing` receipt before calling Orca. If the outcome is not
//   known (timeout, worker stopped), the receipt becomes `unknown` and the person must reconcile:
//   we look for the worktree by its approved name and adopt it, or report it missing. We never
//   create a replacement automatically and never delete, reset or remove anything to compensate.
// - Unlink only forgets the mapping; the worktree stays.
import { CloudError } from '../connector/client.ts'
import { HostError, type LocalWorkspace, type LocalWorkspaces, type WorkspaceHost } from '../host/workspaces.ts'
import { isSafeWorktreeName } from '../security/names.ts'
import type { ConnectionManager } from '../worker/connection.ts'
import type { TaskReader } from '../worker/tasks.ts'
import { HOST_LOCAL, StoreVersionError, type Binding, type BindingStore, type OperationPhase, type PendingOperation } from './store.ts'

export type BindingErrorCode = 'busy' | 'conflict' | 'not_found' | 'invalid_input' | 'disconnected' | 'cancelled' | 'network' | 'unsupported'

export class BindingError extends Error {
  readonly code: BindingErrorCode
  constructor(code: BindingErrorCode, message: string) {
    super(message)
    this.name = 'BindingError'
    this.code = code
  }
}

export type BindingView = {
  taskId: string
  /** linked: Orca lists the workspace now; missing: it does not (removed, or no longer local). */
  binding: {
    workspaceKey: string
    name: string | null
    branch: string | null
    projectName: string | null
    origin: Binding['origin']
    state: 'linked' | 'missing'
    linkedAt: string
  } | null
  /** An unfinished worktree creation for this task. */
  operation: { phase: OperationPhase; name: string; startedAt: string; errorCode?: string } | null
}

export type LocalWorkspaceChoice = LocalWorkspace & { boundTaskId: string | null }
export type LocalChoices = Omit<LocalWorkspaces, 'workspaces'> & { workspaces: LocalWorkspaceChoice[] }

/** Host error codes after which Orca certainly did not create anything. */
const DEFINITE_FAILURE = new Set(['capability_denied', 'consent_required', 'not_permitted', 'invalid_params', 'invalid_request', 'unknown_method', 'rate_limited', 'conflict', 'unavailable'])

export type BindingDeps = {
  store: BindingStore
  host: WorkspaceHost
  connection: ConnectionManager
  tasks: TaskReader
  now?: () => Date
  newId?: () => string
}

/** Does this Orca workspace look like the one created under `name`? */
export function matchesCreated(workspace: LocalWorkspace, orcaProjectId: string, name: string): boolean {
  if (workspace.kind !== 'worktree' || workspace.projectId !== orcaProjectId) return false
  const branch = workspace.branch ?? ''
  return workspace.name === name || branch === name || branch.endsWith(`/${name}`)
}

export function createBindingService({ store, host, connection, tasks, now = () => new Date(), newId = () => crypto.randomUUID() }: BindingDeps) {
  const inFlight = new Set<string>()

  /** Single-flight per task. */
  async function exclusive<T>(taskId: string, work: () => Promise<T>): Promise<T> {
    if (inFlight.has(taskId)) throw new BindingError('busy', 'Another action for this task is still running')
    inFlight.add(taskId)
    try {
      return await work()
    } finally {
      inFlight.delete(taskId)
    }
  }

  async function currentProjectId(): Promise<string> {
    const view = await connection.status()
    if (view.state === 'disconnected') throw new BindingError('disconnected', 'Connect a Resolflow project first')
    return view.project.id
  }

  /** Fresh Cloud check before any mutation: the task exists in this project and Cloud answered now. */
  async function revalidate(taskId: string): Promise<{ projectId: string; generation: number }> {
    const generation = connection.generation
    const projectId = await currentProjectId()
    const view = await tasks.get(taskId, true)
    if (view.stale) throw new BindingError('network', 'Resolflow Cloud could not be reached to confirm this task')
    if (connection.generation !== generation) throw new BindingError('cancelled', 'The connection changed')
    return { projectId, generation }
  }

  function stillCurrent(generation: number): void {
    if (connection.generation !== generation) throw new BindingError('cancelled', 'The connection changed')
  }

  async function describe(projectId: string, taskId: string, local?: LocalWorkspaces): Promise<BindingView> {
    const { binding, operation } = await store.get(projectId, taskId)
    let bindingView: BindingView['binding'] = null
    if (binding) {
      const list = local ?? (await host.listLocal())
      const found = list.workspaces.find((w) => w.key === binding.workspaceKey) ?? null
      if (found) await store.touch(projectId, taskId, now().toISOString())
      bindingView = {
        workspaceKey: binding.workspaceKey,
        name: found?.name ?? null,
        branch: found?.branch ?? null,
        projectName: found?.projectName ?? null,
        origin: binding.origin,
        state: found ? 'linked' : 'missing',
        linkedAt: binding.linkedAt
      }
    }
    // An `executing` receipt with no call running here means the worker stopped mid-call.
    const phase = operation && operation.phase === 'executing' && !inFlight.has(taskId) ? 'unknown' : operation?.phase
    const operationView = operation && phase
      ? { phase, name: operation.name, startedAt: operation.createdAt, ...(operation.errorCode ? { errorCode: operation.errorCode } : {}) }
      : null
    return { taskId, binding: bindingView, operation: operationView }
  }

  async function adopt(projectId: string, operation: PendingOperation, workspace: LocalWorkspace): Promise<void> {
    const result = await store.saveBinding({
      schemaVersion: 1,
      cloudProjectId: projectId,
      taskId: operation.taskId,
      hostId: HOST_LOCAL,
      workspaceKey: workspace.key,
      orcaProjectId: operation.orcaProjectId,
      origin: 'plugin',
      linkedAt: now().toISOString(),
      lastVerifiedAt: now().toISOString()
    })
    if (!result.saved) {
      await store.saveOperation({ ...operation, phase: 'failed', errorCode: 'conflict', updatedAt: now().toISOString() })
      throw new BindingError('conflict', 'That workspace is already linked to another task')
    }
  }

  return {
    async view(taskId: string): Promise<BindingView> {
      return describe(await currentProjectId(), taskId)
    },

    /** Local projects and workspaces for the picker; workspaces bound to other tasks are marked. */
    async choices(): Promise<LocalChoices> {
      const projectId = await currentProjectId()
      const local = await host.listLocal()
      const bound = new Map((await store.bindingsFor(projectId)).map((b) => [b.workspaceKey, b.taskId]))
      return { ...local, workspaces: local.workspaces.map((w) => ({ ...w, boundTaskId: bound.get(w.key) ?? null })) }
    },

    /** Links an existing local workspace the person picked. */
    link(taskId: string, workspaceKey: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const { projectId, generation } = await revalidate(taskId)
        const local = await host.listLocal()
        const workspace = local.workspaces.find((w) => w.key === workspaceKey)
        if (!workspace) throw new BindingError('not_found', 'Orca does not list that workspace on this computer')
        const { binding, operation } = await store.get(projectId, taskId)
        if (operation && operation.phase !== 'failed') throw new BindingError('conflict', 'Finish checking the worktree that was being created first')
        if (binding && binding.workspaceKey !== workspaceKey && local.workspaces.some((w) => w.key === binding.workspaceKey)) {
          throw new BindingError('conflict', 'This task is already linked to another workspace. Unlink it first.')
        }
        stillCurrent(generation)
        const result = await store.saveBinding({
          schemaVersion: 1,
          cloudProjectId: projectId,
          taskId,
          hostId: HOST_LOCAL,
          workspaceKey: workspace.key,
          orcaProjectId: workspace.projectId,
          origin: 'linked',
          linkedAt: now().toISOString(),
          lastVerifiedAt: now().toISOString()
        })
        if (!result.saved) throw new BindingError('conflict', 'That workspace is already linked to another task')
        return describe(projectId, taskId, local)
      })
    },

    /** Creates a new Git worktree in a local project the person picked, under a name they approved. */
    create(taskId: string, orcaProjectId: string, name: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        if (!isSafeWorktreeName(name)) throw new BindingError('invalid_input', 'Use letters, numbers, dots, dashes or underscores (up to 60)')
        const { projectId, generation } = await revalidate(taskId)
        const { binding, operation } = await store.get(projectId, taskId)
        const local = await host.listLocal()
        if (binding && local.workspaces.some((w) => w.key === binding.workspaceKey)) {
          throw new BindingError('conflict', 'This task is already linked to a workspace')
        }
        if (operation && operation.phase !== 'failed') throw new BindingError('conflict', 'A worktree for this task may already exist. Check it first.')
        const project = local.projects.find((p) => p.id === orcaProjectId)
        if (!project) throw new BindingError('not_found', 'Orca does not list that project on this computer')
        if (project.kind !== 'git') throw new BindingError('unsupported', 'Worktrees need a Git project')
        const existing = local.workspaces.find((w) => matchesCreated(w, orcaProjectId, name))
        if (existing) throw new BindingError('conflict', `A workspace named ${name} already exists. Link it instead.`)
        stillCurrent(generation)

        const startedAt = now().toISOString()
        const receipt: PendingOperation = {
          schemaVersion: 1,
          id: newId(),
          kind: 'create-workspace',
          cloudProjectId: projectId,
          taskId,
          orcaProjectId,
          name,
          phase: 'executing',
          createdAt: startedAt,
          updatedAt: startedAt
        }
        await store.saveOperation(receipt)

        let createdKey: string | null = null
        let errorCode: string | null = null
        try {
          createdKey = await host.workspaceKey((await host.createWorktree(orcaProjectId, name)).workspaceId)
        } catch (error) {
          errorCode = error instanceof HostError ? error.code : 'action_failed'
        }

        // Find the new row as `workspace.list` names it: by returned id, else by approved name.
        const after = await host.listLocal().catch(() => null)
        const found =
          after?.workspaces.find((w) => w.key === createdKey) ?? after?.workspaces.find((w) => matchesCreated(w, orcaProjectId, name)) ?? null
        if (found) {
          await adopt(projectId, receipt, found)
          return describe(projectId, taskId, after ?? undefined)
        }
        const phase: OperationPhase = errorCode && DEFINITE_FAILURE.has(errorCode) ? 'failed' : 'unknown'
        await store.saveOperation({ ...receipt, phase, errorCode: errorCode ?? 'not_listed', updatedAt: now().toISOString() })
        return describe(projectId, taskId, after ?? undefined)
      })
    },

    /**
     * Settles an `unknown` creation: adopt the worktree if Orca lists it under the approved name,
     * otherwise mark it failed so the person can decide to create again. Never creates.
     */
    reconcile(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        const { operation } = await store.get(projectId, taskId)
        if (!operation) return describe(projectId, taskId)
        const local = await host.listLocal()
        const found = local.workspaces.find((w) => matchesCreated(w, operation.orcaProjectId, operation.name))
        if (found) await adopt(projectId, operation, found)
        else await store.saveOperation({ ...operation, phase: 'failed', errorCode: operation.errorCode ?? 'not_listed', updatedAt: now().toISOString() })
        return describe(projectId, taskId, local)
      })
    },

    /** Forgets a failed creation receipt. */
    dismiss(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        const { operation } = await store.get(projectId, taskId)
        if (operation && operation.phase !== 'failed') throw new BindingError('conflict', 'Check the worktree first')
        await store.removeOperation(projectId, taskId)
        return describe(projectId, taskId)
      })
    },

    /** Shows the linked workspace in Orca. A missing one is reported, never recreated. */
    open(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        const local = await host.listLocal()
        const view = await describe(projectId, taskId, local)
        if (!view.binding) throw new BindingError('not_found', 'This task is not linked to a workspace')
        if (view.binding.state === 'missing') return view
        // Removed between the list and the call: report missing, never recreate.
        if (!(await host.open(view.binding.workspaceKey))) return describe(projectId, taskId)
        return view
      })
    },

    /** Forgets the link. The workspace and its files stay as they are. */
    unlink(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        await store.removeBinding(projectId, taskId)
        return describe(projectId, taskId)
      })
    }
  }
}

export type BindingService = ReturnType<typeof createBindingService>

/** Maps service/host/Cloud failures to the panel's error codes. */
export function bindingErrorCode(error: unknown): string | null {
  if (error instanceof BindingError) return error.code === 'busy' ? 'conflict' : error.code
  if (error instanceof HostError) return error.code === 'capability_denied' || error.code === 'not_permitted' || error.code === 'consent_required' ? 'capability_denied' : error.code === 'timeout' ? 'timeout' : 'unknown'
  if (error instanceof CloudError) return error.code
  if (error instanceof StoreVersionError) return 'conflict'
  return null
}
