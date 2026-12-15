// SPDX-License-Identifier: Apache-2.0
// Presentation helpers for Cloud values: labels, tones, icons, ordering and filtering.
// Labels only make values readable. Unknown values are shown as Cloud sent them, never guessed.
import type { IconName, Tone } from 'orca'
import type { TaskSummary } from '../protocol/requests.ts'

const STATUS: Record<string, { label: string; tone: Tone; group: 'active' | 'done' | 'closed' }> = {
  draft: { label: 'Draft', tone: 'neutral', group: 'active' },
  open: { label: 'Open', tone: 'neutral', group: 'active' },
  todo: { label: 'To do', tone: 'neutral', group: 'active' },
  in_progress: { label: 'In progress', tone: 'accent', group: 'active' },
  review: { label: 'In review', tone: 'warning', group: 'active' },
  in_review: { label: 'In review', tone: 'warning', group: 'active' },
  needs_review: { label: 'Needs review', tone: 'warning', group: 'active' },
  blocked: { label: 'Blocked', tone: 'danger', group: 'active' },
  done: { label: 'Done', tone: 'success', group: 'done' },
  completed: { label: 'Done', tone: 'success', group: 'done' },
  closed: { label: 'Closed', tone: 'neutral', group: 'closed' },
  cancelled: { label: 'Cancelled', tone: 'neutral', group: 'closed' },
  canceled: { label: 'Cancelled', tone: 'neutral', group: 'closed' }
}

const PRIORITY: Record<string, { label: string; tone: Tone; rank: number }> = {
  critical: { label: 'Critical', tone: 'danger', rank: 0 },
  urgent: { label: 'Urgent', tone: 'danger', rank: 0 },
  high: { label: 'High', tone: 'warning', rank: 1 },
  medium: { label: 'Medium', tone: 'neutral', rank: 2 },
  low: { label: 'Low', tone: 'neutral', rank: 3 }
}

const TYPE: Record<string, { label: string; icon: IconName }> = {
  feature: { label: 'Feature', icon: 'zap' },
  bug: { label: 'Bug', icon: 'bug' },
  improvement: { label: 'Improvement', icon: 'wrench' },
  technical: { label: 'Technical', icon: 'code' },
  refactor: { label: 'Refactor', icon: 'code' },
  chore: { label: 'Chore', icon: 'wrench' },
  docs: { label: 'Docs', icon: 'book' }
}

const STATUS_RANK: Record<string, number> = { in_progress: 0, needs_review: 1, review: 1, in_review: 1, blocked: 2 }

export const statusLabel = (s: string) => STATUS[s]?.label ?? s
export const statusTone = (s: string): Tone => STATUS[s]?.tone ?? 'neutral'
export const priorityLabel = (p: string | null) => (p ? (PRIORITY[p]?.label ?? p) : null)
export const priorityTone = (p: string | null): Tone => (p ? (PRIORITY[p]?.tone ?? 'neutral') : 'neutral')
export const typeLabel = (t: string | null) => (t ? (TYPE[t]?.label ?? t) : null)
export const typeIcon = (t: string | null): IconName => (t ? (TYPE[t]?.icon ?? 'file-text') : 'file-text')

/**
 * Where a task sits in the list, by what the person should do with it:
 * - attention: waiting on a person (review) or stuck (blocked)
 * - progress: being worked on, in Cloud or in a worktree on this computer
 * - next: still to start
 * - finished: done, closed or cancelled (shown folded)
 * Unknown statuses count as still to start, never as finished.
 */
export type ListGroup = 'attention' | 'progress' | 'next' | 'finished'
export const LIST_GROUPS: readonly ListGroup[] = ['attention', 'progress', 'next', 'finished']

const ATTENTION = new Set(['review', 'in_review', 'needs_review', 'blocked'])

export function listGroup(task: TaskSummary, hasWorktree = false): ListGroup {
  const group = STATUS[task.status]?.group ?? 'active'
  if (group !== 'active') return 'finished'
  if (ATTENTION.has(task.status)) return 'attention'
  if (task.status === 'in_progress' || hasWorktree) return 'progress'
  return 'next'
}

/** The one line under a task title: only what is not already clear from its group. */
export function rowMeta(task: TaskSummary, group: ListGroup, worktree?: string): string | undefined {
  const parts: string[] = []
  const impliedStatus = group === 'next' ? ['draft', 'open', 'todo'] : group === 'progress' ? ['in_progress', 'open', 'todo'] : []
  if (!impliedStatus.includes(task.status)) parts.push(statusLabel(task.status))
  const rank = PRIORITY[task.priority ?? '']?.rank
  if (group !== 'finished' && rank !== undefined && rank <= 1) parts.push(priorityLabel(task.priority) as string)
  if (task.todoCount) parts.push(`${task.todosDone ?? 0}/${task.todoCount} todos`)
  if (worktree) parts.push(`⎇ ${worktree}`)
  return parts.length ? parts.join(' · ') : undefined
}

/** Work in progress first, then by priority, then by title: what to pick up next is on top. */
export function byUrgency(a: TaskSummary, b: TaskSummary): number {
  const s = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)
  if (s) return s
  const p = (PRIORITY[a.priority ?? '']?.rank ?? 4) - (PRIORITY[b.priority ?? '']?.rank ?? 4)
  if (p) return p
  return a.title.localeCompare(b.title)
}

export function matches(task: TaskSummary, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return task.title.toLowerCase().includes(q) || (task.type ?? '').includes(q) || task.id.startsWith(q)
}

/**
 * A task description written as "LABEL:" lines and "- " bullets, split into display blocks.
 * Text only: no markup is interpreted, links stay plain text.
 */
export type DescriptionBlock = { kind: 'heading' | 'bullet' | 'text'; text: string }

export function describeBlocks(description: string, max = 80): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = []
  for (const raw of description.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (/^[A-Z][A-Z /&-]{1,30}:$/.test(line)) blocks.push({ kind: 'heading', text: line.slice(0, -1) })
    else if (/^[-*•]\s+/.test(line)) blocks.push({ kind: 'bullet', text: line.replace(/^[-*•]\s+/, '') })
    else blocks.push({ kind: 'text', text: line })
    if (blocks.length >= max) break
  }
  return blocks
}
