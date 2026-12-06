// « Santé de l'outil » on the account page, for the site's admin only
// (same rule as « Sécurité du site »). Every call checks the admin again.
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { requireUser } from '@/server/auth.server'
import { isSecurityAdmin } from '@/server/firewall.server'
import type { HealthPoint, HealthReport } from '@/server/health.server'

export interface HealthOverview {
  admin: boolean
  last: HealthReport | null
  history: HealthPoint[]
}

export const healthOverview = createServerFn({ method: 'GET' }).handler(async (): Promise<HealthOverview> => {
  const user = await requireUser()
  if (!isSecurityAdmin(user.email)) return { admin: false, last: null, history: [] }
  const { lastHealth } = await import('@/server/health.server')
  return { admin: true, ...(await lastHealth()) }
})

/** Every check, now (at most once a minute). */
export const runHealthNow = createServerFn({ method: 'POST' }).handler(async (): Promise<HealthReport> => {
  const user = await requireUser()
  if (!isSecurityAdmin(user.email)) throw new Error('Réservé à l\'administrateur du site.')
  const { lastHealth, runHealth } = await import('@/server/health.server')
  const { last } = await lastHealth()
  if (last?.source === 'manuelle' && Date.now() - new Date(last.at).getTime() < 60_000) throw new Error('Un contrôle vient d\'être fait : réessaie dans une minute.')
  return runHealth('manuelle', new URL(getRequest().url).origin)
})
