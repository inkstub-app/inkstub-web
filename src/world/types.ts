export type Tile = { t: number; stock: number; building: number; owner: string | null }
export type Resident = {
  addr: string
  name: string
  x: number
  y: number
  energy: number
  items: number[]
  buildings: number
  score: number
}
export type Recipe = { in1: number; a1: number; in2: number; a2: number; out: number; n: number; building: number }
export type Catalog = {
  items: string[]
  values: number[]
  terrains: string[]
  buildings: string[] // by kind, [0] = ''
  recipes: Recipe[]
}
export type Event = {
  key: string
  block: number
  ts: number // unix seconds, 0 until known
  kind:
    | 'joined'
    | 'moved'
    | 'gathered'
    | 'broke'
    | 'ate'
    | 'crafted'
    | 'built'
    | 'gave'
    | 'said'
    | 'opened'
    | 'approved'
    | 'items'
    | 'burned'
    | 'noted'
  who: string
  to?: string
  item?: number
  amount?: number
  x?: number
  y?: number
  ok?: boolean
  module?: string
  recipe?: number
  times?: number
  building?: number
  text?: string
}
export type Bounds = { x0: number; y0: number; x1: number; y1: number } // tiles, x1/y1 exclusive
export type WorldState = {
  chunk: number // tiles per chunk side (16)
  chunks: [number, number][] // open chunks, opening order
  tiles: Map<string, Tile> // "x,y" → tile, loaded chunks only
  loaded: Set<string> // "cx,cy" of chunks whose tiles are loaded
  versions: Map<string, number> // "cx,cy" → bumps when that chunk's tiles change
  load: number // bumps on every full reload
  bounds: Bounds
  residents: Resident[] // the first pages (lazily, up to a cap)
  residentsTotal: number
  events: Event[] // newest first
  block: number
  catalog: Catalog
}
