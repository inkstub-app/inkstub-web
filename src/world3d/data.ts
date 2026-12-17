import { useEffect, useState } from 'react'
import {
  decodeEventLog,
  getCreate2Address,
  getCreateAddress,
  pad,
  parseAbi,
  toBytes,
  toEventSelector,
  toHex,
  type Hex,
} from 'viem'
import { client } from '../chain'

export const WORLD = '0xea78d44c8Fb712c3020545e88681F6c8F7A07a24' as const
export const CHUNK_SIZE = 16
export const POLL_MS = 5000

const LOG_STEP = 20_000
const CREATE3_PROXY_INITCODE_HASH: Hex = '0x21c35dbe1b344a2488cf3321d6ce542f8e9f305544ff09e4993a62319a497c1f'
const DATA_OFFSET = 1
const HEADER_BYTES = 3

const tableId = (name: string): Hex => {
  const bytes = new Uint8Array(32)
  bytes[0] = 0x74 // 't'
  bytes[1] = 0x62 // 'b'
  for (let i = 0; i < Math.min(16, name.length); i++) bytes[16 + i] = name.charCodeAt(i)
  return toHex(bytes)
}

const T_EXPLORED_CHUNK = tableId('ExploredChunk')
const T_ENTITY_OBJECT_TYPE = tableId('EntityObjectType')
const T_ENTITY_POSITION = tableId('EntityPosition')
const T_PLAYER_NAME = tableId('PlayerName')

const storeAbi = parseAbi([
  'event Store_SetRecord(bytes32 indexed tableId, bytes32[] keyTuple, bytes staticData, bytes32 encodedLengths, bytes dynamicData)',
  'event Store_SpliceStaticData(bytes32 indexed tableId, bytes32[] keyTuple, uint48 start, bytes data)',
  'event Store_DeleteRecord(bytes32 indexed tableId, bytes32[] keyTuple)',
])
const STORE_TOPICS = storeAbi.map((e) => toEventSelector(e))
const TABLE_TOPICS = [T_EXPLORED_CHUNK, T_ENTITY_OBJECT_TYPE, T_ENTITY_POSITION, T_PLAYER_NAME]

export type Vec3 = [number, number, number]

export type Player = {
  addr: string
  name: string
  x: number
  y: number
  z: number
}

export type DustWorldState = {
  block: number
  chunks: Map<string, { coord: Vec3; voxels: Uint8Array }>
  overrides: Map<string, number>
  revisions: Map<string, number>
  players: Player[]
  bounds: { min: Vec3; max: Vec3 } | null
}

export const ckey = (x: number, y: number, z: number) => `${x},${y},${z}`
export const addrHue = (addr: string) => (Number.parseInt(addr.slice(2, 6), 16) * 137) % 360

function packVec3([x, y, z]: Vec3): bigint {
  return (BigInt(x >>> 0) << 64n) | (BigInt(y >>> 0) << 32n) | BigInt(z >>> 0)
}

function s32(u: bigint): number {
  const v = u & 0xffffffffn
  return v >= 0x80000000n ? Number(v - 0x100000000n) : Number(v)
}

function unpackVec3(packed: bigint): Vec3 {
  return [s32(packed >> 64n), s32(packed >> 32n), s32(packed)]
}

function chunkPointer(world: Hex, coord: Vec3): Hex {
  const salt = pad(toBytes(packVec3(coord)), { size: 32 })
  const proxy = getCreate2Address({ from: world, salt, bytecodeHash: CREATE3_PROXY_INITCODE_HASH })
  return getCreateAddress({ from: proxy, nonce: 1n })
}

