// SPDX-License-Identifier: Apache-2.0
// Registers an explicit allowlist of panel request handlers. Each handler validates its input,
// and every answer is size-bounded. Unexpected errors never reach the panel with internal
// details: they become a generic `action_failed`, and only the error name is logged.
import { jsonSize, MAX_ANSWER_BYTES, ValidationError } from '../protocol/validate.ts'
import type { RequestName } from '../protocol/requests.ts'

export type HandlerContext = { signal: AbortSignal }
export type Handler = (input: unknown, context: HandlerContext) => unknown | Promise<unknown>

export type PanelBridge = {
  handle(name: string, handler: (input: unknown, context: HandlerContext) => unknown): { dispose(): void }
}

/** An error whose `code` Orca forwards to the panel (a host error code such as `invalid_params`). */
export class HostCodedError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function wrapHandler(name: string, handler: Handler, log: (message: string) => void): Handler {
  return async (input, context) => {
    let answer: unknown
    try {
      answer = await handler(input, context)
    } catch (error) {
      if (error instanceof ValidationError) throw new HostCodedError('invalid_params', error.message)
      if (error instanceof HostCodedError) throw error
      log(`handler ${name} failed: ${error instanceof Error ? error.name : 'non-error'}`)
      throw new HostCodedError('action_failed', 'The Resolflow plugin could not complete that request')
    }
    if (jsonSize(answer) > MAX_ANSWER_BYTES) {
      log(`handler ${name} answer too large`)
      throw new HostCodedError('too_large', 'The answer is too large')
    }
    return answer
  }
}

export function registerHandlers(
  panels: PanelBridge,
  handlers: Readonly<Record<RequestName, Handler>>,
  log: (message: string) => void
): { dispose(): void } {
  const disposables = Object.entries(handlers).map(([name, handler]) =>
    panels.handle(name, wrapHandler(name, handler as Handler, log))
  )
  return { dispose: () => disposables.forEach((d) => d.dispose()) }
}
