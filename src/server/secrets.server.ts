// Keys of connected services and webhook signing secrets, encrypted at rest
// (AES-256-GCM). The master key comes from NEON_SECRET_KEY (32 bytes, base64)
// when set; otherwise one is generated once and kept in Netlify Blobs (store
// `secrets`), apart from the database: a copy of the database alone reveals
// no key. Values are written `v1.<iv>.<tag>.<data>` (base64url).
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { getStore } from '@netlify/blobs'

let master: Promise<Buffer> | null = null

function masterKey(): Promise<Buffer> {
  master ??= (async () => {
    const env = process.env.NEON_SECRET_KEY?.trim()
    if (env) {
      const k = Buffer.from(env, 'base64')
      if (k.length !== 32) throw new Error('NEON_SECRET_KEY doit faire 32 octets (base64).')
      return k
    }
    const store = getStore('secrets')
    const saved = await store.get('master', { type: 'text' })
    if (saved) return Buffer.from(saved, 'base64')
    const k = randomBytes(32)
    // Only the first writer wins (two cold starts at once): read back what is stored.
    await store.set('master', k.toString('base64'), { onlyIfNew: true }).catch(() => undefined)
    const now = await store.get('master', { type: 'text' })
    return now ? Buffer.from(now, 'base64') : k
  })().catch((e) => {
    master = null
    throw e
  })
  return master
}

export async function seal(plain: string): Promise<string> {
  const key = await masterKey()
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export async function open(sealed: string): Promise<string> {
  const [v, iv, tag, data] = sealed.split('.')
  if (v !== 'v1' || !iv || !tag || data === undefined) throw new Error('Secret illisible.')
  const d = createDecipheriv('aes-256-gcm', await masterKey(), Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')
}

/** HMAC-SHA256 hex, for webhook signatures. */
export const sign = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('hex')

/** A random secret shown once to its owner (webhooks). */
export const newSecret = () => `whsec_${randomBytes(24).toString('base64url')}`
