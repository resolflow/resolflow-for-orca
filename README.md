<p align="center"><a href="https://resolflow.ai/?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch"><img src="docs/images/banner.png" alt="Resolflow × Orca: manage your AI coding agents like a real team. Free and open source plugin. Start free at resolflow.ai" width="880"></a></p>

# Resolflow for Orca

An open-source [Orca](https://github.com/stablyai/orca) plugin that brings your
[Resolflow](https://resolflow.ai/?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch)
Cloud tasks into Orca. With it you can:

- See the tasks of your Resolflow project.
- Link a task to a local workspace, or create a Git worktree for it.
- Start your own coding agent on the task.
- Follow the task's playbook stage and review state.

Everything happens in Orca's sidebar, next to the agent doing the work:

<img src="docs/images/orca-window.png" alt="Orca with the Resolflow panel connected in the right sidebar while Claude Code works on a Resolflow task in its own worktree" width="880">

<p>
<img src="docs/images/panel-tasks.png" alt="Task list grouped by what needs doing: needs attention, in progress, up next; each row shows only priority, todos and the linked worktree" width="300">
&nbsp;
<img src="docs/images/panel-task.png" alt="Task detail: the Claude Code session of the task, its worktree, and the playbook stage awaiting review" width="300">
</p>

*Real screenshots from Orca 1.4.310: a demo project (a small URL shortener) with Claude Code working on two of its tasks. The two panel close-ups are rendered by `orca plugin shot --scenario` from data captured in that session (`src/panel/demo-snapshot.ts`).*

> **Status: v0.1.0, first public release.** Tested on macOS with Orca 1.4.310 and Claude Code. See the
> [support matrix](#support-matrix) and [limitations](#limitations).

## What it does and does not do

| It does | It does not |
|---|---|
| Lists the tasks of **one** Resolflow project (the one your token belongs to) and shows each task's detail and playbook | Change anything in Resolflow. The panel's connection is read-only: no claim, approve, advance or complete. |
| Links a task to a local Orca workspace, or creates a new Git worktree for it after you review the name | Delete or overwrite worktrees, branches or files |
| Starts Claude Code in that workspace with a short, fixed prompt that you see first | Start an agent on its own, change the agent's permission settings, or give the agent its token |
| Shows the agent's local status (running, waiting, ended); focuses or resumes it | Mark a task done because the agent stopped. Resolflow stays the source of truth. |

## Requirements

- **Orca 1.4.310 or newer** with plugins turned on (Settings → Plugins → Turn on plugins).
- **A Resolflow project and a project token.** Accounts are free:
  [sign up](https://resolflow.ai/?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch).
  A project lead creates tokens in the project's **Connect agent** tab. A token gives access to
  that one project only. Cloud plan limits apply as usual.
- **To start agents: Claude Code** with the Resolflow MCP server set up (see
  [Agent setup](#agent-setup)). The plugin itself does not need it.

## Install

```sh
orca plugin install resolflow/resolflow-for-orca@v0.1.0
```

Orca stops and lists the access the plugin asks for (below), with the exact command to approve
it. Read the list, then re-run with `--approve <fingerprint>` as Orca prints it. Open the
**Resolflow** panel from Orca's right sidebar.

### Access the plugin asks for

The plugin runs as an Orca **trusted worker**: its code runs on your computer with your user's
rights. Orca's capability list limits what the plugin can ask Orca to do. It is **not** an OS
sandbox. Read the code if in doubt; it has no runtime dependencies.

| Capability | Why | Note |
|---|---|---|
| `secrets:own` | Keep your project token in the OS keyring (macOS Keychain) | Only this plugin's own secret |
| `storage:own` | Remember the connected project name and your task ↔ workspace links | IDs and timestamps only. No token, no paths. |
| `workspace:read` | List your local projects and workspaces to link | Paths never leave the worker. The panel sees names and hashed keys. |
| `workspace:write` | Open the linked workspace; focus the agent's terminal | In Orca this capability also allows renaming workspaces, opening editors, running Orca's built-in commands and hiding projects. The plugin calls only *open workspace* and *focus terminal*. |
| `workspace:create` | Create a Git worktree when you click **Create worktree** | Runs your repository's normal worktree hooks |
| `agent:read` | Show the local agent status | |
| `agent:launch` | Start or resume Claude Code when you click the button | Uses your Orca agent settings, including its permission mode |

No hooks, no MCP servers, no terminal reading or typing, no telemetry.

## Connect

1. In Resolflow, open your project → **Connect agent**, and create a token.
2. In Orca's Resolflow panel, paste it and click **Connect**. Leave **Remember** on to keep it
   in the OS keyring. Turn it off to keep it only until Orca restarts.
3. The panel shows the project the token belongs to, then its tasks.

The plugin sends the token only to `https://api.resolflow.ai`, as a bearer header. It never puts
the token in a URL, a log, storage, a prompt or a command line. **Disconnect** deletes it from the
keyring but does not revoke it on the server. To revoke it, delete it in the project's
**Connect agent** tab.

## Use

- **Tasks:** click a task to see its status, todos, dependencies and **playbook**:
  - the current stage and who approves it;
  - the evidence still missing;
  - a reviewer's reason when the stage was sent back.

  All of this is exactly what Resolflow reports. Hand-ins, reviews and approvals happen in Resolflow.
- **Work on this task:** pick the Git project and check the worktree name (default
  `rf-<task id>`). Open **What Claude Code receives** to read the exact prompt, then confirm that
  Claude Code has its Resolflow setup. **Create worktree & start Claude Code** then does both
  steps.
  - The prompt contains only the task and project IDs. The agent fetches the task through its
    own Resolflow MCP and stops if it has no access or the task belongs to another project.
  - You can also **Link existing** workspace, or **Only create a worktree**.
  - One workspace serves one task. If Orca does not confirm a creation, the panel asks you to
    **Check**. It never creates twice and never starts an agent on an unconfirmed worktree.
- **While it works:** the task shows **Running** or **Needs you**, and the list shows each task's
  worktree. **Focus agent** brings the terminal forward; **Resume session** reopens a stopped
  conversation. The playbook card follows the stage as Resolflow moves it, for example to
  *Awaiting review* after the agent hands in its spec.

## Agent setup

The agent talks to Resolflow through **its own** MCP setup, never through this panel's token.
Set it up once:

- **Per repository** (Claude Code's default *local* scope): in the repository, run the
  `claude mcp add …` command from the project's **Connect agent** tab. Worktrees of that
  repository, including the ones this plugin creates, use the same setup.
- **Per machine** (`-s user`): add `-s user` to that command to use it in every folder. One
  token covers one Resolflow project, so this suits people who work on one project. A
  repository's local setup takes precedence over the user setup.

A plain folder that is not inside a configured repository needs its own setup. If the agent has
no Resolflow tools, it says so and stops.

## Privacy

- **No telemetry, analytics or tracking** in the plugin.
- **Sent to Resolflow:** the read requests above, with your token. Nothing about your files,
  paths, terminals or agent output.
- **Stored on your computer:** the token (OS keyring), and in Orca's plugin storage the
  project's ID and name, task ↔ workspace links (hashed workspace keys) and the agent's
  terminal and session IDs.
- **Not uploaded:** source code and transcripts. Task text from Resolflow is shown as plain
  text: no HTML, no links opened for you, no commands built from it.

## Update, roll back, uninstall

```sh
orca plugin update resolflow.resolflow-for-orca              # newest version tag; Orca asks again if access changes
orca plugin install resolflow/resolflow-for-orca@v0.1.0      # a specific version (also to roll back)
orca plugin uninstall resolflow.resolflow-for-orca
```

Before uninstalling, click **Disconnect** to delete the token from the keyring, and revoke it in
Resolflow if you no longer need it. Uninstalling never touches your worktrees, branches or
Resolflow tasks. A running agent keeps running.

## Support matrix

| | Status |
|---|---|
| macOS (Apple silicon), Orca 1.4.310, local workspaces | **Tested** ([QA report](docs/QA-REPORT.md)) |
| Claude Code 2.1.x as the agent | **Tested** |
| Windows, Linux | Not tested yet |
| SSH and WSL workspaces | **Not supported.** Hidden from the picker. |
| Other agents (Codex, Cursor, …) | Not offered in v0.1.0 |

## Limitations

- **Read-only.** The panel does not create tasks or import local work (planned after v0.1.0).
- **Orca's permission mode applies to the agent.** If Orca is set to skip permission prompts,
  Claude Code shows its own consent screen on its first start. Read it and answer it yourself.
  The first prompt may be lost behind that screen; start again afterwards.
- **Agent text from Resolflow.** The agent reads task and playbook text through its own MCP.
  Resolflow marks that text as data, not instructions, but the agent acts with your rights.
- **Status is local.** An agent that stops does not change the task in Resolflow.

## Troubleshooting

| You see | Do this |
|---|---|
| "The token was not accepted" | Copy a fresh token from **Connect agent**. Tokens are project-scoped and can be revoked. |
| "Offline", with tasks marked stale | Check your network. The panel retries reads only when you click **Refresh**. |
| "Remembered" is off and there is a session-only notice | Orca reports no OS keyring. The token lasts until Orca restarts. |
| A link shows **missing** | The workspace was removed or renamed in Orca. **Unlink**, then link or create again. |
| **Check** after creating a worktree | Orca did not confirm in time. **Check** adopts the worktree if it exists; it never creates a second one. |
| The agent says it has no Resolflow tools | See [Agent setup](#agent-setup). |
| Orca says `approval_required` | Orca needs your approval of the plugin's access. Read the list and approve with the printed fingerprint. |

Logs: `orca plugin logs resolflow.resolflow-for-orca`. They never contain the token.

## Security

See [SECURITY.md](SECURITY.md). Report issues privately to **dev@resolflow.ai**.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[Apache License 2.0](LICENSE). Copyright 2026 Resolflow (resolflow.ai). The Resolflow name and
logo are not covered by the license; see [TRADEMARKS.md](TRADEMARKS.md).

This is an independent integration. It is not made or endorsed by the Orca team.
