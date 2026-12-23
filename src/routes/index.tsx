import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Braces, Plug, ChevronDown, Columns3, Code2, Download, Eye, FolderOpen, Heart, Layers, LayoutTemplate, Loader2, MailCheck, BookmarkCheck, MousePointerClick, Sparkles, Trash2, Wand2, X } from 'lucide-react'

import { AccountMenu } from '@/components/AccountMenu'
import { BackupPanel } from '@/components/BackupPanel'
import { DeletedModules } from '@/components/DeletedModules'
import { ImportCheck } from '@/components/ImportCheck'
import { AppHeader, headerButton } from '@/components/AppHeader'
import { ByLzg, LegalLink } from '@/components/LegalLink'
import { EmailFrame } from '@/components/EmailFrame'
import { Maily } from '@/components/Maily'
import { FreeQuotaBanner } from '@/components/PlanDemo'
import { integrationsOverview, moduleStatuses } from '@/server/integrations.functions'
import type { ModuleStatus, StatusMap } from '@/server/module-status.server'
import { previewEmail } from '@/lib/hubl'
import { KOFI_URL } from '@/lib/links'
import { SEASONS, useSeason } from '@/lib/seasons'
import { STARTERS } from '@/lib/templates'
import { countBlocks } from '@/lib/tree'
import { adoptServerList, createLocalFirst, loadModules, removeBlock, removeModule } from '@/lib/data'
import { refreshCustomBlocks, useCustomBlocks } from '@/components/editor/useCustomBlocks'
import { GUIDE_HIDDEN_KEY } from '@/lib/settings-keys'
import { SETTINGS_EVENT, getPref, setPref } from '@/lib/settings-sync'

// The four buttons under the title share one shape: same height, font and padding
// (equal tiles of a 2-column grid).
const CTA =
  'inline-flex min-w-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-5 py-3 font-display font-semibold transition disabled:opacity-60 max-sm:px-2.5 max-sm:text-sm md:px-3.5 md:py-2.5 md:text-sm'

export const Route = createFileRoute('/')({
  loader: () => loadModules(),
  component: Library,
})

const FEATURES = [
  { icon: Code2, title: 'Visuel et code liés', text: 'Clique dans l\'aperçu ou écris le code : les deux restent identiques. Un HTML collé devient des blocs que tu modifies à la souris.' },
  { icon: Columns3, title: '1, 2 ou 3 colonnes', text: 'Les colonnes se placent côte à côte sur ordinateur et s\'empilent sur téléphone, section par section.' },
  { icon: Layers, title: 'Cartes imbriquées', text: 'Une carte peut en contenir d\'autres : catalogues, grilles de formations, blocs produits.' },
  { icon: MailCheck, title: 'Test des messageries', text: 'Vois le rendu dans Outlook, Gmail, Apple Mail, en mode sombre ou images bloquées, avant l\'envoi.' },
  { icon: Sparkles, title: 'Maily, ton assistante', text: 'Elle crée un module à partir d\'une phrase ou d\'une capture, réécrit tes textes et te conseille.' },
]

// « Premiers pas »: what a newcomer does, in order, and where it is in the editor.
const STEPS = [
  {
    icon: LayoutTemplate,
    title: 'Pars d\'un modèle ou d\'une idée',
    text: 'Choisis un modèle plus bas, ou décris ton besoin à Maily (« une carte produit avec image, prix et bouton ») : le module s\'ouvre dans l\'éditeur.',
  },
  {
    icon: MousePointerClick,
    title: 'Modifie en cliquant',
    text: 'Au centre, l\'aperçu : clique sur un titre ou un texte pour l\'écrire directement. À droite, les Réglages de l\'élément choisi (couleurs, tailles, liens, images). À gauche, la Structure pour ajouter, déplacer ou supprimer des blocs. Sur téléphone, ces panneaux sont des onglets en bas de l\'écran.',
  },
  {
    icon: MailCheck,
    title: 'Vérifie le rendu',
    text: '« Aperçu » montre la version ordinateur et téléphone, en clair et en sombre. « Clients » simule les messageries et liste ce qui pourrait mal s\'afficher, bloc par bloc.',
  },
  {
    icon: Download,
    title: 'Exporte',
    text: '« Exporter » donne le code du module, ses styles, la liste de ses champs et une page HTML de test, à copier ou télécharger pour ton outil d\'envoi ou ton site.',
  },
]

