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
  session_hidden: boolean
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

export async function readBook(k: ContentKey, owner: Hex): Promise<Row[]> {
  const [size, named]: [bigint, Hex[]] = await Promise.all([read('bookSize', [owner]), read('sessionNamesOf', [owner])])
  const starts: bigint[] = []
  for (let s = 0n; s < size; s += PAGE) starts.push(s)
  const pages = await Promise.all(starts.map((s) => read('page', [owner, s, PAGE])))
  // Later entries win: each one carries a session's current name and whether it is hidden.
  const names = new Map<string, { name: string | null; hidden: boolean }>()
  for (const p of named) {
    const d = await openJson(k, p)
    if (d?.session) names.set(d.session, { name: d.name ?? null, hidden: !!d.hidden })
  }
  const rows = await Promise.all(
    pages.flat().filter((r: any) => r.payload !== '0x').map(async (r: any): Promise<Row> => {
      const d = (await openJson(k, r.payload)) ?? { title: LOCKED }
      return {
        id: Number(r.id),
        ts: new Date(Number(r.ts) * 1000).toISOString(),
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
        session_name: d.session ? names.get(d.session)?.name ?? null : null,
        session_hidden: d.session ? !!names.get(d.session)?.hidden : false,
      }
    }),
  )
  return rows.sort((a, b) => b.ts.localeCompare(a.ts))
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
/** Calls onChange whenever a new block touches this owner's book. Returns a stop function. */
export function watchBook(owner: Hex, onChange: () => void): () => void {
  const me = pad(owner).toLowerCase()
  let last: bigint | null = null
  const tick = async () => {
    try {
      const n = await client.getBlockNumber()
      if (last === null || n <= last) return void (last ??= n)
      const logs: any[] = await client.request({
        method: 'eth_getLogs',
        params: [{ address: CONTRACT, fromBlock: toHex(last + 1n), toBlock: toHex(n) }] as any,
      })
      last = n
      if (logs.some((l) => l.topics.slice(1).some((t: string) => t.toLowerCase() === me))) onChange()
    } catch {
      // try again next tick
    }
  }
  tick()
  const t = setInterval(tick, 4000)
  return () => clearInterval(t)
}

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
