// SPDX-License-Identifier: Apache-2.0
// "Local workspace" section of the task detail (FR-05/FR-06). Every action is a button the person
// presses; creating a worktree shows a preview first and needs a second, explicit confirmation.
// Buttons are disabled while an action runs; the worker also refuses a second concurrent action.
import { atom, Button, Callout, Card, Checkbox, Code, Collapsible, plugin, read, Row, Select, set, Input, Separator, Skeleton, Stack, Text } from 'orca'
import { SUPPORTED_AGENTS, taskPrompt } from '../host/agents.ts'
import type { BindingView, LocalChoices } from '../protocol/requests.ts'
import { defaultWorktreeName, isSafeWorktreeName } from '../security/names.ts'
import { AgentSection, pickedAgent, resetAgentForm, setupConfirmed } from './agent-view.tsx'
import type { ErrorCode, Result } from '../shared/result.ts'
import { errorText, strings } from './strings.ts'

type Load<T> = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error'; code: ErrorCode }
type Mode = { kind: 'view' } | { kind: 'link' } | { kind: 'create'; review: boolean }

export const bindingView = atom<Load<BindingView>>({ state: 'idle' })
export const localChoices = atom<Load<LocalChoices>>({ state: 'idle' })
export const bindingMode = atom<Mode>({ kind: 'view' })
export const bindingBusy = atom(false)
export const bindingError = atom<{ code: ErrorCode; message: string } | null>(null)
export const pickedWorkspace = atom('')
export const pickedProject = atom('')
export const worktreeName = atom('')

let run = 0

export function resetBinding(): void {
  run += 1
  set(bindingView, { state: 'idle' })
  set(localChoices, { state: 'idle' })
  set(bindingMode, { kind: 'view' })
  set(bindingBusy, false)
  set(bindingError, null)
  resetAgentForm()
}

/** Background update of the local status while the task is open; leaves forms and errors alone. */
export async function refreshBindingQuietly(taskId: string): Promise<void> {
  const shown = read(bindingView)
  if (shown.state !== 'ready' || shown.value.taskId !== taskId || read(bindingBusy) || read(bindingMode).kind !== 'view') return
  const mine = run
  try {
    const answer = await plugin.request('binding.get', { taskId }, { timeoutMs: 20_000 })
    if (mine === run && answer.ok && !read(bindingBusy)) set(bindingView, { state: 'ready', value: answer.data })
  } catch {
    // Keep what is shown; the next tick retries.
  }
}

/** True while the local status can change by itself (an agent is starting or running). */
export function localStatusIsLive(): boolean {
  const shown = read(bindingView)
  return shown.state === 'ready' && ['launching', 'running', 'waiting', 'unknown'].includes(shown.value.local.state)
}

