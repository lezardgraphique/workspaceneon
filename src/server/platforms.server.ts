// Publishing to e-mail / commerce platforms other than HubSpot, with the
// owner's own API credentials (stored sealed in `integrations.secret` as JSON,
// one row per user and platform). Each connector only ever calls its fixed API
// host (the parts given by the user — Mailchimp data centre, Marketo instance,
// Marketing Cloud subdomain, Shopify shop — are checked against strict
// patterns), never follows redirects, and stops after 10 s. Messages are French.
import type { PlatformKind } from '@/lib/platform-html'

const TIMEOUT = 10_000

export class PlatformError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

export interface FieldSpec {
  key: string
  label: string
  /** Kept sealed with the other secrets, never sent back to the browser. */
  secret?: boolean
  optional?: boolean
  /** Checked on the server; refused values get `help` as the message. */
  pattern?: RegExp
  help?: string
}

export interface PlatformDef {
  kind: PlatformKind
  label: string
  /** What a published module becomes there. */
  target: string
  fields: FieldSpec[]
  /** Where to create the key (French, shown folded under the form). */
  howTo: string
  verify(cfg: Record<string, string>): Promise<{ account: string; name: string }>
  publish(cfg: Record<string, string>, item: { name: string; html: string; id?: string }): Promise<{ id: string }>
}

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  } catch {
    throw new PlatformError('La plateforme ne répond pas : réessaie dans un instant.')
  }
}

const errText = async (res: Response) => {
  const body = await res.text().catch(() => '')
  const m = /"(?:message|detail|title|error_description|ErrorMessage|errors?)"\s*:\s*"([^"]{1,200})"/.exec(body)?.[1]
  return m ? ` (${m})` : ''
}

async function ensure(res: Response, label: string): Promise<Response> {
  if (res.ok) return res
  if (res.status === 401) throw new PlatformError(`${label} refuse la clé : vérifie-la, ou crée-en une nouvelle.`, 401)
  if (res.status === 403) throw new PlatformError(`${label} refuse l’accès : la clé n’a pas les droits sur les modèles d’e-mails${await errText(res)}.`, 403)
  if (res.status === 429) throw new PlatformError(`${label} limite les appels : réessaie dans un instant.`, 429)
  throw new PlatformError(`${label} a répondu ${res.status}${await errText(res)}.`, res.status)
}

const json = (body: unknown) => ({ 'Content-Type': 'application/json', Accept: 'application/json', body: JSON.stringify(body) })
const send = (method: string, body: unknown, headers: Record<string, string>): RequestInit => {
  const { body: b, ...h } = json(body)
  return { method, body: b, headers: { ...h, ...headers } }
}
const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)

// ---- Brevo: transactional/marketing templates (smtp/templates).
const brevo: PlatformDef = {
  kind: 'brevo',
  label: 'Brevo',
  target: 'un modèle d’e-mail',
  fields: [
    { key: 'apiKey', label: 'Clé API', secret: true, pattern: /^xkeysib-[\w-]{20,200}$/, help: 'La clé API Brevo commence par « xkeysib- ».' },
    { key: 'sender', label: 'Adresse d’expéditeur validée dans Brevo', pattern: /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,24}$/i, help: 'Une adresse e-mail d’expéditeur validée dans Brevo.' },
  ],
  howTo: 'Dans Brevo : ton profil › SMTP et API › Clés API › Générer une nouvelle clé API.',
  async verify(c) {
    const res = await ensure(await call('https://api.brevo.com/v3/account', { headers: { 'api-key': c.apiKey, Accept: 'application/json' } }), 'Brevo')
    const d = (await res.json()) as { companyName?: string; organization_id?: string; email?: string }
    return { account: String(d.organization_id ?? d.companyName ?? ''), name: d.companyName ?? '' }
  },
  async publish(c, { name, html, id }) {
    const body = { templateName: clip(name, 100), subject: clip(name, 200), htmlContent: html, sender: { email: c.sender }, isActive: true }
    const h = { 'api-key': c.apiKey }
    if (id) {
      const res = await call(`https://api.brevo.com/v3/smtp/templates/${encodeURIComponent(id)}`, send('PUT', body, h))
      if (res.status !== 404) {
        await ensure(res, 'Brevo')
        return { id }
      }
    }
    const res = await ensure(await call('https://api.brevo.com/v3/smtp/templates', send('POST', body, h)), 'Brevo')
    return { id: String(((await res.json()) as { id: number }).id) }
  },
}

