// SPDX-License-Identifier: Apache-2.0
// Typed outcome shared by the worker and the panel. Expected failures (disconnected, denied,
// unsupported) travel as data so the panel can show a recovery action; only protocol misuse
// (bad input) is thrown as a host error code.

export type ErrorCode =
  | 'invalid_input'
  | 'unsupported'
  | 'capability_denied'
  | 'disconnected'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'unknown'

export type AppError = { code: ErrorCode; message: string }

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError }

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

export function fail<T = never>(code: ErrorCode, message: string): Result<T> {
  return { ok: false, error: { code, message: message.slice(0, 300) } }
}
