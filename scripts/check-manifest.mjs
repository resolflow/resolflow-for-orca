// SPDX-License-Identifier: Apache-2.0
// Guardrails on orca-plugin.json that run without Orca (CI). `orca plugin validate` does the full
// schema check locally. This script enforces our own security policy on top of it.
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const problems = []

// Capabilities we may ever request (docs/ORCA-001-DISCOVERY.md §3). Anything else needs review.
const ALLOWED_CAPABILITIES = new Set([
  'storage:own',
  'secrets:own',
  'workspace:read',
  'workspace:write',
  'workspace:create',
  'agent:read',
  'agent:launch'
])
for (const { kind } of manifest.capabilities ?? []) {
  if (!ALLOWED_CAPABILITIES.has(kind)) problems.push(`capability not allowed by policy: ${kind}`)
}
if ((manifest.contributes?.hooks ?? []).length > 0) problems.push('hooks are not allowed by policy')
if ((manifest.contributes?.mcpServers ?? []).length > 0) problems.push('mcpServers need a reviewed design')
if (manifest.version !== pkg.version) problems.push(`version mismatch: manifest ${manifest.version} vs package ${pkg.version}`)
const handlers = readFileSync(new URL('../src/worker/handlers.ts', import.meta.url), 'utf8')
const workerVersion = handlers.match(/PLUGIN_VERSION = '([^']+)'/)?.[1]
if (workerVersion !== manifest.version) problems.push(`version mismatch: manifest ${manifest.version} vs PLUGIN_VERSION ${workerVersion}`)
if (manifest.id.startsWith('orca-')) problems.push('ids starting with orca- are reserved by Orca')
if ('publisher' in manifest) problems.push('publisher is deprecated: Orca derives it from the repository owner')
if (manifest.license !== 'Apache-2.0') problems.push('license must be Apache-2.0')

if (problems.length > 0) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'))
  process.exit(1)
}
console.log(`✓ orca-plugin.json policy ok (${manifest.id} ${manifest.version}, ${manifest.capabilities.length} capabilities)`)
