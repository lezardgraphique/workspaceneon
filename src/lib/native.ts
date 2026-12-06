// Code of another e-mail tool (Mailchimp, Brevo, Klaviyo, MJML, Marketo,
// Salesforce AMPscript, Mailjet, Handlebars, Shopify, SendGrid…) kept in its own syntax.
//
// The import converts it to HuBL for the preview only (foreign-syntax.ts): the
// module keeps the original text in `ModuleTree.native`, the export gives it back
// byte for byte, and the Code tab edits that original (each change is converted
// again for the preview). `sig` is the fingerprint of the converted template the
// module was built from: once the template is changed another way (Maily, the
// tool's own code), the original no longer describes the module and is ignored.

import { keptTemplate } from './template-params'
import type { ModuleTree } from './types'

/** platform: tool recognised at import · source: the code exactly as given · sig: fingerprint() of the converted template. */
export type NativeCode = NonNullable<ModuleTree['native']>

/** FNV-1a 32 bits, hex: enough to tell whether the template changed since. */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'modele'

/** File name of the original code in the export: `mailchimp.html`, `template.mjml`… */
export function nativeFileName(platform: string): string {
  if (platform === 'MJML') return 'template.mjml'
  if (platform === 'AMPscript') return 'salesforce-ampscript.html'
  return `${slug(platform)}.html`
}

/** The original code of the module while it still describes it, else null. */
export function nativeOf(tree: ModuleTree): (NativeCode & { file: string }) | null {
  const n = tree.native
  if (!n || typeof n.source !== 'string' || !n.source) return null
  const kept = keptTemplate(tree)
  if (!kept || fingerprint(kept.source ?? '') !== n.sig) return null
  return { ...n, file: nativeFileName(n.platform) }
}

/** Main tool of a conversion (Brevo / Klaviyo first: their Liquid is theirs). */
export function mainPlatform(platforms: string[], code = ''): string | null {
  if (!platforms.length) return null
  // Klaviyo's Liquid: its own tags and data roots.
  if (platforms.includes('Liquid') && /\{%-?\s*(?:unsubscribe|manage_preferences|web_view)\b|\{\{\s*(?:person|event|organization)\./.test(code)) return 'Klaviyo'
  for (const p of ['Brevo', 'Klaviyo', 'Shopify', 'SendGrid', 'MJML', 'Marketo', 'AMPscript', 'Mailchimp', 'Mailjet', 'Handlebars', 'Liquid']) if (platforms.includes(p)) return p
  return platforms[0]
}
