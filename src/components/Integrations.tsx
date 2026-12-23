import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Copy, Loader2, Plug, Send, Trash2, Webhook } from 'lucide-react'
import { NO_FILL } from '@/lib/mask'

import {
  addWebhook,
  connectHubspot,
  connectPlatform,
  disconnectHubspot,
  disconnectPlatform,
  integrationsOverview,
  removeWebhook,
  setHubspotFolder,
  testWebhook,
  toggleWebhook,
} from '@/server/integrations.functions'
import type { IntegrationsOverview, PlatformInfo, WebhookInfo } from '@/server/integrations.functions'

// « Connexions » (account page): the connectors on offer (`Connectors`), the
// publishing platform (HubSpot today: publish modules into the Design Manager,
// read them back into the import window) and outgoing webhooks (Zapier, Make,
// n8n…). Copy stays platform-neutral outside the platform's own card. Keys are
// sent once and never shown again. No placeholder in any field (nothing hinted).

const field =
  'w-full rounded-md border border-line bg-void px-3 py-2.5 text-base text-white placeholder:text-mute focus:border-cyan focus:outline-none lg:text-sm'
const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message && !/fetch|network|\d{3}/i.test(e.message.slice(0, 12)) ? e.message : fallback)

export function Integrations() {
  const [data, setData] = useState<IntegrationsOverview | null>(null)
  const [error, setError] = useState('')
  const load = () =>
    integrationsOverview()
      .then(setData)
      .catch(() => setError('Impossible de charger tes connexions pour le moment.'))
  useEffect(() => {
    void load()
  }, [])

  return (
    <section id="connexions" aria-labelledby="connexions-titre" className="space-y-6 rounded-xl border border-line bg-panel/80 p-6">
      <h2 id="connexions-titre" className="flex items-center gap-2 font-display text-lg font-semibold">
        <Plug className="size-5 text-cyan" /> Plateformes et automatisations
      </h2>
      <p className="text-sm text-mute">
        Relie l’outil à tes plateformes : publie un module directement dans ta plateforme d’e-mailing ou ton CMS, récupère ceux qui y
        sont déjà, et préviens tes outils d’automatisation quand un module change. Les clés sont chiffrées et ne sont plus jamais affichées.
      </p>
      <Connectors />
      {error && (
        <p role="alert" className="rounded-md border border-pink/40 bg-pink/10 px-3 py-2 text-sm text-pink">
          {error}
        </p>
      )}
      {!data && !error ? (
        <p className="flex items-center gap-2 text-sm text-mute">
          <Loader2 className="size-4 animate-spin" /> Chargement…
        </p>
      ) : data ? (
        <>
          <HubSpotCard data={data} reload={load} />
          <OtherPlatforms data={data} reload={load} />
          <Webhooks data={data} reload={load} />
        </>
      ) : null}
    </section>
  )
}

// What can be connected, and how. Only real routes: the platform card and the
// webhooks below, and the MCP section for AI assistants.
const CONNECTORS: { kind: string; names: string; how: string; href: string }[] = [
  { kind: 'Plateforme e-mail et CMS', names: 'HubSpot', how: 'Publier et importer des modules', href: '#plateforme' },
  { kind: 'Plateformes d’e-mailing', names: 'Brevo, Mailchimp, Mailjet, Klaviyo, SendGrid, Marketo, Salesforce Marketing Cloud', how: 'Publier un module comme modèle d’e-mail', href: '#autres-plateformes' },
  { kind: 'Boutique', names: 'Shopify', how: 'Publier un module dans le thème', href: '#autres-plateformes' },
  { kind: 'Automatisations', names: 'Zapier, Make, n8n, Power Automate, Pipedream', how: 'Webhook à chaque événement', href: '#webhooks' },
  { kind: 'Messageries d’équipe', names: 'Slack, Microsoft Teams, Discord', how: 'Via un outil d’automatisation', href: '#webhooks' },
  { kind: 'Assistants IA', names: 'Claude, ChatGPT et tout client MCP', how: 'Connexion IA (MCP) et API', href: '#ia' },
]

