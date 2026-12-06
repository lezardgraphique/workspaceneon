// Best-effort rate limiting, kept in memory per server instance. It slows down
// scripted abuse (AI quota drain, upload floods) without any external service;
// a determined attacker spreading over many instances needs a platform-level
// limit (Netlify rate limiting rules) on top.

interface Bucket {
  count: number
  reset: number
}

const buckets = new Map<string, Bucket>()

export interface Rule {
  // Name of the limit, shared by every route that uses it.
  name: string
  max: number
  windowMs: number
}

export function clientIp(request: Request): string {
  const h = request.headers
  return h.get('x-nf-client-connection-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

// Returns the seconds to wait when the limit is exceeded, otherwise 0.
export function hit(request: Request, rule: Rule): number {
  const now = Date.now()
  if (buckets.size > 5000) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k)
  const key = `${rule.name}:${clientIp(request)}`
  let b = buckets.get(key)
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + rule.windowMs }
    buckets.set(key, b)
  }
  b.count++
  return b.count > rule.max ? Math.ceil((b.reset - now) / 1000) : 0
}

const MIN = 60_000

// Matched against the path of write requests (and the costly AI routes).
export const RULES: Array<{ test: (path: string, method: string) => boolean; rule: Rule }> = [
  { test: (p) => p === '/api/maily' || p === '/api/generate', rule: { name: 'ai', max: 40, windowMs: MIN } },
  { test: (p, m) => (p === '/api/images' || p === '/api/files') && m === 'POST', rule: { name: 'upload', max: 30, windowMs: MIN } },
  // Each call may download up to 40 images from other sites.
  { test: (p) => p === '/api/import-images', rule: { name: 'import-images', max: 10, windowMs: MIN } },
  // Public image loaded by mail clients: generous, only meant to stop a flood of distinct dates (each one is drawn, ~25 ms).
  { test: (p) => p === '/countdown.gif', rule: { name: 'countdown', max: 300, windowMs: MIN } },
  // Freeing the old offline model copy of the account (one call per device).
  { test: (p) => p.startsWith('/modele-local/'), rule: { name: 'model', max: 10, windowMs: MIN } },
  // « Santé de l'outil »: public status (monitors) and the hourly run.
  { test: (p) => p === '/api/sante', rule: { name: 'sante', max: 30, windowMs: MIN } },
  // REST API (/api/v1/…): scripts and automation tools; each token also has its own limit (120/min, api.v1.$.ts).
  { test: (p) => p.startsWith('/api/v1/'), rule: { name: 'api', max: 300, windowMs: MIN } },
  // MCP server: many users' AI clients can share an IP; each token also has its own limit (120/min, mcp.$.ts).
  { test: (p) => p.startsWith('/mcp/'), rule: { name: 'mcp', max: 600, windowMs: MIN } },
  { test: (p, m) => p.startsWith('/api/files/') && m === 'DELETE', rule: { name: 'delete', max: 60, windowMs: MIN } },
  { test: (_p, m) => m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS', rule: { name: 'write', max: 240, windowMs: MIN } },
]