const FAQ = [
  {
    q: 'C\'est quoi, un module ?',
    a: 'Un morceau d\'e-mail ou de page web prêt à réutiliser : un bandeau, une carte, un bouton, un pied de page… Ses textes, images et liens deviennent des champs que l\'on remplit ensuite à chaque envoi, sans toucher au code.',
  },
  {
    q: 'Faut-il savoir coder ?',
    a: 'Non. Tout se fait en cliquant dans l\'aperçu et dans les Réglages, ou en demandant à Maily. Le code reste visible dans l\'onglet Code pour celles et ceux qui préfèrent l\'écrire : les deux restent synchronisés.',
  },
  {
    q: 'J\'ai déjà un module : comment le reprendre ?',
    a: 'Ouvre un module vide, puis dans l\'onglet Code choisis « Importer » : colle ou dépose ton code et son fichier de champs (fields.json). Les champs sont reconnus et le module devient modifiable comme les autres. Tu peux aussi simplement le coller à Maily.',
  },
  {
    q: 'Où sont enregistrés mes modules ?',
    a: 'Sur ton compte, automatiquement, une seconde après chaque modification. Tu les retrouves sur tous tes appareils, et même sans connexion : ils se synchronisent au retour du réseau. Une sauvegarde complète se télécharge en bas de cette page.',
  },
  {
    q: 'Comment l\'utiliser dans mon outil d\'envoi ?',
    a: '« Exporter » dans l\'éditeur : copie le code du module et de ses styles dans ton outil, et importe le fichier de champs si ton outil en utilise. La page HTML de test sert à vérifier ou à envoyer un essai.',
  },
  {
    q: 'Je suis bloqué·e, que faire ?',
    a: 'Demande à Maily : elle connaît chaque écran et chaque bouton de l\'application, et peut lancer des tests internes pour vérifier que tout fonctionne. Tu peux aussi m\'écrire via « Laisser un commentaire ».',
  },
]

