// What happened to each module after the editor: last export (files downloaded
// or copied) and last publication per platform. One JSON per account in Blobs
// store `module-status` (key `u/<user id>`), no DB table; never fails the action
// it records. Shown as chips on the home cards (« Publié · HubSpot », « Exporté »).
import { getStore } from '@netlify/blobs'

export interface ModuleStatus {
  /** ISO date of the last export from the dialog. */
  exported?: string
  /** Last publication: platform label and ISO date. */
  published?: { to: string; at: string }
}
export type StatusMap = Record<string, ModuleStatus>

const store = () => getStore({ name: 'module-status', consistency: 'strong' })
const key = (userId: string) => `u/${userId}`
const MAX = 1000

export async function readStatuses(userId: string): Promise<StatusMap> {
  try {
    return ((await store().get(key(userId), { type: 'json' })) as StatusMap | null) ?? {}
  } catch {
    return {}
  }
}

export async function recordStatus(userId: string, moduleId: string, what: { exported: true } | { publishedTo: string }): Promise<void> {
  try {
    const map = await readStatuses(userId)
    const now = new Date().toISOString()
    const cur = map[moduleId] ?? {}
    delete map[moduleId]
    map[moduleId] = 'exported' in what ? { ...cur, exported: now } : { ...cur, published: { to: what.publishedTo.slice(0, 60), at: now } }
    // Newest last: keep the most recent MAX modules.
    const entries = Object.entries(map).slice(-MAX)
    await store().setJSON(key(userId), Object.fromEntries(entries))
  } catch {
    /* a status is a convenience: never block the export or the publication */
  }
}

export async function forgetStatuses(userId: string): Promise<void> {
  await store().delete(key(userId)).catch(() => {})
}
