// SPDX-License-Identifier: Apache-2.0
// Panel presentation helpers: labels never guess, ordering puts current work first, text stays text.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byUrgency, describeBlocks, listGroup, matches, priorityLabel, rowMeta, statusLabel } from '../../src/panel/look.ts'

const t = (id: string, status: string, priority: string | null, title = id) =>
  ({ id, title, status, priority, type: 'bug', todoCount: null, todosDone: null, dueDate: null })

test('unknown Cloud values are shown as sent', () => {
  assert.equal(statusLabel('in_progress'), 'In progress')
  assert.equal(statusLabel('quantum'), 'quantum')
  assert.equal(priorityLabel('critical'), 'Critical')
  assert.equal(priorityLabel('p0'), 'p0')
  assert.equal(priorityLabel(null), null)
})

test('work in progress first, then priority, then title', () => {
  const sorted = [t('a', 'open', 'low'), t('b', 'open', 'critical'), t('c', 'in_progress', 'low'), t('d', 'open', 'high')].sort(byUrgency)
  assert.deepEqual(sorted.map((x) => x.id), ['c', 'b', 'd', 'a'])
})

test('groups by what to do next; search by title or id prefix', () => {
  assert.equal(listGroup(t('x', 'cancelled', null)), 'finished')
  assert.equal(listGroup(t('x', 'done', null)), 'finished')
  assert.equal(listGroup(t('x', 'needs_review', null)), 'attention')
  assert.equal(listGroup(t('x', 'blocked', null)), 'attention')
  assert.equal(listGroup(t('x', 'in_progress', null)), 'progress')
  assert.equal(listGroup(t('x', 'open', null), true), 'progress', 'a task with a worktree here is in progress')
  assert.equal(listGroup(t('x', 'open', null)), 'next')
  assert.equal(listGroup(t('x', 'weird', null)), 'next', 'unknown status is never hidden as finished')
  assert.ok(matches(t('ba52d047', 'open', null, 'Reject malformed JSON'), 'json'))
  assert.ok(matches(t('ba52d047', 'open', null, 'x'), 'ba52'))
  assert.ok(!matches(t('ba52d047', 'open', null, 'x'), 'zzz'))
})

test('description blocks: headings and bullets recognised, markup left as plain text', () => {
  const blocks = describeBlocks('WHAT:\n- Fix <b>it</b> $(rm -rf ~)\n\n[link](javascript:alert(1))\nACCEPTANCE:\n* done')
  assert.deepEqual(blocks, [
    { kind: 'heading', text: 'WHAT' },
    { kind: 'bullet', text: 'Fix <b>it</b> $(rm -rf ~)' },
    { kind: 'text', text: '[link](javascript:alert(1))' },
    { kind: 'heading', text: 'ACCEPTANCE' },
    { kind: 'bullet', text: 'done' }
  ])
  assert.equal(describeBlocks('x\n'.repeat(500)).length, 80)
})

test('row meta shows only what the group does not already say', () => {
  const task = { ...t('x', 'open', 'medium'), todoCount: 3, todosDone: 1 }
  assert.equal(rowMeta(task, 'next'), '1/3 todos')
  assert.equal(rowMeta({ ...task, priority: 'high' }, 'next', 'rf-x'), 'High · 1/3 todos · ⎇ rf-x')
  assert.equal(rowMeta({ ...task, status: 'needs_review', priority: 'critical' }, 'attention'), 'Needs review · Critical · 1/3 todos')
  assert.equal(rowMeta({ ...task, status: 'weird', todoCount: null }, 'next'), 'weird')
  assert.equal(rowMeta({ ...task, todoCount: null }, 'next'), undefined)
})
