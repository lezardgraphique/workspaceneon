// HubSpot, with the owner's private app key (scopes `cms.source_code.read` + `cms.source_code.write`): publish a module
// into the Design Manager and read modules back from it (CMS Source Code API:
// a module is the folder `<name>.module` holding module.html, module.css,
// fields.json, meta.json, module.js). The date-versioned path is tried first,
// the v3 one if the account doesn't know it yet. Only api.hubapi.com is called.
const API = 'https://api.hubapi.com'
const BASES = ['/cms/source-code/2026-03', '/cms/v3/source-code']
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

function explain(status: number, body: string): string {
  if (status === 401) return 'Clé HubSpot refusée (expirée ou révoquée) : reconnecte HubSpot dans Mon compte.'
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
    const why = /MISSING_SCOPES/.test(body)
      ? `il manque ${scopes.length ? `le droit ${scopes.map((x) => `« ${x} »`).join(' ou ')}` : 'les droits « cms.source_code.read » et « cms.source_code.write »'} à l’application privée (Champs d’application, puis « Valider les modifications »)`
      : 'l’application privée doit avoir les droits « cms.source_code.read » et « cms.source_code.write », et la clé doit être celle d’une application privée, pas une clé personnelle'
    return `Accès refusé par HubSpot : ${why}.`
  }
  if (status === 404) return 'Introuvable dans le Design Manager.'
  if (status === 429) return 'HubSpot limite les appels : réessaie dans un instant.'
  const msg = /"message"\s*:\s*"([^"]{1,200})"/.exec(body)?.[1]
  return `HubSpot a répondu ${status}${msg ? ` : ${msg}` : ''}.`
}

export class HubSpot {
  private base: string | null = null
  constructor(private token: string) {}

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(API + path, { ...init, headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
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
    const res = await this.call('/account-info/v3/details')
    if (res.status === 401) throw new HubSpotError(explain(401, ''), 401)
    const data = res.ok ? ((await res.json()) as { portalId?: number; companyName?: string; uiDomain?: string }) : {}
    // The key must also reach the Design Manager (scope `cms.source_code.read`). Probe an
    // ordinary path (a missing folder answers 404, which is fine); HubSpot's own
    // folders (@hubspot) may be refused even with the right scope.
    const probe = await this.source('/published/metadata/neon-sandbox', { headers: { Accept: 'application/json' } })
    if (probe.status === 401 || probe.status === 403) throw new HubSpotError(explain(probe.status, await probe.text().catch(() => '')), probe.status)
    return { portalId: data.portalId ? String(data.portalId) : '', name: data.companyName ?? data.uiDomain ?? '' }
  }

  async upload(path: string, content: string, env: 'published' | 'draft' = 'published'): Promise<void> {
    const form = new FormData()
    form.append('file', new Blob([content], { type: 'application/octet-stream' }), path.split('/').pop()!)
    const res = await this.source(`/${env}/content/${enc(path)}`, { method: 'PUT', body: form })
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => '')), res.status)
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
    const res = await this.source(`/published/content/${enc(path)}`, { headers: { Accept: 'application/octet-stream' } })
    if (res.status === 404) return null
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => '')), res.status)
    return res.text()
  }

  /** Children of a folder: sub-folders and `.module` folders. */
  async list(folder: string): Promise<{ folders: string[]; modules: string[] }> {
    const f = cleanFolder(folder)
    const res = await this.source(`/published/metadata/${enc(f)}`, { headers: { Accept: 'application/json' } })
    if (res.status === 404) return { folders: [], modules: [] }
    if (!res.ok) throw new HubSpotError(explain(res.status, await res.text().catch(() => '')), res.status)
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
