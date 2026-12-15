# QA report: v0.1.0 candidate (ORCA-008)

**Date:** 2026-12-15
**Environment:** [test-matrix.md](test-matrix.md)
**Scope:** QA started at main `dadb769`. The review fixes listed below are in the same PR as this report.

**How to read the Result column:**
- **PASS (real):** run on the real Orca host against resolflow.ai.
- **PASS (fixture):** proven by automated tests against fakes only. The guide does not accept fixture-only proof for T16 or T20.
- **PARTIAL**, **NOT_RUN**, **DEFERRED** and **BLOCKED** stay visible, each with its reason.

## Summary

| | Count |
|---|---|
| PASS (real host, at least partly) | 17 |
| PASS (fixture only) | 5 (T04, T06, T07, T15, T23) |
| PARTIAL | 1 (T17) |
| DEFERRED by owner | 2 (T21, T22) |
| NOT_RUN, waiting on ORCA-009 or owner | 4 (T26, T27, T29 release artifact, T30) |
| N/A | 1 (T28) |
| Open high/critical security findings | 0 |

## Test matrix

| ID | Result | Evidence |
|---|---|---|
| T01 | PASS (real, dev install) | Plugin loaded with `orca plugin dev load` and its panel opened (`evidence/orca-002-panel.png`). Each capability needed explicit approval in Orca (fingerprint prompt). `orca plugin validate .` passes. Installing from a GitHub tag is ORCA-009. |
| T02 | PASS (fixture + real) | Fixture tests: "a capability the user did not grant is not_granted", "app.status reports host capabilities with only the granted ones available", and the agent:read-denied launch refusal. Real host: before each capability was approved, the actions that need it stayed unavailable (ORCA-005/006). |
| T03 | PASS (real) | Connected to "Orca Plugin Demo" with the token in the OS keyring (`evidence/orca-003-connected.png`). `connection.status {verify:true}` returns `verified: true`. Output never contains the token (T25). |
| T04 | PASS (fixture) | Tests cover an invalid token (refused, nothing stored) and a token revoked later (connection ends on the next check). Not run for real: the plugin would need a bad token entered, and the agent does not type credentials. A viewer-role token needs a second identity from the owner. |
| T05 | PASS (real) | With the demo token, `tasks.get` on a real task of another project (ORCA-008 itself) → `not_found`. `binding.link` for it → `not_found`. A malformed id → `invalid_params`. Passing `projectId` to `tasks.list` → `invalid_params: Unknown field`. A fixture test covers a token whose project changes. |
| T06 | PASS (fixture) | Without an OS keyring the token is session-only and never written to disk. Panel notice is tested. New (review F5): a keyring read error keeps the token and does not delete it. A real host cannot easily be made to lose its keyring; not run. |
| T07 | PASS (fixture) | Tests cover an answer that arrives after disconnect, switching projects with no cache reuse, and a failed switch keeping the old connection. New (review F7): a verify during a switch never wipes the new token. |
| T08 | PASS (real + fixture) | Real host: two demo tasks listed and detail shown (`evidence/orca-004-tasks.png`). Fixture tests cover the empty state, load-more paging and bounded page parsing. |
| T09 | PASS (real) | The demo task titled `<b>render test</b> $(echo hi) [link](javascript:…)` renders as plain text (`orca-004-tasks.png`). A returned reason containing `<b>` and `$(rm -rf ~)` is kept literally (ORCA-007). Links come only from a fixed origin plus validated ids. |
| T10 | PASS (real) | `evidence/orca-005-real-host.md` |
| T11 | PASS (real) | Same file. Worktree `resolflow-dev/rf-3aceebe2` was created from an explicit selection. |
| T12 | PASS (real) | ORCA-005 (concurrent create) and ORCA-006 (double launch, second launch while running). |
| T13 | PASS (real + fixture) | Real host: a receipt is saved before create. Fixtures: timeout after create → adopted, never recreated; unknown → person checks; no automatic retry. New (review F1/F6): a definite failure or an ambiguous name is never adopted, and agents open before a launch are never adopted. |
| T14 | PASS (real) | ORCA-005: links restored after restart; a missing workspace shows "missing" plus Unlink, with no auto launch. |
| T15 | PASS (fixture) | SSH and WSL rows are excluded (`isLocalRow`; fixture rows `repo:ssh`, `repo:wsl`). No remote host was available. |
| T16 | PASS (real) | `evidence/orca-006-real-host.md`: Claude Code fetched the real task through its own MCP, did not claim it, and treated the task text as data. |
| T17 | PARTIAL | The prompt contract (stop on no tools, not found, denied, other project or claimed task) is fixed and tested. Real host: none of the agent workspaces lacks the Resolflow MCP: the plugin worktree uses the main repo's local MCP config (see the observation below). The home folder was never trusted in Claude Code, so it would stop at the trust prompt, which the agent must not accept. Wrong project and conflicting claim need a second project or identity from the owner. |
| T18 | PASS (real) | ORCA-006: focus works. Resume reopens the same conversation. Duplicate resume or launch is refused. |
| T19 | PASS (real) | ORCA-006: Cloud stayed `open`, with 0 todos changed and `updatedAt` unchanged. |
| T20 | PASS (real) | `evidence/orca-007-playbook.md`: working → awaiting_review → returned (with reason) → awaiting_review all match Cloud. No approve or advance controls exist. The approval step is left to the owner because Resolflow says it cannot be undone. |
| T21 | DEFERRED (owner) | Import (FR-10) deferred past v0.1.0; the Cloud client allows read tools only. |
| T22 | DEFERRED (owner) | Deferred together with T21. |
| T23 | PASS (fixture) | Network failure, timeout and cancel are distinguished. Offline shows the last page marked stale. Rate limit and 5xx become retryable typed errors after exactly one request (new test). There is no offline write replay because the panel has no Cloud writes. |
| T24 | PASS (real) | After `orca plugin dev reload` the connection (`keyring`) and both bindings come back, and the running agent's status shows (`waiting`). |
| T25 | PASS (real) | Plugin storage holds only the `connection.v1` and `bindings.v1` keys: 0 token-like strings and 0 `/Users/` paths. `secrets.json.enc` has no plaintext token. `orca plugin logs` (44 lines) has 0 token or `Authorization` matches. Orca app logs have 0 token-like matches. |
| T26 | NOT_RUN | Uninstall, update and downgrade need the release artifact (ORCA-009). Uninstall would also delete the stored token, so the owner should run or approve it. |
| T27 | NOT_RUN | A fresh-user quickstart needs the README (ORCA-009). |
| T28 | N/A | No Cloud server changes in this project. |
| T29 | PASS (repo) / NOT_RUN (artifact) | `npm audit`: 0 vulnerabilities. No runtime dependencies. Dev dependencies are pinned: typescript 5.9.3 (Apache-2.0), @types/node 20.19.25 (MIT), undici-types (MIT). Secret scan over all 22 commits is clean (fixtures only), and the scanner caught a planted fake token. Manifest policy and `orca plugin validate` pass. CI now runs `npm ci --ignore-scripts`, `npm audit` and the history secret scan. The release artifact is checked in ORCA-009. **Finding:** see "Commit identity" below. |
| T30 | NOT_RUN | Independent review done (below). Founder approval of the exact commit is pending. |