function Connectors() {
  return (
    <ul aria-label="Connecteurs possibles" className="grid gap-2 sm:grid-cols-2">
      {CONNECTORS.map((c) => (
        <li key={c.kind}>
          <a href={c.href} className="tap-auto block h-full rounded-lg border border-line bg-void/50 p-3 text-sm hover:border-cyan">
            <span className="block text-xs font-semibold uppercase tracking-wide text-cyan">{c.kind}</span>
            <span className="mt-1 block text-white">{c.names}</span>
            <span className="mt-0.5 block text-xs text-mute">{c.how}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

// The other platforms: one folded card each (connect with the platform's own
// keys, then « Exporter » offers « Publier dans … »). Nothing is pre-filled.
function OtherPlatforms({ data, reload }: { data: IntegrationsOverview; reload: () => Promise<void> }) {
  const on = data.platforms.filter((p) => p.connected).length
  return (
    <div id="autres-plateformes" className="space-y-2">
      <h3 className="text-sm font-semibold">
        Autres plateformes <span className="ml-1 rounded-full border border-[#c18bff]/60 px-2 py-0.5 text-[11px] font-normal text-[#c18bff]">bêta</span>{' '}
        <span className="font-normal text-mute">· {on ? `${on} connectée${on > 1 ? 's' : ''}` : 'aucune connectée'}</span>
      </h3>
      <p className="text-xs text-mute">
        Une fois connectée, « Exporter » propose « Publier dans … » : le module part comme modèle, avec les balises de personnalisation de la plateforme
        (prénom, désinscription…). Republier le même module met à jour le même modèle. Un module importé depuis cette plateforme y retourne avec son
        code d’origine. Ces connexions sont neuves : si une publication échoue, le message de la plateforme s’affiche tel quel, envoie-le
        via « Laisser un commentaire ».
      </p>
      {data.platforms.map((p) => (
        <PlatformCard key={p.kind} p={p} reload={reload} />
      ))}
    </div>
  )
}

function PlatformCard({ p, reload }: { p: PlatformInfo; reload: () => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError('')
    setNote('')
    setBusy(true)
    try {
      await fn()
      setValues({})
      await reload()
      setNote(done)
    } catch (e) {
      setError(errText(e, 'Action impossible pour le moment. Réessaie dans un instant.'))
    } finally {
      setBusy(false)
    }
  }
  const c = p.connected
  return (
    <details className="group rounded-lg border border-line bg-void/50 open:border-cyan/40">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold">
        {p.label}
        {c ? (
          <span className="rounded-full bg-cyan/10 px-2 py-0.5 text-xs font-normal text-cyan">connecté{c.name ? ` · ${c.name}` : ''}</span>
        ) : (
          <span className="rounded-full border border-line px-2 py-0.5 text-xs font-normal text-[#b4b4cc]">non connecté</span>
        )}
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-xs text-mute">Chaque module publié y devient {p.target}.</p>
        {!c ? (
          <>
            <details className="text-xs text-mute">
              <summary className="cursor-pointer text-cyan">Où trouver les accès ?</summary>
              <p className="mt-1">{p.howTo}</p>
            </details>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void run(() => connectPlatform({ data: { kind: p.kind, values } }), `${p.label} est connecté.`)
              }}
              className="space-y-2"
            >
              {p.fields.map((f) => (
                <label key={f.key} className="block text-sm">
                  <span className="mb-1 block text-xs text-mute">{f.label}</span>
                  <input
                    {...NO_FILL}
                    type={f.secret ? 'password' : 'text'}
                    autoComplete={f.secret ? 'new-password' : 'off'}
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    required={!f.optional}
                    maxLength={300}
                    spellCheck={false}
                    className={`${field} ${f.secret ? 'font-mono' : ''}`}
                  />
                </label>
              ))}
              <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-md bg-pink-fill px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
                {busy && <Loader2 className="size-4 animate-spin" />} Connecter {p.label}
              </button>
            </form>
          </>
        ) : (
          <>
            {Object.keys(c.shown).length > 0 && (
              <ul className="space-y-0.5 text-xs text-mute">
                {p.fields
                  .filter((f) => c.shown[f.key])
                  .map((f) => (
                    <li key={f.key}>
                      {f.label} : <span className="text-white">{c.shown[f.key]}</span>
                    </li>
                  ))}
              </ul>
            )}
            <p className="text-xs text-mute">
              Les clés sont chiffrées et ne s’affichent plus.{c.lastUsedAt ? ` Dernière publication le ${when(c.lastUsedAt)}.` : ''}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => disconnectPlatform({ data: { kind: p.kind } }), `${p.label} est déconnecté.`)}
              className="text-xs text-mute underline underline-offset-2 hover:text-white disabled:opacity-50"
            >
              Déconnecter {p.label}
            </button>
          </>
        )}
        {error && <p role="alert" className="rounded-md border border-pink/40 bg-pink/10 px-3 py-2 text-xs text-pink">{error}</p>}
        {note && <p role="status" className="text-xs text-cyan">{note}</p>}
      </div>
    </details>
  )
}

function HubSpotCard({ data, reload }: { data: IntegrationsOverview; reload: () => Promise<void> }) {
  const hub = data.hubspot
  const [token, setToken] = useState('')
  const [folder, setFolder] = useState(hub?.folder ?? '')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => setFolder(hub?.folder ?? ''), [hub?.folder])

  const run = async (key: string, fn: () => Promise<unknown>, done = '') => {
    setError('')
    setNote('')
    setBusy(key)
    try {
      await fn()
      await reload()
      if (done) setNote(done)
    } catch (e) {
      setError(errText(e, 'Action impossible pour le moment. Réessaie dans un instant.'))
    } finally {
      setBusy('')
    }
  }
  const connect = (e: FormEvent) => {
    e.preventDefault()
    void run('connect', () => connectHubspot({ data: { token: token.trim(), folder: folder.trim() || 'neon-sandbox' } }).then(() => setToken('')), 'HubSpot est connecté.')
  }

  return (
    <div id="plateforme" className="space-y-3 rounded-lg border border-line bg-void/50 p-4">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        HubSpot
        {hub ? (
          <span className="rounded-full bg-cyan/10 px-2 py-0.5 text-xs font-normal text-cyan">
            connecté{hub.account ? ` · portail ${hub.account}` : ''}
            {hub.name ? ` · ${hub.name}` : ''}
          </span>
        ) : (
          <span className="rounded-full border border-line px-2 py-0.5 text-xs font-normal text-[#b4b4cc]">non connecté</span>
        )}
      </h3>
      {!hub ? (
        <>
          <details className="text-xs text-mute">
            <summary className="cursor-pointer text-cyan">Où trouver la clé d’accès ?</summary>
            <p className="mt-1">
              Au choix, dans la plateforme : la <strong className="text-white">clé d’accès personnelle</strong> (Paramètres › Préférences
              › Sécurité › Clé d’accès personnelle, avec « Design Manager » coché), ou la clé d’une{' '}
              <strong className="text-white">application privée</strong> (Paramètres › Intégrations › Applications privées › Créer :
              dans « Champs d’application », coche <code className="text-white">cms.source_code.read</code> et{' '}
              <code className="text-white">cms.source_code.write</code>, puis copie la clé qui commence par{' '}
              <code className="text-white">pat-</code>).
            </p>
          </details>
          <form onSubmit={connect} className="space-y-2">
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-mute">Clé d’accès (personnelle ou d’application privée)</span>
              <input type="password" {...NO_FILL} autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value.trim())} required minLength={20} maxLength={2000} className={`${field} font-mono`} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-mute">Dossier où publier (facultatif, « neon-sandbox » si vide)</span>
              <input value={folder} onChange={(e) => setFolder(e.target.value)} {...NO_FILL} maxLength={200} className={field} />
            </label>
            <button type="submit" disabled={!!busy} className="inline-flex items-center gap-2 rounded-md bg-pink-fill px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
              {busy === 'connect' && <Loader2 className="size-4 animate-spin" />} Connecter HubSpot
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="text-xs text-mute">
            Dans l’éditeur, « Exporter » propose « Publier dans HubSpot » et « Importer » propose « Depuis HubSpot ». Chaque module va dans{' '}
            <code className="text-white">{hub.folder}/&lt;nom-du-module&gt;.module</code>.{hub.lastUsedAt ? ` Dernière publication le ${when(hub.lastUsedAt)}.` : ''}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run('folder', () => setHubspotFolder({ data: { folder } }), 'Dossier enregistré.')
            }}
            className="flex items-end gap-2"
          >
            <label className="min-w-0 flex-1 text-sm">
              <span className="mb-1 block text-xs text-mute">Dossier où publier</span>
              <input value={folder} onChange={(e) => setFolder(e.target.value)} {...NO_FILL} required maxLength={200} className={field} />
            </label>
            <button type="submit" disabled={!!busy || folder === hub.folder} className="shrink-0 rounded-md border border-cyan/60 px-3 py-2.5 text-sm text-cyan hover:bg-cyan/10 disabled:opacity-50">
              Changer de dossier
            </button>
          </form>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => confirm('Déconnecter HubSpot ? La clé est effacée de l’outil (pense aussi à la révoquer dans HubSpot si tu ne t’en sers plus).') && void run('off', () => disconnectHubspot(), 'HubSpot est déconnecté.')}
            className="text-xs text-mute underline hover:text-pink"
          >
            Déconnecter HubSpot
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-pink">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-cyan">
          {note}
        </p>
      )}
    </div>
  )
}

