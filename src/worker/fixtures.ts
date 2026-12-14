// SPDX-License-Identifier: Apache-2.0
// Sample tasks shown until the Cloud connector exists (ORCA-003/004). The panel labels them as
// sample data; they never reach Resolflow Cloud.
import type { TaskSummary } from '../protocol/requests.ts'

export const SAMPLE_TASKS: readonly TaskSummary[] = [
  { id: 'sample-1', title: 'Sample: connect your Resolflow project', status: 'open', priority: 'high' },
  { id: 'sample-2', title: 'Sample: bind a task to a workspace', status: 'in_progress', priority: 'medium' },
  { id: 'sample-3', title: 'Sample: launch your agent on a task', status: 'done', priority: null }
]
