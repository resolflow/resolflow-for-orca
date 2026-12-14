// SPIKE (ORCA-001) — FIXTURE ONLY. Not production code.
// Minimal JSON-RPC client for the Resolflow Cloud MCP endpoint, as observed on 2026-12-15:
// - POST https://api.resolflow.ai/api/mcp, Authorization: Bearer <project MCP token>
// - Errors arrive as JSON-RPC errors (observed with HTTP 201), so map on the JSON-RPC code.

export const ERROR_CODES = Object.freeze({
  '-32001': 'unauthorized',
  '-32002': 'forbidden',
  '-32003': 'not_found',
  '-32029': 'rate_limited',
  '-32602': 'invalid_params',
  '-32053': 'busy',
  '-32070': 'timeout'
})

export class CloudError extends Error {
  constructor(code, message, retryable = false) {
    super(message)
    this.code = code
    this.retryable = retryable
  }
}

const ALLOWED_ORIGINS = new Set(['https://api.resolflow.ai'])

export function createCloudClient({ endpoint, token, fetchImpl = fetch, timeoutMs = 15000 }) {
  const url = new URL(endpoint)
  if (!ALLOWED_ORIGINS.has(url.origin)) throw new CloudError('invalid_endpoint', 'Endpoint origin is not allowed')
  let nextId = 1

  async function callTool(name, args = {}, { signal } = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    let response
    try {
      response = await fetchImpl(url.href, {
        method: 'POST',
        redirect: 'error', // never forward the bearer token across a redirect
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })
      })
    } catch (error) {
      if (signal?.aborted) throw new CloudError('cancelled', 'Request cancelled')
      if (controller.signal.aborted) throw new CloudError('timeout', 'Resolflow did not answer in time')
      throw new CloudError('network', 'Could not reach Resolflow', true)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    let body
    try {
      body = await response.json()
    } catch {
      throw new CloudError('bad_response', `Unexpected response (HTTP ${response.status})`)
    }
    if (body?.error) {
      const code = ERROR_CODES[String(body.error.code)] ?? 'server_error'
      // Never echo server data verbatim: it could contain request details.
      throw new CloudError(code, String(body.error.message ?? 'Resolflow error').slice(0, 300), code === 'rate_limited')
    }
    const text = body?.result?.content?.find?.((c) => c.type === 'text')?.text
    if (typeof text !== 'string') throw new CloudError('bad_response', 'Missing tool result')
    try {
      return JSON.parse(text)
    } catch {
      throw new CloudError('bad_response', 'Tool result is not JSON')
    }
  }

  return { callTool }
}
