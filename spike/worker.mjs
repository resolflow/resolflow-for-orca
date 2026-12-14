// SPIKE (ORCA-001) — FIXTURE ONLY. Not production code.
// Shape of an Orca trusted-worker main (default-exported activate(orca)), per Orca v1.4.310 docs.
import { CloudError, createCloudClient } from './cloud-client.mjs'

const ENDPOINT = 'https://api.resolflow.ai/api/mcp'
const SECRET_KEY = 'resolflow.token'

/** @param {any} orca the object Orca passes to activate (OrcaWorkerApi) */
export default async function activate(orca, { fetchImpl } = {}) {
  /** Session-only token when the OS keyring is unavailable; never persisted. */
  let sessionToken = null

  async function secretProtection() {
    if (!orca.host.has('secrets.protection')) return 'unknown'
    const { status } = await orca.host.call('secrets.protection', {})
    return status
  }

  async function currentToken() {
    return sessionToken ?? (await orca.secrets.get(SECRET_KEY))
  }

  orca.panels.handle('host.capabilities', async () => ({
    api: orca.api,
    workspaceCreate: orca.host.has('workspace.create'),
    agentResume: orca.host.has('agent.resume'),
    agentsListByWorkspace: orca.api.minor >= 10,
    secretProtection: await secretProtection()
  }))

  orca.panels.handle('connection.validate', async ({ token, persist }) => {
    if (typeof token !== 'string' || token.length < 8 || token.length > 512) {
      throw Object.assign(new Error('Token format is invalid'), { code: 'invalid_params' })
    }
    const client = createCloudClient({ endpoint: ENDPOINT, token, fetchImpl })
    let context
    try {
      context = await client.callTool('get_project_context', {})
    } catch (error) {
      if (error instanceof CloudError) return { ok: false, error: error.code }
      throw error
    }
    const protection = await secretProtection()
    if (persist && protection === 'os-keyring') {
      await orca.secrets.set(SECRET_KEY, token)
      sessionToken = null
    } else {
      sessionToken = token // no plaintext fallback: memory only, gone on worker restart
    }
    await orca.storage.set('connection', { projectId: context.project.id, projectName: context.project.name })
    return { ok: true, project: { id: context.project.id, name: context.project.name }, stored: protection === 'os-keyring' && !!persist }
  })

  orca.panels.handle('tasks.list', async ({ cursor } = {}) => {
    const token = await currentToken()
    if (!token) return { ok: false, error: 'disconnected' }
    const client = createCloudClient({ endpoint: ENDPOINT, token, fetchImpl })
    try {
      const page = await client.callTool('list_tasks', { fields: 'compact', limit: 50, ...(cursor ? { cursor } : {}) })
      return {
        ok: true,
        tasks: page.tasks.map((t) => ({ id: t.id, title: String(t.title), status: t.status, priority: t.priority ?? null })),
        nextCursor: page.next_cursor ?? null
      }
    } catch (error) {
      if (error instanceof CloudError) return { ok: false, error: error.code }
      throw error
    }
  })
}