## Independent security review

A separate reviewer read all of `src/`, the manifest, dependencies and CI, read-only and without seeing this report.

**Verdict:** "yes-with-fixes" for a private v0.1.0 candidate, with no critical or high findings.

| # | Severity | Finding | Status |
|---|---|---|---|
| F1 | low-medium | A failed worktree create could adopt a same-named worktree the plugin did not make. | **Fixed.** A definite failure never adopts. A name fallback needs a row that was not there before and exactly one candidate, else `ambiguous`. The branch match takes one prefix segment only. Tests added. |
| F2 | low | `get_my_queue` was on the read allowlist without being used. | **Fixed.** Removed. |
| F3 | low | A status read could overwrite a newer session record. | **Fixed.** Session writes from status reads are compare-and-set on terminal and start. Test added. |
| F4 | low | Terminal ids were not validated on write, and a bad id dropped the whole binding on read. | **Fixed.** Validated on write; a bad session now drops only the session. Test added. |
| F5 | low | A temporary keyring read error deleted the saved token. | **Fixed.** A read error keeps the token and reports an error. Test added. |
| F6 | low | Reconcile could adopt the user's own agent. | **Fixed.** Terminals listed before the launch are stored in the receipt and never adopted. Launch is refused if Orca cannot list agents. Test added. |
| F7 | low | A verify during a switch could wipe the new token. | **Fixed.** Verify is serialized with connect and disconnect, and nothing is forgotten while a change is in flight. Test added. |
| F8 | info | CI lacked supply-chain checks. | **Fixed.** CI runs `npm ci --ignore-scripts`, `npm audit` and the history secret scan. |
| F9 | info | `workspace:write` may be broad. | **Confirmed from Orca 1.4.310.** It also allows `workspace.rename`, `editor.open`, `commands.run` (Orca built-in actions) and hiding projects. The plugin calls only `workspace.open` and `terminal.focus`. To be stated in the README permission section (ORCA-009). |
| F10 | info | Old task text stayed in worker memory after a switch. | **Fixed.** Other connections' entries are dropped on the next read. |
| F11 | info | Boundaries to document. | ORCA-009: the agent reads Cloud text through its own MCP; the agent runs with the user's Orca permission mode; disconnect does not revoke the token on the server; `workspace.create` runs repo hooks. |

**Real host after the fixes:** connection verify, binding/agent status and task detail re-checked after `orca plugin dev reload`. A launch was not repeated after the F6 change, because a launched agent would start real work on the demo task's playbook. The new pre-launch `agents.list` call is the same host call that status uses on every refresh.

## Observations for ORCA-009

- **Commit identity (needs owner decision).** Every PR merge commit (#1–#9) was made with `gh pr merge`, so GitHub wrote it as the owner's personal GitHub account, including the personal email. The repo is still private. Before any public release, choose one:
  - (a) Rewrite history to the `resolflow-dev` identity and force-push.
  - (b) Publish from a fresh squashed history.
  - (c) Accept it.

  From now on, merges are made locally as `resolflow-dev`.
- **Agent MCP scope.** Claude Code keeps the local-scope MCP config of a git worktree under the main repository's path. The worktree the plugin created (`rf-3aceebe2`) used the `resolflow` server configured for `orca-test-repo`. So setup is needed once per repository (local scope) or once per machine (`-s user`), not once per worktree. Correct ORCA-009's docs todo accordingly.
- **Orca's agent permission mode.** On this machine Orca launches Claude Code with `--dangerously-skip-permissions` (an Orca setting). The plugin shows a notice and never changes it.

## Reruns and failures

- All tests listed above pass on the final commit of this PR: `npm run check` 103/103, plain-Node unit 78/78.
- Earlier failures and fixes are recorded in the ORCA-005/006/007 evidence (launch grace, bypass consent screen).
