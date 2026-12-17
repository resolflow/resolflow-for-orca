// SPDX-License-Identifier: Apache-2.0
// The Resolflow sidebar panel. Presentation and user intent only: it never talks to the network
// (Orca's panel has none); everything goes through the plugin's own worker.
import { atom, Button, Callout, Collapsible, Heading, plugin, read, Row, Separator, set, Stack, Text, type PanelContext } from 'orca'
import type { AppStatus, ConnectionView } from '../protocol/requests.ts'
import { ConnectionBadge, ConnectionSection, loadConnection, onConnectionChange } from './connection-view.tsx'
import { strings } from './strings.ts'
import { loadTasks, resetTasks, restoreLastOpened, startAutoRefresh, TasksSection } from './tasks-view.tsx'

type Load<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error' }

const status = atom<Load<AppStatus>>({ state: 'loading' })
/** The project whose tasks are on screen, so a switch clears them before anything else. */
let shownProject: string | null = null

function connectionChanged(view: ConnectionView): void {
  const project = view.state === 'disconnected' ? null : view.project.id
  if (project !== shownProject) {
    shownProject = project
    resetTasks()
    if (project) {
      void loadTasks()
      restoreLastOpened(project)
    }
  }
}

export async function refresh(): Promise<void> {
  set(status, { state: 'loading' })
  try {
    const answer = await plugin.request('app.status', undefined, { timeoutMs: 15_000 })
    set(status, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error' })
  } catch {
    set(status, { state: 'error' })
  }
}

export function setup(ctx: PanelContext): () => void {
  shownProject = null
  onConnectionChange(connectionChanged)
  void refresh()
  // Revalidate the saved connection with Cloud each time the panel opens (journey D).
  void loadConnection(true)
  return startAutoRefresh(() => read(ctx.visible))
}

function HostSummary({ value }: { value: AppStatus }) {
  return (
    <Text muted size="xs">
      {strings.hostApi(value.host.api.major, value.host.api.minor)} ·{' '}
      {strings.secretStore[value.host.secretProtection]} · v{value.pluginVersion}
    </Text>
  )
}

export default function Panel() {
  const currentStatus = read(status)
  const secretProtection = currentStatus.state === 'ready' ? currentStatus.value.host.secretProtection : 'unknown'
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading>{strings.title}</Heading>
        <ConnectionBadge />
      </Row>
      <ConnectionSection secretProtection={secretProtection} />
      {shownProject ? (
        <>
          <Separator />
          <TasksSection />
        </>
      ) : null}
      {currentStatus.state === 'error' ? (
        <Callout tone="danger" title={strings.errorTitle} icon="error">
          <Stack gap="sm">
            <Text>{strings.errorBody}</Text>
            <Button icon="refresh" onPress={refresh}>
              {strings.retry}
            </Button>
          </Stack>
        </Callout>
      ) : null}
      {currentStatus.state === 'ready' ? (
        <Collapsible title={strings.about}>
          <HostSummary value={currentStatus.value} />
        </Collapsible>
      ) : null}
    </Stack>
  )
}
