# ORCA-001 — Discovery report: Orca plugin SDK and Resolflow Cloud contracts

**Status:** submitted for owner review · **Date:** 2026-12-15 · **Author:** Engineering Lead (Claude Code agent)
**Resolflow task:** ORCA-001 (`baaa137b`) · **Milestone:** M0 Discovery

> Evidence labels used below: **DOC** = read from upstream docs/source at the pinned tag ·
> **REAL** = observed against a live system · **FIXTURE** = mock/fixture test only ·
> **UNKNOWN** = not verified. No real Orca host test has been run (Orca is not installed here).

## 1. Summary

- A native Orca plugin can deliver the whole P0 scope with **documented, stable host API 1** methods. No fork or workaround is needed.
- The worker can talk to Resolflow Cloud **directly over HTTPS JSON-RPC** (the same endpoint `@resolflow/mcp-client` bridges to). We do not need to spawn the stdio CLI.
- **Agent handoff:** the reference agent must already have Resolflow MCP configured (preferred MVP in 03 §5). Orca's `contributes.mcpServers` could make this automatic later, but only if Resolflow's MCP server supports MCP OAuth sign-in, which it does not today.
- **Recommend deferring FR-10 (import).** `create_task` has no idempotency key, so duplicates cannot be prevented safely.
- **Blockers before M1:** Orca desktop not installed; no staging endpoint or test tokens; canonical Cloud task URL unknown; INT-001 not yet opened in the Cloud project.
- **Estimate:** core P0 about 4 dev days (import deferred), plus 1–2 days of real-host verification once the blockers clear.

## 2. Pinned host

| Item | Value | Evidence |
|---|---|---|
| Orca release | **v1.4.310** (latest stable, 2026-12-14) | REAL `gh release list -R stablyai/orca` |
| Tag commit | `7c936cc5dd3f0223d0841aba906aa9f738243b04` | REAL `gh api repos/stablyai/orca/commits/v1.4.310` |
| Host API | 1.10 (`pluginApi: 1`, frozen/additive) | DOC `docs/reference/plugin-host-api.md@v1.4.310` |
| Manifest | format 2, strict (unknown keys refused) | DOC `docs/reference/plugin-manifest.md@v1.4.310` |
| License | MIT (upstream) | REAL GitHub API |
| macOS asset | `orca-macos-arm64.dmg` / `Orca-1.4.310-arm64-mac.zip` | REAL release assets |
| Reference example | `examples/plugins/hello-worker-panel` | DOC at tag |
| Authoring skill | moved to `src/cli/skills/guides/orca-plugin-authoring/` (the `skill-guides/` path in our brief does not exist at the tag) | DOC |

Caution: Homebrew cask `orca` is a **different project** (plotly/orca, disabled). Do not install it.

Host API minor → first Orca release (DOC): 1.3→1.4.247, 1.7/1.8/1.9→1.4.259, **1.10→1.4.260**.
**Proposed `engines.orca`: `>=1.4.260`.** This gives `workspace.create`, `agent.resume` and `agents.list({workspaceId})`, and covers TS worker/panel with no build step (≥1.4.246). Newer optional features are guarded with `orca.host.has`.

## 3. Host capability matrix (DOC @ v1.4.310)

