// The Inkstub chain: the whole book sits in contract storage and is read page
// by page; writes are transactions from the owner's Privy wallet. Gas is free (the faucet).
import { createPublicClient, decodeEventLog, defineChain, encodeFunctionData, http, pad, parseAbi, toEventSelector, toHex, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { decrypt, type ContentKey } from './crypto'

export const CONTRACT = '0xF755bd793B623c578dBfA723e9310056924F4Cb4' as const
export const FAUCET = 'https://faucet.inkstub.app'
export const SCAN = 'https://scan.inkstub.app'
export const inkstub = defineChain({
  id: 79111,
  name: 'Inkstub',
  nativeCurrency: { name: 'Inkstub Gas', symbol: 'INKSTUB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.inkstub.app'] } },
})
export const client = createPublicClient({ chain: inkstub, transport: http() })

const abi = parseAbi([
  'struct Record { uint256 id; address owner; address writer; uint8 kind; uint8 status; int32 priority; uint64 ts; bytes payload; }',
  'function bookSize(address owner) view returns (uint256)',
  'function page(address owner, uint256 start, uint256 n) view returns (Record[])',
  'function get(uint256 id) view returns (Record)',
  'function agentsOf(address owner) view returns (address[] list, bytes[] names)',
  'function sessionNamesOf(address owner) view returns (bytes[])',
  'function consentHash(address owner, address agent) view returns (bytes32)',
  'function authorize(address agent, bytes name, bytes sig)',
  'function revoke(address agent)',
  'function vote(uint256 id, bool up) returns (int32)',
  'function replaceContent(uint256 id, bytes payload)',
  'function nameSession(bytes payload)',
])
const KINDS = ['decision', 'finding', 'change', 'todo', 'lesson']
const STATUSES = ['open', 'done', 'dropped']
const PAGE = 100n

export type Row = {
  id: number
  ts: string
  kind: string
  topic: string
  title: string
  body: string | null
  refs: string[]
  status: string
  host: string | null
  agent: string | null
  session: string | null
  session_name: string | null
  priority: number
}
export type Agent = { address: Hex; name: string; balance?: bigint }

const LOCKED = '🔒 解不开'
const text = (b: Hex) => new TextDecoder().decode(Uint8Array.from((b.slice(2).match(/../g) || []).map((x) => parseInt(x, 16))))
async function openJson(k: ContentKey, payload: Hex): Promise<Record<string, any> | null> {
  const t = await decrypt(k, text(payload))
  try {
    return t == null ? null : JSON.parse(t)
  } catch {
    return null
  }
}
const read = (functionName: string, args: unknown[]): Promise<any> =>
  client.readContract({ address: CONTRACT, abi, functionName: functionName as any, args: args as any })

// A record as stored on chain; the payload stays encrypted, also in the local cache.
type Raw = { id: number; kind: number; status: number; priority: number; ts: number; payload: Hex }
/** What this device keeps of one book: every record, the session names, and the block it is current to. */
export type Book = { size: number; block: number; recs: Raw[]; names: Hex[] }

const raw = (r: any): Raw => ({ id: Number(r.id), kind: r.kind, status: r.status, priority: r.priority, ts: Number(r.ts), payload: r.payload })

async function readPages(owner: Hex, from: number, to: number): Promise<Raw[]> {
  const starts: number[] = []
  for (let s = from; s < to; s += Number(PAGE)) starts.push(s)
  const pages = await Promise.all(starts.map((s) => read('page', [owner, BigInt(s), PAGE])))
  return pages.flat().map(raw)
}

const namedEvent = toEventSelector('SessionNamed(address)')

/**
 * Brings a book up to date. With nothing cached it reads the whole book; otherwise it reads only
 * the records added since, and re-reads the ones that events say were voted, closed or erased.
 * Returns null when nothing changed.
 */
export async function syncBook(owner: Hex, have: Book | null): Promise<Book | null> {
  const block = Number(await client.getBlockNumber())
  if (!have) {
    const [size, names]: [bigint, Hex[]] = await Promise.all([read('bookSize', [owner]), read('sessionNamesOf', [owner])])
    return { size: Number(size), block, recs: await readPages(owner, 0, Number(size)), names: [...names] }
  }
  if (block <= have.block) return null
  const me = pad(owner).toLowerCase()
  const logs: any[] = await client.request({
    method: 'eth_getLogs',
    params: [{ address: CONTRACT, fromBlock: toHex(have.block + 1), toBlock: toHex(block) }] as any,
  })
  const bookEvents = events.map((e) => toEventSelector(e))
  const mine = logs.filter((l) => (bookEvents.includes(l.topics[0]) && l.topics[2]?.toLowerCase() === me) || (l.topics[0] === namedEvent && l.topics[1]?.toLowerCase() === me))
  if (mine.length === 0) return { ...have, block }
  const [size, names]: [bigint, Hex[]] = await Promise.all([
    read('bookSize', [owner]),
    mine.some((l) => l.topics[0] === namedEvent) ? read('sessionNamesOf', [owner]) : Promise.resolve(have.names),
  ])
  const added = await readPages(owner, have.size, Number(size))
  const known = new Set(have.recs.map((r) => r.id))
  // A known record only changes by a status change, a vote or an erase; Recorded is for new ones.
  const touched = [...new Set(mine.filter((l) => l.topics[0] !== namedEvent && l.topics[0] !== bookEvents[0]).map((l) => Number(BigInt(l.topics[1]))))].filter((id) => known.has(id))
  const fresh = new Map((await Promise.all(touched.map((id) => read('get', [BigInt(id)])))).map((r) => [Number(r.id), raw(r)]))
  return { size: Number(size), block, recs: [...have.recs.map((r) => fresh.get(r.id) ?? r), ...added], names: [...names] }
}

