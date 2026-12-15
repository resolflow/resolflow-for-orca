// SPDX-License-Identifier: Apache-2.0
// "Local workspace" section of the task detail (FR-05/FR-06). Every action is a button the person
// presses; creating a worktree shows a preview first and needs a second, explicit confirmation.
// Buttons are disabled while an action runs; the worker also refuses a second concurrent action.
import { atom, Button, Callout, KeyValue, plugin, read, Row, Select, set, Input, Separator, Skeleton, Stack, Text } from 'orca'
import type { BindingView, LocalChoices } from '../protocol/requests.ts'
import { defaultWorktreeName, isSafeWorktreeName } from '../security/names.ts'
import { AgentSection, resetAgentForm } from './agent-view.tsx'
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
  } catch {
    if (mine === run) set(bindingView, { state: 'error', code: 'unknown' })
  }
}

async function loadChoices(): Promise<void> {
  const mine = run
  set(localChoices, { state: 'loading' })
  try {
    const answer = await plugin.request('workspaces.choices', undefined, { timeoutMs: 20_000 })
    if (mine !== run) return
    set(localChoices, answer.ok ? { state: 'ready', value: answer.data } : { state: 'error', code: answer.error.code })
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
          <KeyValue
            items={[
              { label: strings.workspace.name, value: binding.name ?? strings.unavailable },
              { label: strings.workspace.branch, value: binding.branch ?? strings.none, code: true },
              { label: strings.workspace.project, value: binding.projectName ?? strings.unavailable },
              { label: strings.workspace.origin, value: strings.workspace.originText[binding.origin] }
            ]}
          />
          <Row gap="sm" wrap>
            <Button disabled={busy} icon="folder" onPress={() => act(() => plugin.request('binding.open', { taskId }, TIMEOUT))}>
              {strings.workspace.open}
            </Button>
            <Button variant="ghost" disabled={busy} onPress={() => act(() => plugin.request('binding.unlink', { taskId }, TIMEOUT))}>
              {strings.workspace.unlink}
            </Button>
          </Row>
          <Text muted size="xs">
            {strings.workspace.unlinkHint}
          </Text>
          <Separator />
          <AgentSection taskId={taskId} projectId={project.projectId} projectName={project.projectName} view={view} busy={busy} act={act} />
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
      {!binding ? (
        <Stack gap="sm">
          <Text muted>{strings.workspace.notLinked}</Text>
          <Row gap="sm" wrap>
            <Button variant="outline" disabled={busy} icon="link" onPress={startLink}>
              {strings.workspace.linkExisting}
            </Button>
            <Button variant="outline" disabled={busy || !!operation} icon="branch" onPress={() => startCreate(taskId)}>
              {strings.workspace.newWorktree}
            </Button>
          </Row>
        </Stack>
      ) : null}
    </Stack>
  )
}

export function WorkspaceSection({ taskId, projectId, projectName }: { taskId: string } & CloudProject) {
  const view = read(bindingView)
  const mode = read(bindingMode)
  return (
    <Stack gap="sm">
      <Separator />
      <Text weight="semibold">{strings.workspace.title}</Text>
      {view.state === 'idle' || view.state === 'loading' ? <Skeleton lines={2} label={strings.loading} /> : null}
      {view.state === 'error' ? <Text tone="danger">{errorText(view.code)}</Text> : null}
      {view.state === 'ready' && mode.kind === 'view' ? <Current taskId={taskId} view={view.value} project={{ projectId, projectName }} /> : null}
      {view.state === 'ready' && mode.kind === 'link' ? <LinkForm taskId={taskId} /> : null}
      {view.state === 'ready' && mode.kind === 'create' ? <CreateForm taskId={taskId} review={mode.review} /> : null}
      <ErrorLine />
    </Stack>
  )
}
