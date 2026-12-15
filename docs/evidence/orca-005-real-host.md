# ORCA-005 real-host run

Orca 1.4.310 (host API 1.10), macOS, dev plugin `local.resolflow-for-orca`, connected to the
Resolflow demo project `a2b3ab62-ff4f-46eb-8568-e51b45f42b55` on resolflow.ai. Local Git
project `orca-test-repo`. Run on 2026-12-15 with `orca plugin dev request`.

| Check | Request | Result |
|---|---|---|
| T15 picker | `workspaces.choices` | 2 local projects, 2 workspaces, `excluded: 0`; workspaces named by `w_<digest>` keys, no paths |
| T10 link | `binding.link` task d1c96b85 → `main` | `linked`, origin `linked` |
| T10 open | `binding.open` | Orca showed the workspace |
| Reverse uniqueness | `binding.link` task 3aceebe2 → same `main` | `conflict` |
| T11/T12 create, double click | two concurrent `binding.create` (`rf-3aceebe2`) | first `conflict` ("still running"), second created and linked |
| Third click | `binding.create` again | `conflict` (already linked) |
| Unsafe name | `name: "x;rm -rf ~"` | `invalid_input`, nothing called |
| Git state | `git worktree list` | exactly one new worktree, branch `resolflow-dev/rf-3aceebe2` (Orca adds the Git user prefix; matched by `/<name>` suffix) |
| Restart | `orca plugin restart`, then `binding.get` for both tasks | both links restored, `state: linked` |
| Storage | `storage.json` → `bindings.v1` | ids, digests, timestamps only; `grep -c /Users/` = 0 |

Finding during the run: Orca's id for a folder workspace embeds its path
(`<repo id>::/Users/...`). The plugin therefore never stores or sends Orca workspace ids: it uses
`w_` + 32 hex of SHA-256 and resolves the key against `workspace.list` on every use.

T13 (timeout after create) and T14 (removed workspace) are covered by unit tests with a fake
host (`tests/unit/binding.test.ts`); they were not forced on the real host.