function Library() {
  const loaded = Route.useLoaderData()
  const [overlay, setOverlay] = useState<typeof loaded | null>(null)
  const modules = overlay ?? loaded
  useEffect(() => {
    setOverlay(null)
    void adoptServerList(loaded).then(setOverlay)
  }, [loaded])
  const navigate = useNavigate()
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  // Last export / publication of each module (chips on the cards), online only.
  const [statuses, setStatuses] = useState<StatusMap>({})
  useEffect(() => {
    if (!navigator.onLine) return
    moduleStatuses()
      .then(setStatuses)
      .catch(() => {})
  }, [])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // « Premiers pas »: shown until hidden (choice kept on the account). Undecided
  // until the page runs in the browser, so a hidden guide never flashes.
  const [guide, setGuide] = useState<boolean | null>(null)
  const season = useSeason()
  useEffect(() => {
    const read = () => setGuide(getPref(GUIDE_HIDDEN_KEY) !== '1')
    read()
    window.addEventListener(SETTINGS_EVENT, read)
    return () => window.removeEventListener(SETTINGS_EVENT, read)
  }, [])
  const showGuide = (on: boolean) => {
    setPref(GUIDE_HIDDEN_KEY, on ? null : '1')
    setGuide(on)
    if (on) requestAnimationFrame(() => document.getElementById('premiers-pas')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const start = async (key: string, withMaily = false, withImport = false) => {
    const starter = STARTERS.find((s) => s.key === key)!
    setBusy(withImport ? `${key}-import` : key)
    setError(null)
    try {
      const mod = await createLocalFirst(starter.key === 'blank' ? 'Nouveau module' : starter.name, starter.build())
      await navigate({ to: '/editor/$moduleId', params: { moduleId: mod.id }, search: withMaily ? { maily: 1 } : withImport ? { importer: 1 } : {} })
    } catch {
      setError('Impossible de créer le module pour le moment. Vérifie ta connexion puis réessaie.')
    } finally {
      setBusy(null)
    }
  }

  // « Nouveau module » from the home-screen widget or the app icon's shortcut menu.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('action') !== 'nouveau') return
    window.history.replaceState(null, '', '/')
    void start('blank')
  }, [])

  const remove = async (id: string, name: string) => {
    if (!confirm(`Supprimer « ${name} » ? Tu pourras le récupérer pendant 30 jours, en bas de cette page.`)) return
    setBusy(id)
    try {
      await removeModule(id)
      await router.invalidate()
    } catch {
      setError('Suppression impossible pour le moment. Réessaie dans un instant.')
    }
    setBusy(null)
  }

  return (
    <div className="min-h-screen bg-void">
      <AppHeader web>
        <Link to="/fichiers" aria-label="Fichiers" className={`${headerButton} hover:border-cyan hover:text-white`}>
          <FolderOpen className="size-4 text-cyan" /> <span className="hidden sm:inline">Fichiers</span>
        </Link>
        <a
          href={KOFI_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Laisser un commentaire"
          className={`${headerButton} hover:border-pink hover:text-white`}
        >
          <Heart className="size-4 text-pink" /> <span className="hidden sm:inline">Laisser un commentaire</span>
        </a>
        <AccountMenu />
      </AppHeader>

      <main id="contenu" className="mx-auto max-w-6xl px-6 pb-24">
        {/* « Néon net » home: a hero card (greeting, promise, three actions, Maily) beside the
            account at a glance (modules, blocks, connected platforms); the library comes right after. */}
        <section aria-labelledby="accueil-titre" className="grid gap-4 pt-8 pb-10 max-sm:pt-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-b from-night to-space p-8 max-sm:p-5">
            <div className="relative z-10 max-w-xl md:max-w-[min(36rem,calc(100%-14rem))]">
              <p className="mb-3 font-mono text-xs uppercase tracking-[0.25em] text-cyan">{greeting()}</p>
              <h1 id="accueil-titre" className="font-display text-4xl leading-[1.08] font-bold max-sm:text-3xl">
                Crée un module, <span className="text-pink">exporte-le partout.</span>
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[#b4b4cc]">
                Un <strong className="font-semibold text-white">module</strong>, c'est un morceau d'e-mail ou de page web prêt à
                réutiliser. Construis-le en cliquant dans l'aperçu ou dans le code : il ressort à l'identique dans ton export et dans
                tes plateformes. Pas besoin de savoir coder, Maily t'aide à chaque étape.
              </p>
              {error && (
                <p role="alert" className="mt-5 rounded-lg border border-pink/50 bg-pink/10 px-4 py-3 text-sm text-pink">
                  {error}
                </p>
              )}
              <div className="mt-6 flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-1">
                <button onClick={() => start('newsletter')} disabled={!!busy} className={`glow-pink ${CTA} border-pink-fill bg-pink-fill text-white hover:brightness-110`}>
                  {busy === 'newsletter' ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
                  Nouveau module
                </button>
                <button onClick={() => start('blank', false, true)} disabled={!!busy} className={`${CTA} border-line text-white hover:border-cyan`}>
                  {busy === 'blank-import' ? <Loader2 className="size-4 animate-spin" /> : <Braces className="size-4 text-cyan" />}
                  Importer du code
                </button>
                <button onClick={() => start('blank', true)} disabled={!!busy} className={`${CTA} border-pink/45 bg-pink/5 text-[#ff7ab8] hover:bg-pink/10`}>
                  {busy === 'blank' ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                  Parler à Maily
                </button>
              </div>
              {guide === false && (
                <button type="button" onClick={() => showGuide(true)} className="mt-4 inline-flex items-center gap-1.5 text-sm text-mute hover:text-white">
                  <BookOpen className="size-4 text-cyan" /> Guide de démarrage
                </button>
              )}
            </div>
            {/* Maily: in the card's corner on wide screens, beside the actions on phones. */}
            <div className="mt-6 flex items-center gap-3 md:absolute md:top-8 md:right-8 md:mt-0 md:flex-col">
              <button
                type="button"
                onClick={() => start('blank', true)}
                disabled={!!busy}
                aria-label="Parler à Maily : crée un module vide et ouvre son chat"
                className="shrink-0 rounded-[28%] transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan active:scale-95 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100"
              >
                <Maily size={190} mood="happy" decorative className="max-md:size-24" />
              </button>
              <p className="rounded-full border border-pink/40 bg-pink/5 px-3 py-1 text-sm text-[#ff7ab8]">
                Je t'aide ? {season ? SEASONS[season].emoji : '👋'}
              </p>
            </div>
          </div>
          <AccountGlance modules={modules.length} />
        </section>

        <section id="mes-modules" className="scroll-mt-24">
          <h2 className="font-display text-2xl font-semibold">Mes modules</h2>
          <FreeQuotaBanner count={modules.length} />
          {modules.length === 0 ? (
            <div className="mt-5 flex items-center gap-4 rounded-xl border border-dashed border-line p-6 text-mute">
              <Maily size={56} mood="thinking" decorative />
              <p>
                Aucun module pour l'instant. Touche « Nouveau module », pars d'un modèle plus bas, ou touche « Parler à Maily » et décris ce que tu
                veux : ton premier module apparaîtra ici, enregistré sur ton compte.
              </p>
            </div>
          ) : (
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
              {modules.map((m) => (
                <li key={m.id} className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-space transition hover:border-pink">
                  {/* The thumbnail (an iframe) sits beside the link covering it: an iframe may not be inside a link. */}
                  <div className="relative block h-56 overflow-hidden border-b border-line bg-white max-sm:h-32">
                    <div aria-hidden>
                      {/* Drawn in the browser only: the preview's sample contact is the signed-in person,
                          whom the server render doesn't know (it would differ at hydration). */}
                      {mounted && <EmailFrame html={previewEmail(m.tree, m.name)} width={m.tree.width + 40} maxHeight={900} title={`Vignette de ${m.name}`} />}
                    </div>
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/25 to-transparent" />
                    <Link to="/editor/$moduleId" params={{ moduleId: m.id }} aria-label={`Ouvrir ${m.name}`} tabIndex={-1} className="absolute inset-0" />
                  </div>
                  <div className="flex items-center gap-2 px-4 py-3 max-sm:flex-wrap max-sm:gap-x-1 max-sm:gap-y-0 max-sm:px-3 max-sm:py-2">
                    <Link to="/editor/$moduleId" params={{ moduleId: m.id }} className="min-w-0 flex-1 max-sm:basis-full">
                      <p className="truncate font-semibold max-sm:text-sm">{m.name}</p>
                      <p className="truncate text-xs text-mute max-sm:text-[11px]">
                        {countBlocks(m.tree)} éléments · modifié le{' '}
                        {new Date(m.updatedAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}
                      </p>
                      <StatusChip status={statuses[m.id]} />
                    </Link>
                    <Link
                      to="/apercu/$moduleId"
                      params={{ moduleId: m.id }}
                      title="Aperçu du module"
                      aria-label={`Aperçu de ${m.name}`}
                      className="rounded-md p-2 text-mute hover:bg-cyan/10 hover:text-cyan"
                    >
                      <Eye className="size-4" />
                    </Link>
                    <button
                      onClick={() => remove(m.id, m.name)}
                      disabled={busy === m.id}
                      aria-label={`Supprimer ${m.name}`}
                      className="rounded-md p-2 text-mute hover:bg-pink/10 hover:text-pink"
                    >
                      {busy === m.id ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>


        <section aria-label="Ce que fait l'outil" className="mt-16 grid grid-cols-2 gap-3 max-sm:mt-12 sm:gap-4 lg:grid-cols-5">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-line bg-night/70 p-5 max-sm:p-3.5 max-lg:[&:last-child:nth-child(odd)]:col-span-2">
              <f.icon className="mb-3 size-5 text-cyan max-sm:mb-2" />
              <h2 className="font-display font-semibold max-sm:text-sm">{f.title}</h2>
              <p className="mt-1 text-sm text-mute max-sm:text-xs max-sm:leading-snug">{f.text}</p>
            </div>
          ))}
        </section>

        {guide && (
          <section id="premiers-pas" aria-labelledby="premiers-pas-titre" className="mt-20 scroll-mt-24 max-sm:mt-12">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.25em] text-cyan">Nouveau ici ?</p>
                <h2 id="premiers-pas-titre" className="mt-2 font-display text-2xl font-semibold">
                  Premiers pas, en 4 étapes
                </h2>
              </div>
              <button
                type="button"
                onClick={() => showGuide(false)}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-mute hover:text-white"
              >
                <X className="size-4" /> Masquer le guide
              </button>
            </div>
            <ol className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {STEPS.map((step, i) => (
                <li key={step.title} className="relative rounded-xl border border-line bg-night/70 p-5 max-sm:p-3.5">
                  <span className="flex items-center gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pink-fill font-display text-sm font-bold text-white">
                      {i + 1}
                    </span>
                    <step.icon className="size-5 text-cyan" aria-hidden />
                  </span>
                  <h3 className="mt-3 font-display font-semibold max-sm:mt-2 max-sm:text-sm">{step.title}</h3>
                  <p className="mt-1 text-sm text-mute max-sm:text-xs max-sm:leading-snug">{step.text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              <button
                type="button"
                onClick={() => start('newsletter')}
                disabled={!!busy}
                className="inline-flex items-center gap-2 rounded-lg border border-pink/60 px-4 py-2 font-semibold text-pink hover:bg-pink/10 disabled:opacity-60"
              >
                <Wand2 className="size-4" /> Essayer avec un exemple
              </button>
              <span className="text-mute">Rien n'est perdu : chaque modification s'enregistre seule, et « Annuler » revient en arrière.</span>
            </div>

            <h3 className="mt-10 font-display text-lg font-semibold">Questions fréquentes</h3>
            <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-night/70">
              {FAQ.map((f) => (
                <details key={f.q} className="group px-5 py-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="size-4 shrink-0 text-mute transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                  </summary>
                  <p className="pb-4 text-sm text-mute">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        <section className="mt-20 max-sm:mt-12">
          <h2 className="font-display text-2xl font-semibold">Partir d'un modèle</h2>
          <p className="mt-2 text-sm text-mute">Un clic crée une copie à ton nom et l'ouvre dans l'éditeur : tout se modifie ensuite.</p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {STARTERS.map((s) => (
              <button
                key={s.key}
                onClick={() => start(s.key)}
                disabled={!!busy}
                className="group rounded-xl border border-line bg-panel/60 p-5 text-left transition max-sm:p-3.5 hover:-translate-y-0.5 hover:border-pink disabled:opacity-60"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold max-sm:text-sm">{s.name}</span>
                  {busy === s.key ? (
                    <Loader2 className="size-4 animate-spin text-pink" />
                  ) : (
                    <ArrowRight className="size-4 text-mute transition group-hover:translate-x-0.5 group-hover:text-pink" />
                  )}
                </span>
                <span className="mt-2 block text-sm text-mute max-sm:text-xs max-sm:leading-snug">{s.description}</span>
              </button>
            ))}
          </div>
        </section>

        <MyBlocksSection />

        <ImportCheck modules={modules} />
        <BackupPanel />
        <DeletedModules refresh={modules.length} />
      </main>

      <footer className="mx-auto max-w-6xl px-6 pb-10 text-center text-sm text-mute">
        {/* Each phrase stays whole: lines break between them, never inside « Ko-fi ». */}
        <span className="inline-block">Un avis, une idée, un coup de pouce ?</span>{' '}
        <a href={KOFI_URL} target="_blank" rel="noreferrer" className="inline-block whitespace-nowrap text-pink hover:underline">
          Écris-moi sur Ko-fi
        </a>
        {/* Phones and tablets: the legal link on its own line, without a dangling dot. */}
        <span className="mx-2 max-md:hidden" aria-hidden>
          ·
        </span>
        <span className="inline-block max-md:mt-1 max-md:block">
          <LegalLink />
          <span className="mx-2" aria-hidden>
            ·
          </span>
          <span>
            Fait avec ❤️, bienveillance & un brin de néon
          </span>
          <span className="mx-2" aria-hidden>
            ·
          </span>
          <ByLzg />
        </span>
      </footer>
    </div>
  )
}

// « Publié · HubSpot » / « Exporté » under a module card: the latest of the two.
function StatusChip({ status }: { status?: ModuleStatus }) {
  if (!status) return null
  const pub = status.published
  const showPub = pub && (!status.exported || pub.at >= status.exported)
  const at = showPub ? pub!.at : status.exported
  if (!at) return null
  const when = new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  return (
    <span className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-full border border-cyan/45 px-2 py-0.5 text-[11px] text-cyan" title={`${showPub ? `Publié dans ${pub!.to}` : 'Exporté'} le ${when}`}>
      {showPub ? `Publié · ${pub!.to}` : 'Exporté'}
    </span>
  )
}

// Greeting of the hero by the time of day (no name: nothing personal on screen).
function greeting(): string {
  const h = new Date().getHours()
  return h < 5 || h >= 18 ? 'Bonsoir' : 'Bonjour'
}

// The account at a glance beside the hero: modules, saved blocks, connected platforms.
function AccountGlance({ modules }: { modules: number }) {
  const blocks = useCustomBlocks()
  const [platforms, setPlatforms] = useState<string[] | null>(null)
  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    integrationsOverview()
      .then((o) => setPlatforms([...(o.hubspot ? ['HubSpot'] : []), ...o.platforms.filter((p) => p.connected).map((p) => p.label)]))
      .catch(() => setPlatforms(null))
  }, [])
  const tile = 'rounded-2xl border border-line bg-space p-5'
  return (
    <div className="grid auto-rows-min grid-cols-2 content-start gap-3 max-lg:order-last">
      <a href="#mes-modules" className={`${tile} hover:border-cyan`}>
        <span className="block text-xs text-mute">Modules</span>
        <span className="mt-1 block font-display text-3xl font-semibold">{modules}</span>
      </a>
      <a href="#mes-blocs" className={`${tile} hover:border-cyan`}>
        <span className="block text-xs text-mute">Mes blocs</span>
        <span className="mt-1 block font-display text-3xl font-semibold">{blocks.length}</span>
      </a>
      <div className={`${tile} col-span-2`}>
        <p className="flex items-center gap-1.5 text-xs text-mute">
          <Plug className="size-3.5" aria-hidden /> Plateformes connectées
        </p>
        <ul className="mt-3 flex flex-wrap gap-2 text-xs">
          {(platforms ?? []).map((p) => (
            <li key={p} className="rounded-full border border-cyan/50 px-2.5 py-1 text-cyan">
              {p}
            </li>
          ))}
          <li>
            <Link to="/compte" hash="connexions" className="inline-flex rounded-full border border-dashed border-line px-2.5 py-1 text-mute hover:border-cyan hover:text-white">
              + Ajouter
            </Link>
          </li>
        </ul>
      </div>
    </div>
  )
}

// « Mes blocs » on the home page: what was saved for reuse, and where to use it.
function MyBlocksSection() {
  const blocks = useCustomBlocks()
  return (
    <section id="mes-blocs" aria-labelledby="mes-blocs-titre" className="mt-20 scroll-mt-24 max-sm:mt-12">
      <h2 id="mes-blocs-titre" className="flex items-center gap-2 font-display text-2xl font-semibold">
        Mes blocs <span className="rounded-full bg-pink/15 px-2 text-sm text-pink">{blocks.length}</span>
      </h2>
      <p className="mt-2 text-sm text-mute">
        Les éléments, cards et sections que tu as enregistrés pour les réutiliser. Pour en ajouter un : ouvre un module, onglet <strong className="text-white">Structure</strong>, volet{' '}
        <strong className="text-white">« Mes blocs »</strong> en bas. Pour en enregistrer un : sélectionne-le dans l'éditeur, puis l'icône marque-page « Enregistrer dans Mes blocs ».
      </p>
      {blocks.length > 0 && (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {blocks.map((c) => (
            <li key={c.id} className="flex items-start gap-2 rounded-xl border border-line bg-night/70 p-4 max-sm:p-3">
              <BookmarkCheck className="mt-0.5 size-4 shrink-0 text-pink" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold max-sm:text-sm">{c.name}</span>
                {c.description && <span className="mt-0.5 line-clamp-2 block text-xs text-mute">{c.description}</span>}
              </span>
              <button
                type="button"
                aria-label={`Supprimer « ${c.name} » de Mes blocs`}
                title="Supprimer de Mes blocs"
                onClick={async () => {
                  if (!confirm(`Supprimer « ${c.name} » de Mes blocs ? Les modules qui l'utilisent ne changent pas.`)) return
                  try {
                    await removeBlock(c.id)
                    refreshCustomBlocks()
                  } catch (e) {
                    alert(e instanceof Error ? e.message : 'Suppression impossible')
                  }
                }}
                className="-m-1 rounded-md p-1.5 text-mute hover:bg-pink/10 hover:text-pink"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
