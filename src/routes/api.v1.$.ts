import { createFileRoute } from '@tanstack/react-router'

import { tokenOwner } from '@/server/api-tokens.server'

// REST API (v1): the same actions as the MCP server, for scripts, CI and
// automation tools, with a personal token (Mon compte › Jetons d'accès) given
// ONLY as `Authorization: Bearer nsp_…` (never in the address, never the
// session cookie: a web page can't drive it for a visitor, so the CSRF check
// skips /api/v1/). Read and write, no delete. JSON in, JSON out.
//
//   GET    /api/v1                          this list
//   GET    /api/v1/format                   format of the module code (guide)
//   GET    /api/v1/modules                  list
//   POST   /api/v1/modules                  create  { nom, code?, fields_json?, autre_json? }
//   GET    /api/v1/modules/:id              read (Neon code + fields)
//   PATCH  /api/v1/modules/:id              update  { code?, nom?, fields_json? }
//   GET    /api/v1/modules/:id/export       export files (module.html, module.css, fields.json, meta.json, module.js)
//   GET    /api/v1/modules/:id/audit        e-mail client checks
//   POST   /api/v1/modules/:id/hubspot      publish into the HubSpot Design Manager { brouillon? }
//   GET    /api/v1/blocs                    reusable blocks
//   POST   /api/v1/blocs                    save a block { nom, code, description? }
//   GET    /api/v1/blocs/:id                read a block

const MAX_BODY = 1_000_000
const LIMIT = 120
const calls = new Map<string, { n: number; reset: number }>()
function overLimit(key: string): number {
  const now = Date.now()
  if (calls.size > 2000) for (const [k, v] of calls) if (v.reset <= now) calls.delete(k)
  let c = calls.get(key)
  if (!c || c.reset <= now) {
    c = { n: 0, reset: now + 60_000 }
    calls.set(key, c)
  }
  c.n++
  return c.n > LIMIT ? Math.ceil((c.reset - now) / 1000) : 0
}

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } })
const error = (status: number, message: string, extra: Record<string, string> = {}) => json({ erreur: message }, status, extra)

const ROUTES = [
  'GET /api/v1/format',
  'GET /api/v1/modules',
  'POST /api/v1/modules',
  'GET /api/v1/modules/:id',
  'PATCH /api/v1/modules/:id',
  'GET /api/v1/modules/:id/export',
  'GET /api/v1/modules/:id/audit',
  'POST /api/v1/modules/:id/hubspot',
  'GET /api/v1/blocs',
  'POST /api/v1/blocs',
  'GET /api/v1/blocs/:id',
]

async function handle(request: Request, splat: string): Promise<Response> {
  const method = request.method.toUpperCase()
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!bearer) return error(401, 'Jeton manquant : envoie « Authorization: Bearer nsp_… » (Mon compte › Jetons d’accès).', { 'WWW-Authenticate': 'Bearer' })
  const owner = await tokenOwner(bearer)
  if (!owner) return error(401, 'Jeton invalide ou révoqué.', { 'WWW-Authenticate': 'Bearer error="invalid_token"' })
  const wait = overLimit(owner.tokenId)
  if (wait) return error(429, 'Trop de requêtes, réessaie dans un instant.', { 'Retry-After': String(wait) })

  let body: Record<string, unknown> = {}
  if (method === 'POST' || method === 'PATCH') {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return error(413, 'Requête trop volumineuse.')
    const text = await request.text()
    if (text.length > MAX_BODY) return error(413, 'Requête trop volumineuse.')
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return error(400, 'Le corps doit être un objet JSON.')
        body = parsed as Record<string, unknown>
      } catch {
        return error(400, 'JSON invalide.')
      }
    }
  }

  const origin = new URL(request.url).origin
  const parts = splat.split('/').filter(Boolean)
  const route = `${method} ${parts.map((p, i) => (i === 1 ? ':id' : p)).join('/')}`
  const id = parts[1]

  if (route === 'POST modules/:id/hubspot') {
    const { publishFor, NotConnected } = await import('@/server/integrations.server')
    if (!/^[0-9a-f-]{36}$/i.test(id)) return error(400, 'Identifiant invalide.')
    try {
      const done = await publishFor(owner.userId, id, origin, body.brouillon === true)
      return json({ message: `Module « ${done.name} » publié dans HubSpot.`, chemin: done.path, compte: done.account, brouillon: body.brouillon === true })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Publication impossible.'
      return error(e instanceof NotConnected ? 409 : /introuvable/i.test(msg) ? 404 : 502, msg)
    }
  }

  const tools: Record<string, [string, Record<string, unknown>]> = {
    'GET ': ['', {}],
    'GET format': ['guide_format', {}],
    'GET modules': ['lister_modules', {}],
    'POST modules': ['creer_module', body],
    'GET modules/:id': ['lire_module', { id }],
    'PATCH modules/:id': ['modifier_module', { ...body, id }],
    'GET modules/:id/export': ['exporter_module', { id }],
    'GET modules/:id/audit': ['auditer_module', { id }],
    'GET blocs': ['lister_blocs', {}],
    'POST blocs': ['enregistrer_bloc', body],
    'GET blocs/:id': ['lire_bloc', { id }],
  }
  const hit = tools[route]
  if (!hit) {
    const known = Object.keys(tools).some((k) => k.split(' ')[1] === route.split(' ')[1]) || route.endsWith('/hubspot')
    return known ? error(405, `Méthode non prise en charge ici. Routes : ${ROUTES.join(' · ')}`) : error(404, `Route inconnue. Routes : ${ROUTES.join(' · ')}`)
  }
  if (!hit[0]) return json({ api: 'Neon Sandbox Pro', version: 1, routes: ROUTES, auth: 'Authorization: Bearer nsp_…' })

  const { callTool } = await import('@/server/mcp/tools.server')
  const res = await callTool(hit[0], hit[1], { userId: owner.userId, origin, source: 'api' })
  const text = res.content.map((c) => c.text).join('\n')
  if (res.isError) {
    const status = /introuvable/i.test(text) ? 404 : /Erreur interne/i.test(text) ? 500 : 400
    return error(status, text)
  }
  const message = text.split('\n\n')[0]
  return json({ message, ...(res.structuredContent ?? {}) }, method === 'POST' ? 201 : 200)
}

const answer = async ({ request, params }: { request: Request; params: unknown }) => handle(request, (params as { _splat?: string })._splat ?? '')

export const Route = createFileRoute('/api/v1/$')({
  server: {
    handlers: { GET: answer, POST: answer, PATCH: answer },
  },
})
