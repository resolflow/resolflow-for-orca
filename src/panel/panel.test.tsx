// SPDX-License-Identifier: Apache-2.0
// Mounts the panel with Orca's runtime and checks (`orca plugin test .`).
import { assert, mockHost, mount, test } from 'orca/testing'
import type { HostCapabilities } from '../host/capabilities.ts'
import type { AppStatus, BindingView, ConnectionView, LocalChoices, TaskListPage, TaskSummary, TaskView } from '../protocol/requests.ts'
import type { Result } from '../shared/result.ts'
import * as panel from './panel.tsx'

const TOKEN = 'rf_test_token_aaaaaaaaaaaaaaaa'
const UNTRUSTED = '<b>Untrusted</b> $(rm -rf ~)'
const status = (secretProtection: 'os-keyring' | 'unavailable' = 'os-keyring'): Result<AppStatus> => ({
  ok: true,
  data: {
    pluginVersion: '0.1.0',
    host: { api: { major: 1, minor: 10 }, features: {}, secretProtection } as HostCapabilities,
    connection: { state: 'disconnected' }
  }
})
const task = (id: string, title: string): TaskSummary => ({ id, title, status: 'open', priority: 'high', type: 'feature', todoCount: 3, todosDone: 1, dueDate: null })
const page = (tasks: TaskSummary[], nextCursor: string | null = null): Result<TaskListPage> => ({ ok: true, data: { tasks, nextCursor, fetchedAt: 0, stale: false } })
const disconnected: Result<ConnectionView> = { ok: true, data: { state: 'disconnected' } }
const connected = (id = 'p1', name = 'Demo Project'): Result<ConnectionView> => ({
  ok: true,
  data: { state: 'connected', project: { id, name }, credential: 'keyring', connectedAt: '2026-12-15T00:00:00Z', verified: true }
})
const detail: Result<TaskView> = {
  ok: true,
  data: {
    task: { ...task('t1', UNTRUSTED), playbook: null, description: 'Line 1 <img src=x onerror=alert(1)>', milestone: 'M1', updatedAt: null, blockedBy: [], blocks: [] },
    link: 'https://app.resolflow.ai/dashboard',
    deepLink: false,
    projectName: 'Demo Project',
    projectId: 'a2b3ab62-ff4f-46eb-8568-e51b45f42b55',
    fetchedAt: 0,
    stale: false
  }
}
const text = (view: { tree(): unknown }) => JSON.stringify(view.tree())
const TASK1 = '3aceebe2-73e5-4831-b832-e9aca4e7aa99'
const detailOf = (id: string): Result<TaskView> => (detail.ok ? { ok: true, data: { ...detail.data, task: { ...detail.data.task, id } } } : detail)
const NOT_LINKED = { state: 'not_linked', canLaunch: false, canFocus: false, canResume: false } as const
const IDLE = { state: 'idle', canLaunch: true, canFocus: false, canResume: false } as const
const unbound = (taskId = TASK1): Result<BindingView> => ({ ok: true, data: { taskId, local: NOT_LINKED, binding: null, operation: null } })
const linked = (taskId = TASK1, state: 'linked' | 'missing' = 'linked', local: BindingView['local'] = state === 'linked' ? IDLE : NOT_LINKED): Result<BindingView> => ({
  ok: true,
  data: {
    taskId,
    local,
    binding: { workspaceKey: 'w_cccccccccccccccccccccccccccccccc', name: 'rf-3aceebe2', branch: 'rf-3aceebe2', projectName: 'orca-test-repo', origin: 'plugin', state, linkedAt: '' },
    operation: null
  }
})
const choices: Result<LocalChoices> = {
  ok: true,
  data: {
    projects: [
      { id: 'repo:git1', name: 'orca-test-repo', kind: 'git' },
      { id: 'repo:fold', name: '~', kind: 'folder' }
    ],
    workspaces: [
      { key: 'w_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'main', kind: 'worktree', projectId: 'repo:git1', projectName: 'orca-test-repo', branch: 'main', boundTaskId: null },
      { key: 'w_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'other', kind: 'worktree', projectId: 'repo:git1', projectName: 'orca-test-repo', branch: 'other', boundTaskId: 'zzz' }
    ],
    excluded: 2,
    truncated: false
  }
}
function bindingHost(extra: Record<string, (input: unknown) => unknown>) {
  return mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => connected(),
      'tasks.list': () => page([task(TASK1, 'First')]),
      'tasks.get': () => detailOf(TASK1),
      'workspaces.choices': () => choices,
      ...extra
    }
  })
}

