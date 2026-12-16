// HTML of a module for a platform other than HubSpot (Brevo, Mailchimp…).
// Those platforms don't run HuBL, so the module's logic is resolved with its
// field values (like the preview), and what depends on the recipient becomes
// the platform's own merge tags: `{{ contact.firstname }}` → `*|FNAME|*` on
// Mailchimp, `{{ contact.FIRSTNAME }}` on Brevo… System links (unsubscribe,
// web version, preferences) become the platform's tags too. Needs a DOM
// (browser, or withDom on the server).
import { standaloneEmail } from './hubl'
import { interpretTree, previewScope } from './hubl-render'
import { nativeOf } from './native'
import type { ModuleTree } from './types'

export type PlatformKind = 'brevo' | 'mailchimp' | 'mailjet' | 'klaviyo' | 'sendgrid' | 'marketo' | 'salesforce' | 'shopify'

interface Tags {
  /** Merge tag for a contact property (HubSpot's internal name, lower case). */
  prop: (name: string) => string
  unsubscribe: string
  view: string
  preferences: string
}

// HubSpot property → common name used by each platform.
const NAMES: Record<string, { up: string; snake: string; marketo: string; label: string }> = {
  firstname: { up: 'FIRSTNAME', snake: 'first_name', marketo: 'First Name', label: 'FirstName' },
  lastname: { up: 'LASTNAME', snake: 'last_name', marketo: 'Last Name', label: 'LastName' },
  email: { up: 'EMAIL', snake: 'email', marketo: 'Email Address', label: 'EmailAddr' },
  company: { up: 'COMPANY', snake: 'organization', marketo: 'Company', label: 'Company' },
  phone: { up: 'PHONE', snake: 'phone_number', marketo: 'Phone Number', label: 'Phone' },
  city: { up: 'CITY', snake: 'city', marketo: 'City', label: 'City' },
  jobtitle: { up: 'JOBTITLE', snake: 'title', marketo: 'Job Title', label: 'JobTitle' },
}
const known = (p: string) => NAMES[p.toLowerCase()]
const upper = (p: string) => known(p)?.up ?? p.toUpperCase().replace(/[^A-Z0-9_]/g, '_')
const snake = (p: string) => known(p)?.snake ?? p.toLowerCase().replace(/[^a-z0-9_]/g, '_')

const MAILCHIMP: Record<string, string> = { FIRSTNAME: 'FNAME', LASTNAME: 'LNAME', EMAIL: 'EMAIL', PHONE: 'PHONE', COMPANY: 'COMPANY' }

export const PLATFORM_TAGS: Record<PlatformKind, Tags> = {
  brevo: { prop: (p) => `{{ contact.${upper(p)} }}`, unsubscribe: '{{ unsubscribe }}', view: '{{ mirror }}', preferences: '{{ update_profile }}' },
  mailchimp: { prop: (p) => `*|${MAILCHIMP[upper(p)] ?? upper(p).slice(0, 10)}|*`, unsubscribe: '*|UNSUB|*', view: '*|ARCHIVE|*', preferences: '*|UPDATE_PROFILE|*' },
  mailjet: { prop: (p) => (p.toLowerCase() === 'email' ? '[[EMAIL_TO]]' : `[[data:${p.toLowerCase()}:""]]`), unsubscribe: '[[UNSUB_LINK_FR]]', view: '[[PERMALINK]]', preferences: '[[UNSUB_LINK_FR]]' },
  klaviyo: { prop: (p) => `{{ ${snake(p)}|default:'' }}`, unsubscribe: '{% unsubscribe_url %}', view: '{% web_view_url %}', preferences: '{% manage_preferences_url %}' },
  sendgrid: { prop: (p) => `{{${p.toLowerCase()}}}`, unsubscribe: '{{{unsubscribe}}}', view: '#', preferences: '{{{unsubscribe_preferences}}}' },
  marketo: { prop: (p) => `{{lead.${known(p)?.marketo ?? p}:default=}}`, unsubscribe: '{{system.unsubscribeLink}}', view: '{{system.viewAsWebpageLink}}', preferences: '{{system.unsubscribeLink}}' },
  salesforce: { prop: (p) => `%%${known(p)?.label ?? p}%%`, unsubscribe: '%%unsub_center_url%%', view: '%%view_email_url%%', preferences: '%%profile_center_url%%' },
  shopify: { prop: (p) => (p.toLowerCase() === 'company' ? '{{ customer.default_address.company }}' : `{{ customer.${snake(p) === 'phone_number' ? 'phone' : snake(p)} }}`), unsubscribe: '#', view: '#', preferences: '#' },
}

// Tools whose own code, kept at import (`ModuleTree.native`), goes back to them as written.
const NATIVE: Record<PlatformKind, string[]> = {
  brevo: ['Brevo'],
  mailchimp: ['Mailchimp'],
  mailjet: ['Mailjet'],
  klaviyo: ['Klaviyo'],
  sendgrid: ['SendGrid', 'Handlebars'],
  marketo: ['Marketo'],
  salesforce: ['AMPscript'],
  shopify: ['Shopify', 'Liquid'],
}

/**
 * The module as a complete e-mail (or, for Shopify, the body only) for `kind`.
 * A module imported from that very tool and not changed since is sent back as
 * its original code, byte for byte.
 */
export function platformHtml(tree: ModuleTree, name: string, kind: PlatformKind): string {
  const native = nativeOf(tree)
  if (native && NATIVE[kind].includes(native.platform)) return native.source
  const tags = PLATFORM_TAGS[kind]
  const scope = previewScope(tree, 'unknown')
  scope.contact = new Proxy({} as Record<string, string>, {
    get: (_t, k) => (typeof k === 'string' && /^[A-Za-z][\w]{0,60}$/.test(k) ? tags.prop(k) : undefined),
    has: () => true,
  })
  scope.unsubscribe_link = tags.unsubscribe
  scope.unsubscribe_link_all = tags.unsubscribe
  scope.view_as_page_url = tags.view
  scope.subscription_preference_url = tags.preferences
  const html = standaloneEmail(interpretTree(tree, scope), name)
  if (kind !== 'shopify') return html
  // A theme snippet: the module's markup and its styles, no document around it.
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? html
  return `${style.trim() ? `<style>${style}</style>\n` : ''}${body.trim()}\n`
}

/**
 * page.html of the export: the module as a finished e-mail / web page, for any
 * tool. The logic is resolved with the field values, the recipient is unknown
 * (texts fall back to their defaults: no personal data, not even the signed-in
 * person's name) and system links stay `#` to be set in the destination tool.
 */
export function genericHtml(tree: ModuleTree, name: string): string {
  return standaloneEmail(interpretTree(tree, previewScope(tree, 'unknown')), name)
}
