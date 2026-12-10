import { Component, Suspense, memo, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useGLTF } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import {
  AdditiveBlending, AnimationMixer, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture,
  ClampToEdgeWrapping, Color, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, LinearFilter,
  Matrix4, Mesh, MeshStandardMaterial, Path, PlaneGeometry, Quaternion,
  RepeatWrapping, SRGBColorSpace, Shape, ShapeGeometry, Vector2, Vector3, type Material, type Object3D,
} from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { FPT_HCM_F1_FIT } from './campus-model'
import { FPT_COURT, FPT_LED_HEIGHT, FPT_LEDS, FPT_POND, FPT_SCALE, planToScene } from './fpt-plan'
import {
  FPT_ASSET_NAMES, FPT_DECOR_META, FPT_TREES, buildFptAssetPlan,
  type AssetInstance, type CampusPersonPlacement, type DecorPart, type FptAssetName, type TreePlacement,
} from './fpt-campus-decor'

/**
 * Complete 3D environment for ĐH FPT HCM tầng 1 (Khu Công Nghệ Cao TP.HCM):
 * - 30 real meshopt-compressed 3D models (`public/models/fpt-hcm/fpt-tang1-assets.glb`):
 *   Poly Haven CC0 classroom desks & chairs, metal office desks, laptops, wall TVs,
 *   outdoor café table-and-chair sets, wooden picnic tables, garden & modular benches,
 *   campus coffee carts, lounge sofas & armchairs, Canteen/meeting tables, exhibition
 *   display shelves, Pachira/Calathea potted plants, VTN planter boxes & shrubs, street
 *   lamps, plus sculpted Trống Đồng Hy Cương, 3-color FPT reception desk, 8-ribbed
 *   parasols, and multi-petal 3D lotus blossoms & pads.
 * - 103 high-detail EZ-Tree 3D tropical shade & flowering trees (`public/models/fpt-campus/trees/*.glb`)
 * - 18 posed 3D FPT students, lecturers & security guard (`public/models/fpt-campus/people/*.glb`)
 * - Sculpted courtyard lawn (with lotus pond cutout), herringbone stone plaza, flowing
 *   FPT colour ribbons, Self-Made Man statue, bamboo lotus pond guardrail & corridor LEDs.
 */

const LED_COLOR = '#f6fcff'
const instanceVertexShader = `varying vec2 glowUv; void main(){glowUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`

const UP = new Vector3(0, 1, 0)
const Z_AXIS = new Vector3(0, 0, 1)
const scratchMatrix = new Matrix4()
const scratchPos = new Vector3()
const scratchQuat = new Quaternion()
const scratchTilt = new Quaternion()
const scratchEuler = new Euler()
const scratchScale = new Vector3()
const scratchColor = new Color()

function compose(x: number, y: number, height: number, angle: number, scale: Vector3) {
  return new Matrix4().compose(new Vector3(...planToScene(x, y, height)), new Quaternion().setFromEuler(new Euler(0, angle, 0)), scale)
}

function fillInstances(mesh: InstancedMesh | null, matrices: Matrix4[]) {
  if (!mesh) return
  matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix))
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
}

function fillDecorParts(mesh: InstancedMesh | null, parts: readonly DecorPart[]) {
  if (!mesh || parts.length === 0) return
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const [sx, sy, sz] = planToScene(part.p[0], part.p[1], part.p[2])
    scratchPos.set(sx, sy, sz)
    scratchQuat.setFromEuler(scratchEuler.set(0, part.r ?? 0, 0))
    if (part.t) scratchQuat.multiply(scratchTilt.setFromAxisAngle(Z_AXIS, part.t))
    scratchScale.set(part.s[0] * FPT_SCALE, part.s[1] * FPT_SCALE, part.s[2] * FPT_SCALE)
    scratchMatrix.compose(scratchPos, scratchQuat, scratchScale)
    mesh.setMatrixAt(i, scratchMatrix)
    if (part.c) mesh.setColorAt(i, scratchColor.set(part.c))
  }
  mesh.count = parts.length
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.computeBoundingSphere()
}

