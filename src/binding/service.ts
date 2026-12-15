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
// - Agents (FR-07/FR-08): launch only after the person confirms the agent's own Resolflow MCP
//   setup; the prompt carries the verified task and project ids only. A running session is
//   focused, a stopped one with a known session id is resumed, never a second launch on top.
//   Local runtime state is shown next to Cloud state and never written to Cloud: this plugin's
//   Cloud client can only call read tools.
import { CloudError } from '../connector/client.ts'
import { isSupportedAgent, taskPrompt, type AgentHost, type AgentId, type AgentRow } from '../host/agents.ts'
import { HostError, type LocalWorkspace, type LocalWorkspaces, type WorkspaceHost } from '../host/workspaces.ts'
import { isSafeWorktreeName } from '../security/names.ts'
import type { ConnectionManager } from '../worker/connection.ts'
import type { TaskReader } from '../worker/tasks.ts'
import { HOST_LOCAL, OPAQUE, StoreVersionError, type Binding, type BindingStore, type OperationPhase, type PendingOperation } from './store.ts'

export type BindingErrorCode = 'busy' | 'conflict' | 'not_found' | 'invalid_input' | 'disconnected' | 'cancelled' | 'network' | 'unsupported'

export class BindingError extends Error {
  readonly code: BindingErrorCode
  constructor(code: BindingErrorCode, message: string) {
    super(message)
    this.name = 'BindingError'
    this.code = code
  }
}

/** Local runtime status. Not Cloud status: it never changes the task in Resolflow. */
export type LocalState = 'not_linked' | 'idle' | 'launching' | 'running' | 'waiting' | 'ended' | 'failed' | 'unknown'

export type LocalView = {
  state: LocalState
  agent?: AgentId
  /** What Orca reports for the agent: working, blocked, waiting or done (its turn ended). */
  agentState?: AgentRow['state']
  since?: string
  canLaunch: boolean
  canFocus: boolean
  canResume: boolean
  /** Why the state is unknown (e.g. capability_denied when agent access is not granted). */
  reason?: string
}

/**
 * Orca lists a new agent's terminal a moment after agent.launch returns (seen on 1.4.310: about a
 * second). Until then an unlisted terminal of a fresh start counts as starting, not ended.
 */
export const LAUNCH_GRACE_MS = 60_000

/** Cloud statuses where starting an agent makes no sense. */
const CLOSED_STATUSES = new Set(['done', 'completed', 'cancelled', 'canceled', 'archived'])

export type BindingView = {
  taskId: string
  local: LocalView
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
  operation: { kind: PendingOperation['kind']; phase: OperationPhase; name: string; startedAt: string; errorCode?: string } | null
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
  /** Absent: agent features are off (tests of binding alone). */
  agents?: AgentHost
  now?: () => Date
  newId?: () => string
}

/** Does this Orca workspace look like the one created under `name`? */
export function matchesCreated(workspace: LocalWorkspace, orcaProjectId: string, name: string): boolean {
  if (workspace.kind !== 'worktree' || workspace.projectId !== orcaProjectId) return false
  // Orca may prefix the branch with the Git user (`resolflow-dev/rf-…`): one segment only.
  const branch = workspace.branch ?? ''
  return workspace.name === name || branch === name || (branch.endsWith(`/${name}`) && branch.indexOf('/') === branch.length - name.length - 1)
}

