// Formule du compte (démonstration). Tant que VENTES_OUVERTES est false
// (src/lib/plan.ts), personne ne paie et tout est ouvert ; `admin` sert
// seulement à montrer le sélecteur « Voir comme » sur Mon compte.
import { createServerFn } from '@tanstack/react-start'

import { requireUser } from '@/server/auth.server'
import { isSecurityAdmin } from '@/server/firewall.server'
import { VENTES_OUVERTES } from '@/lib/plan'

export type PlanStatus = { admin: boolean; ventesOuvertes: boolean }

export const planStatus = createServerFn({ method: 'GET' }).handler(async (): Promise<PlanStatus> => {
  const user = await requireUser()
  return { admin: isSecurityAdmin(user.email), ventesOuvertes: VENTES_OUVERTES }
})
