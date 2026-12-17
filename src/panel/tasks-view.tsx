// SPDX-License-Identifier: Apache-2.0
// Task list and task detail for the connected project. Read-only. Every piece of Cloud text is
// passed to Orca components as a plain string (Text/ListItem/KeyValue), never as markup.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Input,
  KeyValue,
  List,
  ListItem,
  plugin,
  Progress,
  read,
  RelativeTime,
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
import { byUrgency, describeBlocks, LIST_GROUPS, listGroup, matches, priorityLabel, priorityTone, rowMeta, statusLabel, statusTone, typeIcon, typeLabel, type ListGroup } from './look.ts'
import { PlaybookSection } from './playbook-view.tsx'
import { loadBinding, localStatusIsLive, refreshBindingQuietly, resetBinding, WorkspaceSection } from './workspace-view.tsx'

type Load<T> = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error'; code: ErrorCode }

export const taskPage = atom<Load<TaskListPage>>({ state: 'idle' })
export const loadingMore = atom(false)
export const selectedTask = atom<string | null>(null)
export const taskDetail = atom<Load<TaskView>>({ state: 'idle' })
export const taskQuery = atom('')
/** The task last opened, per Cloud project, so the panel reopens where the person left it. */
export const lastOpened = atom<{ projectId: string; taskId: string } | null>('lastOpened', null, { persist: 'plugin' })
const TASK_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Reopens the task last opened in this Cloud project, if any. */
export function restoreLastOpened(projectId: string): void {
  const last = read(lastOpened)
  if (last && last.projectId === projectId && TASK_ID.test(last.taskId)) void openTask(last.taskId)
}

function remember(taskId: string | null): void {
  const page = read(taskDetail)
  const projectId = page.state === 'ready' ? page.value.projectId : null
  set(lastOpened, taskId && projectId ? { projectId, taskId } : null)
}
/** Task id → name of the local workspace linked to it (local data only). */
export const linkedWorkspaces = atom<Record<string, string>>({})

async function loadLinked(): Promise<void> {
  try {
    const answer = await plugin.request('workspaces.choices', undefined, { timeoutMs: 20_000 })
    if (!answer.ok) return
    const map: Record<string, string> = {}
    for (const w of answer.data.workspaces) if (w.boundTaskId) map[w.boundTaskId] = w.name
    set(linkedWorkspaces, map)
  } catch {
    // Local hint only; the list works without it.
  }
}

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
  set(taskQuery, '')
  set(linkedWorkspaces, {})
  resetBinding()
}

/** `quiet` keeps the current list on screen while it reloads (background refresh). */
export async function loadTasks(refresh = false, quiet = false): Promise<void> {
  const run = ++listRun
  void loadLinked()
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
    if (answer.ok) remember(id)
    else if (answer.error.code === 'not_found' || answer.error.code === 'forbidden') set(lastOpened, null)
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
  set(lastOpened, null)
  detailRun += 1
  set(selectedTask, null)
  set(taskDetail, { state: 'idle' })
  resetBinding()
  void loadLinked()
}

function openInResolflow(link: string): void {
  if (isTrustedLink(link)) void shell.openExternal(link).catch(() => undefined)
}

function notablePriority(p: string | null): boolean {
  return p !== null && ['critical', 'urgent', 'high'].includes(p)
}

function progress(task: TaskSummary): string | null {
  return task.todoCount ? strings.todos(task.todosDone ?? 0, task.todoCount) : null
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
  const query = read(taskQuery)
  const linked = read(linkedWorkspaces)
  const groups: Record<ListGroup, TaskSummary[]> = { attention: [], progress: [], next: [], finished: [] }
  for (const t of tasks) if (matches(t, query)) groups[listGroup(t, Boolean(linked[t.id]))].push(t)
  const open = tasks.filter((t) => listGroup(t) !== 'finished').length
  const shownCount = LIST_GROUPS.reduce((n, g) => n + groups[g].length, 0)
  const rows = (group: ListGroup) => (
    <List label={strings.list.group[group](groups[group].length)}>
      {groups[group].sort(byUrgency).map((task) => (
        <ListItem key={task.id} icon={typeIcon(task.type)} title={task.title} description={rowMeta(task, group, linked[task.id])} onPress={() => openTask(task.id)} />
      ))}
    </List>
  )
  const section = (group: ListGroup) =>
    groups[group].length ? (
      <Stack key={group} gap="xs">
        <Text size="xs" weight="semibold" muted>
          {strings.list.group[group](groups[group].length)}
        </Text>
        {rows(group)}
      </Stack>
    ) : null
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Text weight="semibold">{strings.list.heading(open)}</Text>
        <IconButton icon="refresh" label={strings.refresh} variant="ghost" size="sm" onPress={() => loadTasks(true)} />
      </Row>
      {stale ? <Stale fetchedAt={fetchedAt} /> : null}
      {tasks.length > 0 ? (
        <Input label={strings.list.search} labelHidden type="search" placeholder={strings.list.searchPlaceholder} value={query} onChange={(v) => set(taskQuery, v)} />
      ) : null}
      {tasks.length === 0 ? <EmptyState icon="check" title={strings.noTasks} description={strings.noTasksHint} /> : null}
      {tasks.length > 0 && shownCount === 0 ? (
        <EmptyState icon="search" title={strings.list.nothingMatches} description={query ? strings.list.tryOther : undefined} />
      ) : null}
      {section('attention')}
      {section('progress')}
      {section('next')}
      {groups.finished.length ? (
        <Collapsible title={strings.list.group.finished(groups.finished.length)} defaultOpen={query.trim().length > 0}>
          {rows('finished')}
        </Collapsible>
      ) : null}
      {nextCursor ? (
        <Button variant="outline" disabled={read(loadingMore)} onPress={loadMore}>
          {read(loadingMore) ? strings.loading : strings.loadMore}
        </Button>
      ) : null}
      <Text muted size="xs">
        {strings.list.updated} <RelativeTime at={fetchedAt} muted />
      </Text>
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
      {detail.state === 'idle' || detail.state === 'loading' ? <Loading id={id} /> : null}
      {detail.state === 'error' ? (
        <Callout tone="danger" icon="error">
          <Text>{errorText(detail.code)}</Text>
        </Callout>
      ) : null}
      {detail.state === 'ready' ? <TaskDetailBody view={detail.value} /> : null}
    </Stack>
  )
}

