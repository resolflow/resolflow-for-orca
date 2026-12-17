// SPDX-License-Identifier: Apache-2.0
// Connect / disconnect UI. The token lives in a panel-run atom only while typed: it is cleared
// the moment it is handed to the worker, and the worker never sends it back.
import {
  IconButton, atom, Badge, Button, Callout, Collapsible, Input, Link, plugin, read, Row, set, shell, Stack, Switch, Text } from 'orca'
import type { ConnectionView } from '../protocol/requests.ts'
import type { SecretProtection } from '../host/capabilities.ts'
import type { ErrorCode } from '../shared/result.ts'
import { errorText, LINKS, strings } from './strings.ts'

export type ConnectionLoad = { state: 'checking' } | { state: 'ready'; view: ConnectionView }

export const connection = atom<ConnectionLoad>({ state: 'checking' })
export const tokenDraft = atom('')
export const remember = atom(true)
export const pending = atom(false)
export const connectError = atom<ErrorCode | null>(null)

type Listener = (view: ConnectionView) => void
let listener: Listener = () => undefined
/** The panel uses this to (re)load tasks whenever the connection changes. */
export function onConnectionChange(next: Listener): void {
  listener = next
}

function settle(view: ConnectionView): void {
  set(connection, { state: 'ready', view })
  listener(view)
}

export async function loadConnection(verify: boolean): Promise<void> {
  set(connection, { state: 'checking' })
  try {
    const answer = await plugin.request('connection.status', { verify }, { timeoutMs: 30_000 })
    if (answer.ok) settle(answer.data)
    else {
      set(connectError, answer.error.code)
      settle({ state: 'disconnected' })
    }
  } catch {
    set(connectError, 'unknown')
    settle({ state: 'disconnected' })
  }
}

export async function connect(canRemember: boolean): Promise<void> {
  const token = read(tokenDraft).trim()
  if (!token || read(pending)) return
  set(tokenDraft, '') // clear the field before anything else
  set(pending, true)
  set(connectError, null)
  try {
    const answer = await plugin.request('connection.connect', { token, remember: canRemember && read(remember) }, { timeoutMs: 30_000 })
    if (answer.ok) settle(answer.data)
    else set(connectError, answer.error.code)
  } catch {
    set(connectError, 'unknown')
  } finally {
    set(pending, false)
  }
}

export async function disconnect(): Promise<void> {
  if (read(pending)) return
  set(pending, true)
  try {
    const answer = await plugin.request('connection.disconnect', undefined, { timeoutMs: 15_000 })
    if (answer.ok) settle(answer.data)
  } catch {
    set(connectError, 'unknown')
  } finally {
    set(pending, false)
  }
}

function open(url: string) {
  void shell.openExternal(url).catch(() => undefined)
}

/** The connection state as one badge, shown next to the panel title. */
export function ConnectionBadge() {
  const load = read(connection)
  const label = load.state === 'checking' ? strings.connectionState.checking : strings.connectionState[load.view.state]
  const tone = load.state === 'ready' && load.view.state === 'connected' ? 'success' : load.state === 'ready' && load.view.state === 'offline' ? 'warning' : 'neutral'
  return <Badge tone={tone}>{label}</Badge>
}

function ConnectForm({ secretProtection }: { secretProtection: SecretProtection }) {
  const busy = read(pending)
  const canRemember = secretProtection === 'os-keyring'
  const draft = read(tokenDraft)
  return (
    <Stack gap="sm">
      <Text>{strings.intro}</Text>
      <Input
        label={strings.tokenLabel}
        type="password"
        placeholder={strings.tokenPlaceholder}
        maxLength={512}
        value={draft}
        disabled={busy}
        onChange={(value) => set(tokenDraft, value)}
        onSubmit={() => connect(canRemember)}
      />
      <Text muted size="xs">
        {strings.tokenHelp}
      </Text>
      {canRemember ? (
        <Switch label={strings.remember} checked={read(remember)} disabled={busy} onChange={(value) => set(remember, value)} />
      ) : (
        <Text muted size="xs">
          {strings.rememberUnavailable}
        </Text>
      )}
      <Button variant="solid" tone="accent" icon="plug" disabled={busy || draft.trim().length === 0} onPress={() => connect(canRemember)}>
        {busy ? strings.connecting : strings.connect}
      </Button>
      <Collapsible title={strings.tokenSafety}>
        <Text muted size="xs">
          {strings.tokenSafetyText}
        </Text>
      </Collapsible>
      <Row gap="sm" wrap>
        <Link onPress={() => open(LINKS.signup)}>{strings.createAccount}</Link>
      </Row>
    </Stack>
  )
}

function ConnectedCard({ view }: { view: Extract<ConnectionView, { state: 'connected' | 'offline' }> }) {
  const busy = read(pending)
  return (
    <Stack gap="xs">
      <Row justify="between" align="center">
        <Text weight="semibold">{view.project.name}</Text>
        <Row gap="xs" align="center">
          <IconButton icon="refresh" label={strings.checkConnection} variant="ghost" size="sm" disabled={busy} onPress={() => loadConnection(true)} />
          <IconButton icon="open-external" label={strings.openResolflow} variant="ghost" size="sm" onPress={() => open(LINKS.home)} />
        </Row>
      </Row>
      <Row justify="between" align="center">
        <Text muted size="xs">
          {strings.connectedMeta(strings.credential[view.credential])}
        </Text>
        <Button variant="ghost" size="sm" disabled={busy} onPress={disconnect}>
          {strings.disconnect}
        </Button>
      </Row>
      {view.state === 'offline' ? (
        <Callout tone="warning" title={strings.connectionState.offline} icon="warning">
          <Text>{strings.offlineHint}</Text>
        </Callout>
      ) : null}
    </Stack>
  )
}

export function ConnectionSection({ secretProtection }: { secretProtection: SecretProtection }) {
  const load = read(connection)
  const error = read(connectError)
  return (
    <Stack gap="sm">
      {load.state === 'ready' && load.view.state === 'disconnected' && load.view.reason ? (
        <Callout tone="warning" icon="warning">
          <Text>{strings.disconnectReason[load.view.reason]}</Text>
        </Callout>
      ) : null}
      {error ? (
        <Callout tone="danger" icon="error">
          <Text>{errorText(error)}</Text>
        </Callout>
      ) : null}
      {load.state === 'ready' && load.view.state === 'disconnected' ? <ConnectForm secretProtection={secretProtection} /> : null}
      {load.state === 'ready' && load.view.state !== 'disconnected' ? <ConnectedCard view={load.view} /> : null}
    </Stack>
  )
}
