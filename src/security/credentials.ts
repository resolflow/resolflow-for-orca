// SPDX-License-Identifier: Apache-2.0
// Where the project token lives. Only two places are allowed:
// - Orca's secret store, and only when it is backed by the OS keyring;
// - this worker's memory ("session only"), lost when the worker stops.
// There is no plaintext fallback, and the token is never returned to the panel.
import type { SecretProtection } from '../host/capabilities.ts'

export const TOKEN_SECRET_KEY = 'resolflow.projectToken.v1'

export type SecretsLike = {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export type CredentialStorage = 'keyring' | 'session'

export type CredentialVault = {
  store(token: string, remember: boolean): Promise<CredentialStorage>
  read(): Promise<string | null>
  clear(): Promise<void>
}

export function createCredentialVault(secrets: SecretsLike, protection: () => Promise<SecretProtection>): CredentialVault {
  let sessionToken: string | null = null

  return {
    async store(token, remember) {
      if (remember && (await protection()) === 'os-keyring') {
        await secrets.set(TOKEN_SECRET_KEY, token)
        sessionToken = null
        return 'keyring'
      }
      // Keep any previously remembered token out of the way: one active credential only.
      await secrets.delete(TOKEN_SECRET_KEY).catch(() => undefined)
      sessionToken = token
      return 'session'
    },
    async read() {
      if (sessionToken !== null) return sessionToken
      try {
        return await secrets.get(TOKEN_SECRET_KEY)
      } catch {
        return null
      }
    },
    async clear() {
      sessionToken = null
      await secrets.delete(TOKEN_SECRET_KEY).catch(() => undefined)
    }
  }
}

const TOKEN_SHAPE = /^[\x21-\x7e]{16,512}$/

/** Shape check only (printable, no spaces, bounded); Cloud decides whether it is valid. */
export function isPlausibleToken(value: string): boolean {
  return TOKEN_SHAPE.test(value)
}