export function createBindingService({ store, host, connection, tasks, agents, now = () => new Date(), newId = () => crypto.randomUUID() }: BindingDeps) {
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
  async function revalidate(taskId: string): Promise<{ projectId: string; generation: number; status: string }> {
    const generation = connection.generation
    const projectId = await currentProjectId()
    const view = await tasks.get(taskId, true)
    if (view.stale) throw new BindingError('network', 'Resolflow Cloud could not be reached to confirm this task')
    if (connection.generation !== generation) throw new BindingError('cancelled', 'The connection changed')
    return { projectId, generation, status: String(view.task?.status ?? '') }
  }

  type Snapshot = Awaited<ReturnType<WorkspaceHost['snapshot']>>

  /** Agents in the bound workspace, or an error code when Orca will not say. */
  async function agentRows(orcaId: string): Promise<AgentRow[] | { error: string }> {
    if (!agents) return { error: 'unsupported' }
    try {
      return await agents.list(orcaId)
    } catch (error) {
      return { error: error instanceof HostError ? error.code : 'action_failed' }
    }
  }

  async function localView(
    projectId: string,
    taskId: string,
    binding: Binding | null,
    found: boolean,
    operation: PendingOperation | null,
    phase: OperationPhase | undefined,
    snap: Snapshot
  ): Promise<LocalView> {
    const none = { canLaunch: false, canFocus: false, canResume: false }
    if (!binding || !found) return { state: 'not_linked', ...none }
    if (operation?.kind === 'launch-agent') {
      if (phase === 'executing') return { state: 'launching', ...none }
      if (phase === 'unknown') return { state: 'unknown', ...none, reason: operation.errorCode ?? 'unconfirmed' }
    }
    if (operation && operation.kind === 'create-workspace' && phase !== 'failed') return { state: 'unknown', ...none }
    const canStart = !!agents && (!operation || phase === 'failed')
    const failed = operation?.kind === 'launch-agent' && phase === 'failed'
    const session = binding.session
    if (!session) return { state: failed ? 'failed' : 'idle', ...none, canLaunch: canStart, ...(failed ? { reason: operation?.errorCode } : {}) }
    const orcaId = snap.orcaIdOf(binding.workspaceKey)
    const rows = orcaId ? await agentRows(orcaId) : { error: 'not_found' }
    if ('error' in rows) {
      return { state: 'unknown', agent: session.agent, since: session.startedAt, ...none, reason: rows.error }
    }
    const row = rows.find((r) => r.terminalId === session.terminalId)
    if (row) {
      // Learn the agent's own session id once Orca reports it, for a later resume, and remember
      // that Orca has listed this terminal (ends the launch grace period).
      const learned = row.sessionId && row.sessionId !== session.sessionId && /^[A-Za-z0-9_:.-]{1,200}$/.test(row.sessionId)
      if (learned || !session.listedAt) {
        await store.setSession(
          projectId,
          taskId,
          { ...session, ...(learned ? { sessionId: row.sessionId as string } : {}), listedAt: session.listedAt ?? now().toISOString() },
          session
        )
      }
      return {
        state: row.state === 'working' ? 'running' : 'waiting',
        agent: session.agent,
        agentState: row.state,
        since: new Date(row.stateStartedAt || Date.parse(session.startedAt)).toISOString(),
        canLaunch: false,
        canFocus: true,
        canResume: false
      }
    }
    // Our terminal is gone. A running copy of the same session elsewhere still counts as running.
    const elsewhere = session.sessionId ? rows.find((r) => r.sessionId === session.sessionId && r.terminalId) : undefined
    if (elsewhere?.terminalId) {
      await store.setSession(projectId, taskId, { ...session, terminalId: elsewhere.terminalId }, session)
      return { state: elsewhere.state === 'working' ? 'running' : 'waiting', agent: session.agent, agentState: elsewhere.state, since: session.startedAt, canLaunch: false, canFocus: true, canResume: false }
    }
    if (!failed && !session.listedAt && now().getTime() - Date.parse(session.startedAt) < LAUNCH_GRACE_MS) {
      return { state: 'launching', agent: session.agent, since: session.startedAt, canLaunch: false, canFocus: true, canResume: false }
    }
    return {
      state: failed ? 'failed' : 'ended',
      agent: session.agent,
      since: session.startedAt,
      canLaunch: canStart,
      canFocus: false,
      canResume: canStart && !!session.sessionId
    }
  }

  function stillCurrent(generation: number): void {
    if (connection.generation !== generation) throw new BindingError('cancelled', 'The connection changed')
  }

  async function describe(projectId: string, taskId: string, given?: Snapshot): Promise<BindingView> {
    const { binding, operation } = await store.get(projectId, taskId)
    let bindingView: BindingView['binding'] = null
    const snap = binding ? (given ?? (await host.snapshot())) : given
    let found: LocalWorkspace | null = null
    if (binding && snap) {
      found = snap.local.workspaces.find((w) => w.key === binding.workspaceKey) ?? null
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
      ? { kind: operation.kind, phase, name: operation.name, startedAt: operation.createdAt, ...(operation.errorCode ? { errorCode: operation.errorCode } : {}) }
      : null
    const local = snap
      ? await localView(projectId, taskId, (await store.get(projectId, taskId)).binding, !!found, operation, phase, snap)
      : { state: 'not_linked' as const, canLaunch: false, canFocus: false, canResume: false }
    return { taskId, local, binding: bindingView, operation: operationView }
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
        const snap = await host.snapshot()
        const local = snap.local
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
        return describe(projectId, taskId, snap)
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

        // Find the new row by the returned id. Only when Orca's answer was lost (no definite
        // failure) fall back to the approved name, and only for a row that was not there before.
        const after = await host.snapshot().catch(() => null)
        const rows = after?.local.workspaces ?? []
        const before = new Set(local.workspaces.map((w) => w.key))
        const definite = !!errorCode && DEFINITE_FAILURE.has(errorCode)
        const byName = createdKey || definite ? [] : rows.filter((w) => !before.has(w.key) && matchesCreated(w, orcaProjectId, name))
        const found = (createdKey ? rows.find((w) => w.key === createdKey) : null) ?? (byName.length === 1 ? byName[0] : null)
        if (found) {
          await adopt(projectId, receipt, found)
          return describe(projectId, taskId, after ?? undefined)
        }
        const phase: OperationPhase = definite ? 'failed' : 'unknown'
        await store.saveOperation({ ...receipt, phase, errorCode: errorCode ?? (byName.length > 1 ? 'ambiguous' : 'not_listed'), updatedAt: now().toISOString() })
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
        const { binding, operation } = await store.get(projectId, taskId)
        if (!operation) return describe(projectId, taskId)
        const snap = await host.snapshot()
        if (operation.kind === 'launch-agent') {
          // Adopt only an unambiguous match: exactly one agent of that kind that started after we asked.
          const orcaId = binding ? snap.orcaIdOf(binding.workspaceKey) : null
          const rows = orcaId ? await agentRows(orcaId) : { error: 'not_found' }
          const since = Date.parse(operation.createdAt) - 5_000
          const known = new Set(operation.knownTerminals ?? [])
          const candidates = 'error' in rows || !operation.knownTerminals
            ? []
            : rows.filter((r) => r.agent === operation.name && r.terminalId && !known.has(r.terminalId) && r.stateStartedAt >= since)
          if (candidates.length === 1 && isSupportedAgent(operation.name)) {
            await store.setSession(projectId, taskId, { agent: operation.name, terminalId: candidates[0].terminalId as string, startedAt: operation.createdAt, via: 'launch' })
          } else {
            await store.saveOperation({ ...operation, phase: 'failed', errorCode: candidates.length > 1 ? 'ambiguous' : operation.errorCode ?? 'not_listed', updatedAt: now().toISOString() })
          }
          return describe(projectId, taskId, snap)
        }
        const matches = snap.local.workspaces.filter((w) => matchesCreated(w, operation.orcaProjectId, operation.name))
        if (matches.length === 1) await adopt(projectId, operation, matches[0])
        else await store.saveOperation({ ...operation, phase: 'failed', errorCode: matches.length > 1 ? 'ambiguous' : operation.errorCode ?? 'not_listed', updatedAt: now().toISOString() })
        return describe(projectId, taskId, snap)
      })
    },

    /** Forgets a failed creation receipt. */
    dismiss(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        const { operation } = await store.get(projectId, taskId)
        if (operation && operation.phase !== 'failed') throw new BindingError('conflict', 'Check it first')
        await store.removeOperation(projectId, taskId)
        return describe(projectId, taskId)
      })
    },

    /** Shows the linked workspace in Orca. A missing one is reported, never recreated. */
    open(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        const projectId = await currentProjectId()
        const view = await describe(projectId, taskId, await host.snapshot())
        if (!view.binding) throw new BindingError('not_found', 'This task is not linked to a workspace')
        if (view.binding.state === 'missing') return view
        // Removed between the list and the call: report missing, never recreate.
        if (!(await host.open(view.binding.workspaceKey))) return describe(projectId, taskId)
        return view
      })
    },

    /**
     * Starts the chosen agent in the bound workspace with the fixed task prompt. The person must
     * have confirmed that this agent has Resolflow MCP set up for this project: the plugin cannot
     * see or change the agent's configuration and never passes it a token.
     */
    launch(taskId: string, agent: string, setupConfirmed: boolean): Promise<BindingView> {
      return exclusive(taskId, async () => {
        if (!agents) throw new BindingError('unsupported', 'Starting agents is not available')
        if (!isSupportedAgent(agent)) throw new BindingError('unsupported', 'That agent is not supported yet')
        if (!setupConfirmed) throw new BindingError('invalid_input', 'Confirm the agent’s Resolflow setup first')
        const { projectId, generation, status } = await revalidate(taskId)
        if (CLOSED_STATUSES.has(status.toLowerCase())) throw new BindingError('conflict', `The task is ${status} in Resolflow`)
        const snap = await host.snapshot()
        const view = await describe(projectId, taskId, snap)
        if (!view.binding || view.binding.state !== 'linked') throw new BindingError('not_found', 'Link a workspace on this computer first')
        if (view.local.canFocus) throw new BindingError('conflict', 'An agent is already running for this task. Focus it instead.')
        if (!view.local.canLaunch) throw new BindingError('conflict', view.local.state === 'unknown' ? 'Check the last start first' : 'Starting is not possible right now')
        const orcaId = snap.orcaIdOf(view.binding.workspaceKey)
        if (!orcaId) throw new BindingError('not_found', 'Link a workspace on this computer first')
        const prompt = taskPrompt(taskId, projectId)
        // Terminals already open here are never adopted as this launch by a later check.
        const existing = await agentRows(orcaId)
        if ('error' in existing) throw new HostError(existing.error, 'Orca could not list the agents in this workspace')
        const knownTerminals = existing.flatMap((r) => (r.terminalId && OPAQUE.test(r.terminalId) ? [r.terminalId] : [])).slice(0, 100)
        stillCurrent(generation)

        const startedAt = now().toISOString()
        const receipt: PendingOperation = {
          schemaVersion: 1,
          id: newId(),
          kind: 'launch-agent',
          cloudProjectId: projectId,
          taskId,
          orcaProjectId: '',
          name: agent,
          phase: 'executing',
          createdAt: startedAt,
          updatedAt: startedAt,
          knownTerminals
        }
        await store.saveOperation(receipt)
        try {
          const { terminalId } = await agents.launch(orcaId, agent, prompt)
          await store.setSession(projectId, taskId, { agent, terminalId, startedAt, via: 'launch' })
        } catch (error) {
          const code = error instanceof HostError ? error.code : 'action_failed'
          const phase: OperationPhase = DEFINITE_FAILURE.has(code) ? 'failed' : 'unknown'
          await store.saveOperation({ ...receipt, phase, errorCode: code, updatedAt: now().toISOString() })
        }
        return describe(projectId, taskId)
      })
    },

    /** Shows the running agent's terminal. */
    focus(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        if (!agents) throw new BindingError('unsupported', 'Agents are not available')
        const projectId = await currentProjectId()
        const view = await describe(projectId, taskId)
        const { binding } = await store.get(projectId, taskId)
        if (!view.local.canFocus || !binding?.session) throw new BindingError('not_found', 'No running agent for this task')
        await agents.focus(binding.session.terminalId)
        return view
      })
    },

    /** Resumes the task's stopped agent session by its verified session id. Never a fresh launch. */
    resume(taskId: string): Promise<BindingView> {
      return exclusive(taskId, async () => {
        if (!agents) throw new BindingError('unsupported', 'Agents are not available')
        const { projectId, generation } = await revalidate(taskId)
        const snap = await host.snapshot()
        const view = await describe(projectId, taskId, snap)
        const { binding } = await store.get(projectId, taskId)
        const session = binding?.session
        if (view.local.canFocus) throw new BindingError('conflict', 'The agent is still running. Focus it instead.')
        if (!view.local.canResume || !binding || !session?.sessionId) throw new BindingError('not_found', 'There is no stopped session to resume')
        const orcaId = snap.orcaIdOf(binding.workspaceKey)
        if (!orcaId) throw new BindingError('not_found', 'Link a workspace on this computer first')
        stillCurrent(generation)
        const resumed = await agents.resume(orcaId, session.agent, session.sessionId)
        const { listedAt: _seen, ...rest } = session
        await store.setSession(projectId, taskId, { ...rest, terminalId: resumed.terminalId, startedAt: now().toISOString(), via: 'resume' })
        return describe(projectId, taskId)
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
