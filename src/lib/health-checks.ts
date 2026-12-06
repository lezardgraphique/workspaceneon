// Checks of the tool's own health (« Santé de l'outil », src/server/health.server.ts):
// the engine on a module with nested repeated groups, the sanitizer, and the
// coherence of a module's fields at every depth. Pure apart from DOMParser
// (the server provides it with happy-dom). Every function returns what went
// wrong, in French; an empty list means all is well.
import { treeToHubSpot, previewEmail } from './hubl'
import { prepareImport } from './import-repair'
import { inertHubl, sanitizeHtml } from './sanitize'
import { STARTERS } from './templates'
import type { ExtraField, Json, ModuleTree } from './types'

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const isObj = (v: unknown): v is { [k: string]: Json } => !!v && typeof v === 'object' && !Array.isArray(v)

/** Field definitions coherent at every depth: names valid and unique per level, groups with fields, values of the right shape. */
export function fieldProblems(fields: ExtraField[] | undefined, path = ''): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const f of fields ?? []) {
    const at = path ? `${path}.${f.name}` : f.name
    if (!NAME.test(f.name)) out.push(`nom de champ invalide : « ${at} »`)
    if (seen.has(f.name)) out.push(`champ en double : « ${at} »`)
    seen.add(f.name)
    if (f.type === 'group') {
      if (!f.children?.length) out.push(`groupe sans champ : « ${at} »`)
      else out.push(...fieldProblems(f.children, at))
    }
    const d = f.default
    if (d !== undefined && d !== null) {
      if (f.repeater && !Array.isArray(d)) out.push(`« ${at} » est répété mais sa valeur n'est pas une liste`)
      if (!f.repeater && f.type === 'group' && !isObj(d)) out.push(`« ${at} » est un groupe mais sa valeur n'en est pas un`)
      if (f.type === 'group' && f.children?.length) {
        const known = new Set(f.children.map((c) => c.name))
        const items = (Array.isArray(d) ? d : [d]).filter(isObj)
        // Every child of a group must find its place in each item (a missing key is fine: the default applies).
        const strange = [...new Set(items.flatMap((it) => Object.keys(it)).filter((k) => !known.has(k) && NAME.test(k)))]
        if (strange.length && items.length && strange.length === Object.keys(items[0]).length) out.push(`valeurs de « ${at} » sans rapport avec ses champs (${strange.slice(0, 3).join(', ')})`)
      }
    }
  }
  return out
}

/** Names of the fields at every depth (a.b.c), with the repeated ones marked []. */
export function fieldShape(fields: ExtraField[] | undefined, path = ''): string[] {
  return (fields ?? []).flatMap((f) => {
    const at = path ? `${path}.${f.name}` : f.name
    return [`${at}${f.repeater ? '[]' : ''}`, ...fieldShape(f.children, at)]
  })
}

const blank = (): ModuleTree => STARTERS.find((s) => s.key === 'blank')!.build()

// A HubSpot module with two levels of repeated groups, a choice compared after a filter,
// numbers (unit, range), a link, an image and a boolean: the hard cases of the import.
const NESTED_HTML = `<div class="offres">
{% set m = module %}
<h2>{{ m.title }}</h2>
{% for group in module.groups %}
  <h3 class="{{ 'big' if group.size|lower == 'big' }}">{{ group.heading }}</h3>
  {% for card in group.cards %}
    <div class="card" style="padding:{{ card.pad }}px">
      <img src="{{ card.image.src }}" alt="{{ card.image.alt }}" width="200">
      <p>{{ card.text }}</p>
      {% if card.show_cta %}<a href="{{ card.cta.url.href }}">{{ card.cta_label }}</a>{% endif %}
      {% for i in range(card.stars) %}★{% endfor %}
    </div>
  {% endfor %}
{% endfor %}
</div>`
const NESTED_FIELDS = [
  { name: 'title', label: 'Titre', type: 'text', required: false, locked: false, default: 'Nos offres' },
  {
    name: 'groups',
    label: 'Groupes',
    type: 'group',
    required: false,
    locked: false,
    occurrence: { min: 1 },
    default: [{ heading: 'Groupe santé', size: 'big', cards: [{ text: 'Carte santé', pad: 10, stars: 3, show_cta: true, cta_label: 'Réserver santé', cta: { url: { href: 'https://exemple.fr/sante', type: 'EXTERNAL' } }, image: { src: 'https://exemple.fr/sante.png', alt: 'santé', width: 200 } }] }],
    children: [
      { name: 'heading', label: 'Titre du groupe', type: 'text', required: false, locked: false },
      { name: 'size', label: 'Taille', type: 'choice', required: false, locked: false, choices: [['big', 'Grand'], ['small', 'Petit']], display: 'select', multiple: false },
      {
        name: 'cards',
        label: 'Cartes',
        type: 'group',
        required: false,
        locked: false,
        occurrence: {},
        children: [
          { name: 'text', label: 'Texte', type: 'text', required: false, locked: false },
          { name: 'pad', label: 'Marge', type: 'number', required: false, locked: false },
          { name: 'stars', label: 'Étoiles', type: 'number', required: false, locked: false },
          { name: 'show_cta', label: 'Bouton', type: 'boolean', required: false, locked: false },
          { name: 'cta_label', label: 'Libellé', type: 'text', required: false, locked: false },
          { name: 'cta', label: 'Lien', type: 'link', required: false, locked: false },
          { name: 'image', label: 'Image', type: 'image', required: false, locked: false },
        ],
      },
    ],
  },
]
const NESTED_SHAPE = ['title', 'groups[]', 'groups.heading', 'groups.size', 'groups.cards[]', 'groups.cards.text', 'groups.cards.pad', 'groups.cards.stars', 'groups.cards.show_cta', 'groups.cards.cta_label', 'groups.cards.cta', 'groups.cards.image']

