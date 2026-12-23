// Contrôle de l’import (pnpm test, CI) : chaque format accepté donne un aperçu lisible, sans code
// affiché comme texte, des exports identiques à l’aperçu, et un module HubSpot ressort identique.

import { prepareDom, withDom } from '../src/server/mcp/engine.server'
import { prepareImport } from '../src/lib/import-repair'
import { previewEmail, treeToHubSpot } from '../src/lib/hubl'
import { STARTERS } from '../src/lib/templates'
const blankModule = () => STARTERS.find((s) => s.key === 'blank')!.build()
import { signature } from '../src/lib/export-check'
import { exportDifferences } from '../src/lib/export-check'
import { nativeOf } from '../src/lib/native'

const HS_HTML = `{% set bg = module.style.bg_color.color|default("#ffffff") %}
<table width="100%" cellpadding="0" cellspacing="0" style="background:{{ bg }}"><tr><td style="padding:24px">
<h2 style="margin:0 0 8px">{{ module.titre }}</h2>
{{ module.texte }}
{% if module.afficher_bouton %}<a href="{{ module.lien.url.href }}" style="background:#d81b7f;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">{{ module.bouton }}</a>{% endif %}
{% for c in module.cartes %}<p><strong>{{ c.nom }}</strong> — {{ c.prix }} €</p>{% endfor %}
</td></tr></table>`
const HS_FIELDS = JSON.stringify([
  { name: 'titre', label: 'Titre', type: 'text', default: 'Bonjour' },
  { name: 'texte', label: 'Texte', type: 'richtext', default: '<p>Un texte riche</p>' },
  { name: 'afficher_bouton', label: 'Afficher le bouton', type: 'boolean', default: true },
  { name: 'bouton', label: 'Bouton', type: 'text', default: 'Découvrir' },
  { name: 'lien', label: 'Lien', type: 'link', default: { url: { href: 'https://exemple.fr', type: 'EXTERNAL' }, open_in_new_tab: false } },
  { name: 'cartes', label: 'Cartes', type: 'group', occurrence: { min: 1, max: 6, default: 2 }, children: [{ name: 'nom', label: 'Nom', type: 'text', default: 'Produit' }, { name: 'prix', label: 'Prix', type: 'number', default: 10 }], default: [{ nom: 'A', prix: 10 }, { nom: 'B', prix: 20 }] },
  { name: 'style', label: 'Style', type: 'group', tab: 'STYLE', children: [{ name: 'bg_color', label: 'Fond', type: 'color', default: { color: '#ffffff', opacity: 100 } }], default: { bg_color: { color: '#ffffff', opacity: 100 } } },
], null, 2)

const cases: { id: string; input: any; hubspot?: boolean }[] = [
  { id: 'hubspot+fields', input: { html: HS_HTML, fieldsJson: HS_FIELDS }, hubspot: true },
  { id: 'hubspot sans fields', input: { html: HS_HTML } },
  { id: 'html simple', input: { html: '<h1>Titre</h1><p>Texte <a href="https://x.fr">lien</a></p><img src="https://x.fr/a.png" alt="a" width="300"><a href="https://x.fr/b" style="background:#f06;color:#fff;padding:10px 20px;display:inline-block">Bouton</a>' } },
  { id: 'html cassé', input: { html: '<table><tr><td><h2>Promo<p>Texte sans fin <b>gras<td>cellule</table>' } },
  { id: 'mailchimp', input: { html: '<h1>Bonjour *|FNAME|*</h1>*|IF:COMPANY|*<p>Chez *|COMPANY|*</p>*|END:IF|*<a href="*|UNSUB|*">Se désinscrire</a>' } },
  { id: 'mjml', input: { html: '<mjml><mj-body><mj-section><mj-column><mj-text>Bonjour MJML</mj-text><mj-button href="https://x.fr">Go</mj-button></mj-column></mj-section></mj-body></mjml>' } },
  { id: 'liquid', input: { html: '{% assign n = customer.first_name %}<h2>Salut {{ n | default: "toi" }}</h2>{% for p in products limit:2 %}<p>{{ p.title }}</p>{% endfor %}' } },
  { id: 'handlebars', input: { html: '<h2>Hello {{first_name}}</h2>{{#if vip}}<p>VIP</p>{{/if}}{{#each items}}<p>{{this.name}}</p>{{/each}}<a href="{{{unsubscribe}}}">unsub</a>' } },
  { id: 'brevo', input: { html: '<p>Bonjour {{ contact.PRENOM }}</p><a href="{{ unsubscribe }}">Désinscription</a>' } },
  { id: 'ampscript', input: { html: '%%[ SET @p = AttributeValue("FirstName") ]%%<p>Bonjour %%=v(@p)=%%</p><a href="%%unsub_center_url%%">x</a>' } },
  { id: 'markdown fence', input: { html: 'Voici le code :\n```html\n<h2>Dans une fence</h2><p>ok</p>\n```\nMerci' } },
  { id: 'html échappé', input: { html: '&lt;h2&gt;Échappé&lt;/h2&gt;&lt;p&gt;ok&lt;/p&gt;' } },
  { id: 'fields seuls', input: { html: '', fieldsJson: HS_FIELDS } },
  { id: 'json contentful', input: { html: '', other: JSON.stringify({ name: 'Article', fields: [{ id: 'title', name: 'Titre', type: 'Symbol' }, { id: 'body', name: 'Corps', type: 'Text' }, { id: 'hero', name: 'Image', type: 'Link', linkType: 'Asset' }] }) } },
  { id: 'vide', input: { html: '' } },
  { id: 'énorme', input: { html: '<p>' + 'x'.repeat(300000) + '</p>' } },
]

await prepareDom()
let bad = 0
withDom(() => {
  for (const c of cases) {
    let line = ''
    try {
      const r = prepareImport(c.input, blankModule())
      if (!r.ok) { line = `refusé : ${r.error}`; if (!['vide'].includes(c.id)) bad++ }
      else {
        const prev = previewEmail(r.tree, 'test', 'known')
        const [text] = JSON.parse(signature(prev))
        const leaks = (text.match(/\{\{|\{%|\*\|[A-Z]|%%|<mj-|\[\[/g) ?? []).length
        const diff = exportDifferences(r.tree, 'test')
        let hs = ''
        if (c.hubspot) {
          const out = treeToHubSpot(r.tree, 'test')
          const same = out['module.html'].trim() === c.input.html.trim()
          const fj = JSON.stringify(JSON.parse(out['fields.json'])) === JSON.stringify(JSON.parse(c.input.fieldsJson))
          hs = ` | html identique:${same} fields identiques:${fj}`
          if (!same || !fj) bad++
        }
        const nat = nativeOf(r.tree)
        if (leaks || diff.length || text.length < 3) bad++
        line = `ok · texte « ${text.slice(0, 60)} » · code visible:${leaks} · exports≠:${diff.join(',') || 0}${nat ? ` · natif:${nat.platform}` : ''}${hs}`
      }
    } catch (e: any) { line = `EXCEPTION ${e.message?.slice(0, 120)}`; bad++ }
    console.log(c.id.padEnd(20), line)
  }
})
console.log('anomalies:', bad)
if (bad) process.exit(1)