| Need | Method & signature | Since | Capability | Surface | Notes |
|---|---|---|---|---|---|
| List local repos | `project.list() → {projects:[{id,name,kind:'git'\|'folder',hostId,path,hidden?}],truncated}` | 1.7 | workspace:read | worker | `hostId` always set: `local`, `ssh:…`, `runtime:…` |
| List workspaces | `workspace.list({includeStatus?}) → {workspaces:[{id,kind,name,projectId,path,branch,hostId,status?}],truncated}` | 1.3 | workspace:read | worker | `hostId` may be null = this machine |
| Create worktree | `workspace.create({projectId,hostId?,name?,baseBranch?,agent?,prompt?,setup?:'skip',open?}) → {workspaceId,terminalId?}` | 1.8 | workspace:create | worker | Runs user's create hooks. We call it **without** `agent` so creation and launch stay separate |
| Open workspace | `workspace.open({workspaceId}) → {opened:true}` | 1.3 | workspace:write | worker | |
| Launch agent | `agent.launch({workspaceId,agent,prompt?}) → {terminalId}` | 1.3 | agent:launch | worker | Returns on process start only |
| Resume session | `agent.resume({workspaceId,agent:<enum>,sessionId}) → {terminalId,started}` | 1.8 (1.9 history) | agent:launch | worker | `started:false` = already running |
| Live agents | `agents.list({workspaceId?}) → {agents:[{terminalId,title,agent,state,stateStartedAt,sessionId?,task?}]}` | 1.2 (workspaceId 1.10) | agent:read | worker, panel | |
| Focus running | `terminal.focus({terminalId}) → {focused}` | 1.7 | workspace:write | worker | Used for "reopen, don't duplicate" |
| Status events | `agent.status.changed` (sessionId 1.8), `workspace.removed` | 1.2 | agent:read / workspace:read | worker, panel | Local status only |
| Mapping store | `storage.get/set/delete/keys` + `onDidChange` | 1.0 | storage:own | all | JSON, private to plugin |
| Credentials | `secrets.get/set/delete`, `secrets.protection → {status:'os-keyring'\|'unavailable'}` | 1.0/1.1 | secrets:own | all | `secrets.set` **fails** when unavailable, so there is no plaintext path |
| Open Cloud link | `shell.openExternal({url}) → {opened,reason?}` | 1.1 | none (user gesture) | **panel/editor only** | Orca asks the user before an unknown host |
| Panel↔worker | `plugin.request(name,input,{timeoutMs≤120s})` / `orca.panels.handle` / `orca.panels.post` | 1.2 | none | panel / worker | input ≤64 KiB, answer ≤1 MiB |
| Masked input | components `Input type:'password'` | — | — | panel | DOC components reference |

**Local-vs-remote rule (DOC, authoring §Write):** treat a target as local only when `hostId` is `local` (or null) **and** `path` does not start with `\\wsl.localhost\`, `\\wsl$\` or `//wsl.localhost/`. Windows-drive projects running in WSL cannot be told apart yet, so P0 is **macOS-first**; Windows/WSL stays unclaimed until tested.

**Host errors (DOC):** `invalid_params`, `unknown_method`, `capability_denied`, `consent_required`, `not_permitted`, `rate_limited(retryAfterMs)`, `unavailable`, `action_failed`, `cancelled`, `timeout`, `conflict`, `too_large`.

**Tooling (DOC):** `orca plugin create --template worker-panel`, `orca plugin types`, `orca plugin validate`, `orca plugin dev watch|load|request|emit`, `orca plugin shot`, `orca plugin check`, `orca plugin test` (test kit `orca/testing`: `mountWorker`, `mount`, `mockHost`). All of these need the Orca CLI, which ships with the app → **BLOCKED here**.

**Reserved (must stay empty):** `contributes.taskSources`, `connections`, `agentHarnesses`, `sidebarCards`, `skills`.

### Proposed permission list (least privilege)

| Capability | Why | P0 |
|---|---|---|
| `storage:own` | connection metadata, bindings, operation receipts | yes |
| `secrets:own` | project token in OS keyring | yes |
| `workspace:read` | `project.list`, `workspace.list`, workspace events | yes |
| `workspace:write` | `workspace.open`, `terminal.focus` | yes |
| `workspace:create` | FR-06 worktree creation | yes |
| `agent:read` | `agents.list`, status events | yes |
| `agent:launch` | `agent.launch`, `agent.resume` | yes |
| `terminal:send` / `terminal:read` / `history:read` / `automation:*` / `appearance:write` / `notifications:show` | — | **not requested** |

No hooks are contributed. In particular, `agent.launch.before` env injection is rejected: it would be automatic credential injection.

## 4. Cloud contract matrix (INT-001 candidates)

