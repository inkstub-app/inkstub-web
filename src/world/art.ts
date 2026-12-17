// 墨洲 drawn as an ink-wash map on rice paper, procedurally: soft biome washes (a tiny
// per-tile colour image scaled up with smoothing, so neighbouring biomes bleed into each
// other), then brush details per tile: stippled sand, grass tufts, ink trees, mountain
// strokes with ore glints, clay cracks. Buildings are small drawings per kind. Water ripples
// and residents are drawn live on top. Everything is seeded by tile coordinates, so the
// same land always looks the same.

export type Biome =
  | 'deep'
  | 'shallow'
  | 'beach'
  | 'plains'
  | 'meadow'
  | 'forest'
  | 'dense'
  | 'hills'
  | 'mountain'
  | 'iron'
  | 'copper'
  | 'gold'
  | 'clay'
  | 'closed'

export type ArtTile = { biome: Biome; stock: number; max: number; building: string | null; owner: string | null }

// Washes on paper: muted mineral pigments (石青, 石绿, 赭石, 藤黄 thinned).
export const WASH: Record<Biome, [number, number, number]> = {
  deep: [92, 128, 150],
  shallow: [150, 185, 196],
  beach: [233, 220, 190],
  plains: [232, 227, 205],
  meadow: [206, 217, 172],
  forest: [168, 190, 148],
  dense: [128, 156, 120],
  hills: [210, 200, 172],
  mountain: [168, 163, 152],
  iron: [158, 156, 152],
  copper: [170, 150, 132],
  gold: [176, 160, 120],
  clay: [206, 168, 136],
  closed: [62, 60, 56],
}
export const PAPER = '#F4EFE3'
export const INK = '#2B2925'

