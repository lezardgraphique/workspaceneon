import { createFileRoute } from '@tanstack/react-router'

import { lastHealth, runHealth, takeToken } from '@/server/health.server'
import { lastVeille } from '@/server/veille.server'

// « Santé de l'outil ».
// - GET /api/sante: the overall status of the last check and of the daily watch (for an
//   uptime monitor or the Claude watch): { status, at, age_minutes, veille: { status, at } }.
// - GET with `x-neon-sante: <token>`: runs every check now. The token is written
//   in Blobs by the scheduled function netlify/functions/sante.mts just before
//   its call and works once (5 minutes), so no secret needs configuring.
const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' }

export const Route = createFileRoute('/api/sante')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = request.headers.get('x-neon-sante')
        if (token) {
          if (!(await takeToken(token))) return new Response(JSON.stringify({ error: 'jeton refusé' }), { status: 403, headers })
          const report = await runHealth('planifiée', new URL(request.url).origin)
          return new Response(JSON.stringify({ status: report.status, at: report.at, ms: report.ms }), { headers })
        }
        const [{ last }, veille] = await Promise.all([lastHealth(), lastVeille()])
        if (!last) return new Response(JSON.stringify({ status: 'inconnu', at: null, veille }), { headers })
        const age = Math.round((Date.now() - new Date(last.at).getTime()) / 60_000)
        // No report for 3 hours: the hourly check itself stopped.
        return new Response(JSON.stringify({ status: age > 180 ? 'perime' : last.status, at: last.at, age_minutes: age, veille }), { headers })
      },
    },
  },
})
