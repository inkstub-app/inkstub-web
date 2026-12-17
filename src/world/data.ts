// 墨洲: the whole world is public contract state, and anyone can add to it (residents, land,
// notes), so nothing here reads "everything": the map loads genesis and then only the chunks
// it is about to show; residents come a page at a time up to a cap; every 3 s only the new
// events are read and patched in. Every few minutes the loaded part is reloaded (stock
// regrows with time, which no event reports).
import { useEffect, useRef, useState } from 'react'
import { decodeEventLog, hexToString, type Hex } from 'viem'
import { client } from '../chain'
import abi from './world.abi.json'
import address from './world.address.json'
import type { Bounds, Catalog, Event, Recipe, Resident, Tile, WorldState } from './types'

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
  const [terrain, stock, building, owner] = (await read('chunk', [cx, cy])) as [number[], number[], number[], string[]]
  for (let i = 0; i < C * C; i++) {
    const t = Number(terrain[i])
    if (t === 255) continue
    const o = lower(owner[i])
    tiles.set(tkey(cx * C + (i % C), cy * C + Math.floor(i / C)), {
      t,
      stock: Number(stock[i]),
      building: Number(building[i]),
      owner: ZERO.test(o) ? null : o,
    })
  }
}

async function readCatalog(): Promise<Catalog> {
  const [[items, values], terrains, [buildings], recipes] = await Promise.all([
    read('itemsInfo'),
    read('terrainsInfo'),
    read('buildingsInfo'),
    read('recipes'),
  ])
  return {
    items: [...items],
    values: values.map(Number),
    terrains: [...terrains],
    buildings: [...buildings],
    recipes: (recipes as any[]).map((r) => ({
      in1: Number(r.in1),
      a1: Number(r.a1),
      in2: Number(r.in2),
      a2: Number(r.a2),
      out: Number(r.out),
      n: Number(r.n),
      building: Number(r.building),
    })) as Recipe[],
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
    items: (v.items ?? []).map(Number),
    buildings: Number(v.buildings),
    score: Number(v.score),
  }
}