// ---- Mailchimp: saved templates. The key ends with its data centre (-us21).
const dcOf = (key: string) => {
  const dc = /-([a-z]{2}\d{1,3})$/.exec(key)?.[1]
  if (!dc) throw new PlatformError('La clé Mailchimp doit finir par son centre de données (par exemple « -us21 »).')
  return `https://${dc}.api.mailchimp.com/3.0`
}
const mailchimp: PlatformDef = {
  kind: 'mailchimp',
  label: 'Mailchimp',
  target: 'un modèle enregistré',
  fields: [{ key: 'apiKey', label: 'Clé API', secret: true, pattern: /^[0-9a-f]{32}-[a-z]{2}\d{1,3}$/, help: 'La clé API Mailchimp : 32 caractères puis « -us… ».' }],
  howTo: 'Dans Mailchimp : ton profil › Extras › Clés API › Créer une clé.',
  async verify(c) {
    const res = await ensure(await call(`${dcOf(c.apiKey)}/`, { headers: { Authorization: basic('neon', c.apiKey) } }), 'Mailchimp')
    const d = (await res.json()) as { account_id?: string; account_name?: string }
    return { account: d.account_id ?? '', name: d.account_name ?? '' }
  },
  async publish(c, { name, html, id }) {
    const base = dcOf(c.apiKey)
    const h = { Authorization: basic('neon', c.apiKey) }
    const body = { name: clip(name, 50), html }
    if (id) {
      const res = await call(`${base}/templates/${encodeURIComponent(id)}`, send('PATCH', body, h))
      if (res.status !== 404) {
        await ensure(res, 'Mailchimp')
        return { id }
      }
    }
    const res = await ensure(await call(`${base}/templates`, send('POST', body, h)), 'Mailchimp')
    return { id: String(((await res.json()) as { id: number }).id) }
  },
}

// ---- Mailjet: templates (HTML builder), content set through detailcontent.
const mailjet: PlatformDef = {
  kind: 'mailjet',
  label: 'Mailjet',
  target: 'un modèle (éditeur HTML)',
  fields: [
    { key: 'apiKey', label: 'Clé API', pattern: /^[0-9a-f]{32}$/, help: 'La clé API Mailjet : 32 caractères.' },
    { key: 'secretKey', label: 'Clé secrète', secret: true, pattern: /^[0-9a-f]{32}$/, help: 'La clé secrète Mailjet : 32 caractères.' },
  ],
  howTo: 'Dans Mailjet : Paramètres du compte › Clés API (REST) : copie la clé API et la clé secrète.',
  async verify(c) {
    const res = await ensure(await call('https://api.mailjet.com/v3/REST/myprofile', { headers: { Authorization: basic(c.apiKey, c.secretKey) } }), 'Mailjet')
    const d = (await res.json()) as { Data?: { CompanyName?: string; ID?: number }[] }
    return { account: String(d.Data?.[0]?.ID ?? ''), name: d.Data?.[0]?.CompanyName ?? '' }
  },
  async publish(c, { name, html, id }) {
    const h = { Authorization: basic(c.apiKey, c.secretKey) }
    let tid = id
    if (tid) {
      const res = await call(`https://api.mailjet.com/v3/REST/template/${encodeURIComponent(tid)}`, { headers: h })
      if (res.status === 404) tid = undefined
      else await ensure(res, 'Mailjet')
    }
    if (!tid) {
      // Template names are unique per account: a suffix keeps a second « Newsletter » apart.
      const body = { Name: `${clip(name, 80)} · ${Date.now().toString(36)}`, OwnerType: 'apikey', EditMode: 2, Purposes: ['marketing'], Locale: 'fr_FR' }
      const res = await ensure(await call('https://api.mailjet.com/v3/REST/template', send('POST', body, h)), 'Mailjet')
      tid = String(((await res.json()) as { Data: { ID: number }[] }).Data[0].ID)
    }
    await ensure(await call(`https://api.mailjet.com/v3/REST/template/${encodeURIComponent(tid)}/detailcontent`, send('POST', { 'Html-part': html, Headers: { Subject: clip(name, 200) } }, h)), 'Mailjet')
    return { id: tid }
  },
}

