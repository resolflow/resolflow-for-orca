// SPDX-License-Identifier: Apache-2.0
// Names the plugin hands to Orca for a new worktree. Orca turns the name into a branch, so it must
// be a safe, boring Git ref component: no slashes, no `..`, no leading dash or dot, no `.lock`,
// no spaces or shell metacharacters. Task text never becomes a name: the default comes from the
// task id only, and anything the person types is checked here.

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/

export function isSafeWorktreeName(value: string): boolean {
  return NAME.test(value) && !value.includes('..') && !value.endsWith('.') && !value.toLowerCase().endsWith('.lock')
}

/** `rf-1a2b3c4d` for task `1a2b3c4d-...`. Only [A-Za-z0-9] from the id are kept. */
export function defaultWorktreeName(taskId: string): string {
  const stem = taskId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase()
  return `rf-${stem || 'task'}`
}
