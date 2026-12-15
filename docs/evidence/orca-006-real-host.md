# ORCA-006 real-host run (partial)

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

## Not yet run

- T16: the launched Claude Code in `orca-test-repo` has no Resolflow MCP server
  (`claude mcp list` shows none), so it cannot fetch the task. Needs the owner to configure
  Resolflow MCP for the demo project there.
- T18 resume: needs a session id from Orca, which it did not report while the agent sat at the
  consent prompt.
