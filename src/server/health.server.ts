// « Santé de l'outil »: checks that everything works, run every hour by the
// scheduled function netlify/functions/sante.mts (through GET /api/sante with a
// one-shot token) and on demand from the account page (admin). Results are kept
// in Netlify Blobs (store `health`: `last` = the full report, `history` = the
// last 7 days in short), no table. Nothing here changes user data: imported
// modules are only scanned (the user fixes them from the home page).
import { getStore } from '@netlify/blobs'
import { desc, gte, sql } from 'drizzle-orm'

import { db } from '../../db/index.js'
import { integrations, modules, securityEvents, webhooks } from '../../db/schema.js'
import { prepareDom, withDom } from '@/server/mcp/engine.server'
import { engineOn, sampleImportProblems } from '@/lib/self-test'
import { fieldProblems, nestedFieldsProblems, sanitizerProblems } from '@/lib/health-checks'
import { isImported, scanImport } from '@/lib/import-scan'
import { STARTERS } from '@/lib/templates'
import type { ModuleTree } from '@/lib/types'

export type HealthStatus = 'ok' | 'warn' | 'fail'
export interface HealthCheck {
  area: 'Service' | 'Moteur' | 'Modules' | 'Sécurité'
  name: string
  status: HealthStatus
  detail: string
  ms: number
}
export interface HealthReport {
  at: string
  source: 'planifiée' | 'manuelle'
  status: HealthStatus
  ms: number
  checks: HealthCheck[]
}
export interface HealthPoint {
  at: string
  status: HealthStatus
  /** Names of the checks that were not ok. */
  issues: string[]
}

const STORE = 'health'
const HISTORY = 7 * 24
const TOKEN_TTL = 5 * 60_000
/** Modules scanned per run (most recently changed first), and the time allowed for them. */
const SCAN_MAX = 400
const SCAN_BUDGET_MS = 5_000

const store = () => getStore(STORE)

