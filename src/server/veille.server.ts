// Daily security watch run by Netlify itself (netlify/functions/veille-quotidienne.mts),
// so the Claude scheduled task only has to step in when something is wrong.
// Checks, every morning:
// - dependencies: every package of the pnpm-lock.yaml on GitHub main against the
//   npm advisory database (the same source as `pnpm audit`);
// - the site is up to date with GitHub: commit deployed (version.json, written at
//   build time) = head of main;
// - GitHub: last runs of the security workflows on main, open security PRs/issues;
// - the site: hourly health report, firewall journal, daily AI analysis.
// Nothing is changed in the code here: fixes stay with the GitHub workflow
// (veille-securite.yml commits on main, Netlify redeploys, so the files are
// GitHub's). A problem opens or updates one GitHub issue « Veille quotidienne :
// problème détecté » (closed again by the first clean run); the report is kept
// in Blobs (store `veille`) and its status is public through GET /api/sante.
// Needs GITHUB_VEILLE_TOKEN (fine-grained, this repository only: Actions,
// Contents, Pull requests read, Issues write). Relative imports only (bundled).
import { getStore } from '@netlify/blobs'
import { desc, gte, sql } from 'drizzle-orm'

import { db } from '../../db/index.js'
import { securityEvents, securityReports } from '../../db/schema.js'

export type VeilleStatus = 'ok' | 'warn' | 'fail'
export interface VeilleCheck {
  name: string
  status: VeilleStatus
  detail: string
}
export interface VeilleReport {
  at: string
  status: VeilleStatus
  checks: VeilleCheck[]
  /** GitHub issue opened, updated or closed by this run. */
  issue?: string
}

const STORE = 'veille'
const HISTORY_DAYS = 14
const DAY = 24 * 3600_000
const ISSUE_TITLE = 'Veille quotidienne : problème détecté'
const WORKFLOWS = ['Sécurité', 'Veille sécurité', 'CodeQL']
const UA = 'NeonSandbox-Veille/1'

export const repoName = () => process.env.GITHUB_VEILLE_REPO || 'lezardgraphique/workspaceneon'

/** `name@version` keys of the `packages:` section of a pnpm v9 lockfile. */
export function lockPackages(lock: string): Record<string, string[]> {
  const out: Record<string, Set<string>> = {}
  const start = lock.search(/^packages:\s*$/m)
  if (start < 0) return {}
  const rest = lock.slice(start)
  const end = rest.search(/^snapshots:\s*$/m)
  const section = end > 0 ? rest.slice(0, end) : rest
  for (const m of section.matchAll(/^ {2}'?((?:@[^@\s'/]+\/)?[^@\s'/]+)@([^\s'(]+)'?:\s*$/gm)) {
    ;(out[m[1]] ??= new Set()).add(m[2])
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]))
}

export interface Advisory {
  pkg: string
  severity: string
  title: string
  url: string
  vulnerable: string
}

