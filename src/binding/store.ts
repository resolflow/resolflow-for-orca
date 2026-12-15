// SPDX-License-Identifier: Apache-2.0
// Persistent task ↔ workspace mapping and operation receipts, in the plugin's own Orca storage.
//
// What is stored: ids only (Cloud project and task ids, Orca project and workspace ids), the
// worktree name the person approved, and timestamps. Never task text, prompts, tokens, paths or
// terminal output.
//
// Scope: entries are keyed by the Cloud project the verified token belongs to, so a connection
// to another project never sees them. Forward key: project + task + host. Reverse lookup: project +
// workspace, so one workspace cannot silently serve two tasks.
//
// Every write goes through one queue and is awaited before the caller returns, so a worker that is
// stopped right after an answer has already persisted it.
import { WORKSPACE_KEY } from '../host/workspaces.ts'
import type { StorageLike } from '../worker/connection.ts'

export const BINDINGS_KEY = 'bindings.v1'
export const HOST_LOCAL = 'local'

export type Binding = {
  schemaVersion: 1
  cloudProjectId: string
  taskId: string
  hostId: typeof HOST_LOCAL
  /** Digest of Orca's workspace id (`w_` + 32 hex): never Orca's id itself, which may hold a path. */
  workspaceKey: string
  orcaProjectId: string | null
  /** 'plugin' when this plugin created the worktree, 'linked' when the person picked an existing one. */
  origin: 'plugin' | 'linked'
  linkedAt: string
  lastVerifiedAt?: string
  /** The agent this plugin last started or resumed for the task. Local runtime facts only. */
  session?: AgentSession
}

export type AgentSession = {
  agent: 'claude'
  /** Orca's terminal id from agent.launch / agent.resume (opaque, no path). */
  terminalId: string
  /** The agent's own session id once Orca reports it; what agent.resume takes. */
  sessionId?: string
  startedAt: string
  /** When Orca first listed the terminal; before that, a fresh start may simply not be listed yet. */
  listedAt?: string
  /** How it started: a fresh launch or a resume. */
  via: 'launch' | 'resume'
}

export const OPAQUE = /^[A-Za-z0-9_:.-]{1,200}$/
const MAX_KNOWN_TERMINALS = 100

export function isSession(value: unknown): value is AgentSession {
  const v = value as Partial<AgentSession> | null
  return (
    !!v &&
    v.agent === 'claude' &&
    typeof v.terminalId === 'string' &&
    OPAQUE.test(v.terminalId) &&
    (v.sessionId === undefined || (typeof v.sessionId === 'string' && OPAQUE.test(v.sessionId))) &&
    typeof v.startedAt === 'string' &&
    (v.listedAt === undefined || typeof v.listedAt === 'string') &&
    (v.via === 'launch' || v.via === 'resume')
  )
}

export type OperationPhase = 'executing' | 'unknown' | 'failed'

/** An external mutation that has not finished cleanly. Removed once it succeeds. */
export type PendingOperation = {
  schemaVersion: 1
  id: string
  kind: 'create-workspace' | 'launch-agent'
  cloudProjectId: string
  taskId: string
  /** create-workspace: the Orca project. launch-agent: empty. */
  orcaProjectId: string
  /** create-workspace: the approved worktree name. launch-agent: the agent id. */
  name: string
  phase: OperationPhase
  createdAt: string
  updatedAt: string
  /** Orca's error code when it failed or could not be confirmed. */
  errorCode?: string
  /** launch-agent: terminals Orca already listed in the workspace before the launch; never adopted. */
  knownTerminals?: string[]
}

type StoreData = {
  schemaVersion: 1
  bindings: Record<string, Binding>
  operations: Record<string, PendingOperation>
}

/** Stored data written by a newer version of the plugin: we must not overwrite it. */
export class StoreVersionError extends Error {
  constructor() {
    super('Saved workspace links come from a newer plugin version')
    this.name = 'StoreVersionError'
  }
}

export function targetKey(cloudProjectId: string, taskId: string, hostId: string = HOST_LOCAL): string {
  return `${cloudProjectId}:${taskId}:${hostId}`
}

function isBinding(value: unknown): value is Binding {
  const b = value as Partial<Binding> | null
  return (
    !!b &&
    b.schemaVersion === 1 &&
    typeof b.cloudProjectId === 'string' &&
    typeof b.taskId === 'string' &&
    b.hostId === HOST_LOCAL &&
    typeof b.workspaceKey === 'string' &&
    WORKSPACE_KEY.test(b.workspaceKey) &&
    (b.origin === 'plugin' || b.origin === 'linked')
  )
}

function isOperation(value: unknown): value is PendingOperation {
  const o = value as Partial<PendingOperation> | null
  return (
    !!o &&
    o.schemaVersion === 1 &&
    (o.kind === 'create-workspace' || o.kind === 'launch-agent') &&
    typeof o.cloudProjectId === 'string' &&
    typeof o.taskId === 'string' &&
    typeof o.orcaProjectId === 'string' &&
    typeof o.name === 'string' &&
    (o.phase === 'executing' || o.phase === 'unknown' || o.phase === 'failed') &&
    (o.knownTerminals === undefined ||
      (Array.isArray(o.knownTerminals) && o.knownTerminals.length <= MAX_KNOWN_TERMINALS && o.knownTerminals.every((t) => typeof t === 'string' && OPAQUE.test(t))))
  )
}