/** While the detail loads, show what the list already knows about the task. */
function Loading({ id }: { id: string }) {
  const page = read(taskPage)
  const task = page.state === 'ready' ? page.value.tasks.find((t) => t.id === id) : undefined
  if (!task) return <Skeleton lines={5} label={strings.loading} />
  return (
    <Stack gap="md">
      <TaskHeader task={task} />
      <Skeleton lines={5} label={strings.loading} />
    </Stack>
  )
}

function TaskHeader({ task }: { task: TaskSummary }) {
  const total = task.todoCount ?? 0
  const done = task.todosDone ?? 0
  return (
    <Stack gap="xs">
      <Heading level={2}>{task.title}</Heading>
      <Row gap="xs" wrap align="center">
        <Text muted size="xs">
          {strings.cloudStatus}
        </Text>
        <Badge tone={statusTone(task.status)}>{statusLabel(task.status)}</Badge>
        {notablePriority(task.priority) ? <Badge tone={priorityTone(task.priority)}>{priorityLabel(task.priority) as string}</Badge> : null}
        <Text muted size="xs">
          {[typeLabel(task.type), total > 0 ? strings.todos(done, total) : null].filter(Boolean).join(' · ')}
        </Text>
      </Row>
      {done > 0 ? <Progress label={strings.todos(done, total)} labelHidden value={Math.round((done / total) * 100)} /> : null}
    </Stack>
  )
}

function Description({ text }: { text: string | null }) {
  if (!text) return <Text muted>{strings.noDescription}</Text>
  return (
    <Stack gap="xs">
      {describeBlocks(text).map((b, i) =>
        b.kind === 'heading' ? (
          <Text key={i} weight="semibold" size="xs" muted>
            {b.text}
          </Text>
        ) : (
          <Text key={i}>{b.kind === 'bullet' ? `•  ${b.text}` : b.text}</Text>
        )
      )}
    </Stack>
  )
}

function TaskDetailBody({ view }: { view: TaskView }) {
  const { task } = view
  return (
    <Stack gap="md">
      {view.stale ? <Stale fetchedAt={view.fetchedAt} /> : null}
      <TaskHeader task={task} />
      <WorkspaceSection taskId={task.id} projectId={view.projectId} projectName={view.projectName} />
      <Card title={strings.field.description}>
        <Description text={task.description} />
      </Card>
      <Card title={strings.detail.playbook}>
        <PlaybookSection playbook={task.playbook} fetchedAt={view.fetchedAt} />
      </Card>
      <Collapsible title={strings.detail.details}>
        <KeyValue
          items={[
            { label: strings.field.todos, value: progress(task) ?? strings.unavailable },
            { label: strings.field.milestone, value: task.milestone ?? strings.unavailable },
            { label: strings.field.due, value: task.dueDate ? task.dueDate.slice(0, 10) : strings.unavailable },
            { label: strings.field.blockedBy, value: task.blockedBy.length ? task.blockedBy.map((t) => t.title).join(', ') : strings.none },
            { label: strings.field.id, value: task.id, code: true }
          ]}
        />
      </Collapsible>
      <Button variant="ghost" icon="open-external" onPress={() => openInResolflow(view.link)}>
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
    </Stack>
  )
}

export function TasksSection() {
  const id = read(selectedTask)
  return id ? <DetailView id={id} /> : <ListView />
}
