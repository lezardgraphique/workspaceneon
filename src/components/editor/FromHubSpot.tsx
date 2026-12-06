import { useEffect, useState } from 'react'
import { ChevronLeft, Folder, Loader2, Package } from 'lucide-react'

import { hubspotList, hubspotReadModule, integrationsOverview } from '@/server/integrations.functions'

// « Depuis HubSpot » in the import window (when HubSpot is connected, Mon
// compte › Connexions): browse the Design Manager and fill the zones with a
// module's own files, so nothing has to be copied by hand.

export interface HubSpotFiles {
  'module.html'?: string
  'module.css'?: string
  'fields.json'?: string
  'meta.json'?: string
  'module.js'?: string
}

export function FromHubSpot({ onFiles }: { onFiles: (files: HubSpotFiles, path: string) => void }) {
  const [root, setRoot] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [folder, setFolder] = useState('')
  const [list, setList] = useState<{ folders: string[]; modules: string[] } | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    integrationsOverview()
      .then((o) => setRoot(o.hubspot?.folder ?? null))
      .catch(() => setRoot(null))
  }, [])

  const browse = async (at: string) => {
    setError('')
    setBusy('list')
    try {
      const r = await hubspotList({ data: { folder: at } })
      setFolder(r.folder)
      setList({ folders: r.folders, modules: r.modules })
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Lecture du Design Manager impossible.')
    } finally {
      setBusy('')
    }
  }
  const pick = async (name: string) => {
    setError('')
    setBusy(name)
    try {
      const path = `${folder}/${name}`
      onFiles(await hubspotReadModule({ data: { path } }), path)
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Lecture du module impossible.')
    } finally {
      setBusy('')
    }
  }

  if (!root) return null
  const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : ''

  return (
    <div className="rounded-md border border-line p-3 text-sm">
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true)
            void browse(root)
          }}
          className="inline-flex items-center gap-2 text-cyan underline hover:text-white"
        >
          <Package className="size-4" /> Depuis HubSpot : choisir un module du Design Manager
        </button>
      ) : (
        <div className="space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void browse(folder)
            }}
            className="flex gap-2"
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">Dossier du Design Manager</span>
              <input value={folder} onChange={(e) => setFolder(e.target.value)} className="w-full rounded-md border border-line bg-void px-2 py-1.5 font-mono text-xs text-white focus:border-cyan focus:outline-none" />
            </label>
            <button type="submit" className="shrink-0 rounded-md border border-cyan/60 px-2 text-xs text-cyan hover:bg-cyan/10">
              Ouvrir
            </button>
          </form>
          {busy === 'list' ? (
            <p className="flex items-center gap-2 text-xs text-mute">
              <Loader2 className="size-3.5 animate-spin" /> Lecture…
            </p>
          ) : (
            list && (
              <ul className="max-h-48 space-y-0.5 overflow-y-auto">
                {parent && (
                  <li>
                    <button type="button" onClick={() => void browse(parent)} className="inline-flex items-center gap-1.5 text-xs text-mute hover:text-white">
                      <ChevronLeft className="size-3.5" /> {parent}
                    </button>
                  </li>
                )}
                {list.folders.map((f) => (
                  <li key={f}>
                    <button type="button" onClick={() => void browse(`${folder}/${f}`)} className="inline-flex items-center gap-1.5 text-xs hover:text-cyan">
                      <Folder className="size-3.5 text-mute" /> {f}
                    </button>
                  </li>
                ))}
                {list.modules.map((m) => (
                  <li key={m}>
                    <button type="button" disabled={!!busy} onClick={() => void pick(m)} className="inline-flex items-center gap-1.5 text-xs text-white hover:text-cyan disabled:opacity-60">
                      {busy === m ? <Loader2 className="size-3.5 animate-spin" /> : <Package className="size-3.5 text-violet" />} {m.replace(/\.module$/, '')}
                    </button>
                  </li>
                ))}
                {!list.folders.length && !list.modules.length && <li className="text-xs text-mute">Dossier vide ou introuvable.</li>}
              </ul>
            )
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-pink">
          {error}
        </p>
      )}
    </div>
  )
}
