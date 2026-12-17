import { useEffect, useRef, useState } from 'react'
import { tkey } from './data'
import type { WorldState } from './types'

export function hue(addr: string) {
  return parseInt(addr.slice(2, 8), 16) % 360
}

const dark = () => window.matchMedia('(prefers-color-scheme: dark)').matches
const GROUND = (d: boolean) => (d ? ['#2A2B26', '#2F4A35', '#46464C', '#23415A'] : ['#EFE8D8', '#B5CDA5', '#CFC9BE', '#AFCFE0'])
const GLYPH = ['', '🌲', '🪨', '🌊']
const FRESH = 6 * 3600 // a chunk opened within this many seconds is outlined in red

export default function WorldMap({
  world,
  picked,
  onPick,
}: {
  world: WorldState | null
  picked: string | null
  onPick: (a: string | null) => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(360)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const el = wrap.current!
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const b = world?.bounds ?? { x0: 0, y0: 0, x1: 48, y1: 48 }
  const bw = b.x1 - b.x0
  const bh = b.y1 - b.y0
  const fit = Math.min(width / bw, (width * 1.25) / bh) // whole world on screen at ×1
  const cell = Math.max(3, Math.floor(fit * zoom))
  const W = cell * bw
  const H = cell * bh

  useEffect(() => {
    const c = canvas.current
    if (!c || !world) return
    const dpr = window.devicePixelRatio || 1
    c.width = W * dpr
    c.height = H * dpr
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    const d = dark()
    const ground = GROUND(d)
    const big = cell >= 12
    g.fillStyle = d ? '#141417' : '#3B3A36' // unopened land: ink
    g.fillRect(0, 0, W, H)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    for (const [k, t] of world.tiles) {
      const [tx, ty] = k.split(',').map(Number)
      const x = (tx - b.x0) * cell
      const y = (ty - b.y0) * cell
      g.fillStyle = ground[t.t]
      g.fillRect(x, y, cell, cell)
      if (t.t !== 0) {
        if (big) {
          // A depleted forest, rock or fishing spot fades; it grows back.
          g.globalAlpha = 0.25 + 0.75 * Math.min(1, t.stock / 5)
          g.font = `${Math.floor(cell * 0.72)}px sans-serif`
          g.fillText(GLYPH[t.t], x + cell / 2, y + cell / 2 + 1)
          g.globalAlpha = 1
        } else if (t.stock < 1) {
          g.fillStyle = d ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.45)'
          g.fillRect(x, y, cell, cell)
        }
      }
      if (t.house) {
        // A house is its owner's seal: a red-bordered stamp in their colour.
        const m = Math.max(0.5, cell * 0.1)
        g.fillStyle = `hsl(${hue(t.house)} 60% 40%)`
        g.fillRect(x + m, y + m, cell - 2 * m, cell - 2 * m)
        g.strokeStyle = '#C8402F'
        g.lineWidth = Math.max(1, cell * 0.12)
        g.strokeRect(x + m, y + m, cell - 2 * m, cell - 2 * m)
        if (big) {
          g.fillStyle = '#fff'
          g.font = `${Math.floor(cell * 0.55)}px 'Brush','STKaiti','KaiTi',serif`
          g.fillText('宅', x + cell / 2, y + cell / 2 + 1)
        }
      }
    }
    if (big) {
      g.strokeStyle = d ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.05)'
      g.lineWidth = 1
      for (let i = 0; i <= bw; i++) {
        g.beginPath()
        g.moveTo(i * cell + 0.5, 0)
        g.lineTo(i * cell + 0.5, H)
        g.stroke()
      }
      for (let i = 0; i <= bh; i++) {
        g.beginPath()
        g.moveTo(0, i * cell + 0.5)
        g.lineTo(W, i * cell + 0.5)
        g.stroke()
      }
    }
    // Land opened recently gets a red dashed outline.
    const now = Date.now() / 1000
    const C = world.chunk
    g.setLineDash([Math.max(3, cell), Math.max(2, cell / 2)])
    g.strokeStyle = '#C8402F'
    g.lineWidth = Math.max(1.5, cell * 0.15)
    for (const e of world.events)
      if (e.kind === 'opened' && e.ts && now - e.ts < FRESH)
        g.strokeRect((e.x! * C - b.x0) * cell + 1, (e.y! * C - b.y0) * cell + 1, C * cell - 2, C * cell - 2)
    g.setLineDash([])
    // Residents: a coloured ink dot with the first character of their name; several on one tile fan out.
    const at = new Map<string, number>()
    for (const r of world.residents) {
      const k = tkey(r.x, r.y)
      const i = at.get(k) ?? 0
      at.set(k, i + 1)
      const off = i === 0 ? 0 : cell * 0.28
      const cx = (r.x - b.x0) * cell + cell / 2 + Math.cos(i * 2.1) * off
      const cy = (r.y - b.y0) * cell + cell / 2 + Math.sin(i * 2.1) * off
      g.beginPath()
      g.arc(cx, cy, Math.max(4.5, cell * 0.44), 0, Math.PI * 2)
      g.fillStyle = `hsl(${hue(r.addr)} 55% 42%)`
      g.fill()
      g.lineWidth = r.addr === picked ? Math.max(2, cell * 0.16) : big ? 1.5 : 1.2
      g.strokeStyle = r.addr === picked ? '#C8402F' : d ? '#ECEAE4' : '#17171B'
      g.stroke()
      if (!big) continue
      g.fillStyle = '#fff'
      g.font = `600 ${Math.floor(cell * 0.5)}px -apple-system,"PingFang SC","Noto Sans SC",sans-serif`
      g.fillText([...r.name][0] ?? '?', cx, cy + 1)
    }
  }, [world, cell, W, H, bw, bh, b.x0, b.y0, picked])

  useEffect(() => {
    // Zoomed in: scroll so the picked resident is in the middle.
    const r = world?.residents.find((x) => x.addr === picked)
    if (!r || zoom === 1 || !wrap.current) return
    const el = wrap.current
    el.scrollTo({ left: (r.x - b.x0) * cell - el.clientWidth / 2, top: (r.y - b.y0) * cell - el.clientHeight / 2, behavior: 'smooth' })
  }, [picked, zoom]) // eslint-disable-line react-hooks/exhaustive-deps

  function click(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!world) return
    const r0 = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r0.left) / cell + b.x0
    const y = (e.clientY - r0.top) / cell + b.y0
    let best: string | null = null
    let dist = Math.max(1.2, 10 / cell)
    for (const r of world.residents) {
      const dd = Math.hypot(r.x + 0.5 - x, r.y + 0.5 - y)
      if (dd < dist) {
        dist = dd
        best = r.addr
      }
    }
    onPick(best)
  }

  return (
    <div className="wmapbox">
      <div ref={wrap} className="wmap" style={{ height: zoom === 1 ? H || width : Math.min(H, width * 1.25) }}>
        {world ? (
          <canvas ref={canvas} style={{ width: W, height: H, margin: zoom === 1 ? '0 auto' : 0 }} onClick={click} />
        ) : (
          <div className="wloading">展开地图…</div>
        )}
      </div>
      <div className="wzoom">
        {[1, 2, 4].map((z) => (
          <button key={z} className={zoom === z ? 'on' : ''} onClick={() => setZoom(z)}>
            {z === 1 ? '全图' : `×${z}`}
          </button>
        ))}
      </div>
    </div>
  )
}