export async function loadBinding(taskId: string): Promise<void> {
  resetBinding()
  const mine = run
  set(bindingView, { state: 'loading' })
  try {
    const answer = await plugin.request('binding.get', { taskId }, { timeoutMs: 20_000 })
    if (mine !== run) return
    set(bindingView, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error', code: answer.error.code })
    // Not linked yet: prepare the quick start (local projects and the default name).
    if (answer.ok && !answer.data.binding && !answer.data.operation) {
      set(worktreeName, defaultWorktreeName(taskId))
      set(pickedProject, '')
      void loadChoices(true)
    }
  } catch {
    if (mine === run) set(bindingView, { state: 'error', code: 'unknown' })
  }
}

async function loadChoices(pickSingleProject = false): Promise<void> {
  const mine = run
  set(localChoices, { state: 'loading' })
  try {
    const answer = await plugin.request('workspaces.choices', undefined, { timeoutMs: 20_000 })
    if (mine !== run) return
    set(localChoices, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error', code: answer.error.code })
    if (answer.ok && pickSingleProject) {
      const git = answer.data.projects.filter((p) => p.kind === 'git')
      if (git.length === 1 && !read(pickedProject)) set(pickedProject, git[0].id)
    }
  } catch {
    if (mine === run) set(localChoices, { state: 'error', code: 'unknown' })
  }
}

/** Runs one binding action; the answer replaces the view, a failure is shown with its reason. */
async function act(request: () => Promise<Result<BindingView>>, after: Mode = { kind: 'view' }): Promise<void> {
  if (read(bindingBusy)) return
  const mine = run
  set(bindingBusy, true)
  set(bindingError, null)
  try {
    const answer = await request()
    if (mine !== run) return
    if (answer.ok) {
      set(bindingView, { state: 'ready', value: answer.data })
      set(bindingMode, after)
      resetAgentForm()
    } else {
      set(bindingError, answer.error)
    }
  } catch {
    if (mine === run) set(bindingError, { code: 'unknown', message: errorText('unknown') })
  } finally {
    if (mine === run) set(bindingBusy, false)
  }
}

/**
 * One explicit click for two steps the person reviewed together: create the named worktree,
 * then start the chosen agent in it. Stops after the first step if Orca did not confirm it.
 */
async function quickStart(taskId: string, projectId: string, name: string): Promise<void> {
  if (read(bindingBusy) || !read(setupConfirmed)) return
  const mine = run
  const agent = read(pickedAgent)
  set(bindingBusy, true)
  set(bindingError, null)
  try {
    const created = await plugin.request('binding.create', { taskId, projectId, name }, TIMEOUT)
    if (mine !== run) return
    if (!created.ok) return set(bindingError, created.error)
    set(bindingView, { state: 'ready', value: created.data })
    if (created.data.binding?.state !== 'linked' || !created.data.local.canLaunch) return
    const launched = await plugin.request('agent.launch', { taskId, agent, setupConfirmed: true }, TIMEOUT)
    if (mine !== run) return
    if (launched.ok) set(bindingView, { state: 'ready', value: launched.data })
    else set(bindingError, launched.error)
  } catch {
    if (mine === run) set(bindingError, { code: 'unknown', message: errorText('unknown') })
  } finally {
    if (mine === run) {
      set(bindingBusy, false)
      resetAgentForm()
    }
  }
}

function QuickStart({ taskId, project }: { taskId: string; project: { projectId: string; projectName: string } }) {
  const choices = read(localChoices)
  const busy = read(bindingBusy)
  if (choices.state === 'idle' || choices.state === 'loading') return <Skeleton lines={3} label={strings.loading} />
  if (choices.state === 'error') return <Text tone="danger">{errorText(choices.code)}</Text>
  const gitProjects = choices.value.projects.filter((p) => p.kind === 'git')
  const projectId = read(pickedProject)
  const local = gitProjects.find((p) => p.id === projectId)
  const name = read(worktreeName)
  const nameOk = isSafeWorktreeName(name)
  const agent = read(pickedAgent)
  const agentLabel = SUPPORTED_AGENTS.find((a) => a.id === agent)?.label ?? strings.agent.agent
  const confirmed = read(setupConfirmed)
  let prompt = ''
  try {
    prompt = taskPrompt(taskId, project.projectId)
  } catch {
    prompt = ''
  }
  return (
    <Stack gap="sm">
      <Text>{strings.quick.intro}</Text>
      {gitProjects.length === 0 ? (
        <Text muted>{strings.workspace.noGitProjects}</Text>
      ) : (
        <Row gap="sm" wrap>
          <Select
            label={strings.workspace.pickProject}
            placeholder={strings.workspace.choose}
            value={projectId}
            options={gitProjects.map((p) => ({ value: p.id, label: p.name }))}
            disabled={busy}
            onChange={(value) => set(pickedProject, value)}
          />
          <Select
            label={strings.agent.agent}
            value={agent}
            options={SUPPORTED_AGENTS.map((a) => ({ value: a.id, label: a.label }))}
            disabled={busy}
            onChange={(value) => set(pickedAgent, value)}
          />
        </Row>
      )}
      <Checkbox label={strings.agent.confirmSetup(agentLabel, project.projectName)} checked={confirmed} disabled={busy} onChange={(checked) => set(setupConfirmed, checked)} />
      <Button
        variant="solid"
        tone="accent"
        icon="rocket"
        disabled={busy || !local || !nameOk || !confirmed}
        onPress={() => local && quickStart(taskId, local.id, name)}
      >
        {busy ? strings.workspace.working : strings.quick.go(agentLabel)}
      </Button>
      {local && nameOk ? (
        <Text muted size="xs">
          {strings.quick.preview(name, local.name, agentLabel)}
        </Text>
      ) : null}
      {!nameOk ? (
        <Text tone="danger" size="xs">
          {strings.workspace.nameHelp}
        </Text>
      ) : null}
      <Text muted size="xs">
        {strings.agent.permissionNotice}
      </Text>
      <Collapsible title={strings.quick.options(agentLabel)}>
        <Stack gap="sm">
          <Input label={strings.workspace.nameLabel} defaultValue={name} maxLength={60} invalid={!nameOk} disabled={busy} onChange={(value) => set(worktreeName, value.trim())} />
          <Text muted size="xs">
            {strings.workspace.nameHelp}
          </Text>
          <Text muted size="xs">
            {strings.quick.whatAgentGets(agentLabel)}
          </Text>
          <Code block>{prompt}</Code>
          <Text muted size="xs">
            {strings.agent.setupHelp}
          </Text>
        </Stack>
      </Collapsible>
      <Row gap="sm" wrap>
        <Button variant="ghost" size="sm" disabled={busy} icon="link" onPress={startLink}>
          {strings.workspace.linkExisting}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} icon="branch" onPress={() => startCreate(taskId)}>
          {strings.quick.worktreeOnly}
        </Button>
      </Row>
    </Stack>
  )
}

function startLink(): void {
  set(bindingError, null)
  set(pickedWorkspace, '')
  set(bindingMode, { kind: 'link' })
  void loadChoices()
}

function startCreate(taskId: string): void {
  set(bindingError, null)
  set(pickedProject, '')
  set(worktreeName, defaultWorktreeName(taskId))
  set(bindingMode, { kind: 'create', review: false })
  void loadChoices()
}

function cancel(): void {
  set(bindingError, null)
  set(bindingMode, { kind: 'view' })
}

const TIMEOUT = { timeoutMs: 120_000 }

function ErrorLine() {
  const error = read(bindingError)
  if (!error) return null
  return (
    <Callout tone="danger" icon="error">
      <Text>{error.message || errorText(error.code)}</Text>
    </Callout>
  )
}

function ExcludedNote({ choices }: { choices: LocalChoices }) {
  return (
    <Stack gap="xs">
      {choices.excluded > 0 ? (
        <Text muted size="xs">
          {strings.workspace.excluded(choices.excluded)}
        </Text>
      ) : null}
      {choices.truncated ? (
        <Text muted size="xs">
          {strings.workspace.truncated}
        </Text>
      ) : null}
    </Stack>
  )
}

function LinkForm({ taskId }: { taskId: string }) {
  const choices = read(localChoices)
  const busy = read(bindingBusy)
  if (choices.state === 'idle' || choices.state === 'loading') return <Skeleton lines={2} label={strings.loading} />
  if (choices.state === 'error') return <Text tone="danger">{errorText(choices.code)}</Text>
  const options = choices.value.workspaces.map((w) => ({
    value: w.key,
    label: strings.workspace.option(w.name, w.branch, w.projectName, w.boundTaskId !== null && w.boundTaskId !== taskId),
    disabled: w.boundTaskId !== null && w.boundTaskId !== taskId
  }))
  const picked = read(pickedWorkspace)
  return (
    <Stack gap="sm">
      {options.length === 0 ? (
        <Text muted>{strings.workspace.noLocalWorkspaces}</Text>
      ) : (
        <Select
          label={strings.workspace.pickWorkspace}
          placeholder={strings.workspace.choose}
          value={picked}
          options={options}
          disabled={busy}
          onChange={(value) => set(pickedWorkspace, value)}
        />
      )}
      <ExcludedNote choices={choices.value} />
      <Row gap="sm">
        <Button
          disabled={busy || !picked}
          icon="link"
          onPress={() => act(() => plugin.request('binding.link', { taskId, workspaceKey: read(pickedWorkspace) }, TIMEOUT))}
        >
          {busy ? strings.workspace.working : strings.workspace.link}
        </Button>
        <Button variant="ghost" disabled={busy} onPress={cancel}>
          {strings.cancel}
        </Button>
      </Row>
    </Stack>
  )
}

function CreateForm({ taskId, review }: { taskId: string; review: boolean }) {
  const choices = read(localChoices)
  const busy = read(bindingBusy)
  if (choices.state === 'idle' || choices.state === 'loading') return <Skeleton lines={2} label={strings.loading} />
  if (choices.state === 'error') return <Text tone="danger">{errorText(choices.code)}</Text>
  const gitProjects = choices.value.projects.filter((p) => p.kind === 'git')
  const projectId = read(pickedProject)
  const name = read(worktreeName)
  const nameOk = isSafeWorktreeName(name)
  const project = gitProjects.find((p) => p.id === projectId)

  if (review && project) {
    return (
      <Stack gap="sm">
        <Callout tone="accent" icon="info">
          <Stack gap="xs">
            <Text weight="semibold">{strings.workspace.previewTitle}</Text>
            <Text>{strings.workspace.preview(name, project.name)}</Text>
            <Text muted size="xs">
              {strings.workspace.previewHooks}
            </Text>
          </Stack>
        </Callout>
        <Row gap="sm">
          <Button
            disabled={busy}
            icon="branch"
            onPress={() => act(() => plugin.request('binding.create', { taskId, projectId: project.id, name }, TIMEOUT))}
          >
            {busy ? strings.workspace.working : strings.workspace.confirmCreate}
          </Button>
          <Button variant="ghost" disabled={busy} onPress={() => set(bindingMode, { kind: 'create', review: false })}>
            {strings.workspace.back}
          </Button>
        </Row>
      </Stack>
    )
  }

  return (
    <Stack gap="sm">
      {gitProjects.length === 0 ? (
        <Text muted>{strings.workspace.noGitProjects}</Text>
      ) : (
        <Select
          label={strings.workspace.pickProject}
          placeholder={strings.workspace.choose}
          value={projectId}
          options={gitProjects.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(value) => set(pickedProject, value)}
        />
      )}
      <Input
        label={strings.workspace.nameLabel}
        defaultValue={name}
        maxLength={60}
        invalid={!nameOk}
        onChange={(value) => set(worktreeName, value.trim())}
      />
      <Text muted={nameOk} tone={nameOk ? undefined : 'danger'} size="xs">
        {strings.workspace.nameHelp}
      </Text>
      <ExcludedNote choices={choices.value} />
      <Row gap="sm">
        <Button disabled={!project || !nameOk} onPress={() => set(bindingMode, { kind: 'create', review: true })}>
          {strings.workspace.review}
        </Button>
        <Button variant="ghost" onPress={cancel}>
          {strings.cancel}
        </Button>
      </Row>
    </Stack>
  )
}

/** The branch, only when it is not just the worktree name (Orca may add a prefix such as "me/"). */
function branchNote(branch: string | null, name: string | null): string | null {
  if (!branch || !name || branch === name || branch.endsWith(`/${name}`)) return null
  return branch
}

type CloudProject = { projectId: string; projectName: string }

function Current({ taskId, view, project }: { taskId: string; view: BindingView; project: CloudProject }) {
  const busy = read(bindingBusy)
  const { binding, operation } = view

  if (operation && operation.kind === 'create-workspace' && operation.phase !== 'failed') {
    return (
      <Callout tone="warning" icon="warning">
        <Stack gap="sm">
          <Text>{strings.workspace.unknown(operation.name)}</Text>
          <Row gap="sm">
            <Button disabled={busy} icon="refresh" onPress={() => act(() => plugin.request('binding.reconcile', { taskId }, TIMEOUT))}>
              {busy ? strings.workspace.working : strings.workspace.checkAgain}
            </Button>
          </Row>
        </Stack>
      </Callout>
    )
  }

  return (
    <Stack gap="sm">
      {operation ? (
        <Callout tone="danger" icon="error">
          <Stack gap="sm">
            <Text>
              {operation.kind === 'launch-agent'
                ? strings.agent.failed(operation.errorCode)
                : strings.workspace.failed(operation.name, operation.errorCode)}
            </Text>
            <Row gap="sm">
              <Button variant="outline" disabled={busy} onPress={() => act(() => plugin.request('binding.dismiss', { taskId }, TIMEOUT))}>
                {strings.workspace.dismiss}
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {operation && operation.kind === 'launch-agent' && operation.phase === 'unknown' ? (
        <Callout tone="warning" icon="warning">
          <Stack gap="sm">
            <Text>{strings.agent.unknownLaunch}</Text>
            <Row gap="sm">
              <Button disabled={busy} icon="refresh" onPress={() => act(() => plugin.request('binding.reconcile', { taskId }, TIMEOUT))}>
                {busy ? strings.workspace.working : strings.workspace.checkAgain}
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {binding && binding.state === 'linked' ? (
        <Stack gap="sm">
          <AgentSection taskId={taskId} projectId={project.projectId} projectName={project.projectName} view={view} busy={busy} act={act} />
          <Separator />
          <Row justify="between" align="center" wrap>
            <Stack gap="xs">
              <Text weight="medium">{`⎇ ${binding.name ?? strings.unavailable}`}</Text>
              <Text muted size="xs">
                {[branchNote(binding.branch, binding.name), binding.projectName, strings.workspace.originText[binding.origin]].filter(Boolean).join(' · ')}
              </Text>
            </Stack>
            <Row gap="xs">
              <Button size="sm" variant="outline" disabled={busy} icon="folder" onPress={() => act(() => plugin.request('binding.open', { taskId }, TIMEOUT))}>
                {strings.workspace.open}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onPress={() => act(() => plugin.request('binding.unlink', { taskId }, TIMEOUT))}>
                {strings.workspace.unlink}
              </Button>
            </Row>
          </Row>
        </Stack>
      ) : null}
      {binding && binding.state === 'missing' ? (
        <Callout tone="warning" icon="warning">
          <Stack gap="sm">
            <Text>{strings.workspace.missing}</Text>
            <Row gap="sm" wrap>
              <Button variant="outline" disabled={busy} icon="link" onPress={startLink}>
                {strings.workspace.linkAnother}
              </Button>
              <Button variant="ghost" disabled={busy} onPress={() => act(() => plugin.request('binding.unlink', { taskId }, TIMEOUT))}>
                {strings.workspace.unlink}
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
      {!binding && !operation ? <QuickStart taskId={taskId} project={project} /> : null}
      {!binding && operation ? (
        <Row gap="sm" wrap>
          <Button variant="outline" disabled={busy} icon="link" onPress={startLink}>
            {strings.workspace.linkExisting}
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}

export function WorkspaceSection({ taskId, projectId, projectName }: { taskId: string } & CloudProject) {
  const view = read(bindingView)
  const mode = read(bindingMode)
  return (
    <Card title={strings.workspace.title}>
      <Stack gap="sm">
      {view.state === 'idle' || view.state === 'loading' ? <Skeleton lines={2} label={strings.loading} /> : null}
      {view.state === 'error' ? <Text tone="danger">{errorText(view.code)}</Text> : null}
      {view.state === 'ready' && mode.kind === 'view' ? <Current taskId={taskId} view={view.value} project={{ projectId, projectName }} /> : null}
      {view.state === 'ready' && mode.kind === 'link' ? <LinkForm taskId={taskId} /> : null}
      {view.state === 'ready' && mode.kind === 'create' ? <CreateForm taskId={taskId} review={mode.review} /> : null}
      <ErrorLine />
      </Stack>
    </Card>
  )
}
