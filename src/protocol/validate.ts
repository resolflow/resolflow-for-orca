// SPDX-License-Identifier: Apache-2.0
// Tiny runtime validators for panel <-> worker messages. No dependencies: the worker is trusted
// code with the user's privileges, so every input is checked before use.

export class ValidationError extends Error {
  readonly code = 'invalid_params'
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Input must be absent, null or an object with only `allowed` keys. */
export function objectInput(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) throw new ValidationError('Input must be an object')
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new ValidationError(`Unknown field: ${key.slice(0, 40)}`)
  }
  return value
}

export function optionalString(
  value: unknown,
  field: string,
  { maxLength = 200, pattern }: { maxLength?: number; pattern?: RegExp } = {}
): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string`)
  if (value.length > maxLength) throw new ValidationError(`${field} is too long`)
  if (pattern && !pattern.test(value)) throw new ValidationError(`${field} has an invalid format`)
  return value
}

export function requiredString(
  value: unknown,
  field: string,
  options?: { maxLength?: number; pattern?: RegExp }
): string {
  const parsed = optionalString(value, field, options)
  if (parsed === undefined || parsed.length === 0) throw new ValidationError(`${field} is required`)
  return parsed
}

/** Upper bound on any answer the worker sends to a panel (Orca allows 1 MiB). */
export const MAX_ANSWER_BYTES = 512 * 1024

export function jsonSize(value: Json | unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length
}