test('disconnected: connect form, no task list, no sample data', async () => {
  const host = mockHost({ requests: { 'app.status': () => status(), 'connection.status': () => disconnected } })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(view.find({ label: 'Project token' }))
  assert.ok(!text(view).includes('Sample'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('connected: real tasks listed, untrusted text stays a plain string', async () => {
  const host = mockHost({
    requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([task('t1', UNTRUSTED), task('t2', 'Second')]) }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Demo Project' }))
  assert.ok(text(view).includes(JSON.stringify(UNTRUSTED)))
  assert.ok(text(view).includes('High · 1/3 todos'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('empty project shows an empty state', async () => {
  const host = mockHost({ requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([]) } })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('No tasks yet'))
  await view.unmount()
})

test('load more appends the next page', async () => {
  const seen: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => connected(),
      'tasks.list': (input) => {
        seen.push(input)
        return (input as { cursor?: string }).cursor === 'c2' ? page([task('t3', 'Third')]) : page([task('t1', 'First')], 'c2')
      }
    }
  })
  const view = await mount(panel, { host })
  await view.press({ text: 'Load more' })
  assert.ok(text(view).includes('"First"') && text(view).includes('"Third"'))
  assert.equal(view.find({ text: 'Load more' }), null)
  assert.deepEqual(seen, [{ refresh: false }, { cursor: 'c2' }])
  await view.unmount()
})

test('opening a task shows its detail as text and returns to the list', async () => {
  const host = mockHost({
    requests: { 'app.status': () => status(), 'connection.status': () => connected(), 'tasks.list': () => page([task('t1', UNTRUSTED)]), 'tasks.get': () => detail }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: 't1' })
  assert.ok(view.find({ text: 'Line 1 <img src=x onerror=alert(1)>' }))
  assert.ok(view.find({ text: 'Open Resolflow' }))
  assert.ok(view.find({ text: 'Opens your Resolflow dashboard. Choose “Demo Project” in the project menu at the top to find this task.' }))
  assert.ok(view.find({ text: 'Cloud data is read-only here. Task changes happen in Resolflow or through your agent.' }))
  await view.press({ text: '← Tasks' })
  assert.equal(view.find({ text: 'Open Resolflow' }), null)
  assert.ok(text(view).includes('High · 1/3 todos'))
  await view.unmount()
})

test('task list error offers retry', async () => {
  let fail = true
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => connected(),
      'tasks.list': () => (fail ? { ok: false, error: { code: 'network', message: 'x' } } : page([task('t1', 'Back online')]))
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Could not reach Resolflow. Check your connection and try again.' }))
  fail = false
  await view.press({ text: 'Retry' })
  assert.ok(text(view).includes('Back online'))
  await view.unmount()
})

test('connect: field masked and cleared, token never shown, tasks appear', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => disconnected,
      'connection.connect': (input) => {
        sent.push(input)
        return connected()
      },
      'tasks.list': () => page([task('t1', 'After connect')])
    }
  })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('"password"'), 'token input is a password field')
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.deepEqual(sent, [{ token: TOKEN, remember: true }])
  assert.equal(view.find({ label: 'Project token' }), null, 'form replaced by the connected card')
  assert.ok(text(view).includes('After connect'))
  assert.ok(!text(view).includes(TOKEN), 'token is not left anywhere in the panel')
  await view.unmount()
})