async function check(out: HealthCheck[], area: HealthCheck['area'], name: string, fn: () => Promise<Pick<HealthCheck, 'status' | 'detail'>> | Pick<HealthCheck, 'status' | 'detail'>) {
  const t = Date.now()
  try {
    out.push({ area, name, ...(await fn()), ms: Date.now() - t })
  } catch (e) {
    out.push({ area, name, status: 'fail', detail: `erreur : ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, ms: Date.now() - t })
  }
}
const verdict = (problems: string[], ok: string): Pick<HealthCheck, 'status' | 'detail'> => (problems.length ? { status: 'fail', detail: problems.slice(0, 6).join(' ; ') } : { status: 'ok', detail: ok })

const SECURITY_HEADERS: [string, string][] = [
  ['content-security-policy', 'Content-Security-Policy'],
  ['strict-transport-security', 'HSTS'],
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'Referrer-Policy'],
]

/** Runs every check. `origin` = the site's address, to read its live security headers. */
export async function runHealth(source: HealthReport['source'], origin?: string): Promise<HealthReport> {
  const start = Date.now()
  const checks: HealthCheck[] = []

  // ---- Service: database and storage answer.
  await check(checks, 'Service', 'Base de données', async () => {
    const t = Date.now()
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(modules)
    const ms = Date.now() - t
    return { status: ms > 3000 ? 'warn' : 'ok', detail: `répond en ${ms} ms (${n} modules)` }
  })
  await check(checks, 'Service', 'Stockage des fichiers et images', async () => {
    const s = store()
    const v = `${Date.now()}`
    await s.set('sonde', v)
    const back = await s.get('sonde', { type: 'text' })
    await s.delete('sonde')
    return back === v ? { status: 'ok', detail: 'écriture, lecture et suppression correctes' } : { status: 'fail', detail: 'la valeur relue diffère de celle écrite' }
  })

  // ---- Engine: built-in templates, HubSpot import, nested fields, sanitizer.
  await prepareDom()
  await check(checks, 'Moteur', 'Modèles : code ↔ blocs, export, aperçu', () =>
    withDom(() => {
      const bad = STARTERS.flatMap((s) => engineOn(s.build(), s.name).map((p) => `${s.name} : ${p}`))
      return verdict(bad, `${STARTERS.length} modèles : aller-retour stable, code valide, export et aperçu corrects`)
    }),
  )
  await check(checks, 'Moteur', 'Import d’un module HubSpot (noms exacts)', () => withDom(() => verdict(sampleImportProblems(), 'titre, texte, image, condition et répétition reconnus')))
  await check(checks, 'Moteur', 'Champs imbriqués (groupes répétés sur 2 niveaux)', () =>
    withDom(() => verdict(nestedFieldsProblems(), 'import, aperçu, export identique du fields.json, réimport et types devinés corrects')),
  )
  await check(checks, 'Sécurité', 'Assainisseur HTML', () => withDom(() => verdict(sanitizerProblems(), 'scripts, attributs on…, javascript: et iframes retirés ; HuBL gardé')))

  // ---- Modules: every imported module of the library, fields coherent at every depth.
  await check(checks, 'Modules', 'Modules importés et cohérence des champs', async () => {
    const rows = await db.select({ id: modules.id, name: modules.name, tree: modules.tree }).from(modules).orderBy(desc(modules.updatedAt)).limit(SCAN_MAX)
    const t = Date.now()
    let seen = 0
    let imported = 0
    let fixable = 0
    let reimport = 0
    let incoherent = 0
    let broken = 0
    const notes: string[] = []
    for (const r of rows) {
      if (Date.now() - t > SCAN_BUDGET_MS) break
      seen++
      const tree = r.tree as ModuleTree
      if (!tree || !Array.isArray(tree.sections)) {
        broken++
        continue
      }
      const fieldIssues = fieldProblems(tree.fields)
      if (fieldIssues.length) {
        incoherent++
        if (notes.length < 3) notes.push(fieldIssues[0])
      }
      if (!isImported(tree)) continue
      imported++
      try {
        const scan = withDom(() => scanImport(tree))
        if (scan.fixes.length) fixable++
        if (scan.reimport.length) reimport++
      } catch {
        broken++
      }
    }
    // Names stay private: only counts (and the first field problems, without the module's name).
    const parts = [
      `${seen} module${seen > 1 ? 's' : ''} contrôlé${seen > 1 ? 's' : ''}${seen < rows.length ? ` sur ${rows.length} (temps limité)` : ''}, dont ${imported} importé${imported > 1 ? 's' : ''}`,
      fixable && `${fixable} à corriger d’un clic (accueil › « Contrôle des modules importés »)`,
      reimport && `${reimport} à réimporter`,
      incoherent && `${incoherent} aux champs incohérents (${notes.join(' ; ')})`,
      broken && `${broken} illisible${broken > 1 ? 's' : ''}`,
    ].filter(Boolean)
    return { status: broken || incoherent ? 'fail' : fixable || reimport ? 'warn' : 'ok', detail: parts.join(' ; ') }
  })

  // ---- Connections: webhooks that stopped answering, HubSpot keys stored.
  await check(checks, 'Service', 'Connexions (webhooks, HubSpot)', async () => {
    const [[hooks], [hubs]] = await Promise.all([
      db
        .select({
          n: sql<number>`count(*)::int`,
          off: sql<number>`count(*) filter (where not ${webhooks.active} and ${webhooks.failures} >= 20)::int`,
          failing: sql<number>`count(*) filter (where ${webhooks.active} and ${webhooks.failures} >= 3)::int`,
        })
        .from(webhooks),
      db.select({ n: sql<number>`count(*)::int` }).from(integrations),
    ])
    const parts = [`${hooks.n} webhook${hooks.n > 1 ? 's' : ''}, ${hubs.n} connexion${hubs.n > 1 ? 's' : ''} HubSpot`]
    if (hooks.failing) parts.push(`${hooks.failing} webhook${hooks.failing > 1 ? 's' : ''} en échec répété`)
    if (hooks.off) parts.push(`${hooks.off} arrêté${hooks.off > 1 ? 's' : ''} après 20 échecs`)
    return { status: hooks.failing || hooks.off ? 'warn' : 'ok', detail: parts.join(' ; ') }
  })

  // ---- Security: live headers of the site, attacks of the last hour.
  if (origin) {
    await check(checks, 'Sécurité', 'En-têtes de sécurité du site en ligne', async () => {
      const res = await fetch(`${origin}/connexion`, { headers: { 'User-Agent': 'NeonSandbox-Sante/1' }, signal: AbortSignal.timeout(8000) })
      const missing = SECURITY_HEADERS.filter(([h]) => !res.headers.get(h)).map(([, l]) => l)
      const frame = res.headers.get('x-frame-options') || /frame-ancestors/.test(res.headers.get('content-security-policy') ?? '')
      if (!frame) missing.push('protection contre l’intégration (frame)')
      if (!res.ok) return { status: 'fail', detail: `la page de connexion répond ${res.status}` }
      return missing.length ? { status: 'fail', detail: `manquants : ${missing.join(', ')}` } : { status: 'ok', detail: 'CSP, HSTS, nosniff, Referrer-Policy et anti-intégration présents' }
    })
  }
  await check(checks, 'Sécurité', 'Attaques de la dernière heure', async () => {
    const since = new Date(Date.now() - 3600_000)
    const rows = await db
      .select({ severity: securityEvents.severity, n: sql<number>`count(*)::int`, ips: sql<number>`count(distinct ${securityEvents.ip})::int` })
      .from(securityEvents)
      .where(gte(securityEvents.at, since))
      .groupBy(securityEvents.severity)
    const by = Object.fromEntries(rows.map((r) => [r.severity, r]))
    const attacks = by.attaque?.n ?? 0
    const abuse = by.abus?.n ?? 0
    const detail = `${attacks} attaque${attacks > 1 ? 's' : ''} bloquée${attacks > 1 ? 's' : ''} (${by.attaque?.ips ?? 0} adresse${(by.attaque?.ips ?? 0) > 1 ? 's' : ''}), ${abuse} abus limité${abuse > 1 ? 's' : ''}`
    // Blocked attacks are the firewall doing its job: a warning only when they surge.
    return { status: attacks > 100 || abuse > 200 ? 'warn' : 'ok', detail }
  })

  const status: HealthStatus = checks.some((c) => c.status === 'fail') ? 'fail' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok'
  const report: HealthReport = { at: new Date().toISOString(), source, status, ms: Date.now() - start, checks }
  await save(report)
  return report
}

async function save(report: HealthReport) {
  const s = store()
  const history = ((await s.get('history', { type: 'json' }).catch(() => null)) as HealthPoint[] | null) ?? []
  const point: HealthPoint = { at: report.at, status: report.status, issues: report.checks.filter((c) => c.status !== 'ok').map((c) => c.name) }
  await s.setJSON('last', report)
  await s.setJSON('history', [point, ...history].slice(0, HISTORY))
}

export async function lastHealth(): Promise<{ last: HealthReport | null; history: HealthPoint[] }> {
  const s = store()
  const [last, history] = await Promise.all([s.get('last', { type: 'json' }).catch(() => null), s.get('history', { type: 'json' }).catch(() => null)])
  return { last: (last as HealthReport | null) ?? null, history: (history as HealthPoint[] | null) ?? [] }
}

/** The scheduled function's token: written by it, used once by GET /api/sante, valid 5 minutes. */
export async function takeToken(given: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(given)) return false
  const s = store()
  const saved = (await s.get('jeton', { type: 'json' }).catch(() => null)) as { v?: string; t?: number } | null
  if (!saved?.v || !saved.t || Date.now() - saved.t > TOKEN_TTL) return false
  const a = new TextEncoder().encode(saved.v)
  const b = new TextEncoder().encode(given)
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a[i] ^ b[i]
  if (diff) return false
  await s.delete('jeton')
  return true
}
