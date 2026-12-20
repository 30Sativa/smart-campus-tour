import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Box3, DataTexture, NearestFilter, Plane, Raycaster, RGBAFormat, SRGBColorSpace, TextureLoader, Vector2, Vector3, type Object3D, type Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { OccupancyMap } from '../../administration/pois/map/catalog'
import type { MapModelFit } from './map-model-file'
import { moveByDrag, turnByDrag, wallOverlayRgba, type PlanPoint } from './scan-overlay'

/** A model to preview: the file just picked (its bytes) or a model already on Cloudinary (its address). */
export type PreviewSource = { bytes: ArrayBuffer } | { url: string }

/** Hand alignment by mouse: drag moves the scan, Shift+drag turns it about `pivot` (a map point). */
export type DragAlign = { pivot: PlanPoint; onChange: (fit: MapModelFit) => void }

type Props = { source: PreviewSource; fit: MapModelFit; scan: OccupancyMap | null; showScan: boolean; drag?: DragAlign | null }

async function loadRaw(source: PreviewSource) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = 'url' in source ? await loader.loadAsync(source.url) : await loader.parseAsync(source.bytes.slice(0), '')
  return gltf.scene
}

/**
 * ADR-0100 decision 5: the model in its own metres, as the 3D tool left it, with the version's scan laid flat on its
 * floor through the proposed fit. A map point (x, y) is drawn at (x, 0, −y) inside a group turned by θ about the up
 * axis, scaled by s and moved to (x0, floor + z0, −y0): exactly `plan = s·R(θ)·(x, y) + (x0, y0)` at glTF (plan.x, −plan.y),
 * lifted by the fit's `z0` above the model's lowest point.
 * The scan's walls are drawn a second time over everything, so they stay visible through the model's floors and walls.
 * Loaded only when Technical asks for the preview, so three stays out of the page's own chunk.
 */
export default function MapModelPreview({ source, fit, scan, showScan, drag = null }: Props) {
  // Kept with the source it came from, so a newly picked file never shows the previous one's model.
  const [loaded, setLoaded] = useState<{ source: PreviewSource; model: Object3D | null } | null>(null)
  useEffect(() => {
    let live = true
    loadRaw(source).then(scene => { if (live) setLoaded({ source, model: scene }) }, () => { if (live) setLoaded({ source, model: null }) })
    return () => { live = false }
  }, [source])
  const current = loaded?.source === source ? loaded : null
  const model = current?.model ?? null
  const failed = current !== null && current.model === null
  const bounds = useMemo(() => model ? new Box3().setFromObject(model) : null, [model])
  if (failed) return <p role="alert" className="grid h-full place-items-center px-4 text-center text-[13px] text-[#b23e31]">Không mở được mô hình để xem trước.</p>
  if (!model || !bounds || bounds.isEmpty()) return <p role="status" className="grid h-full place-items-center text-[13px] text-[#5b6b7f]">Đang mở mô hình…</p>
  const size = bounds.getSize(new Vector3())
  const center = bounds.getCenter(new Vector3())
  const reach = Math.max(size.x, size.z, 1)
  const floor = bounds.min.y + 0.02 + fit.z0
  const dragging = drag && showScan && scan ? drag : null
  return (
    <Canvas camera={{ position: [center.x + reach * 0.6, bounds.min.y + reach * 0.8, center.z + reach * 0.9], fov: 45, near: 0.05, far: reach * 20 }} dpr={[1, 1.5]}
      style={dragging ? { cursor: 'move', touchAction: 'none' } : undefined}>
      <ambientLight intensity={0.8} />
      <directionalLight position={[reach, reach * 2, reach]} intensity={1.4} />
      <primitive object={model} dispose={null} />
      {showScan && scan && <ScanPlane scan={scan} fit={fit} floor={floor} />}
      {showScan && scan?.pixels && <ScanWalls scan={scan} pixels={scan.pixels} fit={fit} floor={floor} />}
      {dragging && <DragScan floor={floor} fit={fit} drag={dragging} />}
      {/* While dragging the scan, the left and right buttons belong to it; the wheel still zooms the view. */}
      <OrbitControls makeDefault enableRotate={!dragging} enablePan={!dragging} target={[center.x, bounds.min.y, center.z]} />
    </Canvas>
  )
}

