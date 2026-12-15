// SPDX-License-Identifier: Apache-2.0
// Read-only view of the task's Cloud playbook (FR-04). Everything here is what Cloud reported in
// the last `get_task_by_id`: the panel never computes a stage, an approval or a next step, and
// there are no approve/advance buttons. Reviews and approvals happen in Resolflow.
import { Badge, Callout, KeyValue, Row, Stack, Text } from 'orca'
import type { TaskPlaybook } from '../protocol/requests.ts'
import { strings } from './strings.ts'

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** Tones for states we have seen or expect; anything else is shown neutral, as Cloud wrote it. */
function stateTone(state: string): Tone {
  if (/return|reject|block/.test(state)) return 'danger'
  if (/review|await|wait|pending/.test(state)) return 'warning'
  if (/approv|done|complete|release/.test(state)) return 'success'
  if (/work|progress|build/.test(state)) return 'accent'
  return 'neutral'
}

export function PlaybookSection({ playbook, fetchedAt }: { playbook: TaskPlaybook | null; fetchedAt: number }) {
  if (!playbook) {
    return (
      <Text muted size="xs">
        {strings.playbook.none}
      </Text>
    )
  }
  const { stage } = playbook
  const position = stage && stage.number !== null && stage.of !== null ? strings.playbook.position(stage.number, stage.of) : null
  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" wrap>
        <Text weight="semibold">{strings.playbook.title(playbook.name)}</Text>
        <Badge tone={stateTone(playbook.state)}>{strings.playbook.state(playbook.state)}</Badge>
      </Row>
      {playbook.returnedReason ? (
        <Callout tone="danger" icon="warning">
          <Stack gap="xs">
            <Text weight="semibold">{strings.playbook.returned}</Text>
            <Text>{playbook.returnedReason}</Text>
          </Stack>
        </Callout>
      ) : null}
      {stage ? (
        <KeyValue
          items={[
            { label: strings.playbook.stage, value: position ? `${position} · ${stage.name}` : stage.name },
            { label: strings.playbook.performer, value: stage.performer ?? strings.unavailable },
            { label: strings.playbook.gate, value: strings.playbook.gateText(stage.gate) },
            {
              label: strings.playbook.required,
              value: stage.requiredEvidence.length ? stage.requiredEvidence.join(', ') : strings.none
            },
            {
              label: strings.playbook.missing,
              value: stage.missingEvidence.length ? stage.missingEvidence.join(', ') : strings.playbook.nothingMissing
            },
            ...(playbook.lastDecision ? [{ label: strings.playbook.lastDecision, value: playbook.lastDecision }] : []),
            ...(playbook.delegatedTo ? [{ label: strings.playbook.delegatedTo, value: playbook.delegatedTo }] : [])
          ]}
        />
      ) : (
        <Text muted size="xs">
          {strings.playbook.noStage}
        </Text>
      )}
      {stage?.instructions ? (
        <Stack gap="xs">
          <Text muted size="xs">
            {strings.playbook.instructions}
          </Text>
          <Text>{stage.instructions}</Text>
        </Stack>
      ) : null}
      {playbook.stages.length ? (
        <Row gap="xs" wrap>
          {playbook.stages.map((s, i) => (
            <Badge key={`${i}-${s.name}`} tone={s.current ? 'accent' : 'neutral'}>
              {`${i + 1}. ${s.name}${s.current ? ' ←' : ''}`}
            </Badge>
          ))}
        </Row>
      ) : null}
      <Text muted size="xs">
        {strings.playbook.readOnly(new Date(fetchedAt).toLocaleTimeString())}
      </Text>
    </Stack>
  )
}
