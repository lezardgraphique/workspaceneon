import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react'

import { healthOverview, runHealthNow } from '@/server/health.functions'
import type { HealthOverview } from '@/server/health.functions'
import type { HealthCheck, HealthStatus } from '@/server/health.server'

// « Santé de l'outil » (account page, admin only): the hourly checks of the
// service, the engine, the imported modules and the site's security, with the
// last 7 days. Re-read every minute while the page is visible.

const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : `il y a ${Math.round(m / 60)} h`
}
const LOOK: Record<HealthStatus, { label: string; cls: string; dot: string; Icon: typeof CheckCircle2 }> = {
  ok: { label: 'Tout va bien', cls: 'bg-cyan/10 text-cyan', dot: 'bg-cyan', Icon: CheckCircle2 },
  warn: { label: 'À surveiller', cls: 'bg-[#ffd166]/15 text-[#ffd166]', dot: 'bg-[#ffd166]', Icon: AlertTriangle },
  fail: { label: 'Problème détecté', cls: 'bg-pink/15 text-pink', dot: 'bg-pink', Icon: XCircle },
}
const AREAS: HealthCheck['area'][] = ['Service', 'Moteur', 'Modules', 'Sécurité']

export function HealthPanel() {
  const [data, setData] = useState<HealthOverview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = () =>
    healthOverview()
      .then(setData)
      .catch(() => setData(null))
  useEffect(() => {
    void load()
    const id = window.setInterval(() => document.visibilityState === 'visible' && void load(), 60_000)
    return () => window.clearInterval(id)
  }, [])

  if (!data?.admin) return null

  const run = async () => {
    setError('')
    setBusy(true)
    try {
      await runHealthNow()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Contrôle impossible pour le moment.')
    } finally {
      setBusy(false)
    }
  }
  const last = data.last
  const stale = !!last && Date.now() - new Date(last.at).getTime() > 3 * 3600_000
  const look = last ? LOOK[last.status] : null
  const week = data.history
  const bad = week.filter((p) => p.status !== 'ok').length

  return (
    <section aria-labelledby="sante-titre" className="mx-auto mt-2 max-w-4xl px-6 pb-6 max-sm:px-4">
      <div className="space-y-5 rounded-xl border border-line bg-panel/80 p-6 max-sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="sante-titre" className="flex items-center gap-2 font-display text-lg font-semibold">
            <Activity className="size-5 text-cyan" /> Santé de l’outil
          </h2>
          {look && last && (
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${look.cls}`}>
              <look.Icon className="size-3.5" aria-hidden="true" /> {look.label}
            </span>
          )}
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-cyan/50 bg-cyan/10 px-3 py-1.5 text-xs font-semibold text-cyan hover:bg-cyan/20 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Contrôler maintenant
          </button>
        </div>
        <p className="text-sm text-mute">
          Toutes les heures, l’outil se contrôle lui-même : base de données et stockage, moteur (modèles, import HubSpot, champs imbriqués sur
          plusieurs niveaux, assainisseur), chaque module importé de la bibliothèque et la cohérence de ses champs, en-têtes de sécurité du site
          en ligne et attaques de la dernière heure. Les noms des modules ne quittent pas le serveur : seuls les nombres s’affichent ici.
        </p>

        {error && (
          <p role="alert" className="rounded-md border border-pink/40 bg-pink/10 px-3 py-2 text-sm text-pink">
            {error}
          </p>
        )}
        {stale && last && (
          <p role="status" className="rounded-md border border-[#ffd166]/40 bg-[#ffd166]/10 px-3 py-2 text-sm text-[#ffd166]">
            Aucun contrôle automatique depuis {ago(last.at)} : la fonction planifiée « sante » ne tourne plus (voir les fonctions du site sur Netlify).
          </p>
        )}

        {!last ? (
          <p className="text-sm text-mute">Pas encore de contrôle : le premier a lieu dans l’heure, ou maintenant avec « Contrôler maintenant ».</p>
        ) : (
          <>
            <p className="text-xs text-mute">
              Dernier contrôle {ago(last.at)} ({when(last.at)}, {last.source === 'planifiée' ? 'automatique' : 'à ta demande'}, {Math.round(last.ms / 100) / 10} s).
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {AREAS.map((area) => {
                const list = last.checks.filter((c) => c.area === area)
                if (!list.length) return null
                return (
                  <div key={area} className="rounded-lg border border-line bg-void/50 p-3">
                    <h3 className="text-sm font-semibold">{area}</h3>
                    <ul className="mt-2 space-y-2">
                      {list.map((c) => {
                        const l = LOOK[c.status]
                        return (
                          <li key={c.name} className="flex gap-2 text-sm">
                            <l.Icon className={`mt-0.5 size-4 shrink-0 ${l.cls.split(' ').pop()}`} aria-hidden="true" />
                            <span>
                              <span className="sr-only">{l.label} : </span>
                              <span className="font-medium">{c.name}</span>
                              <span className="block text-xs text-mute">{c.detail}</span>
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {week.length > 1 && (
          <div>
            <h3 className="text-sm font-semibold">7 derniers jours</h3>
            <p className="mt-1 text-xs text-mute">
              {week.length} contrôle{week.length > 1 ? 's' : ''}, {bad ? `${bad} avec un point à voir` : 'tous sans problème'}.
            </p>
            <div className="mt-2 flex flex-wrap gap-0.5" aria-hidden="true">
              {[...week].reverse().map((p) => (
                <span key={p.at} title={`${when(p.at)} · ${LOOK[p.status].label}${p.issues.length ? ` : ${p.issues.join(', ')}` : ''}`} className={`h-4 w-1.5 rounded-sm ${LOOK[p.status].dot}`} />
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
