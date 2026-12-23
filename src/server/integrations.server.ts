// Shared by the « Connexions » server functions and the REST API: publish a
// module of `userId` into their HubSpot Design Manager. Scoped by user_id.
import { and, eq } from 'drizzle-orm'

import { db } from '../../db/index.js'
import { integrations, modules } from '../../db/schema.js'
import { HubSpot } from '@/server/hubspot.server'
import { open } from '@/server/secrets.server'
import { emit, moduleRef } from '@/server/webhooks.server'
import { exportOf, prepareDom, withDom } from '@/server/mcp/engine.server'
import { platformHtml } from '@/lib/platform-html'
import { recordStatus } from '@/server/module-status.server'
import type { PlatformKind } from '@/lib/platform-html'
import type { ModuleTree } from '@/lib/types'

export class NotConnected extends Error {}

export async function hubspotFor(userId: string) {
  const [row] = await db.select().from(integrations).where(and(eq(integrations.userId, userId), eq(integrations.kind, 'hubspot')))
  if (!row) throw new NotConnected('HubSpot n’est pas connecté : ajoute ta clé dans Mon compte › Plateformes et automatisations.')
  const settings = (row.settings ?? {}) as { folder?: string }
  return { row, folder: settings.folder || 'neon-sandbox', client: new HubSpot(await open(row.secret)) }
}

/** meta.json for web pages only (no EMAIL): HubSpot refuses e-mail modules below Marketing Professional. */
export function webOnlyMeta(meta: string | undefined): string | undefined {
  if (meta === undefined) return meta
  try {
    const j = JSON.parse(meta) as Record<string, unknown>
    const types = Array.isArray(j.host_template_types) ? j.host_template_types.filter((t) => t !== 'EMAIL') : []
    j.host_template_types = types.length ? types : ['PAGE', 'BLOG_POST']
    return JSON.stringify(j, null, 2)
  } catch {
    return meta
  }
}

/** Publishes the module's export files; returns the Design Manager path. Throws French messages. */
export async function publishFor(userId: string, moduleId: string, origin: string, draft = false, web = false): Promise<{ path: string; account: string; name: string }> {
  const [mod] = await db.select().from(modules).where(and(eq(modules.id, moduleId), eq(modules.userId, userId)))
  if (!mod) throw new Error('Module introuvable.')
  const { row, folder, client } = await hubspotFor(userId)
  await prepareDom()
  const files = exportOf(mod.tree as ModuleTree, mod.name)
  if (web && files['meta.json'] !== undefined) files['meta.json'] = webOnlyMeta(files['meta.json']) ?? files['meta.json']
  const path = await client.publishModule(folder, mod.name, files, draft ? 'draft' : 'published')
  await db.update(integrations).set({ lastUsedAt: new Date() }).where(eq(integrations.id, row.id))
  await emit(userId, 'module.publie', { ...moduleRef(origin, mod), plateforme: 'hubspot', chemin: path, brouillon: draft, pages_web_seulement: web })
  if (!draft) await recordStatus(userId, moduleId, { publishedTo: 'HubSpot' })
  return { path, account: row.account, name: mod.name }
}

/** Publishes a module of `userId` to another platform (Brevo, Mailchimp…). Throws French messages. */
export async function publishPlatformFor(userId: string, kind: PlatformKind, moduleId: string, origin: string): Promise<{ id: string; label: string; target: string; updated: boolean }> {
  const { PLATFORMS } = await import('@/server/platforms.server')
  const def = PLATFORMS[kind]
  const [mod] = await db.select().from(modules).where(and(eq(modules.id, moduleId), eq(modules.userId, userId)))
  if (!mod) throw new Error('Module introuvable.')
  const [row] = await db.select().from(integrations).where(and(eq(integrations.userId, userId), eq(integrations.kind, kind)))
  if (!row) throw new NotConnected(`${def.label} n’est pas connecté : ajoute ta clé dans Mon compte › Plateformes et automatisations.`)
  const cfg = JSON.parse(await open(row.secret)) as Record<string, string>
  await prepareDom()
  const html = withDom(() => platformHtml(mod.tree as ModuleTree, mod.name, kind))
  if (html.length > 2_000_000) throw new Error('Module trop lourd pour être publié (2 Mo au plus).')
  const settings = (row.settings ?? {}) as { published?: Record<string, string> }
  const before = settings.published?.[moduleId]
  const { id } = await def.publish(cfg, { name: mod.name, html, id: before })
  // Keep the newest 300 links module → remote template.
  const published = Object.fromEntries([...Object.entries(settings.published ?? {}).filter(([k]) => k !== moduleId), [moduleId, id]].slice(-300))
  await db
    .update(integrations)
    .set({ lastUsedAt: new Date(), settings: { ...settings, published } })
    .where(and(eq(integrations.id, row.id), eq(integrations.userId, userId)))
  await emit(userId, 'module.publie', { ...moduleRef(origin, mod), plateforme: kind, identifiant: id })
  await recordStatus(userId, moduleId, { publishedTo: def.label })
  return { id, label: def.label, target: def.target, updated: before === id }
}
