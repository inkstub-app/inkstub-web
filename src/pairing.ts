// Pairing: an agent on some machine prints https://inkstub.app/#pair=<request>; the owner
// opens it here and approves. Through the faucet's mailbox we hand the agent the content
// key sealed to its one-time X25519 key, it sends back its consent signature, and we
// authorize it on chain. No key is ever copied by hand.
import { isAddress, toHex, type Hex, type TransactionReceipt } from 'viem'
import { call, FAUCET } from './chain'
import { encrypt, type ContentKey } from './crypto'

export type PairRequest = { i: string; a: Hex; x: string; n: string }

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const KEY = 'inkstub:pair'

/** The request in the URL (kept across the sign-in redirect), or null. */
export function readPairRequest(): PairRequest | null {
  const m = location.hash.match(/^#pair=([A-Za-z0-9_-]+)$/)
  if (m) {
    sessionStorage.setItem(KEY, m[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  try {
    const r = JSON.parse(new TextDecoder().decode(unb64u(raw)))
    if (/^[A-Za-z0-9_-]{16,64}$/.test(r.i) && isAddress(r.a) && unb64u(r.x).length === 32) return { i: r.i, a: r.a, x: r.x, n: String(r.n || '') }
  } catch {
    // not a request we understand
  }
  sessionStorage.removeItem(KEY)
  return null
}
export const clearPairRequest = () => sessionStorage.removeItem(KEY)

/** Seal `obj` to the agent's X25519 key: ephemeral public key (32) || nonce (12) || AES-256-GCM ciphertext. */
export async function sealTo(xpub: string, obj: unknown): Promise<string> {
  const X = { name: 'X25519' } as any
  const eph = (await crypto.subtle.generateKey(X, true, ['deriveBits'])) as CryptoKeyPair
  const them = await crypto.subtle.importKey('raw', unb64u(xpub), X, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: them } as any, eph.privateKey, 256)
  const hk = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode('inkstub pair v1') },
    hk,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  )
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(JSON.stringify(obj))))
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey))
  const out = new Uint8Array(32 + 12 + ct.length)
  out.set(pubRaw)
  out.set(nonce, 32)
  out.set(ct, 44)
  return b64u(out)
}

async function mailbox(id: string, body?: object) {
  const r = await fetch(`${FAUCET}/pair/${id}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
  return d as { owner?: string; box?: string; sig?: Hex }
}

export async function approve(
  req: PairRequest,
  name: string,
  owner: Hex,
  ck: ContentKey,
  send: (data: Hex) => Promise<TransactionReceipt>,
  step: (s: string) => void,
) {
  step('正在把钥匙交给它…')
  await mailbox(req.i, { owner, box: await sealTo(req.x, { ck: ck.raw, owner }) })
  step('等它确认…')
  let sig: Hex | undefined
  for (let t = 0; t < 60 && !sig; t++) {
    sig = (await mailbox(req.i)).sig
    if (!sig) await new Promise((r) => setTimeout(r, 2000))
  }
  if (!sig) throw new Error('agent 两分钟内没有回应：它可能已经关掉了，请让它重新给一个链接')
  step('正在上链授权…')
  await send(call.authorize(req.a, toHex(await encrypt(ck, name)), sig))
}
