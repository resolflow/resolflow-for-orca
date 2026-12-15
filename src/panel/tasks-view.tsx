// SPDX-License-Identifier: Apache-2.0
// Task list and task detail for the connected project. Read-only. Every piece of Cloud text is
// passed to Orca components as a plain string (Text/ListItem/KeyValue), never as markup.
import {
  atom,
  Badge,
  Button,
  Callout,
  EmptyState,
  KeyValue,
  List,
  ListItem,
  plugin,
  read,
  Row,
  set,
  shell,
  Skeleton,
  Stack,
  Text
} from 'orca'
import type { TaskListPage, TaskSummary, TaskView } from '../protocol/requests.ts'
import { isTrustedLink } from '../security/links.ts'
import type { ErrorCode } from '../shared/result.ts'
import { errorText, strings } from './strings.ts'
import { PlaybookSection } from './playbook-view.tsx'
import { loadBinding, localStatusIsLive, refreshBindingQuietly, resetBinding, WorkspaceSection } from './workspace-view.tsx'

type Load<T> = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error'; code: ErrorCode }

export const taskPage = atom<Load<TaskListPage>>({ state: 'idle' })
export const loadingMore = atom(false)
export const selectedTask = atom<string | null>(null)
export const taskDetail = atom<Load<TaskView>>({ state: 'idle' })

/** Ignore answers that belong to an older load (switch, refresh or reset in between). */
let listRun = 0
let detailRun = 0

export function resetTasks(): void {
  listRun += 1
  detailRun += 1
  set(taskPage, { state: 'idle' })
  set(selectedTask, null)
  set(taskDetail, { state: 'idle' })
  set(loadingMore, false)
  resetBinding()
}

/** `quiet` keeps the current list on screen while it reloads (background refresh). */
export async function loadTasks(refresh = false, quiet = false): Promise<void> {
  const run = ++listRun
  const shown = read(taskPage)
  if (quiet && shown.state === 'ready' && shown.value.nextCursor === null) {
    try {
      const answer = await plugin.request('tasks.list', { refresh }, { timeoutMs: 30_000 })
      if (run === listRun && answer.ok) set(taskPage, { state: 'ready', value: answer.data })
    } catch {
      // Background refresh: keep what is on screen; the next tick or a manual refresh retries.
    }
    return
  }
  set(taskPage, { state: 'loading' })
  try {
    const answer = await plugin.request('tasks.list', { refresh }, { timeoutMs: 30_000 })
    if (run !== listRun) return
    set(taskPage, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error', code: answer.error.code })
  } catch {
    if (run === listRun) set(taskPage, { state: 'error', code: 'unknown' })
  }
}

export async function loadMore(): Promise<void> {
  const current = read(taskPage)
  if (current.state !== 'ready' || !current.value.nextCursor || read(loadingMore)) return
  const run = listRun
  set(loadingMore, true)
  try {
    const answer = await plugin.request('tasks.list', { cursor: current.value.nextCursor }, { timeoutMs: 30_000 })
    if (run !== listRun) return
    if (answer.ok) {
      const seen = new Set(current.value.tasks.map((t) => t.id))
      set(taskPage, {
        state: 'ready',
        value: {
          ...answer.data,
          tasks: [...current.value.tasks, ...answer.data.tasks.filter((t) => !seen.has(t.id))]
        }
      })
    }
  } finally {
    if (run === listRun) set(loadingMore, false)
  }
}

export async function openTask(id: string, refresh = false): Promise<void> {
  const run = ++detailRun
  void loadBinding(id)
  set(selectedTask, id)
  set(taskDetail, { state: 'loading' })
  try {
    const answer = await plugin.request('tasks.get', { id, refresh }, { timeoutMs: 30_000 })
    if (run !== detailRun) return
    set(taskDetail, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error', code: answer.error.code })
  } catch {
    if (run === detailRun) set(taskDetail, { state: 'error', code: 'unknown' })
  }
}

export const AUTO_REFRESH_MS = 60_000
const TICK_MS = 5_000

/**
 * Keeps the list current while the panel is visible: reloads quietly when it becomes visible
 * again or when the shown page is older than a minute. Lists with more pages loaded are left
 * alone (a reload would drop them); the Refresh button covers those.
 */
export function startAutoRefresh(visible: () => boolean, now: () => number = Date.now): () => void {
  let wasVisible = visible()
  let ticks = 0
  const timer = setInterval(() => {
    const isVisible = visible()
    ticks += 1
    // While an agent of the open task starts or runs, follow its local status every 10 s.
    const open = read(selectedTask)
    if (isVisible && open && ticks % 2 === 0 && localStatusIsLive()) void refreshBindingQuietly(open)
    const page = read(taskPage)
    const becameVisible = isVisible && !wasVisible
    wasVisible = isVisible
    if (!isVisible || page.state !== 'ready' || read(selectedTask) !== null) return
    if (becameVisible || now() - page.value.fetchedAt > AUTO_REFRESH_MS) void loadTasks(false, true)
  }, TICK_MS)
  return () => clearInterval(timer)
}

function closeTask(): void {
  detailRun += 1
  set(selectedTask, null)
  set(taskDetail, { state: 'idle' })
  resetBinding()
}

function openInResolflow(link: string): void {
  if (isTrustedLink(link)) void shell.openExternal(link).catch(() => undefined)
}

function progress(task: TaskSummary): string | null {
  return task.todoCount ? strings.todos(task.todosDone ?? 0, task.todoCount) : null
}

function describe(task: TaskSummary): string {
  return [strings.status(task.status), strings.priority(task.priority), progress(task)].filter(Boolean).join(' · ')
}

function Stale({ fetchedAt }: { fetchedAt: number }) {
  return (
    <Callout tone="warning" icon="warning">
      <Text>{strings.staleData(new Date(fetchedAt).toLocaleTimeString())}</Text>
    </Callout>
  )
}

function ListView() {
  const page = read(taskPage)
  if (page.state === 'idle' || page.state === 'loading') return <Skeleton lines={4} label={strings.loading} />
  if (page.state === 'error') {
    return (
      <Callout tone="danger" icon="error">
        <Stack gap="sm">
          <Text>{errorText(page.code)}</Text>
          <Button icon="refresh" onPress={() => loadTasks(true)}>
            {strings.retry}
          </Button>
        </Stack>
      </Callout>
    )
  }
  const { tasks, nextCursor, stale, fetchedAt } = page.value
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Text weight="semibold">{strings.tasks}</Text>
        <Button variant="ghost" icon="refresh" onPress={() => loadTasks(true)}>
          {strings.refresh}
        </Button>
      </Row>
      {stale ? <Stale fetchedAt={fetchedAt} /> : null}
      {tasks.length === 0 ? (
        <EmptyState icon="check" title={strings.noTasks} description={strings.noTasksHint} />
      ) : (
        <List label={strings.tasks}>
          {tasks.map((task) => (
            <ListItem key={task.id} icon="file-text" title={task.title} description={describe(task)} onPress={() => openTask(task.id)} />
          ))}
        </List>
      )}
      {nextCursor ? (
        <Button variant="outline" disabled={read(loadingMore)} onPress={loadMore}>
          {read(loadingMore) ? strings.loading : strings.loadMore}
        </Button>
      ) : null}
    </Stack>
  )
}

function DetailView({ id }: { id: string }) {
  const detail = read(taskDetail)
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Button variant="ghost" onPress={closeTask}>
          {strings.backToTasks}
        </Button>
        <Button variant="ghost" icon="refresh" onPress={() => openTask(id, true)}>
          {strings.refresh}
        </Button>
      </Row>
      {detail.state === 'idle' || detail.state === 'loading' ? <Skeleton lines={5} label={strings.loading} /> : null}
      {detail.state === 'error' ? (
        <Callout tone="danger" icon="error">
          <Text>{errorText(detail.code)}</Text>
        </Callout>
      ) : null}
      {detail.state === 'ready' ? <TaskDetailBody view={detail.value} /> : null}
    </Stack>
  )
}