/** Import → preview → export → import again of a module with nested repeated groups. */
export function nestedFieldsProblems(): string[] {
  const out: string[] = []
  const fieldsJson = JSON.stringify(NESTED_FIELDS)
  const a = prepareImport({ html: NESTED_HTML, fieldsJson }, blank())
  if (!a.ok) return [`module à groupes imbriqués non importé (${a.error})`]
  const shape = fieldShape(a.tree.fields)
  const missing = NESTED_SHAPE.filter((s) => !shape.includes(s))
  if (missing.length) out.push(`champs imbriqués perdus à l'import : ${missing.join(', ')}`)
  out.push(...fieldProblems(a.tree.fields))
  const preview = previewEmail(a.tree, 'sante')
  const shown = ['Nos offres', 'Groupe santé', 'Carte santé', 'https://exemple.fr/sante.png', '★★★', 'Réserver santé'].filter((t) => !preview.includes(t))
  if (shown.length) out.push(`aperçu : valeurs imbriquées absentes (${shown.join(', ')})`)
  const files = treeToHubSpot(a.tree, 'sante')
  let exported: unknown
  try {
    exported = JSON.parse(files['fields.json'])
  } catch {
    return [...out, 'fields.json exporté illisible']
  }
  if (JSON.stringify(exported) !== JSON.stringify(NESTED_FIELDS)) out.push('fields.json exporté différent de celui importé')
  const b = prepareImport({ html: files['module.html'], fieldsJson: files['fields.json'] }, blank())
  if (!b.ok) out.push(`réimport de l'export impossible (${b.error})`)
  else if (JSON.stringify(fieldShape(b.tree.fields)) !== JSON.stringify(shape)) out.push('réimport de l’export : champs différents')
  // Without a fields.json, the types guessed from the code alone.
  const c = prepareImport({ html: NESTED_HTML }, blank())
  if (!c.ok) out.push(`import sans fields.json impossible (${c.error})`)
  else {
    const typed = new Map<string, string>()
    const walk = (fs: ExtraField[] | undefined, p = '') => (fs ?? []).forEach((f) => (typed.set(p + f.name, f.hsType ?? f.type), walk(f.children, `${p}${f.name}.`)))
    walk(c.tree.fields)
    const want: [string, string][] = [['groups.size', 'choice'], ['groups.cards.pad', 'number'], ['groups.cards.stars', 'number'], ['groups.cards.show_cta', 'boolean'], ['groups.cards.cta', 'link'], ['groups.cards.image', 'image']]
    const wrong = want.filter(([k, t]) => typed.get(k) !== t).map(([k, t]) => `${k} (${typed.get(k) ?? 'absent'} au lieu de ${t})`)
    if (wrong.length) out.push(`types devinés sans fields.json : ${wrong.join(', ')}`)
  }
  return out
}

/** The sanitizer still removes what could run code in the app. */
export function sanitizerProblems(): string[] {
  const out: string[] = []
  const html = sanitizeHtml(
    `<p onclick="alert(1)">a</p><img src="x" onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">b</a><iframe src="https://exemple.fr"></iframe><svg onload="alert(1)"></svg><p style="background:url(javascript:alert(1))">c</p>{{ module.titre }}`,
  )
  if (/onclick|onerror|onload/i.test(html)) out.push('attributs on… non retirés')
  if (/<script|<iframe|<svg/i.test(html)) out.push('balises dangereuses non retirées')
  if (/javascript:/i.test(html)) out.push('adresses javascript: non retirées')
  if (!html.includes('{{ module.titre }}')) out.push('variable HuBL perdue')
  if (/\ssrc="\{\{/.test(inertHubl('<img src="{{ pic.src }}">'))) out.push('adresse d’image en HuBL encore demandée au site')
  return out
}
