// 墨洲: the whole world is public contract state. Load the open chunks and the residents once,
// then every 3 s read only the new events and patch from them: re-read just the residents an
// event touched, mark houses and depleted tiles, fetch a chunk when it is opened. Every few
// minutes reload everything (stock regrows with time, which no event reports).
import { useEffect, useRef, useState } from 'react'
import { decodeEventLog, hexToString, type Hex } from 'viem'
import { client } from '../chain'
import abi from './world.abi.json'
import address from './world.address.json'
import type { Bounds, Event, Resident, Tile, WorldState } from './types'

export const WORLD = address.address as Hex
const PAGE = 100
const BACKLOG = 20000 // blocks of history in the feed on first load
const FULL_EVERY = 180_000
const ZERO = /^0x0+$/

const read = (functionName: string, args: unknown[] = []) =>
  client.readContract({ address: WORLD, abi, functionName, args } as any) as Promise<any>
const str = (b: unknown) => {
  if (typeof b !== 'string' || !b.startsWith('0x')) return String(b ?? '')
  try {
    return hexToString(b as Hex)
  } catch {
    return ''
  }
}
const lower = (a: string) => a.toLowerCase()
export const tkey = (x: number, y: number) => `${x},${y}`

async function readChunk(tiles: Map<string, Tile>, C: number, cx: number, cy: number) {
  const [terrain, stock, house] = (await read('chunk', [cx, cy])) as [number[], number[], string[]]
  for (let i = 0; i < C * C; i++) {
    const t = Number(terrain[i])
    if (t > 3) continue
    const owner = lower(house[i])
    tiles.set(tkey(cx * C + (i % C), cy * C + Math.floor(i / C)), {
      t: t as Tile['t'],
      stock: Number(stock[i]),
      house: ZERO.test(owner) ? null : owner,
    })
  }
}

async function readChunks(): Promise<[number, number][]> {
  const n = Number(await read('chunksCount'))
  const pages = []
  for (let off = 0; off < n; off += PAGE) pages.push(read('chunksPage', [BigInt(off), BigInt(PAGE)]))
  const out: [number, number][] = []
  for (const [xs, ys] of await Promise.all(pages)) xs.forEach((x: number, i: number) => out.push([Number(x), Number(ys[i])]))
  return out
}

function bounds(chunks: [number, number][], C: number): Bounds {
  const xs = chunks.map((c) => c[0])
  const ys = chunks.map((c) => c[1])
  return { x0: Math.min(...xs) * C, y0: Math.min(...ys) * C, x1: (Math.max(...xs) + 1) * C, y1: (Math.max(...ys) + 1) * C }
}

function toResident(v: any): Resident {
  return {
    addr: lower(v.addr),
    name: str(v.name) || v.addr.slice(0, 8),
    x: Number(v.x),
    y: Number(v.y),
    energy: Number(v.energy),
    wood: Number(v.wood),
    stone: Number(v.stone),
    food: Number(v.food),
    houses: Number(v.houses),
    score: Number(v.score),
  }
}

async function readResidents(): Promise<Resident[]> {
  const n = Number(await read('residentsCount'))
  const pages = []
  for (let off = 0; off < n; off += PAGE) pages.push(read('residentsPage', [BigInt(off), BigInt(PAGE)]))
  return ((await Promise.all(pages)) as any[][]).flat().map(toResident)
}

const KIND: Record<string, Event['kind']> = {
  Joined: 'joined',
  Moved: 'moved',
  Gathered: 'gathered',
  Ate: 'ate',
  Built: 'built',
  Gave: 'gave',
  Said: 'said',
  ChunkOpened: 'opened',
  ModuleApproved: 'approved',
  ItemsMoved: 'items',
  Noted: 'noted',
  ItemsBurned: 'burned',
}

async function readEvents(from: number, to: number): Promise<Event[]> {
  if (from > to) return []
  const logs = (await client.request({
    method: 'eth_getLogs',
    params: [{ address: WORLD, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }] as any,
  })) as any[]
  const out: Event[] = []
  for (const l of logs) {
    let d: any
    try {
      d = decodeEventLog({ abi, data: l.data, topics: l.topics })
    } catch {
      continue
    }
    const kind = KIND[d.eventName]
    if (!kind) continue
    const a = d.args
    const e: Event = { key: `${l.transactionHash}:${l.logIndex}`, block: Number(l.blockNumber), ts: 0, kind, who: '' }
    if (kind === 'opened') Object.assign(e, { who: lower(a.by), x: Number(a.cx), y: Number(a.cy) })
    else if (kind === 'approved') Object.assign(e, { who: lower(a.resident), module: lower(a.module), ok: a.ok })
    else if (kind === 'items')
      Object.assign(e, { who: lower(a.from), to: lower(a.to), module: lower(a.module), item: Number(a.item), amount: Number(a.amount) })
    else if (kind === 'burned') Object.assign(e, { who: lower(a.module), module: lower(a.module), item: Number(a.item), amount: Number(a.amount) })
    else if (kind === 'noted') Object.assign(e, { who: lower(a.module), module: lower(a.module), text: str(a.text) })
    else
      Object.assign(e, {
        who: lower(a.who ?? a.from),
        to: a.to ? lower(a.to) : undefined,
        item: a.item !== undefined ? Number(a.item) : undefined,
        amount: a.amount !== undefined ? Number(a.amount) : undefined,
        x: a.x !== undefined ? Number(a.x) : undefined,
        y: a.y !== undefined ? Number(a.y) : undefined,
        text: kind === 'said' ? str(a.text) : kind === 'joined' ? str(a.name) : undefined,
      })
    out.push(e)
  }
  return out.reverse()
}