// ---- Klaviyo: code templates.
const KLAVIYO_REV = '2025-10-15'
const klaviyo: PlatformDef = {
  kind: 'klaviyo',
  label: 'Klaviyo',
  target: 'un modèle (éditeur de code)',
  fields: [{ key: 'apiKey', label: 'Clé API privée', secret: true, pattern: /^pk_[\w]{20,200}$/, help: 'La clé API privée Klaviyo commence par « pk_ ».' }],
  howTo: 'Dans Klaviyo : Paramètres › Clés API › Créer une clé API privée, avec l’accès complet à « Templates » et la lecture de « Accounts ».',
  async verify(c) {
    const res = await ensure(await call('https://a.klaviyo.com/api/accounts', { headers: { Authorization: `Klaviyo-API-Key ${c.apiKey}`, revision: KLAVIYO_REV, Accept: 'application/vnd.api+json' } }), 'Klaviyo')
    const d = (await res.json()) as { data?: { id?: string; attributes?: { contact_information?: { organization_name?: string } } }[] }
    return { account: d.data?.[0]?.id ?? '', name: d.data?.[0]?.attributes?.contact_information?.organization_name ?? '' }
  },
  async publish(c, { name, html, id }) {
    const h = { Authorization: `Klaviyo-API-Key ${c.apiKey}`, revision: KLAVIYO_REV, 'Content-Type': 'application/vnd.api+json', Accept: 'application/vnd.api+json' }
    if (id) {
      const body = JSON.stringify({ data: { type: 'template', id, attributes: { name: clip(name, 255), html } } })
      const res = await call(`https://a.klaviyo.com/api/templates/${encodeURIComponent(id)}`, { method: 'PATCH', headers: h, body })
      if (res.status !== 404) {
        await ensure(res, 'Klaviyo')
        return { id }
      }
    }
    const body = JSON.stringify({ data: { type: 'template', attributes: { name: clip(name, 255), editor_type: 'CODE', html } } })
    const res = await ensure(await call('https://a.klaviyo.com/api/templates', { method: 'POST', headers: h, body }), 'Klaviyo')
    return { id: ((await res.json()) as { data: { id: string } }).data.id }
  },
}