function PartBatch({
  name, parts, geometry, material, castShadow = false, receiveShadow = true,
}: {
  name: string
  parts: readonly DecorPart[]
  geometry: BufferGeometry
  material: Material
  castShadow?: boolean
  receiveShadow?: boolean
}) {
  const ref = useRef<InstancedMesh>(null)
  useLayoutEffect(() => { fillDecorParts(ref.current, parts) }, [parts])
  if (parts.length === 0) return null
  return (
    <instancedMesh
      name={name}
      ref={ref}
      args={[geometry, material, parts.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      raycast={() => {}}
    />
  )
}

/* ---------- Procedural Ground & Palm Frond Textures (zero download bytes, jsdom-safe) ---------- */

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function paintedTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  let ctx: CanvasRenderingContext2D | null
  try { ctx = canvas.getContext('2d') } catch { ctx = null }
  if (!ctx) return null
  paint(ctx)
  const tex = new CanvasTexture(canvas)
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function makeGrassTexture(repeatX: number, repeatY: number) {
  const tex = paintedTexture(256, ctx => {
    const rand = seeded(19)
    ctx.fillStyle = '#6e9c49'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 380; i++) {
      const x = rand() * 256, y = rand() * 256, r = 5 + rand() * 20
      ctx.fillStyle = rand() < 0.5 ? 'rgba(84, 128, 50, 0.20)' : 'rgba(148, 182, 88, 0.18)'
      for (const [dx, dy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        ctx.beginPath()
        ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  })
  if (tex) tex.repeat.set(repeatX, repeatY)
  return tex
}

function makeHerringboneTexture(repeatX: number, repeatY: number) {
  const colors = ['#c6c1b7', '#bcb6ac', '#cfcac0', '#b4afa5', '#d5d0c6']
  const tex = paintedTexture(256, ctx => {
    const rand = seeded(41)
    const h = 16
    ctx.fillStyle = '#99948b'
    ctx.fillRect(0, 0, 256, 256)
    const brick = (x: number, y: number, w: number, d: number) => {
      ctx.fillStyle = colors[Math.floor(rand() * colors.length)]
      ctx.fillRect(x * h + 1, y * h + 1, w * h - 2, d * h - 2)
    }
    for (let s = -8; s <= 8; s++) {
      for (let t = -4; t <= 22; t++) {
        const x = t + 2 * s, y = t - 2 * s
        if (x < -3 || x > 18 || y < -3 || y > 18) continue
        brick(x, y, 2, 1)
        brick(x, y + 1, 1, 2)
      }
    }
  })
  if (tex) tex.repeat.set(repeatX, repeatY)
  return tex
}

function makeFrondTexture() {
  const tex = paintedTexture(256, ctx => {
    const rand = seeded(12)
    ctx.clearRect(0, 0, 256, 256)
    ctx.lineCap = 'round'
    for (let i = 0; i < 68; i++) {
      const x = 6 + (i / 68) * 244
      const reach = 116 * Math.sin(Math.PI * Math.min(1, (x / 256) * 1.15)) ** 0.7 + 6
      for (const side of [-1, 1]) {
        ctx.strokeStyle = ['#3d7e2e', '#4c9037', '#5b9c3e', '#346d27'][Math.floor(rand() * 4)]
        ctx.lineWidth = 3 + rand() * 2.4
        ctx.beginPath()
        ctx.moveTo(x, 128)
        ctx.quadraticCurveTo(x + 10, 128 + side * reach * 0.6, x + 22 + rand() * 7, 128 + side * reach)
        ctx.stroke()
      }
    }
    ctx.strokeStyle = '#878849'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(0, 128)
    ctx.lineTo(256, 128)
    ctx.stroke()
  })
  if (tex) {
    tex.wrapS = ClampToEdgeWrapping
    tex.wrapT = ClampToEdgeWrapping
  }
  return tex
}

/* ---------- Shared Structural Geometries ---------- */

const unitBox = new BoxGeometry(1, 1, 1)
const unitTaperTrunk = new CylinderGeometry(0.34, 0.5, 1, 9)

function createFrondGeometry() {
  const steps = 9
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const half = 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7 + 0.02
    const y = 0.18 * t - 0.54 * t * t
    positions.push(t, y, -half, t, y + 0.04, 0, t, y, half)
    uvs.push(t, 0, t, 0.5, t, 1)
    if (i < steps) {
      const a = i * 3
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}
const unitFrond = createFrondGeometry()

function createCourtyardLawnGeometry() {
  const shape = new Shape(FPT_COURT.map(p => new Vector2(p.x, p.y)))
  if (FPT_POND.length >= 3) {
    shape.holes.push(new Path(FPT_POND.map(p => new Vector2(p.x, p.y))))
  }
  const geo = new ShapeGeometry(shape)
  geo.rotateX(-Math.PI / 2)
  geo.scale(FPT_SCALE, FPT_SCALE, FPT_SCALE)
  geo.translate(-FPT_HCM_F1_FIT.centerX * FPT_SCALE, -0.004 * FPT_SCALE, -FPT_HCM_F1_FIT.centerZ * FPT_SCALE)
  return geo
}

const groundGeometry = new PlaneGeometry(34, 22)
const courtyardLawnGeometry = createCourtyardLawnGeometry()
const plazaGeometry = new PlaneGeometry(39.5 * FPT_SCALE, 25.0 * FPT_SCALE)

/* ---------- GLB Mesh Dequantization & Shadow Baking Helpers ---------- */

export class SafeAssetBoundary extends Component<{ fallback?: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? (this.props.fallback ?? null) : this.props.children }
}

function useBakeStaticShadowOnMount(dep: unknown) {
  const get = useThree(state => state.get)
  useEffect(() => {
    const { gl, invalidate } = get()
    if (gl?.shadowMap) gl.shadowMap.needsUpdate = true
    invalidate()
  }, [get, dep])
}

/**
 * Extracts dequantized float32 BufferGeometries from a meshopt-compressed Object3D
 * so `applyMatrix4` preserves exact vertex coordinates and smooth normals.
 */
function extractMeshPrimitives(target: Object3D) {
  const parts: { geometry: BufferGeometry; material: Material }[] = []
  target.traverse(obj => {
    if (!(obj instanceof Mesh)) return
    const geometry = obj.geometry.clone()
    for (const attrName of ['position', 'normal'] as const) {
      const attr = geometry.getAttribute(attrName)
      if (!attr) continue
      const plain = new Float32Array(attr.count * 3)
      for (let i = 0; i < attr.count; i++) plain.set([attr.getX(i), attr.getY(i), attr.getZ(i)], i * 3)
      geometry.setAttribute(attrName, new BufferAttribute(plain, 3))
    }
    geometry.applyMatrix4(obj.matrixWorld)
    parts.push({ geometry, material: obj.material as Material })
  })
  return parts
}

/* ---------- 1. Real 30-Model CC0 & FPT Landmark Kit (`fpt-tang1-assets.glb`) ---------- */

const ASSET_KIT_URL = `${import.meta.env.BASE_URL}models/fpt-hcm/fpt-tang1-assets.glb?revision=2`

const SHADOW_CASTING_ASSETS = new Set<FptAssetName>([
  'asset_fpt_parasol_cream',
  'asset_fpt_parasol_orange',
  'asset_fpt_pergola',
  'asset_fpt_7eleven_kiosk',
  'asset_fpt_totem',
  'asset_CoffeeCart_01',
  'asset_wooden_picnic_table',
  'asset_outdoor_table_chair_set_01',
  'asset_street_lamp_01',
  'asset_trong_dong',
  'asset_fpt_reception',
  'asset_wooden_bookshelf_worn',
  'asset_rock_moss_set_01',
  'asset_planter_box_01',
  'asset_shrub_02',
  'asset_pachira_aquatica_01',
  'asset_modular_street_seating',
  'asset_painted_wooden_bench',
])

export const FptRealAssetKit = memo(function FptRealAssetKit({
  placements,
  scale = FPT_SCALE,
  toScene = planToScene,
}: {
  placements: Record<FptAssetName, AssetInstance[]>
  scale?: number
  toScene?: (x: number, y: number, height?: number) => [number, number, number]
}) {
  const gltf = useGLTF(ASSET_KIT_URL, false, true)
  const group = useMemo(() => {
    const root = new Group()
    root.name = 'fpt-tang1-real-assets'
    gltf.scene.updateMatrixWorld(true)

    const pos = new Vector3()
    const quat = new Quaternion()
    const eul = new Euler()
    const sc = new Vector3()
    const mat = new Matrix4()

    for (const assetName of FPT_ASSET_NAMES) {
      const list = placements[assetName]
      if (!list?.length) continue
      const sourceNode = gltf.scene.getObjectByName(assetName)
      if (!sourceNode) continue
      const primitives = extractMeshPrimitives(sourceNode)
      const casts = SHADOW_CASTING_ASSETS.has(assetName)

      for (const prim of primitives) {
        const inst = new InstancedMesh(prim.geometry, prim.material, list.length)
        inst.name = `inst-${assetName}`
        inst.castShadow = casts
        inst.receiveShadow = true
        inst.raycast = () => {}

        for (let i = 0; i < list.length; i++) {
          const item = list[i]
          const [sx, sy, sz] = toScene(item.p[0], item.p[1], item.p[2])
          pos.set(sx, sy, sz)
          quat.setFromEuler(eul.set(0, item.rotY, 0))
          if (typeof item.scale === 'number') {
            sc.setScalar(item.scale * scale)
          } else {
            sc.set(item.scale[0] * scale, item.scale[1] * scale, item.scale[2] * scale)
          }
          inst.setMatrixAt(i, mat.compose(pos, quat, sc))
        }
        inst.instanceMatrix.needsUpdate = true
        inst.computeBoundingSphere()
        root.add(inst)
      }
    }
    return root
  }, [gltf.scene, placements, scale, toScene])

  useBakeStaticShadowOnMount(group)
  return <primitive object={group} />
})

/* ---------- 2. High-Detail 3D Tropical Trees (`public/models/fpt-campus/trees/*.glb`) ---------- */

const TREE_SPECIES_FILES = ['shade-a', 'shade-b', 'shade-c', 'flower-a'] as const
const SPECIES_SCALE = [1.18, 1.22, 1.32, 1.15] as const
const treeUrls = TREE_SPECIES_FILES.map(name => `${import.meta.env.BASE_URL}models/fpt-campus/trees/${name}.glb`)

export const FptRealTrees = memo(function FptRealTrees({
  trees = FPT_TREES,
  scale = FPT_SCALE,
  toScene = planToScene,
}: {
  trees?: readonly TreePlacement[]
  scale?: number
  toScene?: (x: number, y: number, height?: number) => [number, number, number]
} = {}) {
  const loaded = useGLTF(treeUrls, false, true)
  const group = useMemo(() => {
    const root = new Group()
    root.name = 'fpt-real-trees'
    const q = new Quaternion()
    const pos = new Vector3()
    const sc = new Vector3()
    const mat = new Matrix4()
    TREE_SPECIES_FILES.forEach((_, speciesIdx) => {
      const placements = trees.filter(t => t.species === speciesIdx)
      if (!placements.length) return
      loaded[speciesIdx].scene.updateMatrixWorld(true)
      const meshParts = extractMeshPrimitives(loaded[speciesIdx].scene)
      for (const part of meshParts) {
        // Prevent mipmap alpha-averaging from discarding 90% of cutout tree leaves when viewed from above!
        let treeMaterial = part.material
        const std = treeMaterial as MeshStandardMaterial
        if (std.alphaTest > 0 || std.transparent) {
          const lush = std.clone()
          lush.alphaTest = 0.14
          lush.side = DoubleSide
          if (lush.map) {
            lush.map.generateMipmaps = false
            lush.map.minFilter = LinearFilter
            lush.map.needsUpdate = true
          }
          treeMaterial = lush
        }
        const inst = new InstancedMesh(part.geometry, treeMaterial, placements.length)
        inst.castShadow = true
        inst.receiveShadow = true
        inst.raycast = () => {}
        placements.forEach((tree, idx) => {
          const [sx, sy, sz] = toScene(tree.x, tree.y, 0)
          pos.set(sx, sy, sz)
          q.setFromAxisAngle(UP, tree.yaw)
          sc.setScalar(tree.height * SPECIES_SCALE[speciesIdx] * scale)
          inst.setMatrixAt(idx, mat.compose(pos, q, sc))
        })
        inst.instanceMatrix.needsUpdate = true
        inst.computeBoundingSphere()
        root.add(inst)
      }
    })
    return root
  }, [loaded, scale, toScene, trees])

  useBakeStaticShadowOnMount(group)
  return <primitive object={group} />
})

/* ---------- 3. Life-Size Posed 3D FPT Students, Staff & Security Guard ---------- */

const CAMPUS_AVATARS = [
  'security-male-01',
  'female-adult-01', 'female-adult-03', 'female-adult-05', 'female-adult-08', 'female-adult-12',
  'male-adult-01', 'male-adult-06', 'male-adult-09', 'male-adult-10',
] as const
const avatarUrls = CAMPUS_AVATARS.map(name => `${import.meta.env.BASE_URL}models/fpt-campus/people/${name}.glb`)
const animsUrl = `${import.meta.env.BASE_URL}models/fpt-campus/people/rocketbox-anims.glb`

export const FptCampusPeople = memo(function FptCampusPeople({
  people: customPeople,
  scale = FPT_SCALE,
  toScene = planToScene,
}: {
  people?: readonly CampusPersonPlacement[]
  scale?: number
  toScene?: (x: number, y: number, height?: number) => [number, number, number]
} = {}) {
  const loadedAvatars = useGLTF(avatarUrls, false, true)
  const animsGltf = useGLTF(animsUrl, false, true)
  const defaultPeople = useMemo(() => (customPeople ? [] : buildFptAssetPlan().people), [customPeople])
  const list = customPeople ?? defaultPeople

  const group = useMemo(() => {
    const root = new Group()
    root.name = 'fpt-campus-people'
    const byName = Object.fromEntries(CAMPUS_AVATARS.map((name, i) => [name, loadedAvatars[i].scene]))

    for (const person of list) {
      const src = byName[person.avatar]
      if (!src) continue
      const character = cloneSkinned(src)
      character.traverse(child => {
        if (child instanceof Mesh) {
          child.castShadow = true
          child.receiveShadow = true
          child.raycast = () => {}
        }
      })
      const clip = animsGltf.animations.find(a => a.name === person.clip) ?? animsGltf.animations[0]
      if (clip) {
        const mixer = new AnimationMixer(character)
        const action = mixer.clipAction(clip)
        action.play()
        mixer.update(person.poseTime % Math.max(0.1, clip.duration))
      }
      const [sx, sy, sz] = toScene(person.x, person.y, 0.01)
      character.position.set(sx, sy, sz)
      // Rocketbox avatars face glTF +Z, so `yaw + Math.PI / 2` aligns them to plan `yaw`.
      character.rotation.y = person.yaw + Math.PI / 2
      character.scale.setScalar(scale)
      character.updateMatrixWorld(true)
      character.matrixWorldAutoUpdate = false
      root.add(character)
    }
    return root
  }, [loadedAvatars, animsGltf.animations, list, scale, toScene])

  useBakeStaticShadowOnMount(group)
  return <primitive object={group} />
})

/* ---------- Corridor Horizontal LED Bars ---------- */

const barMatrices = FPT_LEDS.map(led => compose(led.x, led.y, FPT_LED_HEIGHT, led.angle, new Vector3(led.length * FPT_SCALE, 0.06 * FPT_SCALE, 0.2 * FPT_SCALE)))
const glowMatrices = FPT_LEDS.map(led => compose(led.x, led.y, 0.02, led.angle, new Vector3((led.length + 2.2) * FPT_SCALE, 1, 2.6 * FPT_SCALE))
  .multiply(new Matrix4().makeRotationX(-Math.PI / 2)))
const setBars = (mesh: InstancedMesh | null) => fillInstances(mesh, barMatrices)
const setGlows = (mesh: InstancedMesh | null) => fillInstances(mesh, glowMatrices)

export const FptCorridorLeds = memo(function FptCorridorLeds() {
  return <group name="fpt-corridor-leds">
    <instancedMesh name="fpt-led-bar" args={[undefined, undefined, FPT_LEDS.length]} ref={setBars} raycast={() => {}}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={LED_COLOR} toneMapped={false} />
    </instancedMesh>
    <instancedMesh name="fpt-led-floor-glow" args={[undefined, undefined, FPT_LEDS.length]} ref={setGlows} raycast={() => {}} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial transparent depthWrite={false} side={DoubleSide} blending={AdditiveBlending} toneMapped={false}
        vertexShader={instanceVertexShader}
        fragmentShader={`varying vec2 glowUv; void main(){vec2 d=(glowUv-0.5)*2.0;float r=length(d*vec2(0.9,1.0));gl_FragColor=vec4(0.84,0.92,1.0,0.34*(1.0-smoothstep(0.1,1.0,r)));}`} />
    </instancedMesh>
  </group>
})

/* ---------- Complete FPT University HCMC Floor 1 Campus Decor ---------- */

const FptStaticEnvironment = memo(function FptStaticEnvironment() {
  const plan = useMemo(() => buildFptAssetPlan(), [])
  const materials = useMemo(() => {
    const outerGrassMap = makeGrassTexture(18, 12)
    const courtGrassMap = makeGrassTexture(1 / 14, 1 / 14)
    const plazaMap = makeHerringboneTexture(11, 7)
    const frondMap = makeFrondTexture()
    return {
      outerLawn: new MeshStandardMaterial({ color: outerGrassMap ? '#ffffff' : '#659343', map: outerGrassMap, roughness: 0.92, metalness: 0.0 }),
      courtLawn: new MeshStandardMaterial({ color: courtGrassMap ? '#ffffff' : '#6e9d4a', map: courtGrassMap, roughness: 0.90, metalness: 0.0 }),
      plaza: new MeshStandardMaterial({ color: plazaMap ? '#ffffff' : '#c6c0b6', map: plazaMap, roughness: 0.76, metalness: 0.02 }),
      stone: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.80, metalness: 0.03 }),
      ribbon: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.72, metalness: 0.02 }),
      wood: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.58, metalness: 0.04 }),
      bamboo: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.64, metalness: 0.04 }),
      foliage: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, metalness: 0.02 }),
      frond: new MeshStandardMaterial({
        color: frondMap ? '#ffffff' : '#4a8a38',
        map: frondMap,
        roughness: 0.75,
        metalness: 0.02,
        side: DoubleSide,
        alphaTest: frondMap ? 0.42 : 0,
      }),
    }
  }, [])

  useBakeStaticShadowOnMount(plan)

  const courtAngle = FPT_DECOR_META.courtAngle
  const [plazaCx, plazaCy] = FPT_DECOR_META.plazaCenter
  const plazaPos = planToScene(
    plazaCx + 0.5 * Math.cos(courtAngle) - 0.5 * Math.sin(courtAngle),
    plazaCy + 0.5 * Math.sin(courtAngle) + 0.5 * Math.cos(courtAngle),
    0.006,
  )

  return (
    <group name="fpt-campus-environment">
      {/* Lush green campus park surrounding the Floor 1 footprint */}
      <mesh name="fpt-ground" geometry={groundGeometry} material={materials.outerLawn} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03 * FPT_SCALE, 0]} receiveShadow raycast={() => {}} />
      {/* Sculpted courtyard grass fitted to FPT_COURT with FPT_POND cut out */}
      <mesh name="fpt-courtyard-lawn" geometry={courtyardLawnGeometry} material={materials.courtLawn} receiveShadow raycast={() => {}} />
      {/* Central herringbone stone courtyard plaza */}
      <mesh name="fpt-courtyard-plaza" geometry={plazaGeometry} material={materials.plaza} position={plazaPos} rotation={[-Math.PI / 2, 0, courtAngle]} receiveShadow raycast={() => {}} />

      {/* Architectural stonework, zone carpets/tilings, Hồ Sen bamboo guardrail, teak viewing deck, statue & auditorium stage */}
      <PartBatch name="fpt-stone-boxes" parts={plan.stoneBoxes} geometry={unitBox} material={materials.stone} />
      <PartBatch name="fpt-zone-rugs" parts={plan.zoneRugs} geometry={unitBox} material={materials.ribbon} />
      <PartBatch name="fpt-pond-deck" parts={plan.deckPlanks} geometry={unitBox} material={materials.wood} />
      <PartBatch name="fpt-pond-bamboo" parts={plan.bambooParts} geometry={unitBox} material={materials.bamboo} castShadow />
      <PartBatch name="fpt-statue-hedge" parts={plan.hedgeBoxes} geometry={unitBox} material={materials.foliage} castShadow />
      <PartBatch name="fpt-statue-figure" parts={plan.statueBoxes} geometry={unitBox} material={materials.stone} castShadow />
      <PartBatch name="fpt-auditorium-stage" parts={plan.stageBoxes} geometry={unitBox} material={materials.wood} />

      {/* Entrance & Courtyard Royal Palms */}
      <PartBatch name="fpt-palm-trunks" parts={plan.palmTrunks} geometry={unitTaperTrunk} material={materials.wood} castShadow />
      <PartBatch name="fpt-palm-fronds" parts={plan.palmFronds} geometry={unitFrond} material={materials.frond} castShadow />

      {/* 30 Real Textured 3D GLB Furniture, Plant, Coffee Cart & FPT Landmark Assets */}
      <SafeAssetBoundary>
        <Suspense fallback={null}>
          <FptRealAssetKit placements={plan.assets} />
        </Suspense>
      </SafeAssetBoundary>

      {/* 103 High-Detail 3D Tropical Shade & Flowering Trees */}
      <SafeAssetBoundary>
        <Suspense fallback={null}>
          <FptRealTrees />
        </Suspense>
      </SafeAssetBoundary>

      {/* Life-Size Posed 3D FPT Students, Lecturers & Security Guard */}
      <SafeAssetBoundary>
        <Suspense fallback={null}>
          <FptCampusPeople />
        </Suspense>
      </SafeAssetBoundary>
    </group>
  )
})

export function FptDecor() {
  return (
    <group name="fpt-decor">
      <FptStaticEnvironment />
      <FptCorridorLeds />
    </group>
  )
}
