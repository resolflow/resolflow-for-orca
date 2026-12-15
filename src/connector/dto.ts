// SPDX-License-Identifier: Apache-2.0
// Parses Cloud answers into the minimal shapes the plugin uses. Unknown or malformed data is
// rejected instead of guessed, and only allowlisted fields are kept.
import { CloudError } from './client.ts'

export type ProjectIdentity = { id: string; name: string }

const ID = /^[A-Za-z0-9_-]{1,64}$/

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()
  return clean.length === 0 ? null : clean.slice(0, max)
}

/** `get_project_context` → the project the token is scoped to. */
export function parseProjectIdentity(answer: unknown): ProjectIdentity {
  const project = (answer as { project?: { id?: unknown; name?: unknown } } | null)?.project
  const id = typeof project?.id === 'string' && ID.test(project.id) ? project.id : null
  const name = text(project?.name, 120)
  if (!id || !name) throw new CloudError('unknown', 'Resolflow did not return a project for this token')
  return { id, name }
}

export type TaskSummary = {
  id: string
  title: string
  /** Raw Cloud status, never remapped. */
  status: string
  priority: string | null
  type: string | null
  todoCount: number | null
  todosDone: number | null
  dueDate: string | null
}

/**
 * The task's delivery playbook exactly as Cloud reports it (`get_task_by_id` → `playbook`).
 * Read-only: the plugin never derives an approval or a next stage from it. Unknown values stay
 * as Cloud sent them (after validation) so a new state still shows instead of being guessed.
 */
export type TaskPlaybook = {
  name: string
  /** Cloud's playbook state, e.g. `working`; shown as is. */
  state: string
  stage: {
    number: number | null
    of: number | null
    name: string
    /** Role that performs the stage, e.g. `coder`. */
    performer: string | null
    /** Who must approve before the next stage, e.g. `member`; null when no gate. */
    gate: string | null
    instructions: string | null
    requiredEvidence: string[]
    missingEvidence: string[]
  } | null
  /** Stage names in order; `current` marks the stage Cloud points at. */
  stages: { name: string; current: boolean }[]
  /** Why a reviewer sent the stage back (Cloud text). */
  returnedReason: string | null
  /** The last review decision, as text, when Cloud gives one. */
  lastDecision: string | null
  delegatedTo: string | null
}

export type TaskDetail = TaskSummary & {
  /** null: Cloud says this task follows no playbook. */
  playbook: TaskPlaybook | null
  description: string | null
  milestone: string | null
  updatedAt: string | null
  blockedBy: { id: string; title: string; status: string }[]
  blocks: { id: string; title: string; status: string }[]
}

export type TaskPage = { tasks: TaskSummary[]; nextCursor: string | null }

const TOKEN_WORD = /^[a-z][a-z0-9_-]{0,39}$/
const CURSOR = /^[A-Za-z0-9+/=_.:-]{1,512}$/
const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/
export const MAX_DESCRIPTION = 8_000

function word(value: unknown): string | null {
  return typeof value === 'string' && TOKEN_WORD.test(value) ? value : null
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1_000_000 ? value : null
}

function date(value: unknown): string | null {
  return typeof value === 'string' && DATE.test(value) ? value : null
}

/** Keeps line breaks in long text, drops other control characters. */
function longText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ').trim()
  if (clean.length === 0) return null
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

function summary(raw: unknown): TaskSummary | null {
  const t = raw as Record<string, unknown> | null
  if (!t || typeof t.id !== 'string' || !ID.test(t.id)) return null
  const title = text(t.title, 300)
  const status = word(t.status)
  if (!title || !status) return null
  return {
    id: t.id,
    title,
    status,
    priority: word(t.priority),
    type: word(t.type),
    todoCount: count(t.todoCount),
    todosDone: count(t.todosDone),
    dueDate: date(t.due_date)
  }
}