/** Migration hook: today only version 1 exists; malformed rows are dropped, never guessed at. */
export function readStoreData(value: unknown): StoreData {
  const empty: StoreData = { schemaVersion: 1, bindings: {}, operations: {} }
  if (value === null || value === undefined) return empty
  const v = value as { schemaVersion?: unknown; bindings?: unknown; operations?: unknown }
  if (typeof v !== 'object') return empty
  if (typeof v.schemaVersion === 'number' && v.schemaVersion > 1) throw new StoreVersionError()
  if (v.schemaVersion !== 1) return empty
  const data = empty
  for (const [key, b] of Object.entries((v.bindings as Record<string, unknown>) ?? {})) {
    if (!isBinding(b) || key !== targetKey(b.cloudProjectId, b.taskId, b.hostId)) continue
    // A malformed session costs only the session, never the task↔workspace link.
    if (b.session !== undefined && !isSession(b.session)) delete (b as Partial<Binding>).session
    data.bindings[key] = b
  }
  for (const [key, o] of Object.entries((v.operations as Record<string, unknown>) ?? {})) {
    if (isOperation(o) && key === targetKey(o.cloudProjectId, o.taskId)) data.operations[key] = o
  }
  return data
}

export function createBindingStore(storage: StorageLike) {
  let queue: Promise<unknown> = Promise.resolve()

  async function load(): Promise<StoreData> {
    return readStoreData(await storage.get(BINDINGS_KEY))
  }

  /** Read-modify-write, one at a time. */
  function mutate<T>(change: (data: StoreData) => T): Promise<T> {
    const run = async () => {
      const data = await load()
      const result = change(data)
      await storage.set(BINDINGS_KEY, data as never)
      return result
    }
    const next = queue.then(run, run)
    queue = next.catch(() => undefined)
    return next
  }

  return {
    async get(cloudProjectId: string, taskId: string): Promise<{ binding: Binding | null; operation: PendingOperation | null }> {
      await queue
      const data = await load()
      const key = targetKey(cloudProjectId, taskId)
      return { binding: data.bindings[key] ?? null, operation: data.operations[key] ?? null }
    },

    /** The task (other than `exceptTaskId`) already bound to this workspace in this Cloud project. */
    async taskForWorkspace(cloudProjectId: string, workspaceKey: string, exceptTaskId?: string): Promise<string | null> {
      await queue
      const data = await load()
      for (const b of Object.values(data.bindings)) {
        if (b.cloudProjectId === cloudProjectId && b.workspaceKey === workspaceKey && b.taskId !== exceptTaskId) return b.taskId
      }
      return null
    },

    /** Every binding of a Cloud project, for marking taken workspaces in the picker. */
    async bindingsFor(cloudProjectId: string): Promise<Binding[]> {
      await queue
      const data = await load()
      return Object.values(data.bindings).filter((b) => b.cloudProjectId === cloudProjectId)
    },

    /**
     * Saves a binding. Refuses (returns the other task id) when the workspace already serves
     * another task of the project; the check and the write happen in one step.
     */
    saveBinding(binding: Binding): Promise<{ saved: true } | { saved: false; takenBy: string }> {
      return mutate((data) => {
        for (const b of Object.values(data.bindings)) {
          if (b.cloudProjectId === binding.cloudProjectId && b.workspaceKey === binding.workspaceKey && b.taskId !== binding.taskId) {
            return { saved: false as const, takenBy: b.taskId }
          }
        }
        const key = targetKey(binding.cloudProjectId, binding.taskId, binding.hostId)
        data.bindings[key] = binding
        delete data.operations[key]
        return { saved: true as const }
      })
    },

    /**
     * Records (or clears) the agent session of a bound task; clears a launch receipt.
     * With `expected`, writes only if the stored session is still that one (same terminal and
     * start), so a slow status read never overwrites a newer launch or resume.
     */
    setSession(
      cloudProjectId: string,
      taskId: string,
      session: AgentSession | null,
      expected?: Pick<AgentSession, 'terminalId' | 'startedAt'>
    ): Promise<boolean> {
      if (session && !isSession(session)) return Promise.reject(new TypeError('Orca returned an unexpected agent session'))
      return mutate((data) => {
        const key = targetKey(cloudProjectId, taskId)
        const b = data.bindings[key]
        if (!b) return false
        if (expected && (b.session?.terminalId !== expected.terminalId || b.session?.startedAt !== expected.startedAt)) return false
        if (session) b.session = session
        else delete b.session
        if (data.operations[key]?.kind === 'launch-agent') delete data.operations[key]
        return true
      })
    },

    touch(cloudProjectId: string, taskId: string, at: string): Promise<void> {
      return mutate((data) => {
        const b = data.bindings[targetKey(cloudProjectId, taskId)]
        if (b) b.lastVerifiedAt = at
      })
    },

    removeBinding(cloudProjectId: string, taskId: string): Promise<boolean> {
      return mutate((data) => {
        const key = targetKey(cloudProjectId, taskId)
        const had = key in data.bindings
        delete data.bindings[key]
        return had
      })
    },

    saveOperation(operation: PendingOperation): Promise<void> {
      return mutate((data) => {
        data.operations[targetKey(operation.cloudProjectId, operation.taskId)] = operation
      })
    },

    removeOperation(cloudProjectId: string, taskId: string): Promise<void> {
      return mutate((data) => {
        delete data.operations[targetKey(cloudProjectId, taskId)]
      })
    }
  }
}

export type BindingStore = ReturnType<typeof createBindingStore>
