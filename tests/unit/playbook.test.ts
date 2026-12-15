// SPDX-License-Identifier: Apache-2.0
// ORCA-007: the Cloud playbook is parsed as reported, never derived (T20).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePlaybook, parseTaskDetail } from '../../src/connector/dto.ts'

/** Captured from resolflow.ai (demo project, "Tính năng" template) on 2026-12-15. */
const REAL = {
  playbook: 'Tính năng',
  state: 'working',
  stage: {
    number: 1,
    of: 5,
    name: 'Spec',
    performer: 'coder',
    instructions: 'Viết spec ngắn: vấn đề, thay đổi và tiêu chí nghiệm thu. Nộp dưới dạng ghi chú để team xác nhận.',
    gate: 'member',
    required_evidence: ['note'],
    missing_evidence: ['note'],
    note_template: '## Problem\n- ...'
  },
  returned_reason: null,
  last_decision: null,
  delegated_to: null,
  stages: ['1. Spec ←', '2. Làm', '3. Kiểm chứng', '4. Review', '5. Phát hành'],
  next_step: 'Do the work for "Spec", then hand in…'
}

test('real Cloud playbook: stage, gate, evidence and stage list as reported', () => {
  const p = parsePlaybook(REAL)
  assert.ok(p)
  assert.equal(p.name, 'Tính năng')
  assert.equal(p.state, 'working')
  assert.deepEqual(p.stage, {
    number: 1,
    of: 5,
    name: 'Spec',
    performer: 'coder',
    gate: 'member',
    instructions: REAL.stage.instructions,
    requiredEvidence: ['note'],
    missingEvidence: ['note']
  })
  assert.deepEqual(p.stages, [
    { name: 'Spec', current: true },
    { name: 'Làm', current: false },
    { name: 'Kiểm chứng', current: false },
    { name: 'Review', current: false },
    { name: 'Phát hành', current: false }
  ])
  assert.equal(JSON.stringify(p).includes('next_step'), false, 'agent instructions are not carried to the panel')
})

test('returned and decided states come through as Cloud wrote them; nothing is derived', () => {
  const p = parsePlaybook({
    ...REAL,
    state: 'returned',
    returned_reason: '<b>Missing</b> tests $(rm -rf ~)\n second line',
    last_decision: { decision: 'return', by: 'Reviewer', at: '2026-12-15T05:00:00Z' },
    stage: { ...REAL.stage, missing_evidence: [] }
  })
  assert.equal(p?.state, 'returned')
  assert.equal(p?.returnedReason, '<b>Missing</b> tests $(rm -rf ~)\n second line')
  assert.equal(p?.lastDecision, 'return · Reviewer · 2026-12-15T05:00:00Z')
  assert.deepEqual(p?.stage?.missingEvidence, [])
  // An unknown future state is kept, not mapped to a guess.
  assert.equal(parsePlaybook({ ...REAL, state: 'quantum_review' })?.state, 'quantum_review')
})

test('no playbook, malformed playbook and missing stage', () => {
  assert.equal(parsePlaybook(null), null)
  assert.equal(parsePlaybook({ state: 'working' }), null, 'no name')
  assert.equal(parsePlaybook('x'), null)
  const p = parsePlaybook({ playbook: 'X', state: 'working', stage: null, stages: [1, null, '2. B'] })
  assert.equal(p?.stage, null)
  assert.deepEqual(p?.stages, [{ name: 'B', current: false }])
})

test('task detail carries the playbook from the top level of get_task_by_id', () => {
  const detail = parseTaskDetail(
    { task: { id: 't1', title: 'T', status: 'draft', project: { id: 'p1' } }, todo_progress: { total: 2, done: 0 }, playbook: REAL },
    'p1'
  )
  assert.equal(detail.playbook?.stage?.name, 'Spec')
  assert.equal(parseTaskDetail({ task: { id: 't1', title: 'T', status: 'open', project: { id: 'p1' } }, playbook: null }, 'p1').playbook, null)
})
