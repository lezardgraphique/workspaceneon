// « Connexions » (account page): HubSpot (publish / read modules with the
// owner's private app key) and outgoing webhooks. Keys and signing secrets are
// encrypted (secrets.server.ts) and never sent back to the browser; every query
// is scoped by user_id.
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { and, count, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db/index.js'
import { integrations, modules, webhooks } from '../../db/schema.js'
import { requireUser } from '@/server/auth.server'

const origin = () => new URL(getRequest().url).origin
const UUID = z.uuid()

export interface WebhookInfo {
  id: string
  url: string
  events: string[]
  active: boolean
  lastAt: string | null
  lastStatus: number | null
  failures: number
}
export interface IntegrationsOverview {
  hubspot: { account: string; name: string; folder: string; lastUsedAt: string | null } | null
  webhooks: WebhookInfo[]
  events: Record<string, string>
  maxWebhooks: number
}

async function hubspotOf(userId: string) {
  const { hubspotFor } = await import('@/server/integrations.server')
  return hubspotFor(userId)
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Action impossible pour le moment.')

export const integrationsOverview = createServerFn({ method: 'GET' }).handler(async (): Promise<IntegrationsOverview> => {
  const user = await requireUser()
  const { EVENT_LABELS, MAX_WEBHOOKS } = await import('@/server/webhooks.server')
  const [[hub], hooks] = await Promise.all([
    db.select().from(integrations).where(and(eq(integrations.userId, user.id), eq(integrations.kind, 'hubspot'))),
    db.select().from(webhooks).where(eq(webhooks.userId, user.id)),
  ])
  const s = (hub?.settings ?? {}) as { folder?: string; name?: string }
  return {
    hubspot: hub ? { account: hub.account, name: s.name ?? '', folder: s.folder || 'neon-sandbox', lastUsedAt: hub.lastUsedAt?.toISOString() ?? null } : null,
    webhooks: hooks.map((h) => ({
      id: h.id,
      url: h.url,
      events: (h.events as string[]) ?? [],
      active: h.active,
      lastAt: h.lastAt?.toISOString() ?? null,
      lastStatus: h.lastStatus,
      failures: h.failures,
    })),
    events: EVENT_LABELS,
    maxWebhooks: MAX_WEBHOOKS,
  }
})

// ---- HubSpot

export const connectHubspot = createServerFn({ method: 'POST' })
  .validator(z.object({ token: z.string().trim().min(20).max(300).regex(/^[\w.-]+$/), folder: z.string().trim().max(200).optional() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { HubSpot, cleanFolder } = await import('@/server/hubspot.server')
    const { seal } = await import('@/server/secrets.server')
    const folder = cleanFolder(data.folder || 'neon-sandbox')
    let acc: { portalId: string; name: string }
    try {
      acc = await new HubSpot(data.token).account()
    } catch (e) {
      throw new Error(message(e))
    }
    const values = { account: acc.portalId, secret: await seal(data.token), settings: { folder, name: acc.name.slice(0, 120) } }
    await db
      .insert(integrations)
      .values({ userId: user.id, kind: 'hubspot', ...values })
      .onConflictDoUpdate({ target: [integrations.userId, integrations.kind], set: values })
    return { account: acc.portalId, name: acc.name }
  })

export const setHubspotFolder = createServerFn({ method: 'POST' })
  .validator(z.object({ folder: z.string().trim().min(1).max(200) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { cleanFolder } = await import('@/server/hubspot.server')
    const { row } = await hubspotOf(user.id)
    const folder = cleanFolder(data.folder)
    await db
      .update(integrations)
      .set({ settings: { ...((row.settings ?? {}) as object), folder } })
      .where(and(eq(integrations.id, row.id), eq(integrations.userId, user.id)))
    return { folder }
  })

export const disconnectHubspot = createServerFn({ method: 'POST' }).handler(async () => {
  const user = await requireUser()
  await db.delete(integrations).where(and(eq(integrations.userId, user.id), eq(integrations.kind, 'hubspot')))
  return { ok: true }
})

/** Publishes the module (its export files) into the Design Manager. */
export const publishToHubspot = createServerFn({ method: 'POST' })
  .validator(z.object({ id: UUID, draft: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { publishFor } = await import('@/server/integrations.server')
    try {
      return await publishFor(user.id, data.id, origin(), !!data.draft)
    } catch (e) {
      throw new Error(message(e))
    }
  })

export const hubspotList = createServerFn({ method: 'GET' })
  .validator(z.object({ folder: z.string().trim().max(200).optional() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { folder, client } = await hubspotOf(user.id)
    const at = data.folder || folder
    try {
      return { folder: at, ...(await client.list(at)) }
    } catch (e) {
      throw new Error(message(e))
    }
  })

/** The files of one module of the Design Manager, to fill the « Importer » dialog. */
export const hubspotReadModule = createServerFn({ method: 'GET' })
  .validator(z.object({ path: z.string().trim().min(8).max(300) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { client } = await hubspotOf(user.id)
    try {
      return await client.readModule(data.path)
    } catch (e) {
      throw new Error(message(e))
    }
  })

// ---- Webhooks

export const addWebhook = createServerFn({ method: 'POST' })
  .validator(z.object({ url: z.string().trim().min(10).max(500), events: z.array(z.string()).min(1).max(10) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { EVENTS, MAX_WEBHOOKS, webhookAddress } = await import('@/server/webhooks.server')
    const { newSecret, seal } = await import('@/server/secrets.server')
    const events = [...new Set(data.events)].filter((e) => (EVENTS as readonly string[]).includes(e))
    if (!events.length) throw new Error('Choisis au moins un événement.')
    const [{ n }] = await db.select({ n: count() }).from(webhooks).where(eq(webhooks.userId, user.id))
    if (n >= MAX_WEBHOOKS) throw new Error(`${MAX_WEBHOOKS} webhooks au plus : supprimes-en un d’abord.`)
    const u = await webhookAddress(data.url)
    if (typeof u === 'string') throw new Error(`Adresse refusée : ${u}.`)
    const secret = newSecret()
    const [row] = await db.insert(webhooks).values({ userId: user.id, url: u.toString(), events, secret: await seal(secret) }).returning({ id: webhooks.id })
    // The signing secret is shown this once.
    return { id: row.id, secret }
  })

export const removeWebhook = createServerFn({ method: 'POST' })
  .validator(z.object({ id: UUID }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await db.delete(webhooks).where(and(eq(webhooks.id, data.id), eq(webhooks.userId, user.id)))
    return { ok: true }
  })

export const toggleWebhook = createServerFn({ method: 'POST' })
  .validator(z.object({ id: UUID, active: z.boolean() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await db
      .update(webhooks)
      .set({ active: data.active, ...(data.active ? { failures: 0 } : {}) })
      .where(and(eq(webhooks.id, data.id), eq(webhooks.userId, user.id)))
    return { ok: true }
  })

/** Sends a `test` delivery now and returns the status the address answered. */
export const testWebhook = createServerFn({ method: 'POST' })
  .validator(z.object({ id: UUID }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [row] = await db.select().from(webhooks).where(and(eq(webhooks.id, data.id), eq(webhooks.userId, user.id)))
    if (!row) throw new Error('Webhook introuvable.')
    const { deliver } = await import('@/server/webhooks.server')
    const status = await deliver(row, 'test', { message: 'Test depuis Neon Sandbox Pro' })
    return { status }
  })

/** The editor exported a module (files downloaded or copied): webhooks `module.exporte`. */
export const notifyExport = createServerFn({ method: 'POST' })
  .validator(z.object({ id: UUID, how: z.enum(['zip', 'fichier', 'copie']) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [mod] = await db.select({ id: modules.id, name: modules.name }).from(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    if (!mod) return { ok: false }
    const { emit, moduleRef } = await import('@/server/webhooks.server')
    await emit(user.id, 'module.exporte', { ...moduleRef(origin(), mod), maniere: data.how })
    return { ok: true }
  })