const KIND: Record<string, Event['kind']> = {
  Joined: 'joined',
  Moved: 'moved',
  Gathered: 'gathered',
  ToolBroke: 'broke',
  Ate: 'ate',
  Crafted: 'crafted',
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
    else if (kind === 'crafted') Object.assign(e, { who: lower(a.who), recipe: Number(a.recipe), times: Number(a.times) })
    else if (kind === 'built') Object.assign(e, { who: lower(a.who), building: Number(a.kind), x: Number(a.x), y: Number(a.y) })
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

let loads = 0
const RES_CAP = 2000 // residents kept in memory; the rest are only counted
const GENESIS = 9

/** Full (re)load: the chunk list, tiles for the chunks already loaded (genesis at first),
 *  and the first pages of residents. More residents and chunks come lazily. */
async function loadAll(block: number, prev: WorldState | null): Promise<WorldState> {
  const C = prev?.chunk ?? Number(await read('CHUNK'))
  const [chunks, total, catalog] = await Promise.all([readChunks(), read('residentsCount').then(Number), prev?.catalog ?? readCatalog()])
  const want = prev ? [...prev.loaded] : chunks.slice(0, GENESIS).map(([x, y]) => `${x},${y}`)
  const tiles = new Map<string, Tile>()
  await Promise.all(want.map((k) => readChunk(tiles, C, ...(k.split(',').map(Number) as [number, number]))))
  const keep = Math.min(total, Math.max(PAGE, prev?.residents.length ?? 0))
  const pages = []
  for (let off = 0; off < keep; off += PAGE) pages.push(read('residentsPage', [BigInt(off), BigInt(PAGE)]))
  const residents = ((await Promise.all(pages)) as any[][]).flat().map(toResident)
  const events = prev?.events ?? (await readEvents(Math.max(0, block - BACKLOG), block)).slice(0, 400)
  return {
    chunk: C,
    chunks,
    tiles,
    loaded: new Set(want),
    versions: new Map(),
    load: ++loads,
    bounds: bounds(chunks, C),
    residents,
    residentsTotal: total,
    events,
    block,
    catalog,
  }
}

/** One more page of residents, and any chunks the map asked for. */
async function lazy(s: WorldState, needed: Set<string>): Promise<WorldState> {
  let next = s
  const todo = [...needed].filter((k) => !s.loaded.has(k)).slice(0, 8)
  if (todo.length) {
    const tiles = new Map(s.tiles)
    const loaded = new Set(s.loaded)
    const versions = new Map(s.versions)
    await Promise.all(
      todo.map(async (k) => {
        await readChunk(tiles, s.chunk, ...(k.split(',').map(Number) as [number, number]))
        loaded.add(k)
        versions.set(k, (versions.get(k) ?? 0) + 1)
      }),
    )
    for (const k of todo) needed.delete(k)
    next = { ...next, tiles, loaded, versions }
  }
  const have = next.residents.length
  if (have < Math.min(next.residentsTotal, RES_CAP)) {
    const page = ((await read('residentsPage', [BigInt(have), BigInt(PAGE)])) as any[]).map(toResident)
    const seen = new Set(next.residents.map((r) => r.addr))
    next = { ...next, residents: [...next.residents, ...page.filter((r) => !seen.has(r.addr))] }
  }
  return next
}

const chunkOf = (v: number, C: number) => Math.floor(v / C)

/** Apply new events to a copy of the state, re-reading only what they touched. */
async function patch(s: WorldState, fresh: Event[], block: number): Promise<WorldState> {
  const touched = new Set<string>()
  const tiles = new Map(s.tiles)
  const versions = new Map(s.versions)
  const chunks = [...s.chunks]
  const C = s.chunk
  const reread = new Set<string>() // loaded chunks whose tiles changed: re-read them whole
  let joined = 0
  for (const e of [...fresh].reverse()) {
    if (e.kind === 'joined') joined++
    if (['moved', 'gathered', 'broke', 'ate', 'crafted', 'built', 'gave', 'opened'].includes(e.kind)) touched.add(e.who)
    if (e.kind === 'joined' && s.residents.length < RES_CAP) touched.add(e.who)
    if (e.kind === 'gave' || e.kind === 'items') {
      touched.add(e.who)
      touched.add(e.to!)
    }
    if ((e.kind === 'built' || e.kind === 'gathered') && e.x !== undefined) {
      const k = `${chunkOf(e.x, C)},${chunkOf(e.y!, C)}`
      if (s.loaded.has(k)) reread.add(k)
    }
    if (e.kind === 'opened' && !chunks.some(([x, y]) => x === e.x && y === e.y)) chunks.push([e.x!, e.y!])
  }
  await Promise.all(
    [...reread].map(async (k) => {
      await readChunk(tiles, C, ...(k.split(',').map(Number) as [number, number]))
      versions.set(k, (versions.get(k) ?? 0) + 1)
    }),
  )
  // Re-read residents we keep (or newcomers while under the cap); others are just counted.
  const byAddr = new Map(s.residents.map((r) => [r.addr, r]))
  const reads = [...touched].filter((a) => byAddr.has(a) || byAddr.size < RES_CAP).slice(0, 200)
  const updated = await Promise.all(reads.map((a) => read('resident', [a]).then(toResident)))
  for (const r of updated) if (!ZERO.test(r.addr) && r.name) byAddr.set(r.addr, r)
  const events = [...fresh, ...s.events].slice(0, 400)
  return {
    ...s,
    tiles,
    versions,
    chunks,
    bounds: bounds(chunks, C),
    residents: [...byAddr.values()],
    residentsTotal: s.residentsTotal + joined,
    events,
    block,
  }
}

export async function toolWear(addr: string): Promise<number[]> {
  return ((await read('toolWear', [addr])) as any[]).map(Number)
}

export function useWorld() {
  const [world, setWorld] = useState<WorldState | null>(null)
  const [error, setError] = useState('')
  const state = useRef<WorldState | null>(null)
  const full = useRef(0)
  const needed = useRef(new Set<string>())
  const poke = useRef<() => void>(() => {})

  useEffect(() => {
    let stop = false
    let running = false
    let timer: ReturnType<typeof setTimeout>
    async function tick() {
      if (running) return
      running = true
      clearTimeout(timer)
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
        s = await lazy(s, needed.current)
        if (s !== state.current) {
          await stamp(s.events)
          state.current = s
          if (!stop) setWorld(s)
        }
        setError('')
      } catch (e: any) {
        setError('读取失败：' + (e?.shortMessage || e?.message || e))
      }
      running = false
      if (!stop) timer = setTimeout(tick, needed.current.size ? 100 : 3000)
    }
    poke.current = () => {
      if (!running) {
        clearTimeout(timer)
        timer = setTimeout(tick, 60)
      }
    }
    tick()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [])

  /** The map asks for a chunk it is about to show. */
  const need = useRef((cx: number, cy: number) => {
    const k = `${cx},${cy}`
    if (state.current?.loaded.has(k) || needed.current.has(k)) return
    needed.current.add(k)
    poke.current()
  }).current

  return { world, error, need }
}
