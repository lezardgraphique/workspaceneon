import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db/index.js'
import { modules } from '../../db/schema.js'
import { snapshot } from '@/server/versions.server'
import { legacyOwner, requireUser } from '@/server/auth.server'
import { sanitizeTree } from '@/lib/sanitize-tree'
import { stripTags } from '@/lib/sanitize'
import type { ModuleRecord, ModuleTree } from '@/lib/types'

const toRecord = (row: typeof modules.$inferSelect): ModuleRecord => ({
  id: row.id,
  name: row.name,
  tree: row.tree as ModuleTree,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

// Anyone can call these endpoints, so the tree is never trusted: it is rebuilt
// block by block (known types, clamped values, sanitized HTML and URLs) before
// being stored, whatever the editor sends.
const treeSchema = z
  .object({
    width: z.number(),
    bg: z.string(),
    font: z.string(),
    sections: z.array(z.any()).max(200),
    // Optional parts of the tree: without them zod would drop them before sanitizeTree sees them.
    fields: z.array(z.any()).max(100).optional(),
    vml: z.boolean().optional(),
    pad: z.number().optional(),
    cut: z.boolean().optional(),
    // Without them zod would drop the module's JavaScript, its meta.json and another tool's original code.
    js: z.string().optional(),
    meta: z.record(z.string(), z.any()).optional(),
    native: z.object({ platform: z.string(), source: z.string(), sig: z.string() }).optional(),
  })
  .refine((t) => JSON.stringify(t).length < 500_000, 'Module trop volumineux')
  .transform((t) => sanitizeTree(t))

const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .transform((n) => stripTags(n).trim() || 'Sans titre')

// Outgoing webhooks of the account (webhooks.server.ts); never blocks the action.
async function hook(userId: string, event: 'module.cree' | 'module.modifie' | 'module.supprime', row: { id: string; name: string }) {
  const { emit, moduleRef } = await import('@/server/webhooks.server')
  await emit(userId, event, moduleRef(new URL(getRequest().url).origin, row))
}

// Every query below is scoped to the signed-in account: an id belonging to
// someone else behaves exactly like an id that doesn't exist.
export const listModules = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await requireUser()
  await legacyOwner(user)
  const rows = await db.select().from(modules).where(eq(modules.userId, user.id)).orderBy(desc(modules.updatedAt))
  return rows.map(toRecord)
})

export const getModule = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await legacyOwner(user)
    const [row] = await db.select().from(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    return row ? toRecord(row) : null
  })

export const createModule = createServerFn({ method: 'POST' })
  .validator(z.object({ name: nameSchema, tree: treeSchema }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [row] = await db.insert(modules).values({ userId: user.id, name: data.name, tree: data.tree }).returning()
    await hook(user.id, 'module.cree', row)
    return toRecord(row)
  })

export const saveModule = createServerFn({ method: 'POST' })
  .validator(
    z.object({ id: z.uuid(), name: nameSchema, tree: treeSchema }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [before] = await db.select().from(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    const kept = before ? await snapshot(before, 'auto', data) : false
    const [row] = await db
      .update(modules)
      .set({ name: data.name, tree: data.tree, updatedAt: new Date() })
      .where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
      .returning()
    // At most once every 10 minutes per module: when the server keeps a version.
    if (row && kept) await hook(user.id, 'module.modifie', row)
    return row ? toRecord(row) : null
  })

export const deleteModule = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    // Kept 30 days in the versions: a module deleted by mistake can come back.
    const [before] = await db.select().from(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    if (before) await snapshot(before, 'suppression')
    await db.delete(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    if (before) await hook(user.id, 'module.supprime', before)
    return { ok: true }
  })

// Offline sync: the browser keeps a local copy and pushes it back here. `base`
// is the server's updatedAt the local copy started from: if the row changed
// elsewhere since, nothing is overwritten and the local version becomes a copy.
export type SyncStatus = 'created' | 'updated' | 'conflict'

export const syncModule = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.uuid(), name: nameSchema, tree: treeSchema, base: z.string().nullable() }))
  .handler(async ({ data }): Promise<{ status: SyncStatus; record: ModuleRecord; copy?: ModuleRecord }> => {
    const user = await requireUser()
    const [row] = await db.select().from(modules).where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
    if (!row) {
      const [made] = await db.insert(modules).values({ id: data.id, userId: user.id, name: data.name, tree: data.tree }).returning()
      await hook(user.id, 'module.cree', made)
      return { status: 'created', record: toRecord(made) }
    }
    if (data.base && row.updatedAt.getTime() > new Date(data.base).getTime()) {
      const name = `${data.name.slice(0, 96)} (copie hors ligne)`
      const [copy] = await db.insert(modules).values({ userId: user.id, name, tree: data.tree }).returning()
      return { status: 'conflict', record: toRecord(row), copy: toRecord(copy) }
    }
    const kept = await snapshot(row, 'auto', data)
    const [done] = await db
      .update(modules)
      .set({ name: data.name, tree: data.tree, updatedAt: new Date() })
      .where(and(eq(modules.id, data.id), eq(modules.userId, user.id)))
      .returning()
    if (kept) await hook(user.id, 'module.modifie', done)
    return { status: 'updated', record: toRecord(done) }
  })