test('connect failure shows a recovery message, not a success', async () => {
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => disconnected,
      'connection.connect': () => ({ ok: false, error: { code: 'unauthorized', message: 'x' } })
    }
  })
  const view = await mount(panel, { host })
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.ok(view.find({ text: 'Resolflow did not accept this token. Check that it is current and was copied completely.' }))
  assert.ok(view.find({ text: 'Not connected' }))
  await view.unmount()
})

test('without an OS keyring the remember switch is replaced by a session-only notice', async () => {
  const sent: unknown[] = []
  const host = mockHost({
    requests: {
      'app.status': () => status('unavailable'),
      'connection.status': () => disconnected,
      'connection.connect': (input) => {
        sent.push(input)
        return disconnected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'No OS keyring available: the token is kept only until Orca restarts.' }))
  await view.type({ label: 'Project token' }, TOKEN)
  await view.press({ text: 'Connect' })
  assert.deepEqual(sent, [{ token: TOKEN, remember: false }])
  await view.unmount()
})

test('disconnect clears the tasks of the previous project', async () => {
  let current = connected()
  const host = mockHost({
    requests: {
      'app.status': () => status(),
      'connection.status': () => current,
      'tasks.list': () => page([task('t1', 'Private task of A')]),
      'connection.disconnect': () => {
        current = disconnected
        return disconnected
      }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(text(view).includes('Private task of A'))
  await view.press({ text: 'Disconnect' })
  assert.ok(view.find({ text: 'Not connected' }))
  assert.ok(!text(view).includes('Private task of A'))
  await view.unmount()
})

test('workspace: unlinked task offers link and new worktree; link picks a local workspace', async () => {
  const sent: unknown[] = []
  const host = bindingHost({
    'binding.get': () => unbound(),
    'binding.link': (input) => {
      sent.push(input)
      return linked()
    }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Create a worktree for this task and start your agent in it.' }))
  await view.press({ text: 'Link existing' })
  assert.ok(view.find({ text: '2 remote, SSH or WSL items are not shown: only this computer is supported.' }))
  await view.select({ label: 'Workspace on this computer' }, 'w_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  await view.press({ text: 'Link' })
  assert.deepEqual(sent, [{ taskId: TASK1, workspaceKey: 'w_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }])
  assert.ok(view.find({ text: 'Open in Orca' }))
  assert.ok(text(view).includes('orca-test-repo'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('workspace: new worktree needs a review step, then one confirmed create', async () => {
  const sent: unknown[] = []
  const host = bindingHost({
    'binding.get': () => unbound(),
    'binding.create': (input) => {
      sent.push(input)
      return linked()
    }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  await view.press({ text: 'Only create a worktree' })
  assert.equal(view.valueOf({ label: 'Worktree name' }), 'rf-3aceebe2')
  await view.select({ label: 'Git project on this computer' }, 'repo:git1')
  await view.press({ text: 'Review' })
  assert.equal(sent.length, 0, 'review does not create')
  assert.ok(view.find({ text: 'Orca will create the branch and worktree “rf-3aceebe2” in “orca-test-repo” and link it to this task.' }))
  assert.ok(view.find({ text: 'Orca runs this project’s setup script as its settings say. No agent is started.' }))
  await view.press({ text: 'Create worktree' })
  assert.deepEqual(sent, [{ taskId: TASK1, projectId: 'repo:git1', name: 'rf-3aceebe2' }])
  assert.ok(view.find({ text: 'Open in Orca' }))
  await view.unmount()
})

test('workspace: an unsafe name blocks review', async () => {
  const host = bindingHost({ 'binding.get': () => unbound() })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  await view.press({ text: 'Only create a worktree' })
  await view.select({ label: 'Git project on this computer' }, 'repo:git1')
  await view.type({ label: 'Worktree name' }, 'x; rm -rf ~', { replace: true })
  await assert.rejects(view.press({ text: 'Review' }), /disabled/)
  assert.equal(view.find({ text: 'Create worktree' }), null)
  await view.type({ label: 'Worktree name' }, 'rf-ok', { replace: true })
  await view.press({ text: 'Review' })
  assert.ok(view.find({ text: 'Create worktree' }))
  await view.unmount()
})

test('workspace: unknown creation asks to check again; missing workspace offers recovery', async () => {
  let answer: Result<BindingView> = {
    ok: true,
    data: { taskId: TASK1, local: NOT_LINKED, binding: null, operation: { kind: 'create-workspace', phase: 'unknown', name: 'rf-3aceebe2', startedAt: '' } }
  }
  const host = bindingHost({ 'binding.get': () => answer, 'binding.reconcile': () => linked(TASK1, 'missing') })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Orca did not confirm whether the worktree “rf-3aceebe2” was created. Check again before trying anything else.' }))
  assert.equal(view.find({ text: 'New worktree' }), null)
  await view.press({ text: 'Check again' })
  assert.ok(view.find({ text: 'The linked workspace is no longer in Orca. Nothing was recreated. Link another workspace or unlink.' }))
  assert.ok(view.find({ text: 'Link another' }))
  assert.equal(view.find({ text: 'Open in Orca' }), null)
  answer = unbound()
  await view.unmount()
})

test('workspace: a refused action shows its reason, not a success', async () => {
  const host = bindingHost({
    'binding.get': () => linked(),
    'binding.open': () => ({ ok: false, error: { code: 'capability_denied', message: 'Orca could not run workspace.open' } })
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  await view.press({ text: 'Open in Orca' })
  assert.ok(view.find({ text: 'Orca could not run workspace.open' }))
  await view.unmount()
})

test('agent: Cloud and local status are labelled apart; start needs setup confirmation and shows the exact prompt', async () => {
  const sent: unknown[] = []
  const host = bindingHost({
    'binding.get': () => linked(),
    'agent.launch': (input) => {
      sent.push(input)
      return linked(TASK1, 'linked', { state: 'running', agent: 'claude', agentState: 'working', canLaunch: false, canFocus: true, canResume: false })
    }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Cloud status' }))
  assert.ok(view.find({ text: 'Local session status' }))
  assert.ok(view.find({ text: 'No agent started' }))
  const prompt = text(view)
  assert.ok(prompt.includes(`Work on Resolflow task ${TASK1} (Resolflow project a2b3ab62-ff4f-46eb-8568-e51b45f42b55)`))
  await assert.rejects(view.press({ text: 'Start Claude Code' }), /disabled/)
  await view.toggle({ label: 'Claude Code on this computer has Resolflow MCP set up for “Demo Project”' })
  await view.press({ text: 'Start Claude Code' })
  assert.deepEqual(sent, [{ taskId: TASK1, agent: 'claude', setupConfirmed: true }])
  assert.ok(view.find({ text: 'Running' }))
  assert.ok(view.find({ text: 'Focus agent' }))
  assert.equal(view.find({ text: 'Start Claude Code' }), null, 'no second start while running')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('agent: an ended session offers resume and a new start; unknown start asks to check', async () => {
  let answer = linked(TASK1, 'linked', { state: 'ended', agent: 'claude', canLaunch: true, canFocus: false, canResume: true })
  const host = bindingHost({ 'binding.get': () => answer })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Resume session' }))
  assert.ok(view.find({ text: 'Start a new Claude Code session' }))
  await view.press({ text: '← Tasks' })
  answer = {
    ok: true,
    data: {
      ...(linked() as { ok: true; data: BindingView }).data,
      local: { state: 'unknown', canLaunch: false, canFocus: false, canResume: false, reason: 'timeout' },
      operation: { kind: 'launch-agent', phase: 'unknown', name: 'claude', startedAt: '' }
    }
  }
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Orca did not confirm whether the agent started. Check again before starting another one.' }))
  assert.equal(view.find({ text: 'Start Claude Code' }), null)
  await view.unmount()
})

test('playbook: Cloud stage, gate and evidence are shown read-only; a return shows its reason', async () => {
  const withPlaybook = (state: string, returnedReason: string | null): Result<TaskView> =>
    detail.ok
      ? {
          ok: true,
          data: {
            ...detail.data,
            task: {
              ...detail.data.task,
              id: TASK1,
              playbook: {
                name: 'Feature',
                state,
                stage: { number: 1, of: 5, name: 'Spec', performer: 'coder', gate: 'member', instructions: 'Write a short spec.', requiredEvidence: ['note'], missingEvidence: ['note'] },
                stages: [{ name: 'Spec', current: true }, { name: 'Làm', current: false }],
                returnedReason,
                lastDecision: null,
                delegatedTo: null
              }
            }
          }
        }
      : detail
  let answer = withPlaybook('working', null)
  const host = bindingHost({ 'tasks.get': () => answer, 'binding.get': () => unbound() })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Feature' }))
  assert.ok(view.find({ text: 'In progress' }))
  assert.ok(text(view).includes('1/5 · Spec'))
  assert.ok(text(view).includes('A project member approves'))
  assert.ok(view.find({ text: '1. Spec ←' }))
  for (const forbidden of ['Approve', 'Advance', 'Submit for review']) assert.equal(view.find({ text: forbidden }), null, forbidden)

  answer = withPlaybook('returned', '<b>Add tests</b> $(rm -rf ~)')
  await view.press({ text: 'Refresh' })
  assert.ok(view.find({ text: 'Returned' }))
  assert.ok(view.find({ text: 'Sent back by a reviewer' }))
  assert.ok(view.find({ text: '<b>Add tests</b> $(rm -rf ~)' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('playbook: a task without one says so', async () => {
  const host = bindingHost({ 'binding.get': () => unbound() })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  assert.ok(view.find({ text: 'Playbook: none. Resolflow says this task follows no playbook.' }))
  await view.unmount()
})

test('quick start: one reviewed click creates the worktree, then starts the agent; not before the setup is confirmed', async () => {
  const sent: { name: string; input: unknown }[] = []
  const host = bindingHost({
    'binding.get': () => unbound(),
    'binding.create': (input) => {
      sent.push({ name: 'create', input })
      return linked(TASK1, 'linked', { state: 'idle', canLaunch: true, canFocus: false, canResume: false })
    },
    'agent.launch': (input) => {
      sent.push({ name: 'launch', input })
      return linked(TASK1, 'linked', { state: 'running', agent: 'claude', agentState: 'working', canLaunch: false, canFocus: true, canResume: false })
    }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  // The default name is in the preview next to the button (editing it is folded away).
  assert.ok(text(view).includes('Creates branch and worktree “rf-3aceebe2” in “orca-test-repo”'))
  await assert.rejects(view.press({ text: 'Create worktree & start Claude Code' }), /disabled/)
  assert.equal(sent.length, 0)
  await view.toggle({ label: 'Claude Code on this computer has Resolflow MCP set up for “Demo Project”' })
  assert.ok(text(view).includes('Creates branch and worktree “rf-3aceebe2” in “orca-test-repo”'))
  await view.press({ text: 'Create worktree & start Claude Code' })
  assert.deepEqual(sent, [
    { name: 'create', input: { taskId: TASK1, projectId: 'repo:git1', name: 'rf-3aceebe2' } },
    { name: 'launch', input: { taskId: TASK1, agent: 'claude', setupConfirmed: true } }
  ])
  assert.ok(view.find({ text: 'Focus agent' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('quick start: an unconfirmed worktree creation stops before any agent starts', async () => {
  let launches = 0
  const host = bindingHost({
    'binding.get': () => unbound(),
    'binding.create': () => ({
      ok: true,
      data: { taskId: TASK1, local: NOT_LINKED, binding: null, operation: { kind: 'create-workspace', phase: 'unknown', name: 'rf-3aceebe2', startedAt: '' } }
    }),
    'agent.launch': () => {
      launches += 1
      return unbound()
    }
  })
  const view = await mount(panel, { host })
  await view.press({ testId: TASK1 })
  await view.toggle({ label: 'Claude Code on this computer has Resolflow MCP set up for “Demo Project”' })
  await view.press({ text: 'Create worktree & start Claude Code' })
  assert.equal(launches, 0)
  assert.ok(view.find({ text: 'Check again' }))
  await view.unmount()
})