**Transport (REAL, 2026-12-15):** `POST https://api.resolflow.ai/api/mcp`, JSON-RPC 2.0, `Authorization: Bearer <project MCP token>`, `protocolVersion 2024-11-05`. Unauthenticated `initialize` succeeds (with instructions). Unauthenticated `tools/list` returns `{"error":{"code":-32001,"message":"Authorization required…"}}` with **HTTP 201**. So errors must be mapped on the JSON-RPC code, not the HTTP status.
**Client (DOC/REAL):** `@resolflow/mcp-client@2.2.0` (MIT, dep `axios`) is a stdio→HTTPS bridge, not an SDK. We reuse its proven policies rather than the package: default URL above, `RESOLFLOW_MCP_URL` override for non-prod, https-only, no retry of `tools/call` except on 429/connect failure, 120 s default timeout. Error map: `-32001` unauthorized, `-32002` forbidden, `-32003` not found, `-32029` rate limit, `-32602` invalid params, `-32053` busy (`retryAfterSeconds`), `-32070` client timeout.
**Token scope (REAL):** project-scoped, created by a project lead in the project's "Connect agent" tab (server `initialize` instructions). The token identifies the project; no project_id is needed.
**OAuth (REAL):** `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` both return 404. No MCP OAuth.

| Operation | Tool | Status | Notes |
|---|---|---|---|
| Validate connection | `get_project_context` → `project{id,name,description}`, guardrails, timezone | **REAL (agent token)** | Role is not in this response; `get_my_queue` returns `role` |
| Enumerate projects | — | **unsupported** | Single project per token, shown as-is |
| Task list | `list_tasks{status,limit≤500,cursor,fields:'compact'}` → `{tasks,count,total,next_cursor}` | **REAL** | Compact rows lack assignee; detail call needed |
| Task detail | `get_task_by_id` → status, priority, milestone, `blocked_by/blocks`, `todo_progress`, `playbook`, `context` | **REAL** | `playbook` null when no playbook. No URL field |
| Workflow | `get_task_by_id.playbook` (stage, missing evidence, next step); `list_workflows`/`get_workflow` | partly REAL | Our project has no playbook, so stage display is still unverified |
| Claim | `claim_task{task_id,force?}` | REAL (seen) | Panel **never** claims; the agent owns claim semantics (single owner) |
| Evidence | `post_todo_artifact`, `advance_task` | via agent only | Not in panel for P0 |
| Import | `create_task{title,description,…}` → `task_id`, `possible_duplicates` (warning) | **REAL, no idempotency key** | Cannot dedupe after timeout → defer |
| Cloud task link | — | **UNKNOWN** | Need canonical route from Cloud team. Do not guess |
| Revocation | expected `-32001` | UNKNOWN | Needs a revoked test token |
| Staging | `RESOLFLOW_MCP_URL` exists | UNKNOWN | Need a staging URL + tokens |
| Attribution | — | UNKNOWN | Needs a server-side source tag (e.g. User-Agent `resolflow-orca/<ver>`) recognized by Cloud |

Verified with this session's agent token only, not a separate panel token. There is no read-only token type, so the panel token can technically write. This residual risk is mitigated by the worker allowlist (read tools only in P0) and documented for the Cloud owner.

## 5. Proposed architecture (confirms 02 with concrete choices)

