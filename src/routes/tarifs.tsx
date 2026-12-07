import { Link, createFileRoute } from '@tanstack/react-router'
import { Check, Coffee, Crown } from 'lucide-react'

import { AccountMenu } from '@/components/AccountMenu'
import { AppHeader } from '@/components/AppHeader'
import { LegalLink } from '@/components/LegalLink'
import { useFormule } from '@/components/PlanDemo'
import { OFFRE_GRATUITE, OFFRE_PRO, PRO_PERIODE, PRO_PRIX, VENTES_OUVERTES } from '@/lib/plan'

// Page Tarifs — DÉMONSTRATION. Rien n'est vendu tant que VENTES_OUVERTES est
// false : le bouton Ko-fi reste désactivé (« Bientôt ») et la page n'est liée
// que depuis Mon compte (administrateur). Avant d'ouvrir la vente : SIRET,
// CGV et rétractation publiées (docs/legal/), case de renonciation au droit
// de rétractation, mentions légales et confidentialité mises à jour (Ko-fi).
export const Route = createFileRoute('/tarifs')({
  head: () => ({
    meta: [{ title: 'Tarifs · Neon Sandbox Pro' }, { name: 'robots', content: 'noindex' }],
  }),
  component: Tarifs,
})

function Liste({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-2 text-sm">
      {items.map((t) => (
        <li key={t} className="flex gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-cyan" aria-hidden="true" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

function Tarifs() {
  const { formule } = useFormule()
  return (
    <div className="neon-grid min-h-screen">
      <AppHeader>
        <Link to="/" className="hidden text-sm text-mute hover:text-white sm:inline">
          ← Mes modules
        </Link>
        <AccountMenu />
      </AppHeader>

      <main id="contenu" className="mx-auto max-w-4xl px-6 pb-20">
        <h1 className="font-display text-3xl font-bold">Tarifs</h1>
        {!VENTES_OUVERTES && (
          <p role="note" className="mt-4 rounded-md border border-cyan/40 bg-cyan/10 px-4 py-3 text-sm text-cyan">
            Aperçu : aucun abonnement n'est en vente. Aujourd'hui, Neon Sandbox Pro est entièrement gratuit, toutes options comprises.
          </p>
        )}

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <section aria-labelledby="gratuit-titre" className="rounded-xl border border-line bg-panel/80 p-6">
            <h2 id="gratuit-titre" className="font-display text-xl font-semibold">
              Gratuit
            </h2>
            <p className="mt-2 font-display text-3xl font-bold">0 €</p>
            <Liste items={OFFRE_GRATUITE} />
            {formule === 'gratuit' && <p className="mt-5 text-sm font-semibold text-cyan">Ta formule actuelle</p>}
          </section>

          <section aria-labelledby="pro-titre" className="rounded-xl border border-pink bg-panel/80 p-6 shadow-[0_0_24px_rgba(255,45,149,0.25)]">
            <h2 id="pro-titre" className="flex items-center gap-2 font-display text-xl font-semibold">
              <Crown className="size-5 text-pink" aria-hidden="true" /> Pro
            </h2>
            <p className="mt-2 font-display text-3xl font-bold">
              {PRO_PRIX} <span className="text-base font-normal text-mute">{PRO_PERIODE}, sans engagement</span>
            </p>
            <Liste items={OFFRE_PRO} />
            {formule === 'pro' ? (
              <p className="mt-5 text-sm font-semibold text-cyan">Ta formule actuelle</p>
            ) : (
              <button
                type="button"
                disabled={!VENTES_OUVERTES}
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md bg-pink-fill px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Coffee className="size-4" aria-hidden="true" /> S'abonner sur Ko-fi {VENTES_OUVERTES ? '' : '· Bientôt'}
              </button>
            )}
          </section>
        </div>

        <section aria-labelledby="infos-titre" className="mt-10 space-y-2 text-sm text-mute">
          <h2 id="infos-titre" className="font-display text-lg font-semibold text-white">
            Bon à savoir
          </h2>
          <p>Le paiement se fera sur Ko-fi, mensuellement, et se résiliera à tout moment depuis ton compte Ko-fi.</p>
          <p>
            Accès immédiat : en t'abonnant, tu demanderas expressément l'accès tout de suite et renonceras ainsi à ton droit de
            rétractation de 14 jours, comme le permet le Code de la consommation pour un contenu numérique fourni immédiatement.
          </p>
          <p>Tes modules restent à toi : en repassant en gratuit, rien n'est supprimé, seule la création de nouveaux modules au-delà de la limite est bloquée.</p>
        </section>
      </main>
      <footer className="pb-10 text-center text-sm">
        <LegalLink />
      </footer>
    </div>
  )
}
