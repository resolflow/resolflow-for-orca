// SPDX-License-Identifier: Apache-2.0
// Every user-facing string of the panel, in one place for future translation.

export const strings = {
  title: 'Resolflow',
  cloudStatus: 'Cloud status',
  notConnected: 'Not connected',
  connectHint: 'Connecting a Resolflow project arrives in the next version of this plugin.',
  sampleData: 'Sample data',
  sampleDataHint: 'These are sample tasks. Nothing is sent to Resolflow Cloud yet.',
  tasks: 'Tasks',
  noTasks: 'No tasks',
  loading: 'Loading',
  retry: 'Retry',
  hostTitle: 'Orca host',
  hostApi: (major: number, minor: number) => `Host API ${major}.${minor}`,
  secretStore: {
    'os-keyring': 'Credentials are protected by the OS keyring',
    unavailable: 'No OS keyring: credentials cannot be stored',
    unknown: 'Credential storage not checked'
  },
  errorTitle: 'Something went wrong',
  errorBody: 'The Resolflow plugin could not load. Try again.',
  priority: (value: string | null) => (value ? `Priority: ${value}` : 'No priority'),
  status: (value: string) => `Status: ${value}`
} as const
