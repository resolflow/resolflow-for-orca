// SPDX-License-Identifier: Apache-2.0
// Orca agent adapter: the only place that starts, resumes, lists or focuses agents.
//
// Policy (04-IMPLEMENTATION-BACKLOG ORCA-006, 03-CLOUD-INTEGRATION-CONTRACT §5):
// - Only agents we have tested end to end are offered (Claude Code first).
// - The prompt is a fixed template holding the verified task id and project id only: never task
//   text, never a credential. The launched agent reaches Resolflow through its OWN configured MCP
//   server; this plugin never hands it a token.
// - No hooks, no terminal reading or sending, no session history access.
import { HostError, type HostCall } from './workspaces.ts'

export const SUPPORTED_AGENTS = [{ id: 'claude', label: 'Claude Code' }] as const
export type AgentId = (typeof SUPPORTED_AGENTS)[number]['id']

export function isSupportedAgent(value: unknown): value is AgentId {
  return SUPPORTED_AGENTS.some((a) => a.id === value)
}

const UUIDISH = /^[A-Za-z0-9_-]{1,64}$/

/** The whole prompt. Ids are checked again here, so nothing else can be smuggled in. */
export function taskPrompt(taskId: string, projectId: string): string {
  if (!UUIDISH.test(taskId) || !UUIDISH.test(projectId)) throw new HostError('invalid_params', 'Invalid task reference')
  return (
    `Work on Resolflow task ${taskId} (Resolflow project ${projectId}) using your configured Resolflow MCP tools. ` +
    'First fetch the task with get_task_by_id and follow its playbook and the Resolflow work loop. ' +
    'If you have no Resolflow tools, the task is not found, access is denied, or your Resolflow project is a different one, stop and tell me. ' +
    'Do not take over a task someone else has claimed.'
  )
}

export type AgentRow = {
  terminalId: string | null
  agent: string | null
  state: 'working' | 'blocked' | 'waiting' | 'done'
  stateStartedAt: number
  sessionId: string | null
}

async function call(host: HostCall, method: string, params: Record<string, unknown>): Promise<unknown> {
  try {
    return await host(method, params)
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'action_failed'
    throw new HostError(code, `Orca could not run ${method}`)
  }
}

const STATES = new Set(['working', 'blocked', 'waiting', 'done'])

export function createAgentHost(host: HostCall) {
  return {
    /** Agents Orca sees in one workspace (by Orca's workspace id). */
    async list(orcaWorkspaceId: string): Promise<AgentRow[]> {
      const answer = (await call(host, 'agents.list', { workspaceId: orcaWorkspaceId })) as { agents?: unknown }
      const rows = Array.isArray(answer?.agents) ? answer.agents.slice(0, 100) : []
      return rows.flatMap((raw) => {
        const a = raw as Record<string, unknown>
        if (!STATES.has(a?.state as string)) return []
        return [
          {
            terminalId: typeof a.terminalId === 'string' ? a.terminalId : null,
            agent: typeof a.agent === 'string' ? a.agent : null,
            state: a.state as AgentRow['state'],
            stateStartedAt: typeof a.stateStartedAt === 'number' ? a.stateStartedAt : 0,
            sessionId: typeof a.sessionId === 'string' ? a.sessionId : null
          }
        ]
      })
    },

    async launch(orcaWorkspaceId: string, agent: AgentId, prompt: string): Promise<{ terminalId: string }> {
      const answer = (await call(host, 'agent.launch', { workspaceId: orcaWorkspaceId, agent, prompt })) as { terminalId?: unknown }
      if (typeof answer?.terminalId !== 'string' || !answer.terminalId) throw new HostError('action_failed', 'Orca did not return a terminal')
      return { terminalId: answer.terminalId }
    },

    /** `started: false` means an Orca terminal already runs that session. */
    async resume(orcaWorkspaceId: string, agent: AgentId, sessionId: string): Promise<{ terminalId: string; started: boolean }> {
      const answer = (await call(host, 'agent.resume', { workspaceId: orcaWorkspaceId, agent, sessionId })) as { terminalId?: unknown; started?: unknown }
      if (typeof answer?.terminalId !== 'string' || !answer.terminalId) throw new HostError('action_failed', 'Orca did not return a terminal')
      return { terminalId: answer.terminalId, started: answer.started !== false }
    },

    async focus(terminalId: string): Promise<boolean> {
      const answer = (await call(host, 'terminal.focus', { terminalId })) as { focused?: unknown }
      return answer?.focused === true
    }
  }
}

export type AgentHost = ReturnType<typeof createAgentHost>
