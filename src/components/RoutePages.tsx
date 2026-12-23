import { Link, useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'

import { Maily } from '@/components/Maily'

// Pages of the router itself: an unknown address, and an error while a page
// loads. Same look as the app, in French, with a way back (no raw « Not Found »).
function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="contenu" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-void px-6 text-center text-white">
      <Maily size={120} mood="thinking" decorative />
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      {children}
    </main>
  )
}

export function NotFoundPage() {
  return (
    <Frame title="Page introuvable">
      <p className="max-w-md text-sm text-[#b4b4cc]">Cette adresse ne mène nulle part. Le module a peut-être été supprimé, ou le lien est incomplet.</p>
      <Link to="/" className="rounded-lg bg-pink-fill px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110">
        Retour à mes modules
      </Link>
    </Frame>
  )
}

export function RouteErrorPage({ error }: ErrorComponentProps) {
  const router = useRouter()
  return (
    <Frame title="Un souci est survenu">
      <p className="max-w-md text-sm text-[#b4b4cc]">La page n’a pas pu s’afficher. Réessaie ; si ça recommence, signale-le via « Laisser un commentaire ».</p>
      {error instanceof Error && error.message && <p className="max-w-md font-mono text-xs text-mute">{error.message.slice(0, 200)}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => void router.invalidate()} className="rounded-lg bg-pink-fill px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110">
          Réessayer
        </button>
        <Link to="/" className="rounded-lg border border-line px-5 py-2.5 text-sm text-white hover:border-cyan">
          Retour à mes modules
        </Link>
      </div>
    </Frame>
  )
}
