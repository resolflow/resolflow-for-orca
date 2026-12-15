// SPDX-License-Identifier: Apache-2.0
// Panel presentation helpers: labels never guess, ordering puts current work first, text stays text.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byUrgency, describeBlocks, inFilter, matches, priorityLabel, statusLabel } from '../../src/panel/look.ts'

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

test('filters: cancelled tasks are neither active nor done; search by title or id prefix', () => {
  assert.equal(inFilter(t('x', 'cancelled', null), 'active'), false)
  assert.equal(inFilter(t('x', 'cancelled', null), 'done'), false)
  assert.equal(inFilter(t('x', 'done', null), 'done'), true)
  assert.equal(inFilter(t('x', 'weird', null), 'active'), true)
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
