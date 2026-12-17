// SPDX-License-Identifier: Apache-2.0
// "Local session status" of a linked task (FR-07/FR-08): start, focus or resume an agent.
// Local status is shown apart from Cloud status and never changes the task in Resolflow.
// Starting needs the person to confirm the agent's own Resolflow MCP setup; the exact prompt
// (task id + project id, nothing else) is shown before they press Start.
import { atom, Badge, Button, Callout, Checkbox, Code, RelativeTime, Row, Select, set, read, Stack, Text, plugin } from 'orca'
import { SUPPORTED_AGENTS, taskPrompt } from '../host/agents.ts'
import type { BindingView } from '../protocol/requests.ts'
import type { ErrorCode, Result } from '../shared/result.ts'
import { strings } from './strings.ts'

export const pickedAgent = atom<string>(SUPPORTED_AGENTS[0].id)
export const setupConfirmed = atom(false)

const TONE: Record<BindingView['local']['state'], 'neutral' | 'accent' | 'success' | 'warning' | 'danger'> = {
  not_linked: 'neutral',
  idle: 'neutral',
  launching: 'accent',
  running: 'success',
  waiting: 'warning',
  ended: 'neutral',
  failed: 'danger',
  unknown: 'warning'
}

export function resetAgentForm(): void {
  set(pickedAgent, SUPPORTED_AGENTS[0].id)
  set(setupConfirmed, false)
}

type Act = (request: () => Promise<Result<BindingView>>) => Promise<void>

export function AgentSection({
  taskId,
  projectId,
  projectName,
  view,
  busy,
  act
}: {
  taskId: string
  projectId: string
  projectName: string
  view: BindingView
  busy: boolean
  act: Act
}) {
  const local = view.local
  const agent = read(pickedAgent)
  const confirmed = read(setupConfirmed)
  const label = SUPPORTED_AGENTS.find((a) => a.id === (local.agent ?? agent))?.label ?? strings.agent.agent
  let prompt = ''
  try {
    prompt = taskPrompt(taskId, projectId)
  } catch {
    prompt = ''
  }
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Text muted size="xs">
          {strings.agent.localStatus}
        </Text>
        <Row gap="xs" align="center" wrap>
          <Badge tone={TONE[local.state]}>{strings.agent.state[local.state]}</Badge>
          {local.agent ? <Text size="sm">{label}</Text> : null}
          {local.since && local.state !== 'idle' ? <RelativeTime at={Date.parse(local.since)} muted /> : null}
        </Row>
        {local.agentState ? (
          <Text muted size="xs">
            {strings.agent.agentState[local.agentState]}
          </Text>
        ) : null}
      </Stack>
      {local.state === 'unknown' && local.reason ? (
        <Text muted size="xs">
          {strings.agent.reason(local.reason as ErrorCode)}
        </Text>
      ) : null}
      {local.canFocus ? (
        <Button variant="solid" tone="accent" icon="terminal" disabled={busy} onPress={() => act(() => plugin.request('agent.focus', { taskId }, { timeoutMs: 30_000 }))}>
          {strings.agent.focus}
        </Button>
      ) : null}
      {local.canResume ? (
        <Button icon="play" disabled={busy} onPress={() => act(() => plugin.request('agent.resume', { taskId }, { timeoutMs: 120_000 }))}>
          {strings.agent.resume}
        </Button>
      ) : null}
      {local.canLaunch ? (
        <Stack gap="sm">
          <Select
            label={strings.agent.agent}
            value={agent}
            options={SUPPORTED_AGENTS.map((a) => ({ value: a.id, label: a.label }))}
            disabled={busy}
            onChange={(value) => set(pickedAgent, value)}
          />
          <Text muted size="xs">
            {strings.agent.promptIntro}
          </Text>
          <Code block>{prompt}</Code>
          <Checkbox
            label={strings.agent.confirmSetup(label, projectName)}
            checked={confirmed}
            disabled={busy}
            onChange={(checked) => set(setupConfirmed, checked)}
          />
          <Text muted size="xs">
            {strings.agent.setupHelp}
          </Text>
          <Callout tone="warning" icon="warning">
            <Text size="xs">{strings.agent.permissionNotice}</Text>
          </Callout>
          <Button
            icon="agent"
            disabled={busy || !confirmed}
            onPress={() => act(() => plugin.request('agent.launch', { taskId, agent, setupConfirmed: confirmed }, { timeoutMs: 120_000 }))}
          >
            {busy ? strings.workspace.working : local.state === 'ended' ? strings.agent.startNew(label) : strings.agent.start(label)}
          </Button>
        </Stack>
      ) : null}
      <Text muted size="xs">
        {strings.agent.boundary}
      </Text>
    </Stack>
  )
}
