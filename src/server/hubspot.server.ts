// HubSpot, with the owner's key: a private app key (`pat-…`, scopes `cms.source_code.read`
// + `cms.source_code.write`), used as is, or a personal access key (Paramètres › Sécurité,
// the HubSpot CLI's key), exchanged for a short-lived access token first. Publish a module
// into the Design Manager and read modules back from it (CMS Source Code API:
// a module is the folder `<name>.module` holding module.html, module.css,
// fields.json, meta.json, module.js). The date-versioned path is tried first,
// the v3 one if the account doesn't know it yet. Only api.hubapi.com is called.
import { createHash } from 'node:crypto'

const API = 'https://api.hubapi.com'
const BASES = ['/cms/source-code/2026-03', '/cms/v3/source-code']
// What the HubSpot CLI calls with a personal access key (the source code API wants
// the granular scopes of a private app): upload, stream (read) and meta (list).
const FILEMAPPER = '/content/filemapper/v1'
const TIMEOUT = 10_000
export const MODULE_FILES = ['module.html', 'module.css', 'fields.json', 'meta.json', 'module.js'] as const
export type ModuleFiles = Partial<Record<(typeof MODULE_FILES)[number], string>>

export class HubSpotError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/** A folder path in the Design Manager: letters, digits, spaces, `_ - . /`; no `..`. */
export function cleanFolder(raw: string): string {
  const f = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/')
  if (!f || f.length > 200 || f.split('/').some((p) => !p || p === '.' || p === '..') || !/^[\p{L}\p{N} _\-./]+$/u.test(f)) throw new HubSpotError('Dossier invalide : lettres, chiffres, espaces, « - », « _ », « . » et « / » seulement.')
  return f
}

/** A module folder name from the module's name: `Card formation` → `card-formation.module`. */
export const moduleFolder = (name: string) =>
  `${
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'module'
  }.module`

/** HubSpot's own words (category + message, never the key), to quote after our explanation. */
function hubspotSays(body: string): string {
  try {
    const j = JSON.parse(body) as { category?: unknown; message?: unknown; errors?: { message?: unknown; context?: unknown }[] }
    const parts = [typeof j.category === 'string' ? j.category : '', typeof j.message === 'string' ? j.message : '']
    for (const e of j.errors ?? []) if (typeof e.message === 'string') parts.push(e.message + (e.context ? ` ${JSON.stringify(e.context)}` : ''))
    const said = parts.filter(Boolean).join(' · ').replace(/(pat|Bearer)[-\s][\w-]+/gi, '…').slice(0, 400)
    return said ? ` Réponse de HubSpot : « ${said} »` : ''
  } catch {
    const t = body.replace(/\s+/g, ' ').trim().slice(0, 200)
    return t ? ` Réponse de HubSpot : « ${t} »` : ''
  }
}

function explain(status: number, body: string, personal = false): string {
  // Journal Netlify (lisible par le propriétaire du site) : statut et corps de la réponse, jamais la clé.
  console.warn(`[hubspot] ${status} ${personal ? 'clé personnelle' : 'clé pat'} ${body.replace(/(pat|Bearer)[-\s][\w-]+/gi, '…').slice(0, 600)}`)
  if (status === 401) return 'Clé HubSpot refusée (expirée ou révoquée) : reconnecte HubSpot dans Mon compte.'
  if (status === 403 && /Marketing Professional/i.test(body))
    return 'HubSpot refuse ce module : sur ce compte, un module utilisable dans les e-mails demande la formule Marketing Hub Professional ou supérieure. Connecte plutôt un compte HubSpot qui a cette formule (celui de ton entreprise par exemple), ou copie le module dans le Gestionnaire de conception depuis « Exporter ».'
  if (status === 403) {
    // HubSpot names what is missing (MISSING_SCOPES + required scopes): say it as it is.
    let scopes: string[] = []
    try {
      const j = JSON.parse(body) as { errors?: { context?: Record<string, unknown> }[] }
      for (const e of j.errors ?? []) for (const v of Object.values(e.context ?? {})) if (Array.isArray(v)) scopes.push(...v.filter((x): x is string => typeof x === 'string'))
    } catch {
      /* not JSON */
    }
    scopes = [...new Set(scopes)].filter((x) => /^[a-z][a-z0-9_.-]{1,60}$/.test(x)).slice(0, 6)
    if (personal) return `Accès refusé par HubSpot : ta clé d’accès personnelle doit avoir « Design Manager » coché (Préférences › Sécurité › Clé d’accès personnelle › Modifier les autorisations), puis copie-la à nouveau.${hubspotSays(body)}`
    const why = /MISSING_SCOPES/.test(body)
      ? `il manque ${scopes.length ? `le droit ${scopes.map((x) => `« ${x} »`).join(' ou ')}` : 'les droits « cms.source_code.read » et « cms.source_code.write »'} à l’application privée (Champs d’application, puis « Valider les modifications »)`
      : 'la clé doit donner accès au Design Manager : droits « cms.source_code.read » et « cms.source_code.write » pour une application privée, ou « Design Manager » coché pour une clé d’accès personnelle'
    return `Accès refusé par HubSpot : ${why}.${hubspotSays(body)}`
  }
  if (status === 404) return 'Introuvable dans le Design Manager.'
  if (status === 429) return 'HubSpot limite les appels : réessaie dans un instant.'
  const msg = /"message"\s*:\s*"([^"]{1,200})"/.exec(body)?.[1]
  return `HubSpot a répondu ${status}${msg ? ` : ${msg}` : ''}.`
}

