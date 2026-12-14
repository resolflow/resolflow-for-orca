// SPDX-License-Identifier: Apache-2.0
// Parses Cloud answers into the minimal shapes the plugin uses. Unknown or malformed data is
// rejected instead of guessed, and only allowlisted fields are kept.
import { CloudError } from './client.ts'

export type ProjectIdentity = { id: string; name: string }

const ID = /^[A-Za-z0-9_-]{1,64}$/

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()
  return clean.length === 0 ? null : clean.slice(0, max)
}

/** `get_project_context` → the project the token is scoped to. */
export function parseProjectIdentity(answer: unknown): ProjectIdentity {
  const project = (answer as { project?: { id?: unknown; name?: unknown } } | null)?.project
  const id = typeof project?.id === 'string' && ID.test(project.id) ? project.id : null
  const name = text(project?.name, 120)
  if (!id || !name) throw new CloudError('unknown', 'Resolflow did not return a project for this token')
  return { id, name }
}