export function rand(x: number, y: number, k = 0) {
  // Small deterministic hash → [0,1).
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(k | 0, 1597334677)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h = Math.imul(h ^ (h >>> 13), 3266489917)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export const isWater = (b: Biome) => b === 'deep' || b === 'shallow'

/** The static layer of one chunk (C×C tiles) at `cell` px per tile, with ink details. */
export function drawChunk(
  C: number,
  cell: number,
  dpr: number,
  ox: number, // world x of the chunk's first tile
  oy: number,
  at: (x: number, y: number) => ArtTile | undefined,
): HTMLCanvasElement {
  const px = Math.ceil(C * cell * dpr)
  const out = document.createElement('canvas')
  out.width = px
  out.height = px
  const g = out.getContext('2d')!
  // 1. Wash: a (C+2)² image, one pixel per tile including a border from the neighbours,
  //    scaled up smoothly so biomes blend at their edges.
  const n = C + 2
  const tiny = document.createElement('canvas')
  tiny.width = n
  tiny.height = n
  const tg = tiny.getContext('2d')!
  const img = tg.createImageData(n, n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      // beyond this chunk's open neighbours, repeat the edge tile so nothing dark bleeds in
      const t = at(ox + i - 1, oy + j - 1) ?? at(ox + Math.min(C - 1, Math.max(0, i - 1)), oy + Math.min(C - 1, Math.max(0, j - 1)))
      const [r, gg, b] = WASH[t ? (isWater(t.biome) ? 'beach' : t.biome) : 'closed']
      const k = (j * n + i) * 4
      const v = (rand(ox + i, oy + j, 7) - 0.5) * 10 // a little unevenness in the wash
      img.data[k] = r + v
      img.data[k + 1] = gg + v
      img.data[k + 2] = b + v
      img.data[k + 3] = 255
    }
  tg.putImageData(img, 0, 0)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  const s = cell * dpr
  g.filter = `blur(${(s * 0.55).toFixed(1)}px)` // softer bleed where supported
  g.drawImage(tiny, -s, -s, n * s, n * s) // pixel centres on tile centres
  g.filter = 'none'
  g.save()
  g.scale(dpr, dpr)
  water(g, C, cell, ox, oy, at)
  // 2. Paper grain.
  g.globalAlpha = 0.05
  g.fillStyle = INK
  for (let i = 0; i < C * C * 2; i++) {
    const rx = rand(ox, oy, i * 3 + 1) * C * cell
    const ry = rand(ox, oy, i * 3 + 2) * C * cell
    g.fillRect(rx, ry, 0.7, 0.7)
  }
  g.globalAlpha = 1
  // 3. Brush details per tile.
  for (let j = 0; j < C; j++)
    for (let i = 0; i < C; i++) {
      const x = ox + i
      const y = oy + j
      const t = at(x, y)
      if (!t) continue
      const px0 = i * cell
      const py0 = j * cell
      detail(g, t, x, y, px0, py0, cell, (dx, dy) => at(x + dx, y + dy))
    }
  // 4. Buildings over the details.
  for (let j = 0; j < C; j++)
    for (let i = 0; i < C; i++) {
      const t = at(ox + i, oy + j)
      if (t?.building) building(g, t.building, t.owner, i * cell, j * cell, cell, t.stock > 0)
    }
  g.restore()
  return out
}

function tree(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, k: number, faded: boolean) {
  g.globalAlpha = faded ? 0.35 : 1
  // trunk
  g.strokeStyle = '#4A3B2A'
  g.lineWidth = Math.max(0.6, r * 0.18)
  g.beginPath()
  g.moveTo(cx, cy + r * 0.9)
  g.lineTo(cx, cy + r * 0.1)
  g.stroke()
  // crown: two or three ink dabs, darker underneath
  const greens = ['#3F5E3C', '#557A4C', '#6E8F5E']
  for (let d = 0; d < 3; d++) {
    const a = k * 6.28 + d * 2.1
    g.fillStyle = greens[d]
    g.beginPath()
    g.ellipse(cx + Math.cos(a) * r * 0.25, cy - r * 0.15 - d * r * 0.18, r * (0.62 - d * 0.12), r * (0.5 - d * 0.1), 0, 0, Math.PI * 2)
    g.fill()
  }
  g.globalAlpha = 1
}

function detail(
  g: CanvasRenderingContext2D,
  t: ArtTile,
  x: number,
  y: number,
  px: number,
  py: number,
  cell: number,
  _nb: (dx: number, dy: number) => ArtTile | undefined,
) {
  const r = (k: number) => rand(x, y, k)
  const full = t.max ? Math.max(0, Math.min(1, t.stock / t.max)) : 1
  switch (t.biome) {
    case 'beach': {
      g.fillStyle = 'rgba(150,120,80,.35)'
      for (let i = 0; i < 6; i++) g.fillRect(px + r(i) * cell, py + r(i + 9) * cell, 0.8, 0.8)
      break
    }
    case 'plains':
    case 'meadow': {
      if (cell < 7) break
      g.strokeStyle = t.biome === 'meadow' ? 'rgba(80,110,60,.55)' : 'rgba(120,120,80,.35)'
      g.lineWidth = 0.7
      const n = t.biome === 'meadow' ? 3 : 1
      for (let i = 0; i < n; i++) {
        const bx = px + r(i) * cell
        const by = py + (0.4 + r(i + 4) * 0.5) * cell
        g.beginPath()
        g.moveTo(bx - cell * 0.08, by)
        g.quadraticCurveTo(bx - cell * 0.05, by - cell * 0.15, bx - cell * 0.1, by - cell * 0.22)
        g.moveTo(bx, by)
        g.quadraticCurveTo(bx + cell * 0.02, by - cell * 0.18, bx + cell * 0.08, by - cell * 0.25)
        g.stroke()
      }
      if (t.biome === 'meadow' && r(20) < 0.35) {
        g.fillStyle = r(21) < 0.5 ? '#D98A8A' : '#E8C766'
        g.beginPath()
        g.arc(px + r(22) * cell, py + r(23) * cell, Math.max(0.8, cell * 0.06), 0, Math.PI * 2)
        g.fill()
      }
      break
    }
    case 'forest':
    case 'dense': {
      const n = t.biome === 'dense' ? 3 : r(1) < 0.5 ? 1 : 2
      const shown = Math.max(full > 0 ? 1 : 0, Math.round(n * full))
      for (let i = 0; i < n; i++) {
        const cx = px + (0.2 + r(i + 2) * 0.6) * cell
        const cy = py + (0.25 + r(i + 5) * 0.5) * cell
        if (i < shown) tree(g, cx, cy, cell * (t.biome === 'dense' ? 0.36 : 0.42), r(i + 8), false)
        else {
          // a stump where a tree was cut
          g.fillStyle = '#6B5640'
          g.fillRect(cx - cell * 0.05, cy + cell * 0.2, cell * 0.1, cell * 0.08)
        }
      }
      break
    }
    case 'hills': {
      if (r(13) < 0.3) break
      g.strokeStyle = `rgba(90,80,60,${(0.25 + r(14) * 0.3).toFixed(2)})`
      g.lineWidth = Math.max(0.7, cell * 0.07)
      g.lineCap = 'round'
      const w = cell * (0.5 + r(15) * 0.6)
      const bx = px + r(1) * (cell - w * 0.6)
      const by = py + cell * (0.55 + r(2) * 0.3)
      g.beginPath()
      g.moveTo(bx, by)
      g.quadraticCurveTo(bx + w * 0.45, by - cell * (0.25 + r(3) * 0.25), bx + w, by + cell * 0.04)
      g.stroke()
      g.lineCap = 'butt'
      break
    }
    case 'mountain':
    case 'iron':
    case 'copper':
    case 'gold': {
      if (t.biome === 'mountain' && r(11) < 0.35) break // let neighbouring peaks breathe
      const big = 1 + r(12) * 0.6
      g.save()
      g.translate(px + cell / 2, py + cell)
      g.scale(big, big)
      g.translate(-(px + cell / 2), -(py + cell))
      const h = 0.55 + r(1) * 0.25
      const bx = px + cell * 0.1
      const top = py + cell * (1 - h)
      const peak = bx + cell * (0.35 + r(2) * 0.2)
      const base = py + cell * 0.92
      const left = bx
      const right = bx + cell * 0.85
      // wash: dark at the ridge, fading to nothing at the foot
      const grad = g.createLinearGradient(0, top, 0, base)
      grad.addColorStop(0, 'rgba(55,52,46,.62)')
      grad.addColorStop(1, 'rgba(55,52,46,0)')
      g.fillStyle = grad
      g.beginPath()
      g.moveTo(left, base)
      g.quadraticCurveTo(left + (peak - left) * 0.45, top + (base - top) * 0.35, peak, top)
      g.quadraticCurveTo(peak + (right - peak) * 0.55, top + (base - top) * 0.4, right, base)
      g.closePath()
      g.fill()
      // brush: a strong left ridge, a light right ridge, a crease
      g.strokeStyle = INK
      g.lineCap = 'round'
      g.globalAlpha = 0.85
      g.lineWidth = Math.max(0.9, cell * 0.09)
      g.beginPath()
      g.moveTo(left, base)
      g.quadraticCurveTo(left + (peak - left) * 0.45, top + (base - top) * 0.35, peak, top)
      g.stroke()
      g.globalAlpha = 0.45
      g.lineWidth = Math.max(0.6, cell * 0.05)
      g.beginPath()
      g.moveTo(peak, top)
      g.quadraticCurveTo(peak + (right - peak) * 0.55, top + (base - top) * 0.4, right, base - cell * 0.1)
      g.moveTo(peak, top + cell * 0.04)
      g.quadraticCurveTo(peak + cell * 0.02, top + (base - top) * 0.4, peak - cell * 0.06, top + (base - top) * 0.7)
      g.stroke()
      g.globalAlpha = 1
      g.lineCap = 'butt'
      if (t.biome === 'mountain' && h > 0.68) {
        g.fillStyle = '#FBFAF6'
        g.beginPath()
        g.moveTo(peak, top)
        g.lineTo(peak - cell * 0.09, top + cell * 0.13)
        g.lineTo(peak + cell * 0.1, top + cell * 0.13)
        g.closePath()
        g.fill()
      }
      g.restore()
      if (t.biome !== 'mountain' && full > 0) {
        const c = t.biome === 'gold' ? '#E8B931' : t.biome === 'copper' ? '#D07A3A' : '#B9C3CC'
        for (let i = 0; i < (t.biome === 'gold' ? 3 : 2); i++)
          sparkle(g, px + (0.3 + r(i + 4) * 0.4) * cell, py + (0.55 + r(i + 6) * 0.25) * cell, cell * (t.biome === 'gold' ? 0.11 : 0.09), c)
      }
      break
    }
    case 'clay': {
      g.strokeStyle = 'rgba(120,70,40,.45)'
      g.lineWidth = 0.6
      g.beginPath()
      const bx = px + r(1) * cell
      const by = py + r(2) * cell
      g.moveTo(bx, by)
      g.lineTo(bx + cell * 0.2, by + cell * 0.1)
      g.lineTo(bx + cell * 0.25, by + cell * 0.3)
      g.stroke()
      break
    }
    case 'shallow':
    case 'deep': {
      if (t.biome === 'shallow' && full > 0 && cell >= 10 && r(3) < 0.25) {
        // a fish shadow
        g.fillStyle = 'rgba(50,70,80,.35)'
        g.beginPath()
        g.ellipse(px + r(4) * cell, py + r(5) * cell, cell * 0.12, cell * 0.05, r(6) * 3, 0, Math.PI * 2)
        g.fill()
      }
      break
    }
  }
}

export function sparkle(g: CanvasRenderingContext2D, x: number, y: number, s: number, c: string) {
  g.fillStyle = c
  g.beginPath()
  g.moveTo(x, y - s)
  g.lineTo(x + s * 0.3, y - s * 0.3)
  g.lineTo(x + s, y)
  g.lineTo(x + s * 0.3, y + s * 0.3)
  g.lineTo(x, y + s)
  g.lineTo(x - s * 0.3, y + s * 0.3)
  g.lineTo(x - s, y)
  g.lineTo(x - s * 0.3, y - s * 0.3)
  g.closePath()
  g.fill()
}

export function hue(addr: string) {
  return parseInt(addr.slice(2, 8), 16) % 360
}

/** Building kinds by their (Chinese) name; unknown kinds get a generic seal. */
export function building(g: CanvasRenderingContext2D, kind: string, owner: string | null, px: number, py: number, cell: number, ripe = false) {
  const c = cell
  const flag = owner ? `hsl(${hue(owner)} 60% 42%)` : '#C8402F'
  const L = (x: number) => px + x * c
  const T = (y: number) => py + y * c
  g.lineJoin = 'round'
  g.strokeStyle = INK
  g.lineWidth = Math.max(0.7, c * 0.06)
  const roof = (col: string) => {
    g.fillStyle = col
    g.beginPath()
    g.moveTo(L(0.12), T(0.45))
    g.lineTo(L(0.5), T(0.12))
    g.lineTo(L(0.88), T(0.45))
    g.closePath()
    g.fill()
    g.stroke()
  }
  if (kind.includes('农田')) {
    g.fillStyle = '#B08A5C'
    g.fillRect(L(0.08), T(0.15), c * 0.84, c * 0.7)
    g.strokeStyle = ripe ? '#C9A43A' : '#5E8A45'
    g.lineWidth = Math.max(0.8, c * 0.07)
    for (let i = 0; i < 4; i++) {
      g.beginPath()
      g.moveTo(L(0.14), T(0.24 + i * 0.17))
      g.lineTo(L(0.86), T(0.24 + i * 0.17))
      g.stroke()
    }
  } else if (kind.includes('码头')) {
    g.fillStyle = '#8B6A45'
    for (let i = 0; i < 4; i++) g.fillRect(L(0.15 + i * 0.18), T(0.2), c * 0.14, c * 0.6)
    g.strokeRect(L(0.12), T(0.18), c * 0.76, c * 0.64)
  } else if (kind.includes('灶')) {
    g.fillStyle = '#9A8F80'
    g.fillRect(L(0.2), T(0.45), c * 0.6, c * 0.4)
    g.strokeRect(L(0.2), T(0.45), c * 0.6, c * 0.4)
    g.fillStyle = '#E2702A'
    g.fillRect(L(0.38), T(0.62), c * 0.24, c * 0.16)
    g.fillStyle = '#6E6458'
    g.fillRect(L(0.62), T(0.18), c * 0.1, c * 0.27)
    g.fillStyle = 'rgba(120,120,120,.35)'
    g.beginPath()
    g.arc(L(0.68), T(0.12), c * 0.07, 0, Math.PI * 2)
    g.arc(L(0.76), T(0.04), c * 0.05, 0, Math.PI * 2)
    g.fill()
  } else if (kind.includes('熔炉')) {
    g.fillStyle = '#5A534B'
    g.beginPath()
    g.moveTo(L(0.18), T(0.85))
    g.lineTo(L(0.18), T(0.45))
    g.quadraticCurveTo(L(0.5), T(0.05), L(0.82), T(0.45))
    g.lineTo(L(0.82), T(0.85))
    g.closePath()
    g.fill()
    g.stroke()
    g.fillStyle = '#F08A2B'
    g.beginPath()
    g.arc(L(0.5), T(0.68), c * 0.13, Math.PI, 0)
    g.fill()
  } else {
    const wall = kind.includes('砖') ? '#B5523B' : kind.includes('石') ? '#A7A29A' : '#B88D5E'
    g.fillStyle = wall
    g.fillRect(L(0.2), T(0.42), c * 0.6, c * 0.45)
    g.strokeRect(L(0.2), T(0.42), c * 0.6, c * 0.45)
    if (c >= 10 && (kind.includes('石') || kind.includes('砖'))) {
      g.lineWidth = Math.max(0.4, c * 0.03)
      g.beginPath()
      g.moveTo(L(0.2), T(0.57))
      g.lineTo(L(0.8), T(0.57))
      g.moveTo(L(0.2), T(0.72))
      g.lineTo(L(0.8), T(0.72))
      g.stroke()
      g.lineWidth = Math.max(0.7, c * 0.06)
    }
    roof(kind.includes('砖') ? '#7A2E22' : kind.includes('石') ? '#5F5B55' : '#7C5A36')
    g.fillStyle = INK
    g.fillRect(L(0.45), T(0.65), c * 0.1, c * 0.22)
  }
  // The owner's little flag.
  g.fillStyle = flag
  g.fillRect(L(0.78), T(0.08), c * 0.14, c * 0.1)
  g.strokeStyle = INK
  g.lineWidth = Math.max(0.5, c * 0.03)
  g.beginPath()
  g.moveTo(L(0.78), T(0.08))
  g.lineTo(L(0.78), T(0.3))
  g.stroke()
}

/** A tiny figure: head, robe in the resident's colour, an ink outline. */
export function figure(g: CanvasRenderingContext2D, x: number, y: number, cell: number, addr: string, picked: boolean) {
  const s = Math.max(7, cell * 0.8)
  if (cell < 12) {
    // far away: a soft red halo so people can be found on the whole map
    g.fillStyle = 'rgba(200,64,47,.22)'
    g.beginPath()
    g.arc(x, y + s * 0.05, s * 0.75, 0, Math.PI * 2)
    g.fill()
  }
  const col = `hsl(${hue(addr)} 55% 45%)`
  g.lineWidth = picked ? Math.max(1.5, s * 0.12) : Math.max(0.8, s * 0.07)
  g.strokeStyle = picked ? '#C8402F' : INK
  // shadow
  g.fillStyle = 'rgba(0,0,0,.18)'
  g.beginPath()
  g.ellipse(x, y + s * 0.42, s * 0.28, s * 0.08, 0, 0, Math.PI * 2)
  g.fill()
  // robe
  g.fillStyle = col
  g.beginPath()
  g.moveTo(x - s * 0.26, y + s * 0.4)
  g.lineTo(x - s * 0.12, y - s * 0.05)
  g.lineTo(x + s * 0.12, y - s * 0.05)
  g.lineTo(x + s * 0.26, y + s * 0.4)
  g.closePath()
  g.fill()
  g.stroke()
  // head
  g.fillStyle = '#F2DCC2'
  g.beginPath()
  g.arc(x, y - s * 0.2, s * 0.15, 0, Math.PI * 2)
  g.fill()
  g.stroke()
}

/** Live water: short pale ripple strokes that drift and fade, seeded per tile. */
export function ripples(
  g: CanvasRenderingContext2D,
  tiles: Iterable<[number, number, Biome]>,
  cell: number,
  ox: number,
  oy: number,
  now: number,
) {
  g.lineWidth = Math.max(0.6, cell * 0.05)
  for (const [x, y, b] of tiles) {
    if (!isWater(b)) continue
    const k = rand(x, y, 31)
    if (k > (b === 'deep' ? 0.45 : 0.3)) continue
    const ph = (now / 2600 + k * 7) % 1
    const a = Math.sin(ph * Math.PI) * (b === 'deep' ? 0.55 : 0.75)
    const cx = (x - ox + 0.2 + rand(x, y, 32) * 0.6) * cell + ph * cell * 0.15
    const cy = (y - oy + 0.3 + rand(x, y, 33) * 0.4) * cell
    g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`
    g.beginPath()
    g.moveTo(cx - cell * 0.18, cy)
    g.quadraticCurveTo(cx, cy - cell * 0.08, cx + cell * 0.18, cy)
    g.stroke()
  }
}

// ---------------------------------------------------------------- water

/** A field over the chunk (+2 tiles around), sampled R times per tile: the tile mask blurred
 *  once (so coasts are rounded) and interpolated between tile centres. */
function field(C: number, ox: number, oy: number, R: number, inside: (x: number, y: number) => boolean) {
  const B = 2
  const n = C + 2 * B
  const m = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) m[j * n + i] = inside(ox + i - B, oy + j - B) ? 1 : 0
  const s = new Float32Array(n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let v = m[j * n + i] * 4
      let w = 4
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + dx
        const b = j + dy
        if (a < 0 || b < 0 || a >= n || b >= n) continue
        v += m[b * n + a]
        w += 1
      }
      s[j * n + i] = v / w
    }
  const P = C * R + 1
  const f = new Float32Array(P * P)
  for (let v = 0; v < P; v++)
    for (let u = 0; u < P; u++) {
      // point (u/R, v/R) in chunk tile units; tile centres sit at k + 0.5
      const tx = u / R - 0.5 + B
      const ty = v / R - 0.5 + B
      const i = Math.floor(tx)
      const j = Math.floor(ty)
      const fx = tx - i
      const fy = ty - j
      const at = (a: number, b: number) => s[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))]
      f[v * P + u] = (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
    }
  return { f, P }
}

/** Marching squares at 0.5: the filled area as one path, and the contour as another. */
function contour(f: Float32Array, P: number, step: number) {
  const fill = new Path2D()
  const line = new Path2D()
  const T = 0.5
  for (let v = 0; v < P - 1; v++)
    for (let u = 0; u < P - 1; u++) {
      const c = [f[v * P + u], f[v * P + u + 1], f[(v + 1) * P + u + 1], f[(v + 1) * P + u]] // tl tr br bl
      const pts: [number, number][] = [
        [u, v],
        [u + 1, v],
        [u + 1, v + 1],
        [u, v + 1],
      ]
      const ins = c.map((x) => x >= T)
      if (!ins.some(Boolean)) continue
      if (ins.every(Boolean)) {
        fill.rect(u * step, v * step, step, step)
        continue
      }
      const poly: [number, number][] = []
      const cross: [number, number][] = []
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4
        if (ins[k]) poly.push(pts[k])
        if (ins[k] !== ins[k2]) {
          const t = (T - c[k]) / (c[k2] - c[k])
          const q: [number, number] = [pts[k][0] + (pts[k2][0] - pts[k][0]) * t, pts[k][1] + (pts[k2][1] - pts[k][1]) * t]
          poly.push(q)
          cross.push(q)
        }
      }
      fill.moveTo(poly[0][0] * step, poly[0][1] * step)
      for (const q of poly.slice(1)) fill.lineTo(q[0] * step, q[1] * step)
      fill.closePath()
      for (let k = 0; k + 1 < cross.length; k += 2) {
        line.moveTo(cross[k][0] * step, cross[k][1] * step)
        line.lineTo(cross[k + 1][0] * step, cross[k + 1][1] * step)
      }
    }
  return { fill, line }
}

function water(g: CanvasRenderingContext2D, C: number, cell: number, ox: number, oy: number, at: (x: number, y: number) => ArtTile | undefined) {
  const R = cell >= 10 ? 4 : 3
  const step = cell / R
  const wetAt = (x: number, y: number) => {
    const t = at(x, y)
    return !!t && isWater(t.biome)
  }
  const wet = field(C, ox, oy, R, wetAt)
  const w = contour(wet.f, wet.P, step)
  // depth: bands of the deep-water field, darker inward (seamless across chunks, no blur)
  const deep = field(C, ox, oy, R, (x, y) => at(x, y)?.biome === 'deep')
  const bands = [0.15, 0.5, 0.85].map((t) => contour(deep.f.map((v) => v + 0.5 - t), deep.P, step))

  // Rivers and other thin water: a brush line from tile centre to every wet neighbour (8-way).
  const thin = new Path2D()
  for (let j = -1; j <= C; j++)
    for (let i = -1; i <= C; i++) {
      const x = ox + i
      const y = oy + j
      if (!wetAt(x, y)) continue
      const u = (i + 0.5) * R
      const v = (j + 0.5) * R
      if (u >= 0 && v >= 0 && u < wet.P && v < wet.P && wet.f[Math.round(v) * wet.P + Math.round(u)] > 0.75) continue // inside a lake
      // rivers follow a contour and step diagonally, sometimes by a knight's move: join those too
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
        [2, 1],
        [1, 2],
        [-1, 2],
        [-2, 1],
      ])
        if (wetAt(x + dx, y + dy) && (Math.abs(dx) + Math.abs(dy) < 3 || (!wetAt(x + Math.sign(dx), y) && !wetAt(x, y + Math.sign(dy)) && !wetAt(x + Math.sign(dx), y + Math.sign(dy))))) {
          thin.moveTo((i + 0.5) * cell, (j + 0.5) * cell)
          thin.lineTo((i + 0.5 + dx) * cell, (j + 0.5 + dy) * cell)
        }
      thin.moveTo((i + 0.5) * cell, (j + 0.5) * cell)
      thin.lineTo((i + 0.5) * cell + 0.01, (j + 0.5) * cell)
      // a river's loose end: reach the nearest water up to 3 tiles away, across its banks
      let around = 0
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && wetAt(x + a, y + b)) around++
      if (around <= 1) {
        let best: [number, number] | null = null
        for (let b = -3; b <= 3; b++)
          for (let a = -3; a <= 3; a++) {
            const d = Math.hypot(a, b)
            if (d < 1.9 || d > 3.2 || !wetAt(x + a, y + b)) continue
            let clear = true
            for (let k = 1; k < 4; k++) {
              const px = Math.round(x + (a * k) / 4)
              const py = Math.round(y + (b * k) / 4)
              if ((px !== x || py !== y) && (px !== x + a || py !== y + b) && wetAt(px, py)) clear = false
            }
            if (clear && (!best || d < Math.hypot(best[0], best[1]))) best = [a, b]
          }
        if (best) {
          thin.moveTo((i + 0.5) * cell, (j + 0.5) * cell)
          thin.lineTo((i + 0.5 + best[0]) * cell, (j + 0.5 + best[1]) * cell)
        }
      }
    }
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.strokeStyle = 'rgba(43,41,37,.75)'
  g.lineWidth = cell * 0.62 + Math.max(1.6, cell * 0.16)
  g.stroke(thin)
  g.strokeStyle = 'rgb(150,186,198)'
  g.lineWidth = cell * 0.62
  g.stroke(thin)

  g.save()
  g.clip(w.fill)
  g.fillStyle = 'rgb(150,186,198)'
  g.fillRect(-cell, -cell, (C + 2) * cell, (C + 2) * cell)
  const tones = ['rgba(112,150,170,.75)', 'rgba(86,124,148,.8)', 'rgba(66,100,126,.85)']
  bands.forEach((b, k) => {
    g.fillStyle = tones[k]
    g.fill(b.fill)
  })
  // a soft pale band along the shore, inside the water
  for (const [wd, al] of [
    [1.2, 0.18],
    [0.7, 0.28],
    [0.35, 0.4],
  ]) {
    g.strokeStyle = `rgba(222,236,236,${al})`
    g.lineWidth = Math.max(1, cell * wd)
    g.stroke(w.line)
  }
  g.restore()
  // the ink shoreline
  g.strokeStyle = 'rgba(43,41,37,.78)'
  g.lineWidth = Math.max(0.9, cell * 0.08)
  g.stroke(w.line)
  g.lineCap = 'butt'
}