/** `list_tasks` → one page. Malformed rows are skipped, never guessed. */
export function parseTaskPage(answer: unknown, maxItems: number): TaskPage {
  const a = answer as { tasks?: unknown; next_cursor?: unknown } | null
  if (!a || !Array.isArray(a.tasks)) throw new CloudError('unknown', 'Resolflow returned an unexpected task list')
  const tasks = a.tasks.slice(0, maxItems).map(summary).filter((t): t is TaskSummary => t !== null)
  const nextCursor = typeof a.next_cursor === 'string' && CURSOR.test(a.next_cursor) ? a.next_cursor : null
  return { tasks, nextCursor }
}

function links(value: unknown): TaskDetail['blockedBy'] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, 50)
    .map((raw) => {
      const r = raw as Record<string, unknown> | null
      const id = typeof r?.task_id === 'string' && ID.test(r.task_id) ? r.task_id : null
      const title = text(r?.title, 300)
      const status = word(r?.status)
      return id && title && status ? { id, title, status } : null
    })
    .filter((x): x is { id: string; title: string; status: string } => x !== null)
}

/** `get_task_by_id` → detail. The task must belong to `projectId`, the connected project. */
function words(value: unknown, max = 20): string[] {
  return Array.isArray(value) ? value.slice(0, max).map((v) => text(v, 60)).filter((v): v is string => !!v) : []
}

/** A decision or person may come as a string or a small object; keep readable text only. */
function describeValue(value: unknown): string | null {
  if (typeof value === 'string') return text(value, 300)
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const parts = ['decision', 'action', 'name', 'by', 'reason', 'at']
    .map((k) => text(v[k], 200))
    .filter((p): p is string => !!p)
  return parts.length ? parts.join(' · ').slice(0, 300) : null
}

export function parsePlaybook(value: unknown): TaskPlaybook | null {
  const p = value as Record<string, unknown> | null
  if (!p || typeof p !== 'object') return null
  const name = text(p.playbook, 120) ?? text(p.name, 120)
  const state = text(p.state, 40)
  if (!name || !state) return null
  const s = p.stage as Record<string, unknown> | null | undefined
  const stage = s && typeof s === 'object' && text(s.name, 120)
    ? {
        number: count(s.number),
        of: count(s.of),
        name: text(s.name, 120) as string,
        performer: text(s.performer, 40),
        gate: text(s.gate, 40),
        instructions: longText(s.instructions, 2_000),
        requiredEvidence: words(s.required_evidence),
        missingEvidence: words(s.missing_evidence)
      }
    : null
  // Cloud sends "1. Spec ←": strip the numbering, read the arrow as the current marker.
  const stages = (Array.isArray(p.stages) ? p.stages.slice(0, 30) : []).flatMap((raw) => {
    const label = text(raw, 140)
    if (!label) return []
    const current = /←\s*$/.test(label)
    const name = label.replace(/←\s*$/, '').replace(/^\d+\.\s*/, '').trim()
    return name ? [{ name, current }] : []
  })
  return {
    name,
    state,
    stage,
    stages,
    returnedReason: longText(p.returned_reason, 2_000),
    lastDecision: describeValue(p.last_decision),
    delegatedTo: describeValue(p.delegated_to)
  }
}

export function parseTaskDetail(answer: unknown, projectId: string): TaskDetail {
  const a = answer as { task?: Record<string, unknown>; todo_progress?: { total?: unknown; done?: unknown }; playbook?: unknown } | null
  const base = summary(a?.task)
  const project = a?.task?.project as { id?: unknown } | undefined
  if (!a?.task || !base) throw new CloudError('not_found', 'That task is not available')
  if (project?.id !== projectId) throw new CloudError('forbidden', 'That task belongs to a different project')
  const milestone = a.task.milestone as { name?: unknown } | null | undefined
  return {
    ...base,
    todoCount: count(a.todo_progress?.total) ?? count(a.task.todoCount),
    todosDone: count(a.todo_progress?.done) ?? base.todosDone,
    playbook: parsePlaybook(a.playbook),
    description: longText(a.task.description, MAX_DESCRIPTION),
    milestone: text(milestone?.name, 120),
    updatedAt: date(a.task.updatedAt),
    blockedBy: links(a.task.blocked_by),
    blocks: links(a.task.blocks)
  }
}
