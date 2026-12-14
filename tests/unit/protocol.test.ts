// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { objectInput, optionalString, requiredString, ValidationError } from '../../src/protocol/validate.ts'
import { REQUEST_NAMES, type RequestName } from '../../src/protocol/requests.ts'
import { HostCodedError, registerHandlers, wrapHandler, type Handler } from '../../src/worker/router.ts'

test('objectInput accepts absent input and allowed keys, refuses others', () => {
  assert.deepEqual(objectInput(undefined, []), {})
  assert.deepEqual(objectInput(null, []), {})
  assert.deepEqual(objectInput({ cursor: 'x' }, ['cursor']), { cursor: 'x' })
  assert.throws(() => objectInput({ cursor: 'x', evil: 1 }, ['cursor']), ValidationError)
  assert.throws(() => objectInput('text', []), ValidationError)
  assert.throws(() => objectInput([1], []), ValidationError)
})

test('string validators bound length and format', () => {
  assert.equal(optionalString(undefined, 'f'), undefined)
  assert.throws(() => optionalString(5, 'f'), ValidationError)
  assert.throws(() => optionalString('x'.repeat(201), 'f'), ValidationError)
  assert.throws(() => optionalString('a b', 'f', { pattern: /^\w+$/ }), ValidationError)
  assert.throws(() => requiredString('', 'f'), ValidationError)
  assert.equal(requiredString('abc', 'f'), 'abc')
})

const log: string[] = []
const context = { signal: new AbortController().signal }

test('wrapHandler maps validation errors to invalid_params', async () => {
  const handler = wrapHandler('x', () => objectInput({ bad: 1 }, []), (m) => log.push(m))
  await assert.rejects(Promise.resolve(handler({}, context)), (error: unknown) => {
    assert.ok(error instanceof HostCodedError)
    assert.equal(error.code, 'invalid_params')
    return true
  })
})

test('wrapHandler hides unexpected error details from the panel', async () => {
  log.length = 0
  const secret = 'Bearer rf_secret_value_123'
  const handler = wrapHandler('boom', () => { throw new TypeError(secret) }, (m) => log.push(m))
  await assert.rejects(Promise.resolve(handler({}, context)), (error: unknown) => {
    assert.ok(error instanceof HostCodedError)
    assert.equal(error.code, 'action_failed')
    assert.ok(!error.message.includes(secret))
    return true
  })
  assert.deepEqual(log, ['handler boom failed: TypeError'])
})

test('wrapHandler refuses oversized answers', async () => {
  const handler = wrapHandler('big', () => 'x'.repeat(600 * 1024), () => undefined)
  await assert.rejects(Promise.resolve(handler({}, context)), { code: 'too_large' })
})

test('registerHandlers registers exactly the allowlisted names and disposes them', () => {
  const registered: string[] = []
  let disposed = 0
  const panels = {
    handle(name: string) {
      registered.push(name)
      return { dispose: () => { disposed += 1 } }
    }
  }
  const noop: Handler = () => null
  const all = Object.fromEntries(REQUEST_NAMES.map((name) => [name, noop])) as Record<RequestName, Handler>
  const registration = registerHandlers(panels, all, () => undefined)
  assert.deepEqual(registered.sort(), [...REQUEST_NAMES].sort())
  registration.dispose()
  assert.equal(disposed, REQUEST_NAMES.length)
})
