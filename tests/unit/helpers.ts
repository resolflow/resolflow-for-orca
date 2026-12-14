// SPDX-License-Identifier: Apache-2.0
// Test doubles for the Cloud endpoint and Orca's storage/secrets. FIXTURE ONLY.
import type { FetchLike } from '../../src/connector/client.ts'

export const TOKEN_A = 'rf_test_token_aaaaaaaaaaaaaaaa'
export const TOKEN_B = 'rf_test_token_bbbbbbbbbbbbbbbb'

type Reply =
  | { result: unknown }
  | { error: { code: number; message: string } }
  | { status: number; raw: string }
  | { throws: 'network' | 'abort' }
  | { hang: true }

export type Call = { url: string; headers: Record<string, string>; redirect: string; body: { method: string; params: { name: string; arguments: unknown } } }

/** A fake Cloud: `reply(tool, token)` decides each answer. Records every request. */
export function fakeCloud(reply: (tool: string, token: string, args: unknown) => Reply | Promise<Reply>) {
  const calls: Call[] = []
  const fetchImpl: FetchLike = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url, headers: init.headers, redirect: init.redirect, body })
    const token = init.headers.Authorization.replace(/^Bearer /, '')
    const r = await reply(body.params.name, token, body.params.arguments)
    if ('throws' in r) throw new Error(r.throws)
    if ('hang' in r) {
      // Like fetch: an already-aborted signal rejects at once.
      await new Promise((_, reject) => {
        if (init.signal.aborted) return reject(new Error('aborted'))
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })
    }
    if ('status' in r) return { status: r.status, text: async () => r.raw }
    const payload =
      'error' in r
        ? { jsonrpc: '2.0', id: body.id, error: r.error }
        : { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify((r as { result: unknown }).result) }] } }
    return { status: 201, text: async () => JSON.stringify(payload) }
  }
  return { fetchImpl, calls }
}

export function memoryStore() {
  const data = new Map<string, unknown>()
  return {
    data,
    async get(key: string) {
      return data.has(key) ? structuredClone(data.get(key)) : null
    },
    async set(key: string, value: unknown) {
      data.set(key, structuredClone(value))
    },
    async delete(key: string) {
      data.delete(key)
    }
  }
}

export function memorySecrets() {
  const data = new Map<string, string>()
  return {
    data,
    async get(key: string) {
      return data.get(key) ?? null
    },
    async set(key: string, value: string) {
      data.set(key, value)
    },
    async delete(key: string) {
      data.delete(key)
    }
  }
}

export const project = (id: string, name: string) => ({ success: true, project: { id, name, description: 'x' } })
