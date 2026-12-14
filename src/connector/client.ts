// SPDX-License-Identifier: Apache-2.0
// Thin client for the Resolflow Cloud MCP endpoint (JSON-RPC 2.0 over HTTPS, bearer token),
// as verified on 2026-12-15 (docs/ORCA-001-DISCOVERY.md §4):
// - errors arrive as JSON-RPC errors, observed with HTTP 201, so we map on the JSON-RPC code;
// - only an allowlist of read tools can be called from the plugin;
// - the token is sent only to an allowlisted HTTPS origin, never across a redirect.
import type { ErrorCode } from '../shared/result.ts'

export const PRODUCTION_ENDPOINT = 'https://api.resolflow.ai/api/mcp'
/** Origins the token may be sent to. Staging is added only once its URL is verified. */
export const ALLOWED_ORIGINS: readonly string[] = ['https://api.resolflow.ai']

/** Tools the panel connection may call. P0 is read-only; writes stay with the user's agent. */
export const READ_TOOLS = ['get_project_context', 'list_tasks', 'get_task_by_id', 'get_my_queue'] as const
export type ReadTool = (typeof READ_TOOLS)[number]

export const DEFAULT_TIMEOUT_MS = 20_000
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

/** JSON-RPC error codes used by the Resolflow MCP server and @resolflow/mcp-client 2.2.0. */
const JSON_RPC_ERRORS: Readonly<Record<number, ErrorCode>> = {
  [-32001]: 'unauthorized',
  [-32002]: 'forbidden',
  [-32003]: 'not_found',
  [-32029]: 'rate_limited',
  [-32053]: 'rate_limited',
  [-32602]: 'invalid_input',
  [-32070]: 'timeout'
}

export class CloudError extends Error {
  readonly code: ErrorCode
  /** Safe to retry: only for reads, and only when the server can't have acted. */
  readonly retryable: boolean
  constructor(code: ErrorCode, message: string, retryable = false) {
    super(message)
    this.name = 'CloudError'
    this.code = code
    this.retryable = retryable
  }
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; redirect: 'error'; signal: AbortSignal }
) => Promise<{ status: number; text(): Promise<string> }>

export type CloudClientOptions = {
  token: string
  endpoint?: string
  fetchImpl?: FetchLike
  timeoutMs?: number
  userAgent?: string
}

export type CloudClient = {
  readonly origin: string
  callTool(tool: ReadTool, args?: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown>
}

export function assertAllowedEndpoint(endpoint: string): URL {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new CloudError('invalid_input', 'The Resolflow endpoint is not a valid URL')
  }
  if (url.protocol !== 'https:' || !ALLOWED_ORIGINS.includes(url.origin) || url.username || url.password) {
    throw new CloudError('invalid_input', 'The Resolflow endpoint is not allowed')
  }
  return url
}

function safeMessage(value: unknown, fallback: string, token: string): string {
  // Server text is untrusted: never let it carry the token, strip control characters, keep it short.
  const text = typeof value === 'string' ? value : fallback
  return text.split(token).join('[redacted]').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 200)
}

export function createCloudClient({
  token,
  endpoint = PRODUCTION_ENDPOINT,
  fetchImpl = fetch as unknown as FetchLike,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  userAgent = 'resolflow-for-orca'
}: CloudClientOptions): CloudClient {
  const url = assertAllowedEndpoint(endpoint)
  let nextId = 1

  async function callTool(tool: ReadTool, args: Record<string, unknown> = {}, options: { signal?: AbortSignal } = {}) {
    if (!(READ_TOOLS as readonly string[]).includes(tool)) {
      throw new CloudError('invalid_input', 'That Resolflow operation is not allowed from the panel')
    }
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    if (options.signal?.aborted) throw new CloudError('cancelled', 'Request cancelled')
    options.signal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    let status: number
    let raw: string
    try {
      const response = await fetchImpl(url.href, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': userAgent
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name: tool, arguments: args } })
      })
      status = response.status
      raw = await response.text()
    } catch {
      if (options.signal?.aborted) throw new CloudError('cancelled', 'Request cancelled')
      if (controller.signal.aborted) throw new CloudError('timeout', 'Resolflow did not answer in time', true)
      throw new CloudError('network', 'Could not reach Resolflow. Check your connection.', true)
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
    }

    if (raw.length > MAX_RESPONSE_BYTES) throw new CloudError('unknown', 'Resolflow sent an unexpectedly large answer')
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      if (status === 429) throw new CloudError('rate_limited', 'Too many requests. Try again shortly.', true)
      if (status >= 500) throw new CloudError('unknown', `Resolflow is unavailable (HTTP ${status})`, true)
      throw new CloudError('unknown', `Unexpected answer from Resolflow (HTTP ${status})`)
    }
    const envelope = body as { error?: { code?: unknown; message?: unknown }; result?: { content?: unknown; isError?: unknown } }
    if (envelope?.error) {
      const code = typeof envelope.error.code === 'number' ? JSON_RPC_ERRORS[envelope.error.code] ?? 'unknown' : 'unknown'
      throw new CloudError(code, safeMessage(envelope.error.message, 'Resolflow refused the request', token), code === 'rate_limited')
    }
    const content = Array.isArray(envelope?.result?.content) ? (envelope.result.content as { type?: unknown; text?: unknown }[]) : []
    const text = content.find((item) => item?.type === 'text' && typeof item.text === 'string')?.text as string | undefined
    if (envelope?.result?.isError === true) throw new CloudError('unknown', safeMessage(text, 'Resolflow reported an error', token))
    if (text === undefined) throw new CloudError('unknown', 'Resolflow answered without data')
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new CloudError('unknown', 'Resolflow answered with unreadable data')
    }
  }

  return { origin: url.origin, callTool }
}
