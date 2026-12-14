// SPDX-License-Identifier: Apache-2.0
// The plugin's worker. Orca starts it on the panel's first plugin.request and transpiles this
// file when it loads (no build step). It may be stopped at any time, so state that must survive
// lives in orca.storage / orca.secrets, never only in memory (except a session-only token).
import type { OrcaWorkerApi } from 'orca/worker'
import { createCloudClient } from '../connector/client.ts'
import { detectCapabilities, type HostProbe } from '../host/capabilities.ts'
import { createCredentialVault } from '../security/credentials.ts'
import { createConnectionManager } from './connection.ts'
import { createHandlers, PLUGIN_VERSION } from './handlers.ts'
import { createTaskReader } from './tasks.ts'
import { registerHandlers, type PanelBridge } from './router.ts'

let registration: { dispose(): void } | null = null

export function hostProbe(orca: OrcaWorkerApi): HostProbe {
  return {
    api: orca.api,
    has: (method) => orca.host.has(method),
    grantedCapabilities: orca.grantedCapabilities,
    readSecretProtection: async () => (await orca.host.call('secrets.protection', {})).status
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const probe = hostProbe(orca)
  const vault = createCredentialVault(orca.secrets, async () => (await detectCapabilities(probe)).secretProtection)
  const connection = createConnectionManager({
    vault,
    storage: orca.storage,
    createClient: (token) => createCloudClient({ token, userAgent: `resolflow-for-orca/${PLUGIN_VERSION}` })
  })
  const handlers = createHandlers({ probe, connection, tasks: createTaskReader(connection) })
  registration = registerHandlers(orca.panels as unknown as PanelBridge, handlers, (message) => orca.log(message))
}

export function deactivate(): void {
  registration?.dispose()
  registration = null
}
