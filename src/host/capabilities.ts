// SPDX-License-Identifier: Apache-2.0
// Capability detection. A feature is available only when this Orca offers the method on the
// worker surface (`orca.host.has`) AND the user granted its capability. Never escalate or work
// around a missing one.

export type Feature =
  | 'secretStore'
  | 'listProjects'
  | 'listWorkspaces'
  | 'createWorktree'
  | 'openWorkspace'
  | 'launchAgent'
  | 'resumeAgent'
  | 'listAgents'
  | 'focusTerminal'

/** Host method and capability behind each feature (Orca host API 1, v1.4.310 reference). */
export const FEATURE_REQUIREMENTS: Readonly<Record<Feature, { method: string; capability: string }>> = {
  secretStore: { method: 'secrets.protection', capability: 'secrets:own' },
  listProjects: { method: 'project.list', capability: 'workspace:read' },
  listWorkspaces: { method: 'workspace.list', capability: 'workspace:read' },
  createWorktree: { method: 'workspace.create', capability: 'workspace:create' },
  openWorkspace: { method: 'workspace.open', capability: 'workspace:write' },
  launchAgent: { method: 'agent.launch', capability: 'agent:launch' },
  resumeAgent: { method: 'agent.resume', capability: 'agent:launch' },
  listAgents: { method: 'agents.list', capability: 'agent:read' },
  focusTerminal: { method: 'terminal.focus', capability: 'workspace:write' }
}

export type FeatureState = 'available' | 'not_granted' | 'unsupported'
export type SecretProtection = 'os-keyring' | 'unavailable' | 'unknown'

export type HostCapabilities = {
  api: { major: number; minor: number }
  features: Record<Feature, FeatureState>
  secretProtection: SecretProtection
}

export type HostProbe = {
  api: { major: number; minor: number }
  has(method: string): boolean
  grantedCapabilities: readonly string[]
  /** Reads `secrets.protection`; only called when the feature is available. */
  readSecretProtection(): Promise<string>
}

export function featureState(probe: HostProbe, feature: Feature): FeatureState {
  const { method, capability } = FEATURE_REQUIREMENTS[feature]
  if (!probe.has(method)) return 'unsupported'
  if (!probe.grantedCapabilities.includes(capability)) return 'not_granted'
  return 'available'
}

export async function detectCapabilities(probe: HostProbe): Promise<HostCapabilities> {
  const features = {} as Record<Feature, FeatureState>
  for (const feature of Object.keys(FEATURE_REQUIREMENTS) as Feature[]) {
    features[feature] = featureState(probe, feature)
  }
  let secretProtection: SecretProtection = 'unknown'
  if (features.secretStore === 'available') {
    try {
      const status = await probe.readSecretProtection()
      secretProtection = status === 'os-keyring' || status === 'unavailable' ? status : 'unknown'
    } catch {
      secretProtection = 'unknown'
    }
  }
  return { api: { major: probe.api.major, minor: probe.api.minor }, features, secretProtection }
}
