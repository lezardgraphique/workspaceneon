// Shared by the « Connexions » server functions and the REST API: publish a
// module of `userId` into their HubSpot Design Manager. Scoped by user_id.
import { and, eq } from 'drizzle-orm'

import { db } from '../../db/index.js'
import { integrations, modules } from '../../db/schema.js'
import { HubSpot } from '@/server/hubspot.server'
import { open } from '@/server/secrets.server'
import { emit, moduleRef } from '@/server/webhooks.server'
import { exportOf, prepareDom } from '@/server/mcp/engine.server'
import type { ModuleTree } from '@/lib/types'

export class NotConnected extends Error {}

export async function hubspotFor(userId: string) {
  const [row] = await db.select().from(integrations).where(and(eq(integrations.userId, userId), eq(integrations.kind, 'hubspot')))
  if (!row) throw new NotConnected('HubSpot n’est pas connecté : ajoute ta clé dans Mon compte › Connexions.')
  const settings = (row.settings ?? {}) as { folder?: string }
  return { row, folder: settings.folder || 'neon-sandbox', client: new HubSpot(await open(row.secret)) }
}

/** Publishes the module's export files; returns the Design Manager path. Throws French messages. */
export async function publishFor(userId: string, moduleId: string, origin: string, draft = false): Promise<{ path: string; account: string; name: string }> {
  const [mod] = await db.select().from(modules).where(and(eq(modules.id, moduleId), eq(modules.userId, userId)))
  if (!mod) throw new Error('Module introuvable.')
  const { row, folder, client } = await hubspotFor(userId)
  await prepareDom()
  const files = exportOf(mod.tree as ModuleTree, mod.name)
  const path = await client.publishModule(folder, mod.name, files, draft ? 'draft' : 'published')
  await db.update(integrations).set({ lastUsedAt: new Date() }).where(eq(integrations.id, row.id))
  await emit(userId, 'module.publie', { ...moduleRef(origin, mod), plateforme: 'hubspot', chemin: path, brouillon: draft })
  return { path, account: row.account, name: mod.name }
}