function hexToU8(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex
  const out = new Uint8Array(clean.length >> 1)
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

function decodeCString(buf: Uint8Array): string {
  let end = buf.indexOf(0)
  if (end === -1) end = buf.length
  return new TextDecoder().decode(buf.subarray(0, end)).trim()
}

// DUST player names are ASCII; the 墨洲 residents register these tags
const ZH_NAMES: Record<string, string> = {
  QiaofuASong: '樵夫阿松',
  YufuLaoHai: '渔夫老海',
  ShangrenXiaoJin: '商人小金',
  KuanggongShiTou: '矿工石头',
  TanxianjiaAYuan: '探险家阿远',
  NongfuMaiZi: '农夫麦子',
  TiejiangLaoTie: '铁匠老铁',
}

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

class WorldStore {
  block = -1
  explored = new Map<string, Vec3>()
  chunkBytes = new Map<string, Uint8Array>()
  objRecords = new Map<string, Uint8Array>()
  overrides = new Map<string, number>()
  posRecords = new Map<string, Uint8Array>()
  nameRecords = new Map<string, Uint8Array>()
  revisions = new Map<string, number>()

  private bumpChunk(cx: number, cy: number, cz: number) {
    const k = ckey(cx, cy, cz)
    this.revisions.set(k, (this.revisions.get(k) ?? 0) + 1)
  }

  private bumpVoxelNeighbors(x: number, y: number, z: number) {
    const cx = Math.floor(x / CHUNK_SIZE)
    const cy = Math.floor(y / CHUNK_SIZE)
    const cz = Math.floor(z / CHUNK_SIZE)
    this.bumpChunk(cx, cy, cz)
    const rx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
    const ry = ((y % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
    const rz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
    if (rx === 0) this.bumpChunk(cx - 1, cy, cz)
    if (rx === CHUNK_SIZE - 1) this.bumpChunk(cx + 1, cy, cz)
    if (ry === 0) this.bumpChunk(cx, cy - 1, cz)
    if (ry === CHUNK_SIZE - 1) this.bumpChunk(cx, cy + 1, cz)
    if (rz === 0) this.bumpChunk(cx, cy, cz - 1)
    if (rz === CHUNK_SIZE - 1) this.bumpChunk(cx, cy, cz + 1)
  }

  applyLog(raw: any) {
    let decoded: any
    try {
      decoded = decodeEventLog({ abi: storeAbi, data: raw.data, topics: raw.topics })
    } catch {
      return
    }
    const { eventName, args } = decoded
    const tid = (args.tableId as string).toLowerCase()
    const keys = args.keyTuple as Hex[]

    if (tid === T_EXPLORED_CHUNK) {
      if (keys.length < 3) return
      const coord: Vec3 = [s32(BigInt(keys[0])), s32(BigInt(keys[1])), s32(BigInt(keys[2]))]
      const k = ckey(...coord)
      if (eventName === 'Store_DeleteRecord') {
        this.explored.delete(k)
        this.bumpChunk(...coord)
      } else {
        const bytes = hexToU8(eventName === 'Store_SetRecord' ? args.staticData : args.data)
        if (bytes.some((b) => b !== 0)) {
          this.explored.set(k, coord)
          this.bumpChunk(...coord)
        }
      }
      return
    }

    if (tid === T_ENTITY_OBJECT_TYPE) {
      const entityId = keys[0]
      if (!entityId) return
      const big = BigInt(entityId)
      const entityType = Number(big >> 248n)
      if (entityType !== 0x03) return // Only Block entities (0x03) override voxel terrain
      const [x, y, z] = unpackVec3((big >> 152n) & ((1n << 96n) - 1n))
      const vk = ckey(x, y, z)
      if (eventName === 'Store_DeleteRecord') {
        this.objRecords.delete(entityId)
        this.overrides.delete(vk)
        this.bumpVoxelNeighbors(x, y, z)
        return
      }
      const buf = this.objRecords.get(entityId) ?? new Uint8Array(2)
      const patch = hexToU8(eventName === 'Store_SetRecord' ? args.staticData : args.data)
      const start = eventName === 'Store_SpliceStaticData' ? Number(args.start) : 0
      buf.set(patch.subarray(0, Math.max(0, 2 - start)), start)
      this.objRecords.set(entityId, buf)
      const val = (buf[0] << 8) | buf[1]
      if (val === 0) this.overrides.delete(vk)
      else this.overrides.set(vk, val)
      this.bumpVoxelNeighbors(x, y, z)
      return
    }

    if (tid === T_ENTITY_POSITION) {
      const entityId = keys[0]?.toLowerCase()
      if (!entityId || !entityId.startsWith('0x01')) return // Only Player base entities (0x01)
      const addr = '0x' + entityId.slice(4, 44)
      if (eventName === 'Store_DeleteRecord') {
        this.posRecords.delete(addr)
        return
      }
      const buf = this.posRecords.get(addr) ?? new Uint8Array(12)
      const patch = hexToU8(eventName === 'Store_SetRecord' ? args.staticData : args.data)
      const start = eventName === 'Store_SpliceStaticData' ? Number(args.start) : 0
      buf.set(patch.subarray(0, Math.max(0, 12 - start)), start)
      this.posRecords.set(addr, buf)
      return
    }

    if (tid === T_PLAYER_NAME) {
      const key = keys[0]?.toLowerCase()
      if (!key) return
      const addr = '0x' + key.slice(26)
      if (eventName === 'Store_DeleteRecord') {
        this.nameRecords.delete(addr)
        return
      }
      const buf = this.nameRecords.get(addr) ?? new Uint8Array(32)
      const patch = hexToU8(eventName === 'Store_SetRecord' ? args.staticData : args.data)
      const start = eventName === 'Store_SpliceStaticData' ? Number(args.start) : 0
      buf.set(patch.subarray(0, Math.max(0, 32 - start)), start)
      this.nameRecords.set(addr, buf)
    }
  }

  async ensureChunksLoaded() {
    const missing = [...this.explored.entries()].filter(([k]) => !this.chunkBytes.has(k))
    const BATCH = 12
    for (let i = 0; i < missing.length; i += BATCH) {
      const slice = missing.slice(i, i + BATCH)
      await Promise.all(
        slice.map(async ([k, coord]) => {
          const code = await client.getCode({ address: chunkPointer(WORLD, coord) })
          if (!code || code === '0x') return
          const raw = hexToU8(code)
          const start = DATA_OFFSET + HEADER_BYTES
          if (raw[DATA_OFFSET] !== 0x00 || raw.length < start + CHUNK_SIZE ** 3) return
          this.chunkBytes.set(k, raw.slice(start, start + CHUNK_SIZE ** 3))
          this.bumpVoxelNeighbors(coord[0] * CHUNK_SIZE, coord[1] * CHUNK_SIZE, coord[2] * CHUNK_SIZE)
          this.bumpVoxelNeighbors(
            (coord[0] + 1) * CHUNK_SIZE - 1,
            (coord[1] + 1) * CHUNK_SIZE - 1,
            (coord[2] + 1) * CHUNK_SIZE - 1,
          )
        }),
      )
    }
  }

  snapshot(): DustWorldState {
    const chunks = new Map<string, { coord: Vec3; voxels: Uint8Array }>()
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    for (const [k, coord] of this.explored) {
      const voxels = this.chunkBytes.get(k)
      if (!voxels) continue
      chunks.set(k, { coord, voxels })
      minX = Math.min(minX, coord[0] * CHUNK_SIZE)
      minY = Math.min(minY, coord[1] * CHUNK_SIZE)
      minZ = Math.min(minZ, coord[2] * CHUNK_SIZE)
      maxX = Math.max(maxX, (coord[0] + 1) * CHUNK_SIZE)
      maxY = Math.max(maxY, (coord[1] + 1) * CHUNK_SIZE)
      maxZ = Math.max(maxZ, (coord[2] + 1) * CHUNK_SIZE)
    }

    const players: Player[] = []
    for (const [addr, buf] of this.posRecords) {
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      const rawName = this.nameRecords.get(addr)
      const parsed = rawName ? decodeCString(rawName) : ''
      players.push({
        addr,
        name: ZH_NAMES[parsed] || parsed || shortAddr(addr),
        x: dv.getInt32(0, false),
        y: dv.getInt32(4, false),
        z: dv.getInt32(8, false),
      })
    }
    players.sort((a, b) => a.addr.localeCompare(b.addr))

    return {
      block: this.block,
      chunks,
      overrides: new Map(this.overrides),
      revisions: new Map(this.revisions),
      players,
      bounds: chunks.size ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null,
    }
  }
}

async function fetchStoreLogs(fromBlock: number, toBlock: number): Promise<any[]> {
  const all: any[] = []
  for (let start = fromBlock; start <= toBlock; start += LOG_STEP) {
    const end = Math.min(toBlock, start + LOG_STEP - 1)
    const logs = (await client.request({
      method: 'eth_getLogs',
      params: [
        {
          address: WORLD,
          fromBlock: toHex(start),
          toBlock: toHex(end),
          topics: [STORE_TOPICS, TABLE_TOPICS],
        },
      ] as any,
    })) as any[]
    for (const l of logs) all.push(l)
  }
  return all
}

export function useDustWorld() {
  const [state, setState] = useState<DustWorldState | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const store = new WorldStore()
    let stop = false
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        const latest = Number(await client.getBlockNumber())
        if (latest > store.block) {
          const logs = await fetchStoreLogs(store.block + 1, latest)
          for (const l of logs) store.applyLog(l)
          store.block = latest
          await store.ensureChunksLoaded()
          if (!stop) setState(store.snapshot())
        }
        if (!stop) setError('')
      } catch (e: any) {
        if (!stop) setError(e?.shortMessage || e?.message || String(e))
      }
      if (!stop) timer = setTimeout(poll, POLL_MS)
    }

    poll()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [])

  return { state, error }
}
