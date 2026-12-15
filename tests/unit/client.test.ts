// SPDX-License-Identifier: Apache-2.0
// Cloud client contract tests against a fake endpoint (FIXTURE ONLY). The response shapes mirror
// what was observed live on 2026-12-15 (JSON-RPC errors with HTTP 201).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertAllowedEndpoint, CloudError, createCloudClient, PRODUCTION_ENDPOINT } from '../../src/connector/client.ts'
import { parseProjectIdentity } from '../../src/connector/dto.ts'
import { fakeCloud, project, TOKEN_A } from './helpers.ts'

const isCode = (code: string) => (error: unknown) => error instanceof CloudError && error.code === code

test('sends one JSON-RPC tools/call to the production endpoint with the bearer token, no redirects', async () => {
  const cloud = fakeCloud(() => ({ result: project('p1', 'Demo') }))
  const client = createCloudClient({ token: TOKEN_A, fetchImpl: cloud.fetchImpl })
  assert.deepEqual(parseProjectIdentity(await client.callTool('get_project_context')), { id: 'p1', name: 'Demo' })
  const [call] = cloud.calls
  assert.equal(call.url, PRODUCTION_ENDPOINT)
  assert.equal(call.redirect, 'error')
  assert.equal(call.headers.Authorization, `Bearer ${TOKEN_A}`)
  assert.equal(call.body.method, 'tools/call')
  assert.equal(call.body.params.name, 'get_project_context')
})

test('only HTTPS allowlisted origins are accepted', () => {
  assert.doesNotThrow(() => assertAllowedEndpoint('https://api.resolflow.ai/api/mcp'))
  for (const bad of ['http://api.resolflow.ai/api/mcp', 'https://evil.example/api/mcp', 'https://api.resolflow.ai.evil.example/x', 'https://user:pw@api.resolflow.ai/api/mcp', 'not a url']) {
    assert.throws(() => assertAllowedEndpoint(bad), CloudError, bad)
  }
})

test('write tools cannot be called through the panel client', async () => {
  const cloud = fakeCloud(() => ({ result: {} }))
  const client = createCloudClient({ token: TOKEN_A, fetchImpl: cloud.fetchImpl })
  for (const tool of ['create_task', 'claim_task', 'advance_task', 'submit_review']) {
    await assert.rejects(client.callTool(tool as never), isCode('invalid_input'))
  }
  assert.equal(cloud.calls.length, 0)
})

test('JSON-RPC error codes map to typed errors (HTTP 201 bodies)', async () => {
  const cases: [number, string][] = [[-32001, 'unauthorized'], [-32002, 'forbidden'], [-32003, 'not_found'], [-32029, 'rate_limited'], [-32053, 'rate_limited'], [-32099, 'unknown']]
  for (const [code, expected] of cases) {
    const cloud = fakeCloud(() => ({ error: { code, message: 'nope' } }))
    await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: cloud.fetchImpl }).callTool('list_tasks'), isCode(expected))
  }
})

test('network failure, timeout and cancel are distinguished', async () => {
  const down = fakeCloud(() => ({ throws: 'network' }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: down.fetchImpl }).callTool('list_tasks'), isCode('network'))

  const slow = fakeCloud(() => ({ hang: true }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: slow.fetchImpl, timeoutMs: 20 }).callTool('list_tasks'), isCode('timeout'))

  const controller = new AbortController()
  const pending = createCloudClient({ token: TOKEN_A, fetchImpl: slow.fetchImpl }).callTool('list_tasks', {}, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, isCode('cancelled'))
})

test('non-JSON, oversized and malformed answers are rejected without echoing them', async () => {
  const html = fakeCloud(() => ({ status: 502, raw: '<html>Bad gateway</html>' }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: html.fetchImpl }).callTool('list_tasks'), (e: unknown) => isCode('unknown')(e) && !(e as Error).message.includes('<html>'))

  const big = fakeCloud(() => ({ status: 201, raw: 'x'.repeat(3 * 1024 * 1024) }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: big.fetchImpl }).callTool('list_tasks'), isCode('unknown'))

  const empty = fakeCloud(() => ({ status: 201, raw: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [] } }) }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: empty.fetchImpl }).callTool('list_tasks'), isCode('unknown'))
})

test('error messages never contain the token and strip control characters', async () => {
  const cloud = fakeCloud((_tool, token) => ({ error: { code: -32001, message: `bad token ${token}\u001b[31m` } }))
  await assert.rejects(createCloudClient({ token: TOKEN_A, fetchImpl: cloud.fetchImpl }).callTool('list_tasks'), (e: unknown) => {
    const message = (e as Error).message
    assert.ok(!message.includes(TOKEN_A), 'token echoed by the server is redacted')
    assert.ok(message.includes('[redacted]'))
    assert.ok(!message.includes('\u001b'))
    return true
  })
})

test('project identity parsing rejects missing or malformed projects', () => {
  assert.throws(() => parseProjectIdentity({}), CloudError)
  assert.throws(() => parseProjectIdentity({ project: { id: '../../etc', name: 'x' } }), CloudError)
  assert.throws(() => parseProjectIdentity({ project: { id: 'p1', name: '   ' } }), CloudError)
  assert.deepEqual(parseProjectIdentity({ project: { id: 'p1', name: ' A\u0007B ' } }), { id: 'p1', name: 'A B' })
})

test('T23: HTTP 429 and 5xx become retryable typed errors after exactly one request (no automatic retry)', async () => {
  for (const [status, expected] of [[429, 'rate_limited'], [503, 'unknown']] as const) {
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return { status, text: async () => 'busy' }
    }
    await assert.rejects(
      createCloudClient({ token: TOKEN_A, fetchImpl }).callTool('list_tasks'),
      (e: unknown) => e instanceof CloudError && e.code === expected && e.retryable === true && !e.message.includes(TOKEN_A)
    )
    assert.equal(calls, 1, `HTTP ${status}`)
  }
})
