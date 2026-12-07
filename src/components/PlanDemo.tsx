import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Crown, Lock } from 'lucide-react'

import { DEMO_EVENT, LIMITES_GRATUIT, PRO_PERIODE, PRO_PRIX, choisirVueDemo, formuleAffichee, lireVueDemo } from '@/lib/plan'
import type { Formule, VueDemo } from '@/lib/plan'
import { planStatus } from '@/server/plan.functions'

/** Formule affichée dans l'interface ('pro' pour tous tant que la vente est fermée). */
export function useFormule(): { formule: Formule; admin: boolean; demo: boolean } {
  const [admin, setAdmin] = useState(false)
  const [vue, setVue] = useState<VueDemo>('reel')
  useEffect(() => {
    let alive = true
    planStatus()
      .then((s) => alive && setAdmin(s.admin))
      .catch(() => {})
    const read = () => setVue(lireVueDemo())
    read()
    window.addEventListener(DEMO_EVENT, read)
    return () => {
      alive = false
      window.removeEventListener(DEMO_EVENT, read)
    }
  }, [])
  return { formule: formuleAffichee({ admin, vue }), admin, demo: admin && vue !== 'reel' }
}

/** Mon compte, administrateur seulement : afficher l'outil comme un compte gratuit ou Pro. */
export function PlanDemoPanel() {
  const { admin } = useFormule()
  const [vue, setVue] = useState<VueDemo>('reel')
  useEffect(() => setVue(lireVueDemo()), [])
  if (!admin) return null
  const pick = (v: VueDemo) => {
    choisirVueDemo(v)
    setVue(v)
  }
  const options: { v: VueDemo; label: string }[] = [
    { v: 'reel', label: 'Normal' },
    { v: 'gratuit', label: 'Gratuit' },
    { v: 'pro', label: 'Pro' },
  ]
  return (
    <section id="formules" aria-labelledby="formules-titre" className=" space-y-4 rounded-xl border border-line bg-panel/80 p-6">
      <h2 id="formules-titre" className="flex items-center gap-2 font-display text-lg font-semibold">
        <Crown className="size-5 text-cyan" /> Formules (démo)
      </h2>
      <p className="text-sm text-mute">
        Rien n'est en vente : tout le monde a tout, gratuitement. Visible de toi seul, ce choix affiche l'outil comme un compte
        gratuit ({LIMITES_GRATUIT.modules} modules, {LIMITES_GRATUIT.messagesMailyParJour} messages Maily par jour) ou Pro
        ({PRO_PRIX} {PRO_PERIODE}), sur cet appareil.
      </p>
      <div role="radiogroup" aria-label="Voir comme" className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={vue === o.v}
            onClick={() => pick(o.v)}
            className={`rounded-md border px-3 py-2 text-sm font-semibold ${vue === o.v ? 'border-cyan bg-cyan/10 text-cyan' : 'border-line text-mute hover:text-white'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <Link to="/tarifs" className="inline-block text-sm text-cyan underline-offset-2 hover:underline">
        Voir la page Tarifs (démo)
      </Link>
    </section>
  )
}

/** Bandeau de l'accueil en vue « gratuit » : modules utilisés sur la limite. */
export function FreeQuotaBanner({ count }: { count: number }) {
  const { formule, demo } = useFormule()
  if (formule !== 'gratuit') return null
  const full = count >= LIMITES_GRATUIT.modules
  return (
    <p role="status" className={`mt-4 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm ${full ? 'border-pink/40 bg-pink/10 text-pink' : 'border-line bg-panel/60 text-mute'}`}>
      {full && <Lock className="size-4" />}
      Formule gratuite{demo ? ' (démo)' : ''} : {Math.min(count, 999)} / {LIMITES_GRATUIT.modules} modules.
      {full ? ' Supprime un module ou passe à Pro pour en créer d\'autres.' : ''}
      <Link to="/tarifs" className="text-cyan underline-offset-2 hover:underline">
        Voir Pro
      </Link>
    </p>
  )
}

/** Cadenas « Pro » à côté d'une option réservée, affiché seulement en vue gratuite. */
export function ProBadge() {
  const { formule } = useFormule()
  if (formule !== 'gratuit') return null
  return (
    <Link to="/tarifs" className="tap-auto inline-flex items-center gap-1 rounded-full border border-pink/60 px-2 py-0.5 text-xs font-semibold text-pink hover:bg-pink/10">
      <Lock className="size-3" aria-hidden="true" /> Pro
    </Link>
  )
}
