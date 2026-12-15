# ORCA-007 playbook display (T20)

Resolflow demo project "Orca Plugin Demo" on resolflow.ai. A "Tính năng" playbook was created
from the template and attached to demo task d1c96b85 ("Demo: add login with email"). Each state
was set in the Resolflow web app, then read through the plugin (`tasks.get` with `refresh: true`).
Run on 2026-12-15.

`get_task_by_id` returns `playbook` at the top level of the answer (not inside `task`), with
`playbook`, `state`, `stage {number, of, name, performer, instructions, gate, required_evidence,
missing_evidence, note_template}`, `returned_reason`, `last_decision`, `delegated_to`, `stages[]`
(`"1. Spec ←"`) and `next_step`. The plugin keeps the person-facing fields only (no
`next_step`, no `note_template`).

| Cloud action (web app) | Cloud shows | Plugin reads |
|---|---|---|
| Playbook attached | Đang làm, 1/5 Spec, evidence Ghi chú, member approves | `working`, 1/5 Spec, gate `member`, missing `[note]`, Spec current |
| Note handed in | Chờ duyệt | `awaiting_review`, missing `[]` |
| Returned with reason `T20 test: <b>add acceptance tests</b> $(rm -rf ~)` | Bị trả lại + reason | `returned`, reason kept literally, last decision `returned · 2026-12-15T04:00:00.001Z`, missing `[note]` again |
| Note handed in again | Chờ duyệt | `awaiting_review`, missing `[]` |
| Approve | (pending: Resolflow says the approval cannot be undone; left to the owner) | |

The panel has no approve, return, hand-in or advance control: it shows Cloud's values and a
"Refresh" button, and says that reviews happen in Resolflow.

FR-10 import: deferred past v0.1.0 by the owner; the Cloud client still allows read tools only.
