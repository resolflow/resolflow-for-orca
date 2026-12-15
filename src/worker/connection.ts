// SPDX-License-Identifier: Apache-2.0
// One active Resolflow project connection. Cloud stays the authority: the token's project is
// whatever `get_project_context` says, never something the panel claims.
//
// Every connect/disconnect bumps `generation`. Work started under an older generation is
// discarded when it finishes, so a slow answer for a previous account never reaches the panel.
import { CloudError, type CloudClient } from '../connector/client.ts'
import { parseProjectIdentity, type ProjectIdentity } from '../connector/dto.ts'
import { CredentialUnavailableError, type CredentialStorage, type CredentialVault } from '../security/credentials.ts'

export const CONNECTION_KEY = 'connection.v1'

type StoredConnection = {
  schemaVersion: 1
  project: ProjectIdentity
  credential: CredentialStorage
  connectedAt: string
}

export type ConnectionView =
  | { state: 'disconnected'; reason?: 'session_ended' | 'credential_missing' | 'revoked' | 'project_changed' }
  | { state: 'connected'; project: ProjectIdentity; credential: CredentialStorage; connectedAt: string; verified: boolean }
  | { state: 'offline'; project: ProjectIdentity; credential: CredentialStorage; connectedAt: string }

export type StorageLike = {
  get(key: string): Promise<unknown>
  set(key: string, value: never): Promise<void>
  delete(key: string): Promise<void>
}

export type ConnectionDeps = {
  vault: CredentialVault
  storage: StorageLike
  createClient(token: string): CloudClient
  now?: () => Date
}

function readStored(value: unknown): StoredConnection | null {
  const v = value as Partial<StoredConnection> | null
  if (!v || v.schemaVersion !== 1 || !v.project || typeof v.project.id !== 'string' || typeof v.project.name !== 'string') return null
  if (v.credential !== 'keyring' && v.credential !== 'session') return null
  return { schemaVersion: 1, project: { id: v.project.id, name: v.project.name }, credential: v.credential, connectedAt: String(v.connectedAt ?? '') }
}

export function createConnectionManager({ vault, storage, createClient, now = () => new Date() }: ConnectionDeps) {
  let generation = 0
  let operation: Promise<unknown> = Promise.resolve()
  /** Connect/disconnect/verify calls queued or running; while > 0 nothing is forgotten on the side. */
  let changing = 0

  /** Connect, disconnect and verify run one at a time, in order. */
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    changing += 1
    const run = () => work().finally(() => { changing -= 1 })
    const next = operation.then(run, run)
    operation = next.catch(() => undefined)
    return next
  }

  async function forget(reason?: Extract<ConnectionView, { state: 'disconnected' }>['reason']): Promise<ConnectionView> {
    generation += 1
    await vault.clear()
    await storage.delete(CONNECTION_KEY)
    return reason ? { state: 'disconnected', reason } : { state: 'disconnected' }
  }

  async function current(): Promise<{ stored: StoredConnection; token: string } | ConnectionView> {
    const stored = readStored(await storage.get(CONNECTION_KEY))
    if (!stored) return { state: 'disconnected' }
    let token: string | null
    try {
      token = await vault.read()
    } catch (error) {
      if (error instanceof CredentialUnavailableError) throw new CloudError('unknown', error.message)
      throw error
    }
    if (!token) {
      // Mid-switch the old record and the new token can briefly disagree: never forget then.
      if (changing > 0) throw new CloudError('cancelled', 'The connection is changing')
      // Session-only credentials end with the worker; a missing keyring entry also ends it.
      return forget(stored.credential === 'session' ? 'session_ended' : 'credential_missing')
    }
    return { stored, token }
  }

  async function checkStatus({ verify = false, signal }: { verify?: boolean; signal?: AbortSignal }): Promise<ConnectionView> {
    const startedAt = generation
    const found = await current()
    if (!('stored' in found)) return found
    const { stored, token } = found
    const view = { project: stored.project, credential: stored.credential, connectedAt: stored.connectedAt }
    if (!verify) return { state: 'connected', ...view, verified: false }
    try {
      const identity = parseProjectIdentity(await createClient(token).callTool('get_project_context', {}, { signal }))
      if (startedAt !== generation) throw new CloudError('cancelled', 'The connection changed')
      if (identity.id !== stored.project.id) return forget('project_changed')
      if (identity.name !== stored.project.name) {
        await storage.set(CONNECTION_KEY, { ...stored, project: identity } as never)
      }
      return { state: 'connected', ...view, project: identity, verified: true }
    } catch (error) {
      if (error instanceof CloudError && (error.code === 'unauthorized' || error.code === 'forbidden')) {
        if (startedAt === generation) return forget('revoked')
      }
      if (error instanceof CloudError && (error.code === 'network' || error.code === 'timeout' || error.code === 'rate_limited')) {
        return { state: 'offline', ...view }
      }
      throw error
    }
  }

  return {
    get generation() {
      return generation
    },

    status(options: { verify?: boolean; signal?: AbortSignal } = {}): Promise<ConnectionView> {
      // A verify can end the connection, so it queues behind a connect in progress.
      return options.verify ? serialize(() => checkStatus(options)) : checkStatus(options)
    },

    connect(token: string, remember: boolean, signal?: AbortSignal): Promise<ConnectionView> {
      return serialize(async () => {
        const attempt = ++generation
        const identity = parseProjectIdentity(await createClient(token).callTool('get_project_context', {}, { signal }))
        if (attempt !== generation) throw new CloudError('cancelled', 'A newer connection attempt replaced this one')
        // Validated: replace whatever was connected before (switch), then persist.
        await vault.clear()
        const credential = await vault.store(token, remember)
        const stored: StoredConnection = { schemaVersion: 1, project: identity, credential, connectedAt: now().toISOString() }
        await storage.set(CONNECTION_KEY, stored as never)
        generation += 1
        return { state: 'connected', project: identity, credential, connectedAt: stored.connectedAt, verified: true }
      })
    },

    disconnect(): Promise<ConnectionView> {
      return serialize(() => forget())
    },

    /**
     * Runs a Cloud read for the current connection. The answer is dropped (`cancelled`) when the
     * connection changed while it ran, and an unauthorized answer ends the connection.
     */
    async withClient<T>(work: (client: CloudClient, project: ProjectIdentity, generation: number) => Promise<T>): Promise<T> {
      // Capture before any await: a disconnect during the credential read must also count.
      const startedAt = generation
      const found = await current()
      if (!('stored' in found)) throw new CloudError('disconnected', 'Connect a Resolflow project first')
      try {
        const result = await work(createClient(found.token), found.stored.project, startedAt)
        if (startedAt !== generation) throw new CloudError('cancelled', 'The connection changed')
        return result
      } catch (error) {
        if (error instanceof CloudError && error.code === 'unauthorized' && startedAt === generation) await forget('revoked')
        throw error
      }
    }
  }
}

export type ConnectionManager = ReturnType<typeof createConnectionManager>