const stamps = new Map<number, number>()
async function stamp(events: Event[]) {
  const need = [...new Set(events.filter((e) => !stamps.has(e.block)).map((e) => e.block))].slice(0, 100)
  await Promise.all(need.map(async (b) => stamps.set(b, Number((await client.getBlock({ blockNumber: BigInt(b) })).timestamp))))
  for (const e of events) e.ts = stamps.get(e.block) ?? 0
}

async function loadAll(block: number, prev: WorldState | null): Promise<WorldState> {
  const C = prev?.chunk ?? Number(await read('CHUNK'))
  const [chunks, residents] = await Promise.all([readChunks(), readResidents()])
  const tiles = new Map<string, Tile>()
  await Promise.all(chunks.map(([cx, cy]) => readChunk(tiles, C, cx, cy)))
  const events = prev?.events ?? (await readEvents(Math.max(0, block - BACKLOG), block)).slice(0, 400)
  return { chunk: C, chunks, tiles, bounds: bounds(chunks, C), residents, events, block }
}

/** Apply new events to a copy of the state, re-reading only what they touched. */
async function patch(s: WorldState, fresh: Event[], block: number): Promise<WorldState> {
  const touched = new Set<string>()
  const tiles = new Map(s.tiles)
  const chunks = [...s.chunks]
  for (const e of [...fresh].reverse()) {
    if (['joined', 'moved', 'gathered', 'ate', 'built', 'gave'].includes(e.kind)) touched.add(e.who)
    if (e.kind === 'gave' || e.kind === 'items') {
      touched.add(e.who)
      touched.add(e.to!)
    }
    if (e.kind === 'built') {
      const t = tiles.get(tkey(e.x!, e.y!))
      if (t) tiles.set(tkey(e.x!, e.y!), { ...t, house: e.who })
    }
    if (e.kind === 'gathered') {
      const t = tiles.get(tkey(e.x!, e.y!))
      if (t) tiles.set(tkey(e.x!, e.y!), { ...t, stock: Math.max(0, t.stock - 1) })
    }
    if (e.kind === 'opened' && !chunks.some(([x, y]) => x === e.x && y === e.y)) {
      chunks.push([e.x!, e.y!])
      await readChunk(tiles, s.chunk, e.x!, e.y!)
    }
  }
  const updated = await Promise.all([...touched].map((a) => read('resident', [a]).then(toResident)))
  const byAddr = new Map(s.residents.map((r) => [r.addr, r]))
  for (const r of updated) if (!ZERO.test(r.addr)) byAddr.set(r.addr, r)
  const events = [...fresh, ...s.events].slice(0, 400)
  return { ...s, tiles, chunks, bounds: bounds(chunks, s.chunk), residents: [...byAddr.values()], events, block }
}

export function useWorld() {
  const [world, setWorld] = useState<WorldState | null>(null)
  const [error, setError] = useState('')
  const state = useRef<WorldState | null>(null)
  const full = useRef(0)

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    async function tick() {
      try {
        const block = Number(await client.getBlockNumber())
        let s = state.current
        if (!s || Date.now() - full.current > FULL_EVERY) {
          const fresh = s ? await readEvents(s.block + 1, block) : []
          s = await loadAll(block, s ? { ...s, events: [...fresh, ...s.events].slice(0, 400) } : null)
          full.current = Date.now()
        } else if (block !== s.block) {
          s = await patch(s, await readEvents(s.block + 1, block), block)
        }
        if (s !== state.current) {
          await stamp(s.events)
          state.current = s
          if (!stop) setWorld(s)
        }
        setError('')
      } catch (e: any) {
        setError('读取失败：' + (e?.shortMessage || e?.message || e))
      }
      if (!stop) timer = setTimeout(tick, 3000)
    }
    tick()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [])

  return { world, error }
}
