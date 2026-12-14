# Resolflow for Orca

Open-source [Orca](https://github.com/stablyai/orca) plugin that brings your
[Resolflow](https://resolflow.ai) Cloud tasks into Orca. Browse authorized tasks, bind them to a
local workspace or Git worktree, launch your own agent on a task, and follow the Cloud playbook
without leaving Orca.

> **Status: pre-release (v0.1.0 in development).** Not ready for installation yet. See
> [docs/ORCA-001-DISCOVERY.md](docs/ORCA-001-DISCOVERY.md) for the current design.

## Principles

- **Cloud is the source of truth.** The plugin never approves, completes or force-claims work.
- **Your credentials stay yours.** A project-scoped token is stored only in the OS keyring via
  Orca's secret store, and never sent to an agent, a prompt, a log or a URL.
- **Nothing runs on its own.** No automatic agent launch, no shell commands built from task text,
  no telemetry or tracking.
- **Free.** Free to install and use. Resolflow Cloud plan limits still apply.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Resolflow (resolflow.ai). The Resolflow name and
logo are not covered by the license; see [TRADEMARKS.md](TRADEMARKS.md).

This is an independent integration. It is not made or endorsed by the Orca team.
