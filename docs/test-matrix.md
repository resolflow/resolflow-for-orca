# Test environment and matrix (ORCA-008)

Recorded on 2026-12-15 for candidate `0.1.0`. QA started from main at `dadb769`. The final candidate commit is the one this report is merged into.

## Environment

| Item | Value |
|---|---|
| OS / arch | macOS 15.4.1, arm64 (Apple silicon) |
| Orca | 1.4.310, plugin Host API 1.10, development install (`orca plugin dev load`) |
| Reference agent | Claude Code 2.1.347, launched by Orca. Orca's own agent setting adds `--dangerously-skip-permissions`; the plugin does not. |
| Agent MCP | `@resolflow/mcp-client` via `npx -y`, configured by the user with `claude mcp add` (local scope). The token is in the agent config, never in the plugin. |
| Cloud | Production `https://api.resolflow.ai/api/mcp` (no separate staging URL verified). Web app v2.110.1. |
| Cloud project | "Orca Plugin Demo", a synthetic project with two demo tasks and no customer data |
| Plugin auth | Project token pasted by the user into the panel and stored in the OS keyring via Orca `secrets:own` |
| Test repo | `orca-test-repo`, a synthetic git repo (main + plugin-created worktree `resolflow-dev/rf-3aceebe2`) |
| Node (CI / unit) | Node 20 (CI), Node 22.15 (`--experimental-strip-types` unit run) |

## Not available in this environment

| Item | Effect |
|---|---|
| Second Cloud project / second token with a different role | The cross-project checks (T05) use a real task id of another project, which the demo token cannot read. The viewer-role and wrong-agent-project cases (T04, T17) run against fixtures only. |
| Windows, Linux, SSH and WSL hosts | Not tested. Remote and WSL targets are excluded by code and covered by fixtures (T15). Supported: macOS local only. |
| Agents other than Claude Code | Not offered by the plugin in v0.1.0 (`unsupported`). |
| Published GitHub release | Install from tag, update, downgrade and uninstall (T01 install form, T26) wait for ORCA-009. |

## Commands

```sh
export ORCA_CLI=/Applications/Orca.app/Contents/Resources/bin/orca
npm run check                      # typecheck + Orca plugin tests (97)
node --experimental-strip-types --no-warnings --test 'tests/unit/*.test.ts'   # 72
$ORCA_CLI plugin validate .
$ORCA_CLI plugin dev request local.resolflow-for-orca --name <request> --data '<json>' --json
npm audit
```

Results per test are in [QA-REPORT.md](QA-REPORT.md).
