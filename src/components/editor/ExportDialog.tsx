import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, Loader2, UploadCloud, X } from 'lucide-react'

import { treeToHubSpot } from '@/lib/hubl'
import { useEscape } from '@/hooks/use-escape'
import { nativeOf } from '@/lib/native'
import type { ModuleTree } from '@/lib/types'
import { integrationsOverview, notifyExport, publishToHubspot, publishToPlatform } from '@/server/integrations.functions'
import { genericHtml } from '@/lib/platform-html'
import { exportDifferences } from '@/lib/export-check'
import type { PlatformKind } from '@/lib/platform-html'

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'module'

export function ExportDialog({
  tree,
  name,
  moduleId,
  beforePublish,
  onClose,
}: {
  tree: ModuleTree
  name: string
  /** For « Publier dans HubSpot » and the `module.exporte` webhooks. */
  moduleId?: string
  /** Saves pending edits: the server publishes the stored module. */
  beforePublish?: () => Promise<void>
  onClose: () => void
}) {
  useEscape(onClose)
  // HubSpot connected (Mon compte › Connexions)? Asked once, only online.
  const [hubspot, setHubspot] = useState<{ folder: string } | null>(null)
  const [webOnly, setWebOnly] = useState(false)
  const [platforms, setPlatforms] = useState<{ kind: PlatformKind; label: string }[]>([])
  const [publishing, setPublishing] = useState<string | false>(false)
  const [published, setPublished] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (!moduleId || (typeof navigator !== 'undefined' && !navigator.onLine)) return
    integrationsOverview()
      .then((o) => {
        setHubspot(o.hubspot ? { folder: o.hubspot.folder } : null)
        setPlatforms(o.platforms.filter((p) => p.connected).map((p) => ({ kind: p.kind, label: p.label })))
      })
      .catch(() => setHubspot(null))
  }, [moduleId])
  // One `module.exporte` notice per dialog (webhooks of the account), never blocking.
  const told = useRef(false)
  const tell = (how: 'zip' | 'fichier' | 'copie') => {
    if (!moduleId || told.current) return
    told.current = true
    notifyExport({ data: { id: moduleId, how } }).catch(() => undefined)
  }
  const publish = async (web = false) => {
    if (!moduleId) return
    setPublishing('hubspot')
    setPublished(null)
    try {
      await beforePublish?.()
      const r = await publishToHubspot({ data: { id: moduleId, web } })
      setPublished({ ok: true, text: web ? `Publié dans HubSpot pour les pages web : ${r.path}` : `Publié dans HubSpot : ${r.path}` })
      setWebOnly(false)
    } catch (e) {
      const text = e instanceof Error && e.message ? e.message : 'Publication impossible pour le moment.'
      setPublished({ ok: false, text })
      // HubSpot refuses e-mail modules below Marketing Professional: offer the web-only publish.
      if (!web && /Marketing Hub Professional/.test(text)) setWebOnly(true)
    } finally {
      setPublishing(false)
    }
  }
  const publishTo = async (kind: PlatformKind, label: string) => {
    if (!moduleId) return
    setPublishing(kind)
    setPublished(null)
    try {
      await beforePublish?.()
      const r = await publishToPlatform({ data: { kind, id: moduleId } })
      setPublished({ ok: true, text: `${r.updated ? 'Mis à jour' : 'Publié'} dans ${r.label} : ${r.target}.` })
    } catch (e) {
      setPublished({ ok: false, text: e instanceof Error && e.message ? e.message : `Publication dans ${label} impossible pour le moment.` })
    } finally {
      setPublishing(false)
    }
  }
  // Code imported from another tool (Mailchimp, Brevo, MJML…): its original file comes first, unchanged.
  const native = useMemo(() => nativeOf(tree), [tree])
  const files = useMemo<Record<string, string>>(
    () => ({ ...(native ? { [native.file]: native.source } : {}), 'page.html': genericHtml(tree, name), ...treeToHubSpot(tree, name) }),
    [tree, name, native],
  )
  // module.js only when the module has JavaScript (web pages).
  const names = Object.keys(files).filter((n) => n !== 'module.js' || files[n])
  const [active, setActive] = useState<string>(native?.file ?? 'page.html')
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    await navigator.clipboard.writeText(files[active])
    tell('copie')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const download = (file: string) => {
    const blob = new Blob([files[file]], { type: file.endsWith('.json') ? 'application/json' : 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = file === 'page.html' ? `${slug(name)}.html` : file
    tell('fichier')
    // Safari starts the download after the click returns: the link must be in
    // the page and its address still valid at that moment.
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4 land:p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Exporter le module"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-line bg-night pb-[max(0px,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:pb-0 land:h-full land:max-h-none"
      >
        <div className="flex items-start gap-3 border-b border-line p-5 land:items-center land:px-4 land:py-2">
          <div className="flex-1">
            <h2 className="font-display text-xl font-semibold land:text-base">Exporter le module</h2>
            {native && (
              <p className="mt-1 text-sm text-cyan land:hidden">
                <code className="font-mono">{native.file}</code> est ton code {native.platform} d’origine, identique à l’import (avec tes modifications de
                l’onglet Code) : recolle-le tel quel dans {native.platform}.
              </p>
            )}
            <SameEverywhere tree={tree} name={name} />
            <p className="mt-1 text-sm text-mute land:hidden">
              <code className="font-mono text-cyan">page.html</code> contient l’e-mail fini, prêt pour n’importe quel outil ou une page web.
              Les fichiers <code className="font-mono text-cyan">module.html</code>, <code className="font-mono text-cyan">fields.json</code> et{' '}
              <code className="font-mono text-cyan">meta.json</code> forment un module réutilisable dont les textes, boutons et images
              deviennent des champs éditables.
            </p>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="rounded p-1.5 text-mute hover:bg-white/10 hover:text-white">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2 land:py-1.5">
          {names.map((f) => (
            <button
              key={f}
              onClick={() => setActive(f)}
              className={`shrink-0 rounded-md px-3 py-1.5 font-mono text-xs land:px-2 ${active === f ? 'bg-pink-fill text-white' : 'text-mute hover:text-white'}`}
            >
              {f}
            </button>
          ))}
          <span className="flex-1" />
          <button onClick={copy} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-3 py-1.5 text-xs hover:border-cyan">
            {copied ? <Check className="size-3.5 text-cyan" /> : <Copy className="size-3.5" />} {copied ? 'Copié' : 'Copier'}
          </button>
          <button
            onClick={() => download(active)}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-3 py-1.5 text-xs hover:border-cyan"
          >
            <Download className="size-3.5" /> Télécharger
          </button>
          <button
            onClick={() => names.forEach((f, i) => setTimeout(() => download(f), i * 250))}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-pink-fill px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Download className="size-3.5" /> Tout télécharger
          </button>
          {hubspot && (
            <button
              type="button"
              onClick={() => void publish()}
              disabled={!!publishing}
              title={`Envoie module.html, module.css, fields.json et meta.json dans le dossier « ${hubspot.folder} » du Design Manager`}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-cyan/60 px-3 py-1.5 text-xs font-semibold text-cyan hover:bg-cyan/10 disabled:opacity-60"
            >
              {publishing === 'hubspot' ? <Loader2 className="size-3.5 animate-spin" /> : <UploadCloud className="size-3.5" />} Publier dans HubSpot
            </button>
          )}
          {hubspot && webOnly && (
            <button
              type="button"
              onClick={() => void publish(true)}
              disabled={!!publishing}
              title="Envoie le module sans l’option e-mail : il sera disponible pour les pages de site et les articles de blog"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-cyan/60 px-3 py-1.5 text-xs font-semibold text-cyan hover:bg-cyan/10 disabled:opacity-60"
            >
              <UploadCloud className="size-3.5" /> Publier pour les pages web seulement
            </button>
          )}
          {platforms.map((p) => (
            <button
              key={p.kind}
              type="button"
              onClick={() => void publishTo(p.kind, p.label)}
              disabled={!!publishing}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-cyan/60 px-3 py-1.5 text-xs font-semibold text-cyan hover:bg-cyan/10 disabled:opacity-60"
            >
              {publishing === p.kind ? <Loader2 className="size-3.5 animate-spin" /> : <UploadCloud className="size-3.5" />} Publier dans {p.label}
            </button>
          ))}
          {moduleId && (
            <a href="/compte#connexions" className="shrink-0 whitespace-nowrap text-xs text-cyan hover:underline">
              Connecter une plateforme
            </a>
          )}
        </div>
        {published && (
          <p role={published.ok ? 'status' : 'alert'} className={`border-b border-line px-4 py-2 text-xs ${published.ok ? 'text-cyan' : 'text-pink'}`}>
            {published.text}
          </p>
        )}
        <pre tabIndex={0} role="region" aria-label={`Contenu de ${active}`} className="min-h-0 flex-1 overflow-auto bg-void p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-[#d9d9ec]">{files[active]}</pre>
      </div>
    </div>
  )
}

// « Même rendu partout »: the preview against every export (HubSpot module,
// page.html, each other platform), worked out once when the dialog opens.
function SameEverywhere({ tree, name }: { tree: ModuleTree; name: string }) {
  const differ = useMemo(() => {
    try {
      return exportDifferences(tree, name)
    } catch {
      return null
    }
    // Once per opening: the dialog shows the module as it was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (differ === null) return null
  return differ.length === 0 ? (
    <p role="status" className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#7ee2a8]/35 bg-[#7ee2a8]/5 px-2.5 py-1 text-xs text-[#7ee2a8] land:hidden">
      <Check className="size-3.5" aria-hidden /> Même rendu partout : textes, images et liens vérifiés dans les 9 exports.
    </p>
  ) : (
    <p role="status" className="mt-2 rounded-lg border border-pink/40 bg-pink/10 px-2.5 py-1 text-xs text-pink land:hidden">
      Rendu différent de l’aperçu dans : {differ.join(', ')}. Dis-le à Maily ou signale-le via « Laisser un commentaire ».
    </p>
  )
}
