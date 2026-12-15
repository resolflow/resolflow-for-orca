# Contributing

Thanks for helping. By contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), as stated in its section 5.

## Setup

1. Install [Orca](https://github.com/stablyai/orca/releases) (v1.4.310 or newer, the tested version) and turn on plugins
   (Settings → Plugins → Turn on plugins).
2. Put the Orca CLI on your `PATH`, or set `ORCA_CLI` to it
   (macOS: `/Applications/Orca.app/Contents/Resources/bin/orca`).
3. `npm install`, then `npm run check`.
4. `orca plugin dev watch .` loads the folder into Orca and reloads it on save. Review the access
   it asks for before approving.

## Rules

- No runtime dependencies. The worker runs with the user's privileges.
- Every panel request is allowlisted in `src/protocol/requests.ts` and validates its input.
- Never log, return or store credentials outside Orca's secret store.
- Imports use explicit `.ts` extensions, and code uses only erasable TypeScript syntax (no enums
  or parameter properties), so unit tests also run in plain Node.
- New capabilities or hooks need a security review and an update to `scripts/check-manifest.mjs`.
- Start each source file with `// SPDX-License-Identifier: Apache-2.0`.
