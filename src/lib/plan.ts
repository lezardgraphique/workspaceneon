// Formules Gratuit / Pro — DÉMONSTRATION SEULEMENT.
//
// Rien n'est en vente : VENTES_OUVERTES reste à false tant que l'éditeur n'a pas
// déclaré une activité (SIRET), rédigé et publié CGV, rétractation et mentions
// à jour (voir docs/legal/). Tant que c'est false, tout le monde a tout,
// gratuitement, et les limites ne s'appliquent jamais ; seul l'administrateur
// du site (SECURITY_ADMIN_EMAIL / LEGACY_OWNER_EMAIL) peut afficher l'outil
// « comme » un compte gratuit ou Pro depuis Mon compte, pour voir le rendu.

export const VENTES_OUVERTES = false

export const PRO_PRIX = '6 €'
export const PRO_PERIODE = 'par mois'

/** Limites de la formule gratuite (seulement en démo tant que la vente est fermée). */
export const LIMITES_GRATUIT = {
  modules: 10,
  messagesMailyParJour: 10,
} as const

export const OFFRE_GRATUITE = [
  "L'éditeur complet : Structure, Réglages, Champs, Code",
  'Import et export (HubSpot, HTML, JSON)',
  'Aperçu interprété, mobile et sombre',
  'Tests du rendu dans les messageries',
  `Maily : ${LIMITES_GRATUIT.messagesMailyParJour} messages par jour`,
  `Jusqu'à ${LIMITES_GRATUIT.modules} modules`,
]

export const OFFRE_PRO = [
  'Tout le gratuit, plus :',
  'Modules illimités',
  'Maily sans limite, avec Claude pour le code',
  "Copie des images à l'import",
  'Connexion IA (MCP)',
  'Espace Fichiers',
  'Versions précédentes (30 jours)',
]

export type Formule = 'gratuit' | 'pro'
/** « reel » = ce que voit vraiment le compte (tout ouvert tant que la vente est fermée). */
export type VueDemo = 'reel' | Formule

const KEY = 'neon.demo-formule'
export const DEMO_EVENT = 'neon:demo-formule'

export function lireVueDemo(): VueDemo {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'gratuit' || v === 'pro' ? v : 'reel'
  } catch {
    return 'reel'
  }
}

export function choisirVueDemo(v: VueDemo) {
  try {
    if (v === 'reel') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, v)
  } catch {
    /* préférence d'affichage seulement */
  }
  window.dispatchEvent(new Event(DEMO_EVENT))
}

/**
 * Formule à afficher. Vente fermée : Pro pour tous, sauf l'administrateur qui
 * a choisi « Voir comme gratuit ». Vente ouverte (plus tard) : selon le compte.
 */
export function formuleAffichee(opts: { admin: boolean; vue: VueDemo; pro?: boolean }): Formule {
  if (opts.admin && opts.vue !== 'reel') return opts.vue
  if (!VENTES_OUVERTES) return 'pro'
  return opts.admin || opts.pro ? 'pro' : 'gratuit'
}
