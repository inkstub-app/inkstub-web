import * as THREE from 'three'
import { blockColor, isEmpty, isFlora, isOpaqueCube, isWater } from './blocks'
import { CHUNK_SIZE, ckey, type DustWorldState, type Vec3 } from './data'

type Face = {
  dir: number
  n: Vec3
  corners: [Vec3, Vec3, Vec3, Vec3]
  shade: number
}

const FACES: Face[] = [
  { dir: 0, n: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], shade: 0.88 }, // +X
  { dir: 1, n: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], shade: 0.82 }, // -X
  { dir: 2, n: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], shade: 1.0 }, // +Y
  { dir: 3, n: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], shade: 0.68 }, // -Y
  { dir: 4, n: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], shade: 0.93 }, // +Z
  { dir: 5, n: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], shade: 0.79 }, // -Z
]

function voxelJitter(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  const u = ((h ^ (h >>> 16)) >>> 0) / 4294967296
  return 0.965 + u * 0.07
}

const tmpColor = new THREE.Color()

class MeshBuilder {
  pos: number[] = []
  norm: number[] = []
  col: number[] = []
  idx: number[] = []

  quad(
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    n: Vec3,
    hex: number,
    shade: number,
  ) {
    const base = this.pos.length / 3
    this.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2])
    for (let i = 0; i < 4; i++) this.norm.push(n[0], n[1], n[2])

    tmpColor.setHex(hex).multiplyScalar(shade)
    for (let i = 0; i < 4; i++) this.col.push(tmpColor.r, tmpColor.g, tmpColor.b)

    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  toGeometry(): THREE.BufferGeometry | null {
    if (this.idx.length === 0) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

export function getVoxelAt(state: DustWorldState, x: number, y: number, z: number): number {
  const over = state.overrides.get(ckey(x, y, z))
  if (over !== undefined) return over
  const cx = Math.floor(x / CHUNK_SIZE)
  const cy = Math.floor(y / CHUNK_SIZE)
  const cz = Math.floor(z / CHUNK_SIZE)
  const chunk = state.chunks.get(ckey(cx, cy, cz))
  if (!chunk) return 0
  const rx = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
  const ry = ((y % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
  const rz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE
  return chunk.voxels[rx * CHUNK_SIZE * CHUNK_SIZE + ry * CHUNK_SIZE + rz]
}

export function buildChunkGeometries(
  state: DustWorldState,
  coord: Vec3,
): { solid: THREE.BufferGeometry | null; water: THREE.BufferGeometry | null } {
  const solid = new MeshBuilder()
  const water = new MeshBuilder()
  const [cx, cy, cz] = coord
  const x0 = cx * CHUNK_SIZE
  const y0 = cy * CHUNK_SIZE
  const z0 = cz * CHUNK_SIZE

  for (let rx = 0; rx < CHUNK_SIZE; rx++) {
    const x = x0 + rx
    for (let ry = 0; ry < CHUNK_SIZE; ry++) {
      const y = y0 + ry
      for (let rz = 0; rz < CHUNK_SIZE; rz++) {
        const z = z0 + rz
        const id = getVoxelAt(state, x, y, z)
        if (isEmpty(id)) continue

        const jit = voxelJitter(x, y, z)

        if (isFlora(id)) {
          const hex = blockColor(id, 2)
          const h = 0.68
          const a = 0.18
          const b = 0.82
          // Crossed two-sided tufts
          solid.quad([x + a, y, z + a], [x + b, y, z + b], [x + b, y + h, z + b], [x + a, y + h, z + a], [0.7, 0.2, -0.7], hex, jit)
          solid.quad([x + b, y, z + b], [x + a, y, z + a], [x + a, y + h, z + a], [x + b, y + h, z + b], [-0.7, 0.2, 0.7], hex, jit * 0.92)
          solid.quad([x + a, y, z + b], [x + b, y, z + a], [x + b, y + h, z + a], [x + a, y + h, z + b], [0.7, 0.2, 0.7], hex, jit * 0.96)
          solid.quad([x + b, y, z + a], [x + a, y, z + b], [x + a, y + h, z + b], [x + b, y + h, z + a], [-0.7, 0.2, -0.7], hex, jit * 0.9)
          continue
        }

        if (isWater(id)) {
          const topOpen = !isWater(getVoxelAt(state, x, y + 1, z)) && !isOpaqueCube(getVoxelAt(state, x, y + 1, z))
          const yTop = topOpen ? 0.88 : 1
          for (const f of FACES) {
            const nb = getVoxelAt(state, x + f.n[0], y + f.n[1], z + f.n[2])
            if (isWater(nb) || isOpaqueCube(nb)) continue
            const pts = f.corners.map(([ox, oy, oz]): Vec3 => [x + ox, y + (oy === 1 ? yTop : 0), z + oz]) as [
              Vec3,
              Vec3,
              Vec3,
              Vec3,
            ]
            water.quad(pts[0], pts[1], pts[2], pts[3], f.n, blockColor(id, f.dir), f.shade * jit)
          }
          continue
        }

        // Solid or glass cube: cull faces shared with opaque solid neighbours
        const opaque = isOpaqueCube(id)
        for (const f of FACES) {
          const nb = getVoxelAt(state, x + f.n[0], y + f.n[1], z + f.n[2])
          if (isOpaqueCube(nb) || (!opaque && nb === id)) continue
          const pts = f.corners.map(([ox, oy, oz]): Vec3 => [x + ox, y + oy, z + oz]) as [Vec3, Vec3, Vec3, Vec3]
          solid.quad(pts[0], pts[1], pts[2], pts[3], f.n, blockColor(id, f.dir), f.shade * jit)
        }
      }
    }
  }

  return { solid: solid.toGeometry(), water: water.toGeometry() }
}