function Webhooks({ data, reload }: { data: IntegrationsOverview; reload: () => Promise<void> }) {
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<string[]>(['module.cree', 'module.publie'])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [secret, setSecret] = useState('')
  const [copied, setCopied] = useState(false)
  const full = data.webhooks.length >= data.maxWebhooks

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setError('')
    setNote('')
    setBusy(key)
    try {
      await fn()
      await reload()
    } catch (e) {
      setError(errText(e, 'Action impossible pour le moment. Réessaie dans un instant.'))
    } finally {
      setBusy('')
    }
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    void run('add', async () => {
      const r = await addWebhook({ data: { url: url.trim(), events } })
      setSecret(r.secret)
      setUrl('')
    })
  }
  const test = (h: WebhookInfo) =>
    run(h.id + 'test', async () => {
      const { status } = await testWebhook({ data: { id: h.id } })
      setNote(status >= 200 && status < 300 ? `Test reçu (réponse ${status}).` : status ? `L’adresse a répondu ${status}.` : 'L’adresse n’a pas répondu (5 s).')
    })

  return (
    <div id="webhooks" className="space-y-3 rounded-lg border border-line bg-void/50 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Webhook className="size-4 text-cyan" /> Webhooks
      </h3>
      <p className="text-xs text-mute">
        Une adresse https (Zapier, Make, n8n, Power Automate…) reçoit un POST JSON signé à chaque événement choisi. Vérifie la signature :{' '}
        <code className="text-white">X-Neon-Signature = sha256=HMAC(secret, horodatage + « . » + corps)</code>, l’horodatage étant dans{' '}
        <code className="text-white">X-Neon-Timestamp</code>.
      </p>

      {data.webhooks.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {data.webhooks.map((h) => (
            <li key={h.id} className="space-y-1.5 px-3 py-2.5 text-sm">
              <span className="block truncate font-mono text-xs">{h.url}</span>
              <span className="block text-xs text-mute">
                {h.events.join(', ')}
                {h.lastAt ? ` · dernier envoi ${when(h.lastAt)} (${h.lastStatus || 'pas de réponse'})` : ' · jamais envoyé'}
                {!h.active && <span className="text-pink"> · arrêté{h.failures >= 20 ? ' après 20 échecs' : ''}</span>}
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" disabled={!!busy} onClick={() => void test(h)} className="inline-flex items-center gap-1 rounded-md border border-cyan/60 px-2 py-1 text-xs text-cyan hover:bg-cyan/10 disabled:opacity-60">
                  {busy === h.id + 'test' ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Tester
                </button>
                <button type="button" disabled={!!busy} onClick={() => void run(h.id + 'on', () => toggleWebhook({ data: { id: h.id, active: !h.active } }))} className="rounded-md border border-line px-2 py-1 text-xs text-mute hover:text-white disabled:opacity-60">
                  {h.active ? 'Mettre en pause' : 'Réactiver'}
                </button>
                <button type="button" disabled={!!busy} onClick={() => confirm('Supprimer ce webhook ?') && void run(h.id + 'rm', () => removeWebhook({ data: { id: h.id } }))} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-mute hover:bg-pink/10 hover:text-pink disabled:opacity-60">
                  <Trash2 className="size-3.5" /> Supprimer
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {secret && (
        <div role="status" className="space-y-2 rounded-md border border-cyan/40 bg-cyan/10 p-3 text-sm">
          <p className="font-semibold text-cyan">Webhook ajouté. Copie son secret de signature maintenant : il ne sera plus affiché.</p>
          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Secret de signature</span>
              <input readOnly {...NO_FILL} value={secret} onFocus={(e) => e.currentTarget.select()} className={`${field} font-mono text-xs lg:text-xs`} />
            </label>
            <button
              type="button"
              onClick={() =>
                navigator.clipboard.writeText(secret).then(
                  () => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  },
                  () => undefined,
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-cyan/60 px-3 text-cyan hover:bg-cyan/10"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
        </div>
      )}

      {full ? (
        <p className="text-xs text-mute">{data.maxWebhooks} webhooks au plus : supprimes-en un pour en ajouter un autre.</p>
      ) : (
        <form onSubmit={add} className="space-y-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs text-mute">Adresse https à appeler</span>
            <input type="url" inputMode="url" {...NO_FILL} value={url} onChange={(e) => setUrl(e.target.value)} required maxLength={500} className={field} />
          </label>
          <fieldset className="space-y-1">
            <legend className="mb-1 text-xs text-mute">Événements</legend>
            {Object.entries(data.events).map(([k, label]) => (
              <label key={k} className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={events.includes(k)} onChange={(e) => setEvents((list) => (e.target.checked ? [...list, k] : list.filter((x) => x !== k)))} className="mt-0.5 size-4 accent-pink" />
                <span>
                  {label} <code className="text-xs text-mute">{k}</code>
                </span>
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={!!busy || !events.length} className="inline-flex items-center gap-2 rounded-md bg-pink-fill px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
            {busy === 'add' && <Loader2 className="size-4 animate-spin" />} Ajouter le webhook
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-pink">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="text-sm text-cyan">
          {note}
        </p>
      )}
    </div>
  )
}
