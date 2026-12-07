import { useEffect, useState } from 'react'
import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ArrowRight, BookOpen, ChevronDown, Columns3, Code2, Download, Eye, FolderOpen, Heart, Layers, LayoutTemplate, Loader2, MailCheck, BookmarkCheck, MousePointerClick, Sparkles, Trash2, Wand2, X } from 'lucide-react'

import { AccountMenu } from '@/components/AccountMenu'
import { BackupPanel } from '@/components/BackupPanel'
import { DeletedModules } from '@/components/DeletedModules'
import { ImportCheck } from '@/components/ImportCheck'
import { AppHeader, headerButton } from '@/components/AppHeader'
import { ByLzg, LegalLink } from '@/components/LegalLink'
import { EmailFrame } from '@/components/EmailFrame'
import { Maily } from '@/components/Maily'
import { FreeQuotaBanner } from '@/components/PlanDemo'
import { NeonCube } from '@/components/NeonCube'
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

  const start = async (key: string, withMaily = false) => {
    const starter = STARTERS.find((s) => s.key === key)!
    setBusy(key)
    setError(null)
    try {
      const mod = await createLocalFirst(starter.key === 'blank' ? 'Nouveau module' : starter.name, starter.build())
      await navigate({ to: '/editor/$moduleId', params: { moduleId: mod.id }, search: withMaily ? { maily: 1 } : {} })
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
    if (!confirm(`Supprimer « ${name} » ? Cette action est définitive.`)) return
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
    <div className="min-h-screen neon-grid">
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
        {/* Computer and tablet: text and Maily centred in the screen's height under the bar.
            Phone held sideways: from the top. Phone upright: Maily small, beside her bubble, just above the buttons. */}
        <section className="relative grid items-center gap-10 py-12 max-md:gap-0 max-md:overflow-x-clip max-md:pt-5 max-md:pb-8 md:min-h-[calc(100svh-4.25rem)] md:grid-cols-[1.4fr_1fr] md:content-center md:py-8 short:min-h-0 short:content-start short:pt-3">
          <div className="max-md:contents touch:-translate-y-[2px]">
            <p className="mb-4 font-mono text-xs uppercase tracking-[0.25em] text-cyan">Modules email & web · HTML · HuBL</p>
            <h1 className="font-display text-4xl leading-[1.05] font-bold md:text-6xl land:text-4xl">
              Construis tes modules email &amp; web <span className="neon-text">à la vitesse de la lumière.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-mute max-sm:mt-4 max-sm:text-base">
              Un <strong className="font-semibold text-white">module</strong>, c'est un morceau d'e-mail ou de page web prêt à
              réutiliser : bandeau, carte produit, bouton, pied de page. Ici, tu le construis en cliquant dans l'aperçu ou en
              écrivant le code, les deux restent synchronisés, puis tu l'exportes vers ton outil d'envoi ou ton site.
            </p>
            <p className="mt-3 max-w-xl text-sm text-mute">Pas besoin de savoir coder : Maily, ton assistante, peut tout faire avec toi.</p>
            {error && (
              <p role="alert" className="mt-6 max-w-xl rounded-lg border border-pink/50 bg-pink/10 px-4 py-3 text-sm text-pink">
                {error}
              </p>
            )}
            <div className="mt-8 grid max-w-md grid-cols-2 gap-3 max-md:order-3 max-sm:mt-5 max-sm:max-w-none md:mt-6 md:gap-2">
              <button
                onClick={() => start('newsletter')}
                disabled={!!busy}
                className={`glow-pink ${CTA} border-pink-fill bg-pink-fill text-white hover:brightness-110`}
              >
                {busy === 'newsletter' ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
                Créer un module
              </button>
              <button
                onClick={() => start('blank', true)}
                disabled={!!busy}
                className={`${CTA} border-cyan/60 text-cyan hover:bg-cyan/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan`}
              >
                {busy === 'blank' ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Parler à Maily
              </button>
              {/* The four buttons form a grid of equal tiles. */}
              {(guide === false || modules.length > 0) && (
                <div className="contents">
                  {guide === false && (
                    <button
                      type="button"
                      onClick={() => showGuide(true)}
                      className={`${CTA} border-line hover:border-cyan`}
                    >
                      <BookOpen className="size-4 shrink-0 text-cyan" /> <span className="truncate">Guide<span className="max-[379px]:hidden"> de démarrage</span></span>
                    </button>
                  )}
                  {modules.length > 0 && (
                    <a
                      href="#mes-modules"
                      className={`${CTA} border-line hover:border-cyan`}
                    >
                      Mes modules ({modules.length})
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
          {/* Computer and tablet: Maily sits in a box as tall as the visible screen
              under the bar, so she is centred on the screen even when the text is taller. */}
          <div className="max-md:contents md:flex md:h-[calc(100svh-8.25rem)] md:items-center md:justify-center md:self-start short:block short:h-auto">
            {/* Never cut: on a phone upright Maily sits above the buttons, small, beside her bubble;
                on tablets and phones sideways she is sized to the screen height. */}
            <div className="relative mx-auto flex aspect-square w-full max-w-sm items-center justify-center max-md:order-2 max-md:mt-6 max-md:mx-0 max-md:aspect-auto max-md:max-w-none max-md:justify-start max-md:gap-3 touch:max-w-[min(24rem,calc(100svh-8rem))] short:self-start">
              <div className="absolute inset-6 rounded-full bg-violet/25 blur-3xl max-md:hidden" />
              <NeonCube className="neon-home max-md:hidden" />
              <button
                type="button"
                onClick={() => start('blank', true)}
                disabled={!!busy}
                aria-label="Parler à Maily : crée un module vide et ouvre son chat"
                className="relative shrink-0 rounded-[28%] transition max-md:size-[5.5rem] hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan active:scale-95 disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:scale-100"
              >
                <Maily size={260} mood="happy" decorative className="touch:size-[min(260px,calc(100svh-11rem))] max-md:size-full" />
              </button>
              <p className="absolute -bottom-2 left-1/2 w-max max-w-full -translate-x-1/2 rounded-full border border-line bg-night/90 px-4 py-1.5 text-sm max-md:static max-md:w-auto max-md:translate-x-0 max-md:rounded-2xl max-md:rounded-bl-sm max-md:px-3.5 max-md:py-2 max-md:text-sm">
                Salut, moi c'est <span className="font-semibold text-cyan">Maily</span> {season ? SEASONS[season].emoji : '👋'} <span className="text-mute max-md:block">Touche-moi pour discuter</span>
              </p>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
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

        <section id="mes-modules" className="mt-20 scroll-mt-24 max-sm:mt-12">
          <h2 className="font-display text-2xl font-semibold">Mes modules</h2>
          <FreeQuotaBanner count={modules.length} />
          {modules.length === 0 ? (
            <div className="mt-5 flex items-center gap-4 rounded-xl border border-dashed border-line p-6 text-mute">
              <Maily size={56} mood="thinking" decorative />
              <p>
                Aucun module pour l'instant. Choisis un modèle ci-dessus, ou touche « Parler à Maily » et décris ce que tu
                veux : ton premier module apparaîtra ici, enregistré sur ton compte.
              </p>
            </div>
          ) : (
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
              {modules.map((m) => (
                <li key={m.id} className="group flex flex-col overflow-hidden rounded-xl border border-line bg-night/70 transition hover:border-pink">
                  {/* The thumbnail (an iframe) sits beside the link covering it: an iframe may not be inside a link. */}
                  <div className="relative block h-56 overflow-hidden border-b border-line bg-white max-sm:h-32">
                    <div aria-hidden>
                      <EmailFrame html={previewEmail(m.tree, m.name)} width={m.tree.width + 40} maxHeight={900} title={`Vignette de ${m.name}`} />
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

        <MyBlocksSection />

        <ImportCheck modules={modules} />
        <BackupPanel />
        <DeletedModules />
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
          <ByLzg />
        </span>
      </footer>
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
