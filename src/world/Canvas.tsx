// The map viewport: a scrollable area the size of the whole open land, with a canvas stuck to
// the visible part. Each chunk's static ink drawing is cached offscreen per zoom; every frame
// composites the visible chunks, then draws live water ripples and residents on top.
import { useEffect, useRef, useState } from 'react'
import { drawChunk, figure, INK, PAPER, ripples, type ArtTile, type Biome } from './art'

export type MapModel = {
  C: number // tiles per chunk side
  chunks: [number, number][]
  bounds: { x0: number; y0: number; x1: number; y1: number }
  at: (x: number, y: number) => ArtTile | undefined
  version: (cx: number, cy: number) => string // changes when a chunk's tiles change
  loaded: (cx: number, cy: number) => boolean
  need: (cx: number, cy: number) => void // ask for a chunk's tiles
  residents: { addr: string; name: string; x: number; y: number }[]
  fresh: [number, number][] // chunks opened recently: outlined
}

const ZOOMS = [1, 2, 4]

export default function MapCanvas({ model, picked, onPick }: { model: MapModel | null; picked: string | null; onPick: (a: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cache = useRef(new Map<string, { key: string; img: HTMLCanvasElement }>())
  const live = useRef({ model, picked })
  live.current = { model, picked }
  const [size, setSize] = useState({ w: 360, h: 360 })
  const [zoom, setZoom] = useState(1)

  const b = model?.bounds ?? { x0: 0, y0: 0, x1: 48, y1: 48 }
  const bw = b.x1 - b.x0
  const bh = b.y1 - b.y0
  const fit = Math.min(size.w / bw, (size.w * 1.2) / bh)
  const cell = Math.max(3, Math.round(fit * zoom * 4) / 4)
  const W = Math.ceil(cell * bw)
  const H = Math.ceil(cell * bh)
  const viewH = Math.min(H, Math.round(size.w * 1.2))
  const geo = useRef({ cell, W, H })
  geo.current = { cell, W, H }

  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Draw loop: ~20 fps while visible (ripples move), otherwise idle.
  useEffect(() => {
    let raf = 0
    let last = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (now - last < 50) return
      last = now
      const el = box.current
      const c = canvas.current
      const m = live.current.model
      if (!el || !c || !m) return
      const { cell } = geo.current
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const vw = el.clientWidth
      const vh = el.clientHeight
      if (c.width !== Math.round(vw * dpr) || c.height !== Math.round(vh * dpr)) {
        c.width = Math.round(vw * dpr)
        c.height = Math.round(vh * dpr)
        c.style.width = vw + 'px'
        c.style.height = vh + 'px'
      }
      const g = c.getContext('2d')!
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.fillStyle = PAPER
      g.fillRect(0, 0, vw, vh)
      const sx = el.scrollLeft
      const sy = el.scrollTop
      const { C, bounds } = m
      // world tile at the viewport's top-left
      const wx0 = bounds.x0 + sx / cell
      const wy0 = bounds.y0 + sy / cell
      const wx1 = wx0 + vw / cell
      const wy1 = wy0 + vh / cell
      // unopened land inside the bounds: ink
      g.fillStyle = '#3E3B36'
      g.fillRect(0, 0, vw, vh)
      const seen: [number, number, Biome][] = []
      for (const [cx, cy] of m.chunks) {
        const x0 = cx * C
        const y0 = cy * C
        const near = !(x0 + 2 * C < wx0 || y0 + 2 * C < wy0 || x0 - C > wx1 || y0 - C > wy1)
        if (near && !m.loaded(cx, cy)) m.need(cx, cy) // the view plus one chunk around it
        if (x0 + C < wx0 || y0 + C < wy0 || x0 > wx1 || y0 > wy1) continue
        if (!m.loaded(cx, cy)) {
          g.fillStyle = '#E9E2D2'
          g.fillRect((x0 - wx0) * cell, (y0 - wy0) * cell, C * cell, C * cell)
          continue
        }
        const key = `${cell}:${dpr}:${m.version(cx, cy)}`
        let hit = cache.current.get(`${cx},${cy}`)
        if (!hit || hit.key !== key) {
          hit = { key, img: drawChunk(C, cell, dpr, x0, y0, m.at) }
          cache.current.set(`${cx},${cy}`, hit)
        }
        g.drawImage(hit.img, (x0 - wx0) * cell, (y0 - wy0) * cell, C * cell, C * cell)
        for (let y = Math.max(y0, Math.floor(wy0)); y < Math.min(y0 + C, Math.ceil(wy1)); y++)
          for (let x = Math.max(x0, Math.floor(wx0)); x < Math.min(x0 + C, Math.ceil(wx1)); x++) {
            const t = m.at(x, y)
            if (t && (t.biome === 'deep' || t.biome === 'shallow')) seen.push([x, y, t.biome])
          }
      }
      ripples(g, seen, cell, wx0, wy0, now)
      // an old map's frame: a heavy ink line and a fine one inside it
      {
        const fx = (bounds.x0 - wx0) * cell
        const fy = (bounds.y0 - wy0) * cell
        const fw = (bounds.x1 - bounds.x0) * cell
        const fh = (bounds.y1 - bounds.y0) * cell
        g.strokeStyle = INK
        g.lineWidth = 3
        g.strokeRect(fx + 1.5, fy + 1.5, fw - 3, fh - 3)
        g.lineWidth = 0.8
        g.strokeRect(fx + 6, fy + 6, fw - 12, fh - 12)
      }
      // newly opened land: a red dashed brush outline
      g.setLineDash([Math.max(4, cell), Math.max(3, cell / 2)])
      g.strokeStyle = '#C8402F'
      g.lineWidth = Math.max(1.5, cell * 0.12)
      for (const [cx, cy] of m.fresh) g.strokeRect((cx * C - wx0) * cell + 1, (cy * C - wy0) * cell + 1, C * cell - 2, C * cell - 2)
      g.setLineDash([])
      // residents (figures; names when zoomed in)
      const picked = live.current.picked
      const stack = new Map<string, number>()
      const label = cell >= 14
      const list = [...m.residents].sort((a, b) => a.y - b.y)
      for (const r of list) {
        if (r.x < wx0 - 1 || r.y < wy0 - 1 || r.x > wx1 + 1 || r.y > wy1 + 1) continue
        const k = `${r.x},${r.y}`
        const i = stack.get(k) ?? 0
        stack.set(k, i + 1)
        const off = i === 0 ? 0 : cell * 0.3
        const px = (r.x - wx0 + 0.5) * cell + Math.cos(i * 2.1) * off
        const py = (r.y - wy0 + 0.5) * cell + Math.sin(i * 2.1) * off * 0.6
        figure(g, px, py, cell, r.addr, r.addr === picked)
        if (label || r.addr === picked) {
          const name = r.name.length > 8 ? r.name.slice(0, 8) + '…' : r.name
          g.font = `500 ${Math.max(10, Math.min(13, cell * 0.5))}px -apple-system,"PingFang SC","Noto Sans SC",sans-serif`
          g.textAlign = 'center'
          g.textBaseline = 'top'
          g.lineWidth = 3
          g.strokeStyle = 'rgba(244,239,227,.9)'
          g.strokeText(name, px, py + Math.max(5, cell * 0.8) * 0.48)
          g.fillStyle = INK
          g.fillText(name, px, py + Math.max(5, cell * 0.8) * 0.48)
        }
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // Keep the cache from growing without bound when zooming back and forth.
  useEffect(() => {
    if (cache.current.size > 400) cache.current.clear()
  }, [cell])

  // Zoomed in: bring the picked resident to the middle.
  useEffect(() => {
    const r = model?.residents.find((x) => x.addr === picked)
    const el = box.current
    if (!r || !el || zoom === 1) return
    el.scrollTo({ left: (r.x - b.x0) * cell - el.clientWidth / 2, top: (r.y - b.y0) * cell - el.clientHeight / 2, behavior: 'smooth' })
  }, [picked, zoom]) // eslint-disable-line react-hooks/exhaustive-deps

  function setZ(z: number) {
    const el = box.current
    if (!el) return setZoom(z)
    // keep the centre of the view where it is
    const cx = (el.scrollLeft + el.clientWidth / 2) / W
    const cy = (el.scrollTop + el.clientHeight / 2) / H
    setZoom(z)
    requestAnimationFrame(() => {
      const { W: W2, H: H2 } = geo.current
      el.scrollTo({ left: cx * W2 - el.clientWidth / 2, top: cy * H2 - el.clientHeight / 2 })
    })
  }

  function click(e: React.MouseEvent<HTMLDivElement>) {
    const m = model
    const el = box.current
    if (!m || !el) return
    const r0 = el.getBoundingClientRect()
    const x = (e.clientX - r0.left + el.scrollLeft) / cell + b.x0
    const y = (e.clientY - r0.top + el.scrollTop) / cell + b.y0
    let best: string | null = null
    let dist = Math.max(1.2, 14 / cell)
    for (const r of m.residents) {
      const d = Math.hypot(r.x + 0.5 - x, r.y + 0.5 - y)
      if (d < dist) {
        dist = d
        best = r.addr
      }
    }
    onPick(best)
  }

  return (
    <div className="wmapbox">
      <div ref={box} className="wmap" style={{ height: viewH || size.w }} onClick={click}>
        <div style={{ width: W, height: H, position: 'relative' }}>
          <canvas ref={canvas} className="wcanvas" />
        </div>
        {!model && <div className="wloading">展开地图…</div>}
      </div>
      <div className="wzoom">
        {ZOOMS.map((z) => (
          <button key={z} className={zoom === z ? 'on' : ''} onClick={() => setZ(z)}>
            {z === 1 ? '全图' : `×${z}`}
          </button>
        ))}
      </div>
    </div>
  )
}
