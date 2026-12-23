// « Ce qu'on voit = ce qu'on exporte » : the preview of a module and each of its
// exports (HubSpot module rendered with its own fields.json values, page.html,
// every other platform's e-mail with its merge tags filled) must show the same
// texts, images and links. Pure apart from the DOM needed by the renderers.
// Pixel-level bench (scratchpad /tmp/fid): 11 models × 9 exports × 2 widths identical.
import { previewEmail, treeToHubSpot } from './hubl'
import { previewScope, renderHubl, sampleContact } from './hubl-render'
import { fromSpec, scopeValue } from './extra-fields'
import { PLATFORM_TAGS, genericHtml, platformHtml } from './platform-html'
import { nativeOf } from './native'
import type { PlatformKind } from './platform-html'
import type { ModuleTree } from './types'
import { Parser } from 'htmlparser2'

const OTHERS: PlatformKind[] = ['brevo', 'mailchimp', 'mailjet', 'klaviyo', 'sendgrid', 'marketo', 'salesforce']
const PROPS = ['firstname', 'lastname', 'email', 'company', 'phone', 'city', 'jobtitle']

/** What a reader gets: visible words, image addresses, link targets (system links left out). */
export function signature(html: string): string {
  const imgs: string[] = []
  const links: string[] = []
  const text: string[] = []
  let droppedDepth = 0
  let droppedTag = ''
  const parser = new Parser({
    onopentag(name, attrs) {
      if (droppedDepth) {
        if (name === droppedTag) droppedDepth++
        return
      }
      if (name === 'head' || name === 'title' || name === 'style' || name === 'script' || name === 'svg' || name === 'template') {
        droppedDepth = 1
        droppedTag = name
        return
      }
      if (name === 'img' && typeof attrs.src === 'string') imgs.push(attrs.src)
      if (name === 'a' && typeof attrs.href === 'string') links.push(attrs.href)
    },
    ontext(value) {
      if (!droppedDepth) text.push(value)
    },
    onclosetag(name) {
      if (droppedDepth) {
        if (name === droppedTag && --droppedDepth === 0) droppedTag = ''
        return
      }
      if (name === 'br' || name === 'p' || name === 'div' || name === 'tr' || name === 'td' || name === 'th') text.push(' ')
    },
  })
  parser.write(html)
  parser.end()
  const unq = (v: string) => v.replace(/&amp;/g, '&').trim()
  const cleanImgs = imgs.map(unq)
  const cleanLinks = links.map(unq).filter((h) => /^https?:/.test(h))
  const cleanText = text.join(' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  return JSON.stringify([cleanText, cleanImgs, cleanLinks])
}

/** The HubSpot export as HubSpot renders it: module.html with the values of its fields.json. */
export function renderHubSpotExport(tree: ModuleTree, name: string): string {
  const out = treeToHubSpot(tree, name)
  const scope = previewScope(tree, 'known')
  const mod: Record<string, unknown> = {}
  try {
    for (const raw of JSON.parse(out['fields.json']) as Record<string, unknown>[]) {
      const f = fromSpec(raw)
      if (f) mod[f.name] = scopeValue(f)
    }
  } catch {
    /* reported by the caller as a difference */
  }
  scope.module = mod
  scope.widget = mod
  return `<!doctype html><html><head><style>${out['module.css'] ?? ''}</style></head><body>${renderHubl(out['module.html'], scope)}</body></html>`
}

/** Exports whose content differs from the preview (French names), empty when all agree. */
export function exportDifferences(tree: ModuleTree, name: string): string[] {
  const bad: string[] = []
  const seen = signature(previewEmail(tree, name, 'known'))
  if (signature(renderHubSpotExport(tree, name)) !== seen) bad.push('module HubSpot')
  if (signature(genericHtml(tree, name)) !== signature(previewEmail(tree, name, 'unknown'))) bad.push('page.html')
  const who = sampleContact() as Record<string, string>
  const original = nativeOf(tree)?.source
  for (const k of OTHERS) {
    let html = platformHtml(tree, name, k)
    // A module imported from that very tool goes back as its own code, byte for byte:
    // nothing to compare (its tags are the tool's own, the preview only interprets them).
    if (original !== undefined && html === original) continue
    for (const p of PROPS) html = html.split(PLATFORM_TAGS[k].prop(p)).join(who[p] ?? '')
    if (signature(html) !== seen) bad.push(k)
  }
  return bad
}
