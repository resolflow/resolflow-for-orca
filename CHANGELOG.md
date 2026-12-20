# Changelog

All notable changes to this project are documented here. Versions follow
[Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-21

### Added

- Directory listing images: an icon, a cover and four screenshots, declared in `orca-plugin.json`
  (`assets/`, rendered from `docs/marketing/store/store.html` by `scripts/render-store-images.sh`).

### Changed

- The manifest check also verifies that the worker's `PLUGIN_VERSION` matches the manifest.

## [0.1.0] - 2026-12-21

First public version. Tested on macOS (Apple silicon) with Orca 1.4.310 and Claude Code 2.1.

### Added

- **Connect a Resolflow project.**
  - Paste a project token. It is verified with Resolflow Cloud and kept in the OS keyring, or for this session only.
  - Check connection, Disconnect, and a clear state when the token is revoked or moved.
- **Task list.**
  - Search.
  - Tasks grouped by what needs you: Needs attention, In progress, Up next, and a folded Done & closed group.
  - Type icons, priority and status, todo progress.
  - The local worktree linked to each task.
  - In-progress and urgent work sorted first.
  - Quiet auto-refresh, and an offline state that marks data as stale.
- **Task detail.**
  - Status, priority and type badges, with a todo progress bar.
  - A structured description and a collapsible details section.
  - Open in Resolflow.
- **Playbook, read-only.**
  - The current stage, its approver and the evidence still missing.
  - A reviewer's reason when the stage was sent back.
  - The stage strip, exactly as Resolflow reports it.
- **Work on this task.**
  - One reviewed click creates a Git worktree for the task and starts Claude Code in it. You see the exact prompt first and confirm the agent's Resolflow setup.
  - You can also link an existing workspace, or only create a worktree.
- **Local agent status.**
  - Starting, running, needs you or ended.
  - Focus agent, and Resume session for a stopped conversation.
  - Local status never changes the task in Resolflow.
- **Safety.**
  - One action per task at a time.
  - Receipts for creations and starts that Orca did not confirm, settled by a manual Check and never retried automatically.
  - SSH and WSL targets are excluded.
  - Task text is always plain text.

### Security

- An independent review found no critical or high issues. All low findings are fixed (see
  [docs/QA-REPORT.md](docs/QA-REPORT.md)).
- CI runs `npm ci --ignore-scripts`, `npm audit` and a secret scan over the full history.

[0.1.1]: https://github.com/resolflow/resolflow-for-orca/releases/tag/v0.1.1
[0.1.0]: https://github.com/resolflow/resolflow-for-orca/releases/tag/v0.1.0
