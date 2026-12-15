// SPDX-License-Identifier: Apache-2.0
// Every user-facing string of the panel, in one place for future translation.
import type { ErrorCode } from '../shared/result.ts'

export const LINKS = {
  signup: 'https://resolflow.ai/?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch',
  home: 'https://resolflow.ai/?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch'
} as const

export const strings = {
  title: 'Resolflow',
  cloudStatus: 'Cloud status',
  connectionState: {
    disconnected: 'Not connected',
    connected: 'Connected',
    offline: 'Offline',
    checking: 'Checking…'
  },
  intro:
    'Connect one Resolflow project to see its tasks here. The plugin sends your project token only to Resolflow Cloud (api.resolflow.ai). It never gives it to agents, prompts or logs, and never stores it outside your OS keyring.',
  tokenLabel: 'Project token',
  tokenPlaceholder: 'Paste a project token',
  tokenHelp: 'A project lead creates tokens in the project’s Connect agent tab on resolflow.ai.',
  remember: 'Remember on this computer (OS keyring)',
  rememberUnavailable: 'No OS keyring available: the token is kept only until Orca restarts.',
  connect: 'Connect',
  connecting: 'Connecting…',
  createAccount: 'Create a free Resolflow account',
  openResolflow: 'Open resolflow.ai',
  connectedTo: 'Project',
  credential: { keyring: 'Token in OS keyring', session: 'This session only' },
  disconnect: 'Disconnect',
  checkConnection: 'Check connection',
  projectScoped: 'This token gives access to one project only.',
  connectedMeta: (credential: string) => `${credential} · one project`,
  offlineHint: 'Resolflow can’t be reached right now. Showing what was last known.',
  disconnectReason: {
    session_ended: 'Your session-only connection ended when Orca restarted. Connect again.',
    credential_missing: 'The saved token is no longer available. Connect again.',
    revoked: 'Resolflow refused the token (revoked or expired). Connect with a new token.',
    project_changed: 'The token now belongs to a different project, so it was disconnected.'
  },
  tasks: 'Tasks',
  list: {
    heading: (active: number) => `Tasks · ${active} open`,
    search: 'Search tasks',
    searchPlaceholder: 'Search tasks…',
    filter: 'Show',
    tab: {
      active: (n: number) => `Active ${n}`,
      done: (n: number) => `Done ${n}`,
      all: (n: number) => `All ${n}`
    },
    nothingMatches: 'No matching tasks',
    tryOther: 'Try another word or tab.',
    updated: 'Updated'
  },
  detail: {
    playbook: 'Playbook',
    details: 'Details'
  },
  noTasks: 'No tasks yet',
  noTasksHint: 'Tasks created in this Resolflow project appear here.',
  connectToSeeTasks: 'Connect a project to see its tasks.',
  refresh: 'Refresh',
  loadMore: 'Load more',
  backToTasks: '← Tasks',
  openInResolflow: 'Open Resolflow',
  readOnlyHint: 'Cloud data is read-only here. Task changes happen in Resolflow or through your agent.',
  cancel: 'Cancel',
  playbook: {
    none: 'Playbook: none. Resolflow says this task follows no playbook.',
    title: (name: string) => `Playbook: ${name}`,
    state: (state: string) =>
      ({ working: 'In progress', awaiting_review: 'Awaiting review', in_review: 'In review', returned: 'Returned', approved: 'Approved', done: 'Done' } as Record<string, string>)[state] ?? state,
    position: (n: number, of: number) => `${n}/${of}`,
    stage: 'Stage',
    performer: 'Done by',
    gate: 'To move on',
    gateText: (gate: string | null) =>
      gate === null
        ? 'No approval needed'
        : (({ member: 'A project member approves', owner: 'The project owner approves', lead: 'A lead approves', admin: 'An admin approves' } as Record<string, string>)[gate] ?? `Approval: ${gate}`),
    required: 'Evidence required',
    missing: 'Evidence missing',
    nothingMissing: 'Nothing missing',
    lastDecision: 'Last decision',
    delegatedTo: 'Delegated to',
    returned: 'Sent back by a reviewer',
    noStage: 'Resolflow did not report a current stage.',
    instructions: 'Stage instructions (from Resolflow)',
    readOnly: (time: string) => `As Resolflow reported at ${time}. Hand-ins, reviews and approvals happen in Resolflow; Refresh to update.`
  },
  agent: {
    localStatus: 'Local session status',
    agent: 'Agent',
    state: {
      not_linked: 'Not linked',
      idle: 'No agent started',
      launching: 'Starting…',
      running: 'Running',
      waiting: 'Needs you',
      ended: 'Ended',
      failed: 'Failed to start',
      unknown: 'Unknown'
    },
    agentState: {
      working: 'The agent is working.',
      blocked: 'The agent is waiting for you (permission or question).',
      waiting: 'The agent is waiting for you.',
      done: 'The agent finished its turn and is waiting for your next message.'
    },
    reason: (code: string) =>
      code === 'capability_denied'
        ? 'Orca did not allow reading agents. Check the plugin’s access in Orca settings.'
        : code === 'unconfirmed' || code === 'timeout'
          ? 'Orca did not confirm the start.'
          : `Orca could not report the agent (${code}).`,
    focus: 'Focus agent',
    resume: 'Resume session',
    start: (agent: string) => `Start ${agent}`,
    startNew: (agent: string) => `Start a new ${agent} session`,
    promptIntro: 'The agent receives only this message: the task and project ids, no task text and no token.',
    confirmSetup: (agent: string, project: string) => `${agent} on this computer has Resolflow MCP set up for “${project}”`,
    setupHelp:
      'The agent reaches Resolflow through its own MCP setup, never this panel’s token. Run the command from the project’s Connect agent tab once per repository (worktrees share it), or add -s user to set it up once for this computer. If it is missing or for another project, the agent is told to stop.',
    permissionNotice:
      'Orca starts the agent with your Orca agent settings, including its permission mode. If Orca is set to skip permission prompts, the agent first asks you to accept that: read it before you answer. This plugin never turns approvals off.',
    boundary:
      'Local status only. Starting, stopping or finishing an agent never changes the task in Resolflow: the agent reports through Resolflow itself, and reviews happen there.',
    unknownLaunch: 'Orca did not confirm whether the agent started. Check again before starting another one.',
    failed: (code?: string) => `The agent did not start${code ? ` (${code})` : ''}.`
  },
  quick: {
    intro: 'Create a worktree for this task and start your agent in it. You review everything here first.',
    whatAgentGets: (agent: string) => `What ${agent} receives`,
    preview: (name: string, project: string, agent: string) =>
      `Creates branch and worktree “${name}” in “${project}”, links it to this task, then starts ${agent} there. Orca runs the project’s setup script as its settings say.`,
    go: (agent: string) => `Create worktree & start ${agent}`,
    worktreeOnly: 'Only create a worktree'
  },
  workspace: {
    title: 'Work on this task',
    notLinked: 'Not linked to a workspace on this computer.',
    linkExisting: 'Link existing',
    newWorktree: 'New worktree',
    pickWorkspace: 'Workspace on this computer',
    pickProject: 'Git project on this computer',
    choose: 'Choose…',
    option: (name: string, branch: string | null, project: string | null, taken: boolean) =>
      [name, branch && branch !== name ? branch : null, project].filter(Boolean).join(' · ') + (taken ? ' (linked to another task)' : ''),
    noLocalWorkspaces: 'Orca lists no workspaces on this computer.',
    noGitProjects: 'Orca lists no Git projects on this computer. Add one in Orca first.',
    excluded: (count: number) => `${count} remote, SSH or WSL item${count === 1 ? ' is' : 's are'} not shown: only this computer is supported.`,
    truncated: 'Orca returned a shortened list.',
    link: 'Link',
    linkAnother: 'Link another',
    nameLabel: 'Worktree name',
    nameHelp: 'Becomes the branch name: letters, numbers, dot, dash or underscore, up to 60.',
    review: 'Review',
    back: 'Back',
    previewTitle: 'Create a worktree?',
    preview: (name: string, project: string) => `Orca will create the branch and worktree “${name}” in “${project}” and link it to this task.`,
    previewHooks: 'Orca runs this project’s setup script as its settings say. No agent is started.',
    confirmCreate: 'Create worktree',
    working: 'Working…',
    open: 'Open in Orca',
    unlink: 'Unlink',
    unlinkHint: 'Unlink only forgets the link. The workspace and its files stay.',
    missing: 'The linked workspace is no longer in Orca. Nothing was recreated. Link another workspace or unlink.',
    unknown: (name: string) => `Orca did not confirm whether the worktree “${name}” was created. Check again before trying anything else.`,
    checkAgain: 'Check again',
    failed: (name: string, code?: string) => `The worktree “${name}” was not created${code ? ` (${code})` : ''}.`,
    dismiss: 'Dismiss',
    name: 'Workspace',
    branch: 'Branch',
    project: 'Project',
    origin: 'Linked by',
    originText: { plugin: 'created for this task', linked: 'linked by you' }
  },
  openHint: (project: string) => `Opens your Resolflow dashboard. Choose “${project}” in the project menu at the top to find this task.`,
  staleData: (time: string) => `Offline: showing tasks as of ${time}.`,
  unavailable: 'Not available',
  none: 'None',
  noDescription: 'No description.',
  todos: (done: number, total: number) => `${done}/${total} todos`,
  field: {
    todos: 'Progress',
    milestone: 'Milestone',
    due: 'Due',
    blockedBy: 'Blocked by',
    id: 'Task ID',
    description: 'Description'
  },
  loading: 'Loading',
  retry: 'Retry',
  hostApi: (major: number, minor: number) => `Host API ${major}.${minor}`,
  secretStore: {
    'os-keyring': 'Credentials are protected by the OS keyring',
    unavailable: 'No OS keyring: credentials cannot be stored',
    unknown: 'Credential storage not checked'
  },
  errorTitle: 'Something went wrong',
  errorBody: 'The Resolflow plugin could not load. Try again.',
  priority: (value: string | null) => (value ? `Priority: ${value}` : 'No priority'),
  status: (value: string) => `Status: ${value}`
} as const

const ERROR_TEXT: Partial<Record<ErrorCode, string>> = {
  invalid_input: 'That does not look like a Resolflow project token.',
  unauthorized: 'Resolflow did not accept this token. Check that it is current and was copied completely.',
  forbidden: 'This token is not allowed to read the project.',
  rate_limited: 'Too many requests. Wait a moment and try again.',
  network: 'Could not reach Resolflow. Check your connection and try again.',
  timeout: 'Resolflow did not answer in time. Try again.',
  cancelled: 'The request was replaced by a newer one.',
  not_found: 'That task no longer exists or you cannot see it.',
  disconnected: 'Connect a Resolflow project first.',
  capability_denied: 'Orca did not allow this. Check the plugin’s access in Orca settings.',
  conflict: 'That conflicts with the current state. Refresh and try again.',
  unsupported: 'This Orca version or target does not support that.'
}

export function errorText(code: ErrorCode): string {
  return ERROR_TEXT[code] ?? 'Something went wrong talking to Resolflow. Try again.'
}