// ---- SendGrid: dynamic templates; each publication adds an active version.
const sendgrid: PlatformDef = {
  kind: 'sendgrid',
  label: 'SendGrid',
  target: 'un modèle dynamique (nouvelle version à chaque publication)',
  fields: [{ key: 'apiKey', label: 'Clé API', secret: true, pattern: /^SG\.[\w-]{10,100}\.[\w-]{10,100}$/, help: 'La clé API SendGrid commence par « SG. ».' }],
  howTo: 'Dans SendGrid : Settings › API Keys › Create API Key, accès restreint avec « Template Engine » en accès complet.',
  async verify(c) {
    const res = await ensure(await call('https://api.sendgrid.com/v3/scopes', { headers: { Authorization: `Bearer ${c.apiKey}` } }), 'SendGrid')
    const d = (await res.json()) as { scopes?: string[] }
    if (!d.scopes?.includes('templates.create')) throw new PlatformError('SendGrid : la clé n’a pas l’accès « Template Engine » (création de modèles).', 403)
    return { account: '', name: '' }
  },
  async publish(c, { name, html, id }) {
    const h = { Authorization: `Bearer ${c.apiKey}` }
    let tid = id
    if (tid) {
      const res = await call(`https://api.sendgrid.com/v3/templates/${encodeURIComponent(tid)}`, { headers: h })
      if (res.status === 404) tid = undefined
      else await ensure(res, 'SendGrid')
    }
    if (!tid) {
      const res = await ensure(await call('https://api.sendgrid.com/v3/templates', send('POST', { name: clip(name, 100), generation: 'dynamic' }, h)), 'SendGrid')
      tid = ((await res.json()) as { id: string }).id
    }
    const version = { name: clip(`${name} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, 100), subject: clip(name, 255), html_content: html, active: 1 }
    await ensure(await call(`https://api.sendgrid.com/v3/templates/${encodeURIComponent(tid)}/versions`, send('POST', version, h)), 'SendGrid')
    return { id: tid }
  },
}

// ---- Marketo Engage: e-mail templates in a folder (REST asset API).
const MKTO = /^(\d{3}-[A-Z]{3}-\d{3})$/
const mktoBase = (c: Record<string, string>) => `https://${c.munchkin.toLowerCase()}.mktorest.com`
async function mktoToken(c: Record<string, string>): Promise<string> {
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret })
  const res = await ensure(await call(`${mktoBase(c)}/identity/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }), 'Marketo')
  const d = (await res.json()) as { access_token?: string; error_description?: string }
  if (!d.access_token) throw new PlatformError(`Marketo refuse les identifiants${d.error_description ? ` (${d.error_description})` : ''}.`, 401)
  return d.access_token
}
async function mktoJson(res: Response) {
  await ensure(res, 'Marketo')
  const d = (await res.json()) as { success?: boolean; errors?: { message?: string }[]; result?: { id?: number; name?: string }[] }
  if (d.success === false) throw new PlatformError(`Marketo : ${d.errors?.[0]?.message ?? 'refusé'}.`, 400)
  return d
}
const marketo: PlatformDef = {
  kind: 'marketo',
  label: 'Marketo',
  target: 'un modèle d’e-mail dans le dossier choisi',
  fields: [
    { key: 'munchkin', label: 'Identifiant Munchkin', pattern: MKTO, help: 'L’identifiant Munchkin : trois chiffres, trois lettres, trois chiffres (Admin › Munchkin).' },
    { key: 'clientId', label: 'Client ID', pattern: /^[\w-]{8,80}$/, help: 'Le Client ID du service personnalisé.' },
    { key: 'clientSecret', label: 'Client Secret', secret: true, pattern: /^[\w-]{8,120}$/, help: 'Le Client Secret du service personnalisé.' },
    { key: 'folderId', label: 'Numéro du dossier où publier', pattern: /^\d{1,10}$/, help: 'Le numéro du dossier dans Design Studio (visible dans son adresse).' },
  ],
  howTo: 'Dans Marketo : Admin › Users & Roles › un rôle API avec « Read-Write Assets », un utilisateur API, puis Admin › LaunchPoint › New Service (Custom) : copie Client ID et Client Secret ; l’identifiant Munchkin est dans Admin › Munchkin.',
  async verify(c) {
    const token = await mktoToken(c)
    await mktoJson(await call(`${mktoBase(c)}/rest/asset/v1/folder/${encodeURIComponent(c.folderId)}.json?type=Folder`, { headers: { Authorization: `Bearer ${token}` } }))
    return { account: c.munchkin, name: '' }
  },
  async publish(c, { name, html, id }) {
    const token = await mktoToken(c)
    const h = { Authorization: `Bearer ${token}` }
    const file = () => new Blob([html], { type: 'text/html' })
    if (id) {
      const form = new FormData()
      form.append('content', file(), 'template.html')
      const res = await call(`${mktoBase(c)}/rest/asset/v1/emailTemplate/${encodeURIComponent(id)}/content.json`, { method: 'POST', headers: h, body: form })
      if (res.status !== 404) {
        const d = (await res.json().catch(() => ({}))) as { success?: boolean }
        if (d.success !== false) return { id }
      }
    }
    const form = new FormData()
    form.append('name', `${clip(name, 80)} ${Date.now().toString(36)}`)
    form.append('folder', JSON.stringify({ id: Number(c.folderId), type: 'Folder' }))
    form.append('content', file(), 'template.html')
    const d = await mktoJson(await call(`${mktoBase(c)}/rest/asset/v1/emailTemplates.json`, { method: 'POST', headers: h, body: form }))
    return { id: String(d.result?.[0]?.id ?? '') }
  },
}

// ---- Salesforce Marketing Cloud: Content Builder HTML e-mail.
const sfmcAuth = (c: Record<string, string>) => `https://${c.subdomain}.auth.marketingcloudapis.com`
async function sfmcToken(c: Record<string, string>): Promise<{ token: string; rest: string }> {
  const body: Record<string, string> = { grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret }
  if (c.accountId) body.account_id = c.accountId
  const res = await ensure(await call(`${sfmcAuth(c)}/v2/token`, send('POST', body, {})), 'Marketing Cloud')
  const d = (await res.json()) as { access_token?: string; rest_instance_url?: string }
  const rest = d.rest_instance_url ?? ''
  // The API host must stay Marketing Cloud's own.
  if (!d.access_token || !/^https:\/\/[a-z0-9-]+\.rest\.marketingcloudapis\.com\/?$/.test(rest)) throw new PlatformError('Marketing Cloud n’a pas donné d’accès valide.', 401)
  return { token: d.access_token, rest: rest.replace(/\/$/, '') }
}
const salesforce: PlatformDef = {
  kind: 'salesforce',
  label: 'Salesforce Marketing Cloud',
  target: 'un e-mail HTML dans Content Builder',
  fields: [
    { key: 'subdomain', label: 'Sous-domaine de l’API', pattern: /^[a-z0-9-]{10,40}$/, help: 'Le sous-domaine (la partie avant « .auth.marketingcloudapis.com »).' },
    { key: 'clientId', label: 'Client ID', pattern: /^[a-z0-9]{10,60}$/, help: 'Le Client ID du package installé.' },
    { key: 'clientSecret', label: 'Client Secret', secret: true, pattern: /^[\w-]{10,80}$/, help: 'Le Client Secret du package installé.' },
    { key: 'accountId', label: 'MID de l’unité commerciale (facultatif)', optional: true, pattern: /^\d{4,12}$/, help: 'Le MID : des chiffres seulement.' },
  ],
  howTo: 'Dans Marketing Cloud : Setup › Apps › Installed Packages › New › Add Component « API Integration » (Server-to-Server) avec « Email » et « Documents and Images » en lecture et écriture, puis copie le sous-domaine, le Client ID et le Client Secret.',
  async verify(c) {
    await sfmcToken(c)
    return { account: c.accountId || c.subdomain, name: '' }
  },
  async publish(c, { name, html, id }) {
    const { token, rest } = await sfmcToken(c)
    const h = { Authorization: `Bearer ${token}` }
    const body = { name: clip(name, 200), assetType: { name: 'htmlemail', id: 208 }, views: { html: { content: html }, subjectline: { content: clip(name, 200) } } }
    if (id) {
      const res = await call(`${rest}/asset/v1/content/assets/${encodeURIComponent(id)}`, send('PATCH', body, h))
      if (res.status !== 404) {
        await ensure(res, 'Marketing Cloud')
        return { id }
      }
    }
    const res = await ensure(await call(`${rest}/asset/v1/content/assets`, send('POST', { ...body, name: `${clip(name, 180)} ${Date.now().toString(36)}` }, h)), 'Marketing Cloud')
    return { id: String(((await res.json()) as { id: number }).id) }
  },
}

// ---- Shopify: a snippet in the live theme (or the given one).
const SHOPIFY_API = '2026-07'
const shopUrl = (c: Record<string, string>) => `https://${c.shop.toLowerCase()}/admin/api/${SHOPIFY_API}/graphql.json`
async function gql<T>(c: Record<string, string>, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await ensure(await call(shopUrl(c), send('POST', { query, variables }, { 'X-Shopify-Access-Token': c.token })), 'Shopify')
  const d = (await res.json()) as { data?: T; errors?: { message?: string }[] | string }
  if (d.errors) throw new PlatformError(`Shopify : ${typeof d.errors === 'string' ? d.errors : (d.errors[0]?.message ?? 'refusé')}.`, 400)
  return d.data as T
}
const shopify: PlatformDef = {
  kind: 'shopify',
  label: 'Shopify',
  target: 'un snippet du thème en ligne (snippets/neon-<nom>.liquid)',
  fields: [
    { key: 'shop', label: 'Adresse de la boutique (…myshopify.com)', pattern: /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/i, help: 'L’adresse en « .myshopify.com » de la boutique.' },
    { key: 'token', label: 'Jeton d’accès Admin API', secret: true, pattern: /^shpat_[0-9a-f]{20,80}$/, help: 'Le jeton Admin API commence par « shpat_ ».' },
  ],
  howTo: 'Dans Shopify : Paramètres › Applications et canaux de vente › Développer des applications › Créer une application, accès Admin API « write_themes » et « read_themes », installer, puis révéler le jeton une fois.',
  async verify(c) {
    const d = await gql<{ shop: { name: string; myshopifyDomain: string } }>(c, '{ shop { name myshopifyDomain } }')
    return { account: d.shop.myshopifyDomain, name: d.shop.name }
  },
  async publish(c, { name, html }) {
    const themes = await gql<{ themes: { nodes: { id: string }[] } }>(c, '{ themes(first: 1, roles: [MAIN]) { nodes { id } } }')
    const themeId = themes.themes.nodes[0]?.id
    if (!themeId) throw new PlatformError('Shopify : aucun thème en ligne trouvé.')
    const slug =
      name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'module'
    const filename = `snippets/neon-${slug}.liquid`
    const d = await gql<{ themeFilesUpsert: { userErrors: { message: string }[] } }>(
      c,
      'mutation($t: ID!, $f: [OnlineStoreThemeFilesUpsertFileInput!]!) { themeFilesUpsert(themeId: $t, files: $f) { userErrors { message } } }',
      { t: themeId, f: [{ filename, body: { type: 'TEXT', value: html } }] },
    )
    const err = d.themeFilesUpsert.userErrors[0]?.message
    if (err) throw new PlatformError(`Shopify : ${err}.`, 400)
    return { id: filename }
  },
}

export const PLATFORMS: Record<PlatformKind, PlatformDef> = { brevo, mailchimp, mailjet, klaviyo, sendgrid, marketo, salesforce, shopify }
export const PLATFORM_KINDS = Object.keys(PLATFORMS) as PlatformKind[]
export const isPlatform = (k: string): k is PlatformKind => k in PLATFORMS

/** Values given in the form, checked against each field's pattern; throws French messages. */
export function checkValues(def: PlatformDef, values: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of def.fields) {
    const v = typeof values[f.key] === 'string' ? (values[f.key] as string).trim() : ''
    if (!v) {
      if (f.optional) continue
      throw new PlatformError(`${f.label} : à remplir.`)
    }
    if (v.length > 300 || (f.pattern && !f.pattern.test(v))) throw new PlatformError(f.help ?? `${f.label} : valeur refusée.`)
    out[f.key] = v
  }
  return out
}
