// Daily security watch (src/server/veille.server.ts), every morning before the
// Claude check (07:23 Paris): dependencies, site up to date with GitHub, security
// workflows, health, firewall. A problem opens a GitHub issue. Scheduled
// functions can't be called from outside the site.
import { runVeille } from '../../src/server/veille.server.ts'

export default async () => {
  const report = await runVeille()
  return new Response(JSON.stringify({ status: report.status, at: report.at }), { headers: { 'Content-Type': 'application/json' } })
}

// 05:07 UTC = 06:07 in Paris in winter, 07:07 in summer.
export const config = { schedule: '7 5 * * *' }
