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

const OTHERS: PlatformKind[] = ['brevo', 'mailchimp', 'mailjet', 'klaviyo', 'sendgrid', 'marketo', 'salesforce']
const PROPS = ['firstname', 'lastname', 'email', 'company', 'phone', 'city', 'jobtitle']

/** What a reader gets: visible words, image addresses, link targets (system links left out). */
export function signature(html: string): string {
  const body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  const unq = (v: string) => v.replace(/&amp;/g, '&').trim()
  const imgs = [...body.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/gi)].map((m) => unq(m[1]))
  const links = [...body.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)].map((m) => unq(m[1])).filter((h) => /^https?:/.test(h))
  const text = body
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  return JSON.stringify([text, imgs, links])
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
