export type Terrain = 0 | 1 | 2 | 3 // grass, forest, rock, water
export type Tile = { t: Terrain; stock: number; house: string | null }
export type Resident = {
  addr: string
  name: string
  x: number
  y: number
  energy: number
  wood: number
  stone: number
  food: number
  houses: number
  score: number
}
export type Event = {
  key: string
  block: number
  ts: number // unix seconds, 0 until known
  kind: 'joined' | 'moved' | 'gathered' | 'ate' | 'built' | 'gave' | 'said' | 'opened' | 'approved' | 'items' | 'burned' | 'noted'
  who: string
  to?: string
  item?: number
  amount?: number
  x?: number
  y?: number
  ok?: boolean
  module?: string
  text?: string
}
export type Bounds = { x0: number; y0: number; x1: number; y1: number } // tiles, x1/y1 exclusive
export type WorldState = {
  chunk: number // tiles per chunk side (16)
  chunks: [number, number][] // open chunks, opening order
  tiles: Map<string, Tile> // "x,y" → tile, open land only
  bounds: Bounds
  residents: Resident[]
  events: Event[] // newest first
  block: number
}