// Decrypting is cheap, but a long book is decrypted on every change: remember each payload's result.
const opened = new Map<string, Record<string, any> | null>()
async function openOnce(k: ContentKey, payload: Hex) {
  if (!opened.has(payload)) opened.set(payload, await openJson(k, payload))
  return opened.get(payload)!
}

export async function decodeBook(k: ContentKey, b: Book): Promise<Row[]> {
  const names = new Map<string, string>()
  for (const p of b.names) {
    const d = await openOnce(k, p)
    if (d?.session) names.set(d.session, d.name)
  }
  const rows = await Promise.all(
    b.recs.filter((r) => r.payload !== '0x').map(async (r): Promise<Row> => {
      const d = (await openOnce(k, r.payload)) ?? { title: LOCKED }
      return {
        id: r.id,
        ts: new Date(r.ts * 1000).toISOString(),
        kind: KINDS[r.kind],
        status: STATUSES[r.status],
        priority: r.priority,
        topic: d.topic ?? '',
        title: d.title ?? '',
        body: d.body || null,
        refs: d.refs ?? [],
        host: d.host ?? null,
        agent: d.agent ?? null,
        session: d.session ?? null,
        session_name: d.session ? names.get(d.session) ?? null : null,
      }
    }),
  )
  return rows.sort((a, b) => b.ts.localeCompare(a.ts))
}

// The local cache: IndexedDB, one entry per book.
const db = () =>
  new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open('inkstub', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('books')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
const bookKey = (owner: Hex) => `${CONTRACT}:${owner.toLowerCase()}`
export async function loadCached(owner: Hex): Promise<Book | null> {
  try {
    const d = await db()
    return await new Promise((ok) => {
      const r = d.transaction('books').objectStore('books').get(bookKey(owner))
      r.onsuccess = () => ok(r.result ?? null)
      r.onerror = () => ok(null)
    })
  } catch {
    return null
  }
}
export async function saveCached(owner: Hex, b: Book) {
  try {
    ;(await db()).transaction('books', 'readwrite').objectStore('books').put(b, bookKey(owner))
  } catch {
    // no cache on this device; it still works, just reads more
  }
}

const openAgents = (k: ContentKey, list: Hex[], names: Hex[]): Promise<Agent[]> =>
  Promise.all(list.map(async (address, i) => ({ address, name: (await decrypt(k, text(names[i]))) ?? LOCKED })))

export async function readAgents(k: ContentKey, owner: Hex): Promise<Agent[]> {
  const [list, names] = await read('agentsOf', [owner])
  const agents = await openAgents(k, list, names)
  await Promise.all(agents.map(async (a) => (a.balance = await client.getBalance({ address: a.address }))))
  return agents
}

/** The agent's key agrees to write for `owner`; the contract refuses an agent that did not sign. */
export async function consent(owner: Hex, agentKey: Hex): Promise<Hex> {
  const agent = privateKeyToAccount(agentKey)
  const h: Hex = await read('consentHash', [owner, agent.address])
  return agent.signMessage({ message: { raw: h } })
}

export const call = {
  vote: (id: number, up: boolean) => encodeFunctionData({ abi, functionName: 'vote', args: [BigInt(id), up] }),
  authorize: (agent: Hex, name: Hex, sig: Hex) => encodeFunctionData({ abi, functionName: 'authorize', args: [agent, name, sig] }),
  revoke: (agent: Hex) => encodeFunctionData({ abi, functionName: 'revoke', args: [agent] }),
  // Deleting empties the record's ciphertext; it is then hidden everywhere.
  erase: (id: number) => encodeFunctionData({ abi, functionName: 'replaceContent', args: [BigInt(id), '0x'] }),
  nameSession: (payload: Hex) => encodeFunctionData({ abi, functionName: 'nameSession', args: [payload] }),
}

const events = parseAbi([
  'event Recorded(uint256 indexed id, address indexed owner, address indexed writer, uint8 kind, uint8 status, int32 priority, uint64 ts)',
  'event StatusChanged(uint256 indexed id, address indexed owner, uint8 status)',
  'event Voted(uint256 indexed id, address indexed owner, int32 priority)',
  'event ContentReplaced(uint256 indexed id, address indexed owner)',
])
export type Tx = { hash: Hex; what: string; at: string }

/** Every transaction that touched one record, oldest first. */
export async function history(id: number): Promise<Tx[]> {
  const logs: any[] = await client.request({
    method: 'eth_getLogs',
    params: [{ address: CONTRACT, fromBlock: '0x0', toBlock: 'latest', topics: [events.map((e) => toEventSelector(e)), pad(toHex(id))] } as any],
  })
  const blocks = new Map<string, number>()
  await Promise.all(
    [...new Set(logs.map((l) => l.blockNumber as string))].map(async (b) =>
      blocks.set(b, Number((await client.getBlock({ blockNumber: BigInt(b) })).timestamp)),
    ),
  )
  return logs.map((l) => {
    const e = decodeEventLog({ abi: events, data: l.data, topics: l.topics }) as any
    const what =
      e.eventName === 'Recorded' ? (e.args.priority ? `写入（带着旧票数 ${e.args.priority > 0 ? '▲' : '▼'}${Math.abs(e.args.priority)}）` : '写入')
      : e.eventName === 'Voted' ? `投票 → ${e.args.priority}`
      : e.eventName === 'StatusChanged' ? `状态 → ${STATUS_ZH[STATUSES[e.args.status]]}`
      : '删除内容'
    return { hash: l.transactionHash, what, at: new Date(blocks.get(l.blockNumber)! * 1000).toISOString() }
  })
}
const STATUS_ZH: Record<string, string> = { open: '进行中', done: '已完成', dropped: '放弃' }
