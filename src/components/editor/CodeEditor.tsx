import { useEffect, useMemo, useRef } from 'react'

import { esc } from '@/lib/hubl'
import { sanitizeHtml } from '@/lib/sanitize'

const TOKEN = /(\{#[\s\S]*?#\}|<!--[\s\S]*?--!?>)|(\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\})|(<\/?[a-zA-Z][^>]*>?)/g

function highlightTag(tag: string) {
  const m = /^(<\/?)([a-zA-Z][\w-]*)([\s\S]*?)(\/?>)?$/.exec(tag)
  if (!m) return esc(tag)
  const [, open, name, rest, close = ''] = m
  const attrs = esc(rest).replace(/([\w:-]+)(\s*=\s*)(&quot;[\s\S]*?&quot;|'[^']*')?/g, (_a, n, eq, v = '') => {
    const cls = n === 'data-neon' ? 'hl-neon' : 'hl-attr'
    const val = v ? `<span class="${n === 'data-neon' ? 'hl-neon' : 'hl-val'}">${v}</span>` : ''
    return `<span class="${cls}">${n}</span>${eq}${val}`
  })
  return `<span class="hl-tag">${esc(open)}${name}</span>${attrs}<span class="hl-tag">${esc(close)}</span>`
}

export function highlight(code: string) {
  let out = ''
  let last = 0
  for (const m of code.matchAll(TOKEN)) {
    out += esc(code.slice(last, m.index))
    if (m[1]) out += `<span class="hl-comment">${esc(m[1])}</span>`
    else if (m[2]) out += `<span class="hl-hubl">${esc(m[2])}</span>`
    else out += highlightTag(m[3])
    last = m.index + m[0].length
  }
  return out + esc(code.slice(last))
}

export function CodeEditor({
  value,
  onChange,
  jump,
}: {
  value: string
  onChange: (v: string) => void
  // Select a line (1-based); `n` changes on every request so the same line can be asked twice.
  jump?: { line: number; n: number }
}) {
  const preRef = useRef<HTMLPreElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const ta = taRef.current
    if (!jump || !ta) return
    const lines = value.split('\n')
    const idx = Math.min(Math.max(jump.line, 1), lines.length) - 1
    const start = lines.slice(0, idx).reduce((n, l) => n + l.length + 1, 0)
    ta.focus()
    ta.setSelectionRange(start, start + lines[idx].length)
    // Lines wrap, so the line's height comes from the highlighted copy: a marker
    // put at its start gives its exact position.
    const pre = preRef.current
    let top = idx * (parseFloat(getComputedStyle(ta).lineHeight) || 20)
    if (pre) {
      const probe = document.createElement('pre')
      probe.className = pre.className
      probe.style.cssText = `position:absolute;visibility:hidden;inset:0;height:auto;width:${pre.clientWidth}px`
      probe.textContent = value.slice(0, start)
      const mark = document.createElement('span')
      mark.textContent = '\u200b'
      probe.appendChild(mark)
      pre.parentElement?.appendChild(probe)
      top = mark.offsetTop - parseFloat(getComputedStyle(probe).paddingTop || '0')
      probe.remove()
    }
    ta.scrollTop = Math.max(0, top - ta.clientHeight / 3)
    if (pre) pre.scrollTop = ta.scrollTop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n])

  const html = useMemo(() => sanitizeHtml(highlight(value)) + '\n ', [value])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const ta = e.currentTarget
    const { selectionStart: s, selectionEnd: end } = ta
    const next = value.slice(0, s) + '  ' + value.slice(end)
    onChange(next)
    requestAnimationFrame(() => ta.setSelectionRange(s + 2, s + 2))
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-void">
      <pre
        ref={preRef}
        aria-hidden="true"
        className="code-layer pointer-events-none absolute inset-0 overflow-hidden text-[#d9d9ec]"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (!preRef.current) return
          preRef.current.scrollTop = e.currentTarget.scrollTop
          preRef.current.scrollLeft = e.currentTarget.scrollLeft
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-label="Code du module"
        className="code-layer absolute inset-0 h-full w-full resize-none overflow-y-auto overscroll-contain bg-transparent text-transparent caret-pink outline-none selection:bg-pink/30"
      />
    </div>
  )
}