- `execution: "trusted-worker"`, `pluginApi: 1`, `engines.orca: ">=1.4.260"`, one `components` panel (`src/panel/panel.tsx`, TSX, no build step), worker `main: src/worker/main.ts` (Orca transpiles TS; no bundler, no runtime deps).
- Worker modules: `connector/` (fetch JSON-RPC client, allowlisted tool names, DTO validation, redaction), `security/` (token handling, URL/branch validation), `host/` (typed adapter + `has()` detection, local-only filter), `binding/` (versioned store, single-flight locks, receipts), `protocol/` (`declare module 'orca'` PluginRequests).
- Token flow: panel `Input type=password` → `plugin.request('connection.connect', {token})` → worker validates (`get_project_context`) → `secrets.set` only if `secrets.protection === 'os-keyring'`; otherwise session-only memory with a clear notice. The panel field is cleared immediately and the token is never returned to the panel.
- Agent handoff: `agent.launch({workspaceId, agent:'claude', prompt})` with the fixed template `Work on Resolflow task <uuid> using your configured Resolflow tools. Fetch the current task and playbook before making changes; stop if access is denied or the project differs.` The panel shows the prerequisite ("your agent must have Resolflow MCP for project X") and asks the user to confirm before the first launch.
- Logic is written as pure TS with injected dependencies, unit-tested with `node:test`. Host integration is tested with `orca plugin test` once Orca is installed.

**Spike result (FIXTURE):** `spike/` contains a worker in the Orca `activate(orca)` shape, a fake host and a fake Cloud. 6/6 `node --test spike/` pass. They cover capability detection, token kept only in secrets, the no-keyring session-only path, the `-32001`-in-HTTP-201 mapping, no Cloud call while disconnected, `redirect:'error'`, and untrusted text passed as plain data. **None of this is a real host or Cloud test.**

## 6. KEEP / ADD / DEFER

| Item | Decision |
|---|---|
| FR-01..FR-08, FR-11, FR-12 | KEEP |
| FR-09 Open in Cloud | KEEP, **blocked on canonical route** (INT-001) |
| FR-04 playbook display | KEEP read-only. Verify with a project that has a playbook |
| FR-10 Import | **DEFER (owner decision)**. Propose additive `idempotency_key` on `create_task` in INT-001 |
| Status bar item | ADD optional P1 (connection state) |
| `contributes.mcpServers` handoff | DEFER to P1. Needs MCP OAuth on Resolflow server (INT-001 proposal) |
| Windows/WSL, SSH/runtime | DEFER (excluded in P0, fail closed) |

## 7. Estimate (code-based, hypotheses)

ORCA-002 0.5 d · ORCA-003 1 d · ORCA-004 0.5 d · ORCA-005 1 d · ORCA-006 0.75 d · ORCA-007 (display only) 0.25 d ≈ **4 dev days**.
Then ORCA-008 real verification 1–2 d, after the Orca install, staging tokens and a playbook-enabled test project exist. ORCA-009 docs 0.5 d.

## 8. Risks

| Risk | Sev | Mitigation |
|---|---|---|
| Panel token can write (no read-only scope) | High | Worker allowlist of read tools; propose read-only token scope in INT-001 |
| Agent runs against wrong project / no MCP | High | Prerequisite confirmation, fixed prompt tells the agent to stop on mismatch; agent identity stays separate |
| Trusted worker = full local privileges | High | No deps, no dynamic code, no generic proxy, explicit handler allowlist |
| Plugins are Alpha; worker lifecycle experimental | Med | Persist before returning; never replay launches after restart |
| WSL Windows-drive ambiguity | Med | macOS-first; Windows unclaimed |
| No staging → testing against production | Med | Dedicated test project and tokens, revoked after; owner approval |
| Import duplicates | Med | Deferred |

## 9. Blockers and decisions requested from the owner

1. **Install Orca v1.4.310** (Stably DMG from GitHub releases) on the dev Mac, so M1 real-host gates can run.
2. **Test environment:** a staging URL, or approval to use production with dedicated test projects. Also two projects, plus tokens of different roles, supplied out-of-band (never in tasks/chat).
3. **Open INT-001 in the Resolflow Cloud project:** canonical task URL route; read-only token option; `create_task` idempotency key; MCP OAuth (P1); connector attribution source.
4. **Approve FR-10 import deferral** for v0.1.0.
5. **Approve the permission list** in §3 and `engines.orca >=1.4.260`, macOS-first.
6. **Repository:** GitHub org/name (proposed `resolflow/orca-connector`, MIT); stays private until release approval.

Per AGENTS.md §5, ORCA-002 production work starts only after this is accepted.
