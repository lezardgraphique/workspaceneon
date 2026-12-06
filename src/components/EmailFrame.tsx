import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { inertHubl } from '@/lib/sanitize'

// Renders a full email HTML document in a sandboxed iframe (no scripts), sized
// to its content and scaled down to fit its container when it is narrower
// than the simulated screen (`width`). Used by the client tests, the module
// preview page and the library thumbnails.
export function EmailFrame({
  html,
  width,
  maxHeight,
  interactive,
  pickable,
  onDocument,
  title,
}: {
  html: string
  width: number
  /** Crops the content (unscaled px), for thumbnails. */
  maxHeight?: number
  /** Links open in a new tab; otherwise the frame ignores the pointer. */
  interactive?: boolean
  /** The frame receives the pointer (clicks are handled by the parent through `onDocument`). */
  pickable?: boolean
  /** Called each time the document has loaded (same origin: the parent may read and listen to it). */
  onDocument?: (doc: Document) => void
  title: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [boxWidth, setBoxWidth] = useState(width)
  const [height, setHeight] = useState(maxHeight ?? 480)
  // An image address still in HuBL (a loop left uninterpreted…) would be
  // requested as a page of the app (/editor/{{ pic.src }}): kept aside instead.
  const srcDoc = useMemo(() => inertHubl(html), [html])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth))
    ro.observe(el)
    setBoxWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  // Follow the content height (images load after the document).
  const cleanup = useRef<() => void>(() => {})
  const handled = useRef<Document | null>(null)
  const onLoad = () => {
    const doc = frame.current?.contentDocument
    if (!doc?.body || handled.current === doc) return
    cleanup.current()
    handled.current = doc
    onDocument?.(doc)
    // body, not documentElement: the latter never gets smaller than the frame.
    const measure = () => setHeight(Math.max(40, doc.body.scrollHeight))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(doc.body)
    cleanup.current = () => ro.disconnect()
  }
  useEffect(() => () => cleanup.current(), [])
  // The load event can come before React listens (a frame shown already loaded):
  // measure anyway once the document is there, so the frame never keeps its
  // starting height around a short module.
  useEffect(() => {
    let tries = 0
    const t = setInterval(() => {
      const doc = frame.current?.contentDocument
      if (doc?.readyState === 'complete' && doc.body?.childNodes.length) {
        clearInterval(t)
        onLoad()
      } else if (++tries > 40) clearInterval(t)
    }, 50)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcDoc])

  const scale = Math.min(1, boxWidth / width)
  const shown = maxHeight ? Math.min(height, maxHeight) : height

  return (
    <div ref={box} className="w-full overflow-hidden" style={{ height: shown * scale }}>
      <iframe
        ref={frame}
        title={title}
        srcDoc={srcDoc}
        onLoad={onLoad}
        loading="lazy"
        sandbox={interactive ? 'allow-same-origin allow-popups allow-popups-to-escape-sandbox' : 'allow-same-origin'}
        tabIndex={interactive ? undefined : -1}
        style={{
          width,
          height: shown,
          border: 0,
          display: 'block',
          transform: scale < 1 ? `scale(${scale})` : undefined,
          transformOrigin: '0 0',
          pointerEvents: interactive || pickable ? undefined : 'none',
          // Centre when the screen is narrower than the container.
          marginInline: scale === 1 ? 'auto' : undefined,
        }}
      />
    </div>
  )
}