/** Advisories of the npm registry for these exact versions (what `pnpm audit` reads). */
export async function advisories(pkgs: Record<string, string[]>, fetcher: typeof fetch = fetch): Promise<Advisory[]> {
  const res = await fetcher('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify(pkgs),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`registre npm : HTTP ${res.status}`)
  const data = (await res.json()) as Record<string, { severity?: string; title?: string; url?: string; vulnerable_versions?: string }[]>
  const out: Advisory[] = []
  for (const [pkg, list] of Object.entries(data ?? {}))
    for (const a of list ?? []) out.push({ pkg, severity: String(a.severity ?? 'inconnue'), title: String(a.title ?? '').slice(0, 160), url: String(a.url ?? ''), vulnerable: String(a.vulnerable_versions ?? '') })
  return out
}

export function dependencyVerdict(list: Advisory[], count: number): Omit<VeilleCheck, 'name'> {
  if (!list.length) return { status: 'ok', detail: `${count} paquets du lockfile, aucun avis de sécurité` }
  const high = list.filter((a) => a.severity === 'high' || a.severity === 'critical')
  const lines = (high.length ? high : list).slice(0, 6).map((a) => `${a.pkg} (${a.severity}, ${a.vulnerable}) ${a.title} ${a.url}`)
  return { status: high.length ? 'fail' : 'warn', detail: `${list.length} avis (${high.length} haute/critique) : ${lines.join(' ; ')}` }
}

interface GitHub {
  get<T>(path: string): Promise<T>
  send<T>(method: string, path: string, body: unknown): Promise<T>
  raw(path: string): Promise<string>
}

export function github(token: string | undefined, fetcher: typeof fetch = fetch): GitHub {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': UA }
  if (token) headers.Authorization = `Bearer ${token}`
  const call = async (method: string, path: string, body?: unknown, accept?: string) => {
    const res = await fetcher(`https://api.github.com/${path}`, {
      method,
      headers: { ...headers, ...(accept ? { Accept: accept } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]} : HTTP ${res.status}`)
    return res
  }
  return {
    get: async (path) => (await call('GET', path)).json(),
    send: async (method, path, body) => (await call(method, path, body)).json(),
    raw: async (path) => (await call('GET', path, undefined, 'application/vnd.github.raw')).text(),
  }
}

interface Run {
  name: string
  conclusion: string | null
  status: string
  created_at: string
  html_url: string
}

/** Last run of each security workflow on main: failures, and a daily one that stopped. */
export function workflowVerdict(runs: Run[], now = Date.now()): Omit<VeilleCheck, 'name'> {
  const problems: string[] = []
  const seen: string[] = []
  for (const name of WORKFLOWS) {
    const last = runs.filter((r) => r.name === name && r.status === 'completed').sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (!last) {
      if (name !== 'CodeQL') problems.push(`${name} : aucune exécution récente`)
      continue
    }
    const age = (now - new Date(last.created_at).getTime()) / 3600_000
    if (last.conclusion !== 'success' && last.conclusion !== 'skipped') problems.push(`${name} : ${last.conclusion} (${last.html_url})`)
    else if (name === 'Veille sécurité' && age > 30) problems.push(`${name} : pas lancé depuis ${Math.round(age)} h`)
    else seen.push(`${name} ✓`)
  }
  return problems.length ? { status: 'fail', detail: problems.join(' ; ') } : { status: 'ok', detail: seen.join(', ') }
}

const worst = (list: VeilleStatus[]): VeilleStatus => (list.includes('fail') ? 'fail' : list.includes('warn') ? 'warn' : 'ok')

async function check(out: VeilleCheck[], name: string, fn: () => Promise<Omit<VeilleCheck, 'name'>>) {
  try {
    out.push({ name, ...(await fn()) })
  } catch (e) {
    out.push({ name, status: 'fail', detail: `contrôle impossible : ${e instanceof Error ? e.message.slice(0, 200) : String(e)}` })
  }
}

export async function runVeille(): Promise<VeilleReport> {
  const token = process.env.GITHUB_VEILLE_TOKEN
  const gh = github(token)
  const repo = repoName()
  const site = process.env.URL || 'https://workspaceneon.netlify.app'
  const now = Date.now()
  const checks: VeilleCheck[] = []

  await check(checks, 'Dépendances (avis de sécurité npm)', async () => {
    const lock = await gh.raw(`repos/${repo}/contents/pnpm-lock.yaml?ref=main`)
    const pkgs = lockPackages(lock)
    const count = Object.keys(pkgs).length
    if (count < 20) throw new Error(`lockfile illisible (${count} paquets)`)
    return dependencyVerdict(await advisories(pkgs), count)
  })

  await check(checks, 'Site à jour avec GitHub', async () => {
    const head = await gh.get<{ sha: string; commit: { committer: { date: string } } }>(`repos/${repo}/commits/main`)
    const res = await fetch(`${site}/version.json`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8_000) })
    const live = res.ok ? ((await res.json()) as { commit?: string | null }).commit : null
    if (!live) return { status: 'warn', detail: 'commit en ligne inconnu (version.json absent)' }
    if (live === head.sha) return { status: 'ok', detail: `en ligne = main (${head.sha.slice(0, 7)})` }
    const age = (now - new Date(head.commit.committer.date).getTime()) / 60_000
    // A push is usually live in a few minutes; an hour behind means the deploy failed.
    return { status: age > 60 ? 'fail' : 'ok', detail: `en ligne ${live.slice(0, 7)}, main ${head.sha.slice(0, 7)} (${Math.round(age)} min)` }
  })

  await check(checks, 'Workflows de sécurité (GitHub)', async () => {
    if (!token) return { status: 'warn', detail: 'GITHUB_VEILLE_TOKEN non configuré' }
    const since = new Date(now - 3 * DAY).toISOString().slice(0, 10)
    const data = await gh.get<{ workflow_runs: Run[] }>(`repos/${repo}/actions/runs?branch=main&per_page=50&created=%3E%3D${since}`)
    return workflowVerdict(data.workflow_runs ?? [], now)
  })

  await check(checks, 'Correctifs en attente (GitHub)', async () => {
    const pulls = await gh.get<{ title: string; html_url: string; head: { ref: string } }[]>(`repos/${repo}/pulls?state=open&per_page=50`)
    const issues = await gh.get<{ title: string; html_url: string; pull_request?: unknown }[]>(`repos/${repo}/issues?state=open&per_page=50`)
    const security = pulls.filter((p) => p.head.ref.startsWith('securite/'))
    const noFix = issues.filter((i) => !i.pull_request && i.title.startsWith('Sécurité'))
    const items = [...security.map((p) => `PR ${p.title} ${p.html_url}`), ...noFix.map((i) => `${i.title} ${i.html_url}`)]
    return items.length ? { status: 'warn', detail: items.slice(0, 5).join(' ; ') } : { status: 'ok', detail: 'aucune demande de fusion ni faille sans correctif en attente' }
  })

  await check(checks, 'Santé de l’outil', async () => {
    const last = (await getStore('health').get('last', { type: 'json' })) as { at: string; status: VeilleStatus; checks?: { name: string; status: string; detail: string }[] } | null
    if (!last) return { status: 'warn', detail: 'aucun rapport de santé' }
    const age = (now - new Date(last.at).getTime()) / 3600_000
    if (age > 3) return { status: 'fail', detail: `dernier rapport il y a ${Math.round(age)} h : le contrôle horaire s'est arrêté` }
    const bad = (last.checks ?? []).filter((c) => c.status !== 'ok').map((c) => `${c.name} : ${c.detail}`.slice(0, 160))
    return { status: last.status, detail: bad.length ? bad.slice(0, 4).join(' ; ') : 'tous les contrôles sont au vert' }
  })

  await check(checks, 'Pare-feu (24 h)', async () => {
    const since = new Date(now - DAY)
    const rows = await db
      .select({ severity: securityEvents.severity, n: sql<number>`count(*)::int`, ips: sql<number>`count(distinct ${securityEvents.ip})::int` })
      .from(securityEvents)
      .where(gte(securityEvents.at, since))
      .groupBy(securityEvents.severity)
    const by = Object.fromEntries(rows.map((r) => [r.severity, r]))
    const attacks = by.attaque?.n ?? 0
    const abuse = by.abus?.n ?? 0
    const [report] = await db.select({ at: securityReports.at, stats: securityReports.stats }).from(securityReports).where(gte(securityReports.at, new Date(now - 30 * 3600_000))).orderBy(desc(securityReports.at)).limit(1)
    const detail = `${attacks} attaques (${by.attaque?.ips ?? 0} adresses), ${abuse} abus, ${by.suspect?.n ?? 0} suspectes`
    const reportError = report && (report.stats as { error?: string })?.error
    if (!report) return { status: 'warn', detail: `${detail} ; analyse quotidienne du pare-feu absente depuis 30 h` }
    if (reportError) return { status: 'warn', detail: `${detail} ; analyse quotidienne en erreur : ${String(reportError).slice(0, 120)}` }
    // A wave: many attacks or abuses in one day is worth a human look.
    return { status: attacks >= 200 || abuse >= 2000 ? 'warn' : 'ok', detail }
  })

  const report: VeilleReport = { at: new Date(now).toISOString(), status: worst(checks.map((c) => c.status)), checks }
  if (token) report.issue = await syncIssue(gh, repo, report).catch((e) => `issue impossible : ${e instanceof Error ? e.message : String(e)}`)
  await keep(report)
  return report
}

export function issueBody(r: VeilleReport): string {
  const icon = { ok: '✅', warn: '⚠️', fail: '❌' }
  const lines = r.checks.map((c) => `- ${icon[c.status]} **${c.name}** : ${c.detail}`)
  return [
    `Contrôle du ${r.at.slice(0, 16).replace('T', ' ')} UTC (fonction Netlify veille-quotidienne).`,
    '',
    ...lines,
    '',
    "La veille Claude reprend la main sur ce point à son prochain passage. Cette issue se ferme seule au premier contrôle sans problème.",
  ].join('\n')
}

/** One issue at most: opened on a problem, commented while it lasts, closed when clean. */
async function syncIssue(gh: GitHub, repo: string, r: VeilleReport): Promise<string | undefined> {
  const open = (await gh.get<{ number: number; title: string; html_url: string; pull_request?: unknown }[]>(`repos/${repo}/issues?state=open&per_page=50`)).find((i) => !i.pull_request && i.title === ISSUE_TITLE)
  if (r.status === 'ok') {
    if (!open) return undefined
    await gh.send('POST', `repos/${repo}/issues/${open.number}/comments`, { body: `✅ Contrôle du ${r.at.slice(0, 16).replace('T', ' ')} UTC sans problème : fermeture.` })
    await gh.send('PATCH', `repos/${repo}/issues/${open.number}`, { state: 'closed', state_reason: 'completed' })
    return `fermée ${open.html_url}`
  }
  // Warnings alone (pending PR, wave of blocked attacks) are kept in the report, not raised.
  if (r.status === 'warn' && !open) return undefined
  if (open) {
    await gh.send('POST', `repos/${repo}/issues/${open.number}/comments`, { body: issueBody(r) })
    return open.html_url
  }
  const created = await gh.send<{ html_url: string }>('POST', `repos/${repo}/issues`, { title: ISSUE_TITLE, body: issueBody(r) })
  return created.html_url
}

async function keep(r: VeilleReport) {
  const store = getStore(STORE)
  await store.setJSON('last', r)
  const history = ((await store.get('history', { type: 'json' })) as { at: string; status: VeilleStatus }[] | null) ?? []
  const cut = Date.now() - HISTORY_DAYS * DAY
  await store.setJSON('history', [...history.filter((h) => new Date(h.at).getTime() > cut), { at: r.at, status: r.status }])
}

/** Public part (GET /api/sante): status and time only. */
export async function lastVeille(): Promise<{ status: VeilleStatus | 'perime' | 'inconnu'; at: string | null }> {
  const last = (await getStore(STORE).get('last', { type: 'json' }).catch(() => null)) as VeilleReport | null
  if (!last) return { status: 'inconnu', at: null }
  const age = Date.now() - new Date(last.at).getTime()
  return { status: age > 30 * 3600_000 ? 'perime' : last.status, at: last.at }
}