/** A private app key starts with `pat-<region>-`; anything else is taken for a personal access key. */
export const isPrivateAppKey = (key: string) => /^pat-[a-z0-9]+-/i.test(key.trim())

type Exchanged = { token: string; until: number; portalId: string; name: string }
// Access tokens of personal access keys, per key (hash), in this function instance only.
const exchanged = new Map<string, Exchanged>()
const keyId = (key: string) => createHash('sha256').update(key).digest('hex')

/** Personal access key → access token (same call as the HubSpot CLI). */
async function exchange(key: string): Promise<Exchanged> {
  const id = keyId(key)
  const hit = exchanged.get(id)
  if (hit && hit.until > Date.now() + 60_000) return hit
  const res = await fetch(`${API}/localdevauth/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ encodedOAuthRefreshToken: key }),
    signal: AbortSignal.timeout(TIMEOUT),
    redirect: 'error',
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404)
      throw new HubSpotError('Clé HubSpot refusée : copie à nouveau ta clé d’accès personnelle (Paramètres › Préférences › Sécurité) ou la clé d’une application privée (pat-…).', 401)
    throw new HubSpotError(explain(res.status, body), res.status)
  }
  const j = (await res.json()) as { oauthAccessToken?: string; expiresAtMillis?: number; hubId?: number; hubName?: string }
  if (!j.oauthAccessToken) throw new HubSpotError('HubSpot n’a pas renvoyé de jeton pour cette clé.', 502)
  const out = { token: j.oauthAccessToken, until: j.expiresAtMillis ?? Date.now() + 25 * 60_000, portalId: j.hubId ? String(j.hubId) : '', name: j.hubName ?? '' }
  if (exchanged.size > 200) exchanged.clear()
  exchanged.set(id, out)
  return out
}

export class HubSpot {
  private base: string | null = null
  private key: string
  constructor(token: string) {
    this.key = token.trim()
  }

  private get personal() {
    return !isPrivateAppKey(this.key)
  }

  /** Design Manager call with a personal access key (filemapper, `portalId` of the key). */
  private async mapper(route: 'upload' | 'stream' | 'meta', path: string, params: Record<string, string> = {}, init: RequestInit = {}): Promise<Response> {
    const { portalId } = await exchange(this.key)
    const where = route === 'meta' ? path.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(path)
    const q = new URLSearchParams({ ...params, ...(portalId ? { portalId } : {}) })
    return this.call(`${FILEMAPPER}/${route}/${where}?${q}`, init)
  }

  private async bearer(): Promise<string> {
    return isPrivateAppKey(this.key) ? this.key : (await exchange(this.key)).token
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.bearer()
    return fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  }

  /** Source code API call, on the base path this account answers to. */
  private async source(rest: string, init: RequestInit = {}): Promise<Response> {
    const bases = this.base ? [this.base] : BASES
    let last: Response | null = null
    for (const b of bases) {
      const res = await this.call(b + rest, init)
      // A 404 / 400 / 403 on the date-versioned path (version or its granular scopes unknown to this account): try the next one.
      if ((res.status === 404 || res.status === 400 || res.status === 403) && !this.base && b !== bases[bases.length - 1]) {
        last = res
        continue
      }
      if (res.status !== 404 && res.status !== 400 && res.status !== 403) this.base = b
      return res
    }
    return last!
  }

  /** The account behind the key (portal id); throws a French message if the key doesn't work. */
  async account(): Promise<{ portalId: string; name: string }> {
    const personal = isPrivateAppKey(this.key) ? null : await exchange(this.key)
    const res = await this.call('/account-info/v3/details')
    if (res.status === 401) throw new HubSpotError(explain(401, ''), 401)
    const data = res.ok
      ? ((await res.json()) as { portalId?: number; companyName?: string; uiDomain?: string })
      : personal
        ? { portalId: Number(personal.portalId) || undefined, companyName: personal.name || undefined }
        : {}
    // The key must also reach the Design Manager (scope `cms.source_code.read`). Probe an
    // ordinary path (a missing folder answers 404, which is fine); HubSpot's own
    // folders (@hubspot) may be refused even with the right scope.
    const probe = this.personal
      ? await this.mapper('meta', 'neon-sandbox', {}, { headers: { Accept: 'application/json' } })
      : await this.source('/published/metadata/neon-sandbox', { headers: { Accept: 'application/json' } })
    if (probe.status === 401 || probe.status === 403) throw new HubSpotError(explain(probe.status, await probe.text().catch(() => ''), this.personal), probe.status)
    return { portalId: data.portalId ? String(data.portalId) : '', name: data.companyName ?? data.uiDomain ?? '' }
  }

  async upload(path: string, content: string, env: 'published' | 'draft' = 'published'): Promise<void> {
    const form = new FormData()
    form.append('file', new Blob([content], { type: 'application/octet-stream' }), path.split('/').pop()!)
    const res = this.personal
      ? await this.mapper('upload', path, { buffer: String(env === 'draft'), environmentId: '1' }, { method: 'POST', body: form })
      : await this.source(`/${env}/content/${enc(path)}`, { method: 'PUT', body: form })
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => ''), this.personal), res.status)
  }

  /** Writes a module folder: every non-empty file (module.js only when there is one). */
  async publishModule(folder: string, name: string, files: ModuleFiles, env: 'published' | 'draft' = 'published'): Promise<string> {
    const dir = `${cleanFolder(folder)}/${moduleFolder(name)}`
    for (const f of MODULE_FILES) {
      const content = files[f]
      if (content === undefined || (f === 'module.js' && !content.trim())) continue
      await this.upload(`${dir}/${f}`, content, env)
    }
    return dir
  }

  async read(path: string): Promise<string | null> {
    const res = this.personal
      ? await this.mapper('stream', path, { buffer: 'false', environmentId: '1' }, { headers: { Accept: 'application/octet-stream' } })
      : await this.source(`/published/content/${enc(path)}`, { headers: { Accept: 'application/octet-stream' } })
    if (res.status === 404) return null
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => ''), this.personal), res.status)
    return res.text()
  }

  /** Children of a folder: sub-folders and `.module` folders. */
  async list(folder: string): Promise<{ folders: string[]; modules: string[] }> {
    const f = cleanFolder(folder)
    const res = this.personal
      ? await this.mapper('meta', f, {}, { headers: { Accept: 'application/json' } })
      : await this.source(`/published/metadata/${enc(f)}`, { headers: { Accept: 'application/json' } })
    if (res.status === 404) return { folders: [], modules: [] }
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => ''), this.personal), res.status)
    const meta = (await res.json()) as { children?: unknown[] }
    const names = (meta.children ?? []).filter((c): c is string => typeof c === 'string')
    return { modules: names.filter((n) => n.endsWith('.module')).sort(), folders: names.filter((n) => !n.includes('.')).sort() }
  }

  /** The files of a module folder (`<folder>/<x>.module`). */
  async readModule(path: string): Promise<ModuleFiles> {
    const dir = cleanFolder(path)
    if (!dir.endsWith('.module')) throw new HubSpotError('Ce n’est pas un dossier de module (.module).')
    const out: ModuleFiles = {}
    for (const f of MODULE_FILES) {
      const text = await this.read(`${dir}/${f}`)
      if (text !== null) out[f] = text
    }
    if (out['module.html'] === undefined) throw new HubSpotError('Module introuvable ou sans module.html.')
    return out
  }
}
