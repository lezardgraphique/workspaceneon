// « Santé de l'outil », every hour: writes a one-shot token in Blobs, then
// asks the site to run its checks (GET /api/sante, src/server/health.server.ts),
// which keeps the report. The checks run in the site itself, where the editor's
// engine lives. Scheduled functions can't be called from outside the site.
import { getStore } from '@netlify/blobs'

export default async () => {
  const base = process.env.URL
  if (!base) return new Response('URL du site inconnue', { status: 500 })
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  await getStore('health').setJSON('jeton', { v: token, t: Date.now() })
  const res = await fetch(`${base}/api/sante`, { headers: { 'x-neon-sante': token, 'User-Agent': 'NeonSandbox-Sante/1' }, signal: AbortSignal.timeout(25_000) }).catch((e: unknown) => e)
  const ok = res instanceof Response && res.ok
  return new Response(JSON.stringify({ ok, status: res instanceof Response ? res.status : String(res) }), { headers: { 'Content-Type': 'application/json' } })
}

export const config = { schedule: '@hourly' }
