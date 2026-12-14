// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectCapabilities, FEATURE_REQUIREMENTS, type HostProbe } from '../../src/host/capabilities.ts'

const ALL_METHODS = Object.values(FEATURE_REQUIREMENTS).map((r) => r.method)
const ALL_CAPS = [...new Set(Object.values(FEATURE_REQUIREMENTS).map((r) => r.capability))]

function probe(overrides: Partial<HostProbe> = {}): HostProbe {
  return {
    api: { major: 1, minor: 10 },
    has: (method) => ALL_METHODS.includes(method),
    grantedCapabilities: ALL_CAPS,
    readSecretProtection: async () => 'os-keyring',
    ...overrides
  }
}

test('everything offered and granted is available', async () => {
  const caps = await detectCapabilities(probe())
  assert.ok(Object.values(caps.features).every((state) => state === 'available'))
  assert.equal(caps.secretProtection, 'os-keyring')
})

test('a method this Orca lacks is unsupported, not attempted', async () => {
  const caps = await detectCapabilities(probe({ has: (m) => m !== 'workspace.create' && ALL_METHODS.includes(m) }))
  assert.equal(caps.features.createWorktree, 'unsupported')
  assert.equal(caps.features.openWorkspace, 'available')
})

test('a capability the user did not grant is not_granted', async () => {
  const caps = await detectCapabilities(probe({ grantedCapabilities: ['storage:own', 'secrets:own'] }))
  assert.equal(caps.features.launchAgent, 'not_granted')
  assert.equal(caps.features.secretStore, 'available')
})

test('secret protection: unavailable keyring is reported, errors become unknown', async () => {
  assert.equal((await detectCapabilities(probe({ readSecretProtection: async () => 'unavailable' }))).secretProtection, 'unavailable')
  assert.equal((await detectCapabilities(probe({ readSecretProtection: async () => { throw new Error('x') } }))).secretProtection, 'unknown')
  assert.equal((await detectCapabilities(probe({ readSecretProtection: async () => 'weird' }))).secretProtection, 'unknown')
})

test('secret protection is not read without the secrets capability', async () => {
  let called = false
  const caps = await detectCapabilities(probe({ grantedCapabilities: [], readSecretProtection: async () => { called = true; return 'os-keyring' } }))
  assert.equal(called, false)
  assert.equal(caps.secretProtection, 'unknown')
})
