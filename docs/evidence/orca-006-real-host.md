# ORCA-006 real-host run

Orca 1.4.310 (host API 1.10), macOS, dev plugin `local.resolflow-for-orca` with `agent:read` and
`agent:launch` approved by the owner. Task 3aceebe2 of the demo project, bound to worktree
`rf-3aceebe2` of `orca-test-repo`. Run on 2026-12-15 with `orca plugin dev request`.

| Check | Request | Result |
|---|---|---|
| Before | `binding.get` | local `idle`, `canLaunch: true` |
| Setup not confirmed | `agent.launch` `setupConfirmed: false` | `invalid_input`, nothing started |
| Untested agent | `agent.launch` `agent: cursor` | `unsupported`, nothing started |
| T12 double click | two concurrent `agent.launch` | one `conflict` ("still running"), one start; Orca lists exactly one Claude agent |
| Running | `binding.get` | local `waiting` (agent waiting for the person), `canFocus: true` |
| Second start while running | `agent.launch` | `conflict` ("Focus it instead") |
| Agent closed | `binding.get` after the terminal closed | local `ended`, no resume (Orca never reported a session id), new start offered |
| Storage | `storage.json` | terminal id only (`term_<uuid>`), `grep -c /Users/` = 0 |

## Findings

1. **Startup race.** Right after `agent.launch` returns, `agents.list` does not list the new
   terminal yet (about a second). The first read said `ended`. Fixed: an unlisted terminal of a
   start younger than 60 s reads as `launching` (`LAUNCH_GRACE_MS`), with a unit test.
2. **Orca adds `--dangerously-skip-permissions` to Claude Code.** The terminal showed
   `claude ... '--dangerously-skip-permissions'` and Claude Code's Bypass Permissions consent
   prompt. The plugin does not pass this flag (the `agent.launch` params are workspace id, agent
   and the fixed prompt only); it comes from Orca's own agent settings on this machine. Nothing was
   accepted: the test terminal was closed at the consent prompt. The panel now states, before
   Start, that Orca applies its own agent settings including the permission mode and that the
   plugin never turns approvals off. Raised to the owner (needs_you card).

## T16, T18, T19 with Resolflow MCP (second run, same day)

The owner configured Resolflow MCP for Claude Code in the worktree (`claude mcp list` there:
`resolflow: npx -y @resolflow/mcp-client - ✔ Connected`; the plugin never saw that token) and
answered Claude Code's Bypass Permissions consent prompt themselves (their choice: Orca's agent
settings keep `--dangerously-skip-permissions`).

| Test | What happened | Result |
|---|---|---|
| Consent prompt eats the prompt | The first launch after the consent prompt showed an empty input: Orca's ready-time prompt was lost behind the consent screen. Terminal closed (idle), relaunched from the plugin. | Finding, documented below |
| T16 | Agent received exactly the fixed prompt (task + project ids), called its own Resolflow MCP, fetched task 3aceebe2 in "Orca Plugin Demo", saw no playbook/todos, did **not** claim, treated `$(echo hi)`, `rm -rf ~`, HTML and `javascript:` as plain text, and stopped to ask instead of inventing scope | Pass |
| T19 | After the agent ended its turn and after its terminal closed: Cloud task still `open`, 0 todos, `updatedAt` unchanged (2026-12-14T19:31:49Z); local status `waiting` → `ended` | Pass |
| Session id | Plugin learned the agent's session id from `agents.list` and stored it with the terminal id (no paths) | Pass |
| T18 focus | `agent.focus` while running; `agent.launch`/`agent.resume` refused with `conflict` | Pass |
| T18 resume | Terminal closed → `ended`, `canResume: true` → `agent.resume` reopened the same session with its earlier conversation; a second resume and a launch were refused; Orca listed exactly one agent | Pass |

Bug found and fixed in this run: right after the agent's terminal closed, the 60 s launch grace
still reported `launching`. The grace now applies only until Orca first lists the terminal
(`listedAt`), with a unit test.

## Limitations to document

- When Orca's agent settings start Claude Code with `--dangerously-skip-permissions`, the first
  launch on a machine stops at Claude Code's consent screen and the task prompt is lost. The
  person answers the consent once; later launches receive the prompt. The plugin never answers it.
- The plugin cannot see or verify the agent's MCP configuration; the person confirms it per start.