/** A plane the size of the scan, placed as map metres on the model through the fit. */
function OnScan({ scan, fit, floor, order = 0, children }: { scan: OccupancyMap; fit: MapModelFit; floor: number; order?: number; children: ReactNode }) {
  const width = scan.width * scan.resolution
  const height = scan.height * scan.resolution
  const [originX, originY] = scan.origin
  return (
    <group position={[fit.x0, floor, -fit.y0]} rotation={[0, fit.theta, 0]} scale={fit.scale}>
      <mesh position={[originX + width / 2, 0, -(originY + height / 2)]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={order}>
        <planeGeometry args={[width, height]} />
        {children}
      </mesh>
    </group>
  )
}

function ScanPlane({ scan, fit, floor }: { scan: OccupancyMap; fit: MapModelFit; floor: number }) {
  const [texture, setTexture] = useState<Texture | null>(null)
  useEffect(() => {
    let live = true
    let loaded: Texture | null = null
    new TextureLoader().loadAsync(scan.imageUrl).then(value => {
      value.colorSpace = SRGBColorSpace
      loaded = value
      if (live) setTexture(value)
      else value.dispose()
    }, () => undefined)
    return () => { live = false; loaded?.dispose() }
  }, [scan.imageUrl])
  if (!texture) return null
  return (
    <OnScan scan={scan} fit={fit} floor={floor}>
      <meshBasicMaterial map={texture} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
    </OnScan>
  )
}

/** The scan's walls alone, drawn last and without depth test, so the model never hides them. */
function ScanWalls({ scan, pixels, fit, floor }: { scan: OccupancyMap; pixels: Uint8ClampedArray; fit: MapModelFit; floor: number }) {
  const texture = useMemo(() => {
    const value = new DataTexture(wallOverlayRgba(pixels, scan.width, scan.height), scan.width, scan.height, RGBAFormat)
    value.magFilter = NearestFilter
    value.needsUpdate = true
    return value
  }, [pixels, scan.width, scan.height])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <OnScan scan={scan} fit={fit} floor={floor} order={10}>
      <meshBasicMaterial map={texture} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </OnScan>
  )
}

/**
 * Left-drag on the view moves the scan along the model floor; with Shift held it turns the scan about its centre.
 * The pointer is followed on the floor plane, so the scan stays under the cursor whatever the camera angle.
 */
function DragScan({ floor, fit, drag }: { floor: number; fit: MapModelFit; drag: DragAlign }) {
  const { camera, gl } = useThree()
  const latest = useRef({ fit, drag })
  useEffect(() => { latest.current = { fit, drag } })
  useEffect(() => {
    const element = gl.domElement
    const plane = new Plane(new Vector3(0, 1, 0), -floor)
    const raycaster = new Raycaster()
    const at = (event: PointerEvent): PlanPoint | null => {
      const box = element.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1), camera)
      const hit = raycaster.ray.intersectPlane(plane, new Vector3())
      return hit ? { x: hit.x, y: -hit.z } : null
    }
    let held: { pointer: number; start: PlanPoint; fit: MapModelFit; turn: boolean } | null = null
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      const start = at(event)
      if (!start) return
      held = { pointer: event.pointerId, start, fit: latest.current.fit, turn: event.shiftKey }
      element.setPointerCapture?.(event.pointerId)
    }
    const move = (event: PointerEvent) => {
      if (!held || event.pointerId !== held.pointer) return
      const now = at(event)
      if (!now) return
      const { drag: current } = latest.current
      current.onChange(held.turn ? turnByDrag(held.fit, current.pivot, held.start, now) : moveByDrag(held.fit, held.start, now))
    }
    const up = (event: PointerEvent) => {
      if (!held || event.pointerId !== held.pointer) return
      held = null
      element.releasePointerCapture?.(event.pointerId)
    }
    element.addEventListener('pointerdown', down)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', up)
    return () => {
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', up)
    }
  }, [camera, gl, floor])
  return null
}
