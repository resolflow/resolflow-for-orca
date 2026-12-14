// SPDX-License-Identifier: Apache-2.0
// The Resolflow sidebar panel. Presentation and user intent only: it never talks to the network
// (Orca's panel has none); everything goes through the plugin's own worker.
import {
  atom,
  Button,
  Callout,
  EmptyState,
  Heading,
  List,
  ListItem,
  plugin,
  read,
  Separator,
  set,
  Skeleton,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { AppStatus, TaskListPage } from '../protocol/requests.ts'
import type { Result } from '../shared/result.ts'
import { ConnectionSection, loadConnection } from './connection-view.tsx'
import { strings } from './strings.ts'

type Load<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error' }

const status = atom<Load<AppStatus>>({ state: 'loading' })
const tasks = atom<Load<TaskListPage>>({ state: 'loading' })

function unwrap<T>(result: Result<T>): Load<T> {
  return result.ok ? { state: 'ready', value: result.data } : { state: 'error' }
}

export async function refresh(): Promise<void> {
  set(status, { state: 'loading' })
  set(tasks, { state: 'loading' })
  const [statusAnswer, taskAnswer] = await Promise.allSettled([
    plugin.request('app.status', undefined, { timeoutMs: 15_000 }),
    plugin.request('tasks.list', {}, { timeoutMs: 15_000 })
  ])
  set(status, statusAnswer.status === 'fulfilled' ? unwrap(statusAnswer.value) : { state: 'error' })
  set(tasks, taskAnswer.status === 'fulfilled' ? unwrap(taskAnswer.value) : { state: 'error' })
}

export function setup(_ctx: PanelContext): void {
  void refresh()
  // Revalidate the saved connection with Cloud each time the panel opens (journey D).
  void loadConnection(true)
}

function TaskList({ page }: { page: TaskListPage }) {
  if (page.tasks.length === 0) return <EmptyState icon="check" title={strings.noTasks} />
  return (
    <Stack gap="sm">
      {page.source === 'fixture' ? (
        <Callout tone="neutral" title={strings.sampleData} icon="info">
          <Text>{strings.sampleDataHint}</Text>
        </Callout>
      ) : null}
      <List label={strings.tasks}>
        {page.tasks.map((task) => (
          <ListItem
            key={task.id}
            icon="file-text"
            title={task.title}
            description={`${strings.status(task.status)} · ${strings.priority(task.priority)}`}
          />
        ))}
      </List>
    </Stack>
  )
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
  const currentTasks = read(tasks)
  const failed = currentStatus.state === 'error' || currentTasks.state === 'error'
  const secretProtection = currentStatus.state === 'ready' ? currentStatus.value.host.secretProtection : 'unknown'
  return (
    <Stack gap="md">
      <Heading>{strings.title}</Heading>
      <ConnectionSection secretProtection={secretProtection} />
      <Separator />
      {failed ? (
        <Callout tone="danger" title={strings.errorTitle} icon="error">
          <Stack gap="sm">
            <Text>{strings.errorBody}</Text>
            <Button icon="refresh" onPress={refresh}>
              {strings.retry}
            </Button>
          </Stack>
        </Callout>
      ) : null}
      {currentTasks.state === 'loading' ? <Skeleton lines={3} label={strings.loading} /> : null}
      {currentTasks.state === 'ready' ? <TaskList page={currentTasks.value} /> : null}
      {currentStatus.state === 'ready' ? <HostSummary value={currentStatus.value} /> : null}
    </Stack>
  )
}