function TaskDetailBody({ view }: { view: TaskView }) {
  const { task } = view
  return (
    <Stack gap="sm">
      {view.stale ? <Stale fetchedAt={view.fetchedAt} /> : null}
      <Text weight="semibold">{task.title}</Text>
      <Row gap="sm" wrap align="center">
        <Text muted size="xs">
          {strings.cloudStatus}
        </Text>
        <Badge tone="neutral">{task.status}</Badge>
        {task.priority ? <Badge tone="neutral">{strings.priority(task.priority)}</Badge> : null}
        {task.type ? <Badge tone="neutral">{task.type}</Badge> : null}
      </Row>
      <PlaybookSection playbook={task.playbook} fetchedAt={view.fetchedAt} />
      <KeyValue
        items={[
          { label: strings.field.todos, value: progress(task) ?? strings.unavailable },
          { label: strings.field.milestone, value: task.milestone ?? strings.unavailable },
          { label: strings.field.due, value: task.dueDate ? task.dueDate.slice(0, 10) : strings.unavailable },
          { label: strings.field.blockedBy, value: task.blockedBy.length ? task.blockedBy.map((t) => t.title).join(', ') : strings.none },
          { label: strings.field.id, value: task.id, code: true }
        ]}
      />
      <Text muted size="xs">
        {strings.field.description}
      </Text>
      <Text>{task.description ?? strings.noDescription}</Text>
      <Button variant="outline" icon="open-external" onPress={() => openInResolflow(view.link)}>
        {strings.openInResolflow}
      </Button>
      {view.deepLink ? null : (
        <Text muted size="xs">
          {strings.openHint(view.projectName)}
        </Text>
      )}
      <Text muted size="xs">
        {strings.readOnlyHint}
      </Text>
      <WorkspaceSection taskId={task.id} projectId={view.projectId} projectName={view.projectName} />
    </Stack>
  )
}

export function TasksSection() {
  const id = read(selectedTask)
  return id ? <DetailView id={id} /> : <ListView />
}
