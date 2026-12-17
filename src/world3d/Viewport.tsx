import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { addrHue, type DustWorldState, type Player } from './data'
import { buildChunkGeometries } from './mesh'

const FOG_HEX = 0xcfe4f5

function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(520, 32, 20)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x5d9fd6) },
      horizonColor: { value: new THREE.Color(FOG_HEX) },
      bottomColor: { value: new THREE.Color(0xb6cadb) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.5));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = -1
  return mesh
}

type PlayerActor = {
  group: THREE.Group
  ring: THREE.Mesh
  hitbox: THREE.Mesh
  target: THREE.Vector3
  current: THREE.Vector3
}

function createPlayerActor(addr: string): PlayerActor {
  const h = addrHue(addr)
  const group = new THREE.Group()

  const shirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${h}, 62%, 47%)`), roughness: 0.7 })
  const sleeveMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${h}, 55%, 38%)`), roughness: 0.75 })
  const capMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${h}, 60%, 34%)`), roughness: 0.7 })
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x363e4f, roughness: 0.85 })
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1d1b3, roughness: 0.75 })
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.5 })

  const addBox = (w: number, ht: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, ht, d), mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    m.userData.playerAddr = addr
    group.add(m)
    return m
  }

  // Legs, torso, arms, head, cap, eyes
  addBox(0.21, 0.7, 0.22, -0.13, 0.35, 0, pantsMat)
  addBox(0.21, 0.7, 0.22, 0.13, 0.35, 0, pantsMat)
  addBox(0.48, 0.68, 0.26, 0, 1.04, 0, shirtMat)
  addBox(0.17, 0.64, 0.18, -0.34, 1.04, 0, sleeveMat)
  addBox(0.17, 0.64, 0.18, 0.34, 1.04, 0, sleeveMat)
  addBox(0.44, 0.44, 0.44, 0, 1.62, 0, skinMat)
  addBox(0.46, 0.12, 0.46, 0, 1.82, 0, capMat)
  addBox(0.07, 0.07, 0.04, -0.1, 1.62, 0.22, eyeMat)
  addBox(0.07, 0.07, 0.04, 0.1, 1.62, 0.22, eyeMat)

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.62, 28),
    new THREE.MeshBasicMaterial({ color: 0xc8402f, side: THREE.DoubleSide }),
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.04
  ring.visible = false
  group.add(ring)

  // Generous invisible hitbox for easy clicking
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 2.1, 0.95),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  hitbox.position.y = 1.05
  hitbox.userData.playerAddr = addr
  group.add(hitbox)

  return {
    group,
    ring,
    hitbox,
    target: new THREE.Vector3(),
    current: new THREE.Vector3(),
  }
}

function disposeActor(actor: PlayerActor) {
  actor.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
      else obj.material.dispose()
    }
  })
}

type ChunkEntry = {
  rev: number
  solid: THREE.Mesh | null
  water: THREE.Mesh | null
}

export default function Viewport({
  state,
  followed,
  onFollow,
}: {
  state: DustWorldState | null
  followed: string | null
  onFollow: (addr: string | null) => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const labelRefs = useRef(new Map<string, HTMLButtonElement>())
  const followedRef = useRef(followed)
  const onFollowRef = useRef(onFollow)
  const justFollowedRef = useRef(false)

  const engineRef = useRef<{
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    sun: THREE.DirectionalLight
    solidMat: THREE.MeshStandardMaterial
    waterMat: THREE.MeshStandardMaterial
    terrainGroup: THREE.Group
    playersGroup: THREE.Group
    chunks: Map<string, ChunkEntry>
    actors: Map<string, PlayerActor>
    framed: boolean
  } | null>(null)

  useEffect(() => {
    followedRef.current = followed
    justFollowedRef.current = Boolean(followed)
  }, [followed])

  useEffect(() => {
    onFollowRef.current = onFollow
  }, [onFollow])

  useEffect(() => {
    const host = hostRef.current!
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(FOG_HEX)
    scene.fog = new THREE.FogExp2(FOG_HEX, 0.0042)

    const sky = createSkyDome()
    scene.add(sky)

    const camera = new THREE.PerspectiveCamera(50, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 900)
    camera.position.set(80, 62, 80)

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.prepend(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.maxPolarAngle = Math.PI * 0.49
    controls.minDistance = 4
    controls.maxDistance = 280
    controls.target.set(32, 18, 32)

    const hemi = new THREE.HemisphereLight(0xe4f3ff, 0x9c886b, 0.95)
    scene.add(hemi)

    const sun = new THREE.DirectionalLight(0xfff4dd, 1.38)
    sun.position.set(78, 96, 54)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0007
    sun.shadow.normalBias = 0.03
    sun.shadow.camera.near = 10
    sun.shadow.camera.far = 260
    const d = 64
    sun.shadow.camera.left = -d
    sun.shadow.camera.right = d
    sun.shadow.camera.top = d
    sun.shadow.camera.bottom = -d
    scene.add(sun)
    scene.add(sun.target)

    const fill = new THREE.DirectionalLight(0x9bc4eb, 0.35)
    fill.position.set(-55, 42, -60)
    scene.add(fill)

    const solidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    })
    const waterMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      roughness: 0.16,
      metalness: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

    const terrainGroup = new THREE.Group()
    const playersGroup = new THREE.Group()
    scene.add(terrainGroup)
    scene.add(playersGroup)

    const chunks = new Map<string, ChunkEntry>()
    const actors = new Map<string, PlayerActor>()
    engineRef.current = {
      scene,
      camera,
      controls,
      sun,
      solidMat,
      waterMat,
      terrainGroup,
      playersGroup,
      chunks,
      actors,
      framed: false,
    }

    const ro = new ResizeObserver(() => {
      const w = host.clientWidth
      const h = Math.max(1, host.clientHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    })
    ro.observe(host)

    // Click-to-follow raycasting on player figures
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0
    const onDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const targets = [...actors.values()].map((a) => a.hitbox)
      const hits = raycaster.intersectObjects(targets, false)
      if (hits.length > 0) {
        const addr = hits[0].object.userData.playerAddr as string | undefined
        if (addr) onFollowRef.current(addr)
      }
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const proj = new THREE.Vector3()
    const goal = new THREE.Vector3()
    const delta = new THREE.Vector3()
    let last = performance.now()
    let raf = 0

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now

      sky.position.copy(camera.position)

      const curFollow = followedRef.current
      for (const [addr, actor] of actors) {
        actor.current.lerp(actor.target, Math.min(1, dt * 10))
        actor.group.position.copy(actor.current)
        actor.ring.visible = curFollow === addr
      }

      if (curFollow && actors.has(curFollow)) {
        const actor = actors.get(curFollow)!
        goal.set(actor.current.x, actor.current.y + 1.0, actor.current.z)
        delta.subVectors(goal, controls.target).multiplyScalar(Math.min(1, dt * 8))
        controls.target.add(delta)
        camera.position.add(delta)

        if (justFollowedRef.current) {
          const offset = camera.position.clone().sub(controls.target)
          if (offset.length() > 30) {
            offset.setLength(22)
            offset.y = Math.max(offset.y, 12)
            camera.position.copy(controls.target).add(offset)
          }
          justFollowedRef.current = false
        }
      }

      controls.update()
      renderer.render(scene, camera)

      // Project floating name labels
      const w = host.clientWidth
      const h = host.clientHeight
      for (const [addr, el] of labelRefs.current) {
        const actor = actors.get(addr)
        if (!actor) {
          el.style.display = 'none'
          continue
        }
        proj.set(actor.current.x, actor.current.y + 2.25, actor.current.z).project(camera)
        if (proj.z > 1 || proj.z < -1) {
          el.style.display = 'none'
          continue
        }
        const sx = (proj.x * 0.5 + 0.5) * w
        const sy = (-proj.y * 0.5 + 0.5) * h
        el.style.display = 'inline-flex'
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`
      }
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      for (const e of chunks.values()) {
        e.solid?.geometry.dispose()
        e.water?.geometry.dispose()
      }
      for (const a of actors.values()) disposeActor(a)
      solidMat.dispose()
      waterMat.dispose()
      sky.geometry.dispose()
      ;(sky.material as THREE.Material).dispose()
      renderer.dispose()
      renderer.domElement.remove()
      engineRef.current = null
    }
  }, [])

  // Sync chunks, changed block overlays, camera bounds, and players into Three.js scene
  useEffect(() => {
    const eng = engineRef.current
    if (!eng || !state) return

    // Remove deleted chunks
    for (const [k, entry] of eng.chunks) {
      if (!state.chunks.has(k)) {
        if (entry.solid) {
          eng.terrainGroup.remove(entry.solid)
          entry.solid.geometry.dispose()
        }
        if (entry.water) {
          eng.terrainGroup.remove(entry.water)
          entry.water.geometry.dispose()
        }
        eng.chunks.delete(k)
      }
    }

    // Build or rebuild dirty chunks
    for (const [k, chunk] of state.chunks) {
      const rev = state.revisions.get(k) ?? 0
      const prev = eng.chunks.get(k)
      if (prev && prev.rev === rev) continue
      if (prev) {
        if (prev.solid) {
          eng.terrainGroup.remove(prev.solid)
          prev.solid.geometry.dispose()
        }
        if (prev.water) {
          eng.terrainGroup.remove(prev.water)
          prev.water.geometry.dispose()
        }
      }
      const { solid, water } = buildChunkGeometries(state, chunk.coord)
      let solidMesh: THREE.Mesh | null = null
      let waterMesh: THREE.Mesh | null = null
      if (solid) {
        solidMesh = new THREE.Mesh(solid, eng.solidMat)
        solidMesh.castShadow = true
        solidMesh.receiveShadow = true
        eng.terrainGroup.add(solidMesh)
      }
      if (water) {
        waterMesh = new THREE.Mesh(water, eng.waterMat)
        waterMesh.renderOrder = 1
        waterMesh.receiveShadow = true
        eng.terrainGroup.add(waterMesh)
      }
      eng.chunks.set(k, { rev, solid: solidMesh, water: waterMesh })
    }

    // Frame terrain on initial load
    if (state.bounds) {
      const { min, max } = state.bounds
      const cx = (min[0] + max[0]) / 2
      const cy = min[1] + (max[1] - min[1]) * 0.4
      const cz = (min[2] + max[2]) / 2
      const span = Math.max(max[0] - min[0], max[2] - min[2], 32)

      eng.sun.target.position.set(cx, cy, cz)
      eng.sun.position.set(cx + span * 0.75, cy + span * 1.25, cz + span * 0.55)
      const sd = span * 0.85
      eng.sun.shadow.camera.left = -sd
      eng.sun.shadow.camera.right = sd
      eng.sun.shadow.camera.top = sd
      eng.sun.shadow.camera.bottom = -sd
      eng.sun.shadow.camera.far = span * 3
      eng.sun.shadow.camera.updateProjectionMatrix()

      if (!eng.framed) {
        eng.controls.target.set(cx, cy, cz)
        eng.camera.position.set(cx + span * 0.76, cy + span * 0.58, cz + span * 0.76)
        eng.controls.update()
        eng.framed = true
      }
    }

    // Sync player figures
    const active = new Set(state.players.map((p) => p.addr))
    for (const [addr, actor] of eng.actors) {
      if (!active.has(addr)) {
        eng.playersGroup.remove(actor.group)
        disposeActor(actor)
        eng.actors.delete(addr)
      }
    }
    for (const p of state.players) {
      let actor = eng.actors.get(p.addr)
      if (!actor) {
        actor = createPlayerActor(p.addr)
        actor.current.set(p.x + 0.5, p.y, p.z + 0.5)
        actor.group.position.copy(actor.current)
        eng.playersGroup.add(actor.group)
        eng.actors.set(p.addr, actor)
      }
      actor.target.set(p.x + 0.5, p.y, p.z + 0.5)
    }
  }, [state])

  const players: Player[] = state?.players ?? []

  return (
    <div className="w3view" ref={hostRef}>
      <div className="w3labels">
        {players.map((p) => (
          <button
            key={p.addr}
            type="button"
            className={'w3label' + (followed === p.addr ? ' on' : '')}
            ref={(el) => {
              if (el) labelRefs.current.set(p.addr, el)
              else labelRefs.current.delete(p.addr)
            }}
            onClick={() => onFollow(followed === p.addr ? null : p.addr)}
          >
            <i style={{ background: `hsl(${addrHue(p.addr)} 62% 47%)` }} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
