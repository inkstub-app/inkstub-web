// End-to-end encryption of record content. The key never leaves the user's
// devices: it is derived from the user's Privy wallet signing one fixed
// sentence (the signature is stable, see 烂笔头 #566), then given to agents
// as a file. Format of an encrypted field: "e1:" + base64url(nonce || AES-256-GCM ciphertext).

export const KEY_MESSAGE =
  'Inkstub content key v1\n\nSigning this unlocks your Inkstub records. It costs nothing and sends no transaction.'
const PREFIX = 'e1:'
const enc = new TextEncoder()
const dec = new TextDecoder()

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const hex = (h: string) => Uint8Array.from((h.replace(/^0x/, '').match(/../g) || []).map((x) => parseInt(x, 16)))

export type ContentKey = { key: CryptoKey; raw: string }

/** Signature (0x hex) -> AES-256-GCM key, via HKDF-SHA256. */
export async function deriveKey(signature: string): Promise<ContentKey> {
  const ikm = await crypto.subtle.importKey('raw', hex(signature), 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode('inkstub content key v1') },
    ikm,
    256,
  )
  const raw = new Uint8Array(bits)
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { key, raw: b64u(raw) }
}

export const isEncrypted = (s: string | null | undefined) => !!s && s.startsWith(PREFIX)

export async function encrypt(k: ContentKey, text: string): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k.key, enc.encode(text)))
  const out = new Uint8Array(12 + ct.length)
  out.set(nonce)
  out.set(ct, 12)
  return PREFIX + b64u(out)
}

/** Plain text passes through; ciphertext that will not open comes back as null. */
export async function decrypt(k: ContentKey | null, s: string | null): Promise<string | null> {
  if (!isEncrypted(s)) return s
  if (!k) return null
  try {
    const b = unb64u(s!.slice(PREFIX.length))
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, k.key, b.slice(12))
    return dec.decode(pt)
  } catch {
    return null
  }
}
