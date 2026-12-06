// Outgoing webhooks: when something happens to a module (created, saved,
// exported, published, deleted), every active webhook of its owner listening to
// that event gets a POST:
//   body      { event, at, module: { id, nom, lien }, ...detail }
//   headers   X-Neon-Event, X-Neon-Delivery (uuid), X-Neon-Timestamp (ms),
//             X-Neon-Signature: sha256=<HMAC-SHA256(secret, `${timestamp}.${body}`)>
// The address is checked like imported images (https only here, public
// addresses only, checked again at connection time: no DNS rebinding), 5 s,
// no redirects followed. 20 failures in a row switch the webhook off.
import { randomUUID } from 'node:crypto'
import { request as httpsRequest } from 'node:https'
import { and, eq, sql } from 'drizzle-orm'

import { db } from '../../db/index.js'
import { webhooks } from '../../db/schema.js'
import { checkAddress, safeLookup } from '@/server/import-images.server'
import { open, sign } from '@/server/secrets.server'

export const EVENTS = ['module.cree', 'module.modifie', 'module.exporte', 'module.publie', 'module.supprime', 'bloc.enregistre'] as const
export type WebhookEvent = (typeof EVENTS)[number]
export const EVENT_LABELS: Record<WebhookEvent, string> = {
  'module.cree': 'Module créé',
  'module.modifie': 'Module modifié (au plus une fois toutes les 10 minutes par module)',
  'module.exporte': 'Module exporté',
  'module.publie': 'Module publié sur une autre plateforme',
  'module.supprime': 'Module supprimé',
  'bloc.enregistre': 'Bloc enregistré dans Mes blocs',
}
export const MAX_WEBHOOKS = 5
const TIMEOUT_MS = 5000
const OFF_AFTER = 20

/** The address as an https URL a webhook may call, or a French reason why not. */
export async function webhookAddress(raw: string): Promise<URL | string> {
  const u = await checkAddress(raw.trim())
  if (typeof u === 'string') return u
  if (u.protocol !== 'https:') return 'adresse https obligatoire'
  return u
}

function post(u: URL, body: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const req = httpsRequest(
      u,
      { method: 'POST', lookup: safeLookup as never, timeout: TIMEOUT_MS, headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)), 'User-Agent': 'NeonSandboxPro-Webhook/1.0', ...headers } },
      (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(0))
    req.end(body)
  })
}

/** Sends one delivery to one webhook row; returns the HTTP status (0 = no answer). */
export async function deliver(row: typeof webhooks.$inferSelect, event: string, payload: Record<string, unknown>): Promise<number> {
  const u = await webhookAddress(row.url)
  let status = 0
  if (typeof u !== 'string') {
    const body = JSON.stringify({ event, at: new Date().toISOString(), ...payload })
    const ts = String(Date.now())
    const secret = await open(row.secret)
    status = await post(u, body, { 'X-Neon-Event': event, 'X-Neon-Delivery': randomUUID(), 'X-Neon-Timestamp': ts, 'X-Neon-Signature': `sha256=${sign(secret, `${ts}.${body}`)}` })
  }
  const ok = status >= 200 && status < 300
  await db
    .update(webhooks)
    .set({ lastAt: new Date(), lastStatus: status, failures: ok ? 0 : sql`${webhooks.failures} + 1`, ...(ok ? {} : { active: sql`${webhooks.failures} + 1 < ${OFF_AFTER}` }) })
    .where(eq(webhooks.id, row.id))
    .catch(() => undefined)
  return status
}

/** Every active webhook of `userId` listening to `event`. Never throws: the action that caused it goes on. */
export async function emit(userId: string | null | undefined, event: WebhookEvent, payload: Record<string, unknown>): Promise<void> {
  if (!userId) return
  try {
    const rows = await db.select().from(webhooks).where(and(eq(webhooks.userId, userId), eq(webhooks.active, true)))
    const hooks = rows.filter((r) => Array.isArray(r.events) && (r.events as string[]).includes(event))
    await Promise.all(hooks.map((r) => deliver(r, event, payload).catch(() => 0)))
  } catch {
    // Webhooks never break the action that triggered them.
  }
}

/** The module part of a payload. */
export const moduleRef = (origin: string, m: { id: string; name: string }) => ({ module: { id: m.id, nom: m.name, lien: `${origin}/editor/${m.id}` } })
