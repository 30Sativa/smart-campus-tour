import { useEffect, useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Box3, SRGBColorSpace, TextureLoader, Vector3, type Object3D, type Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { OccupancyMap } from '../../administration/pois/map/catalog'
import type { MapModelFit } from './map-model-file'

/** A model to preview: the file just picked (its bytes) or a model already on Cloudinary (its address). */
export type PreviewSource = { bytes: ArrayBuffer } | { url: string }

type Props = { source: PreviewSource; fit: MapModelFit; scan: OccupancyMap | null; showScan: boolean }

async function loadRaw(source: PreviewSource) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = 'url' in source ? await loader.loadAsync(source.url) : await loader.parseAsync(source.bytes.slice(0), '')
  return gltf.scene
}

/**
 * ADR-0100 decision 5: the model in its own metres, as the 3D tool left it, with the version's scan laid flat on its
 * floor through the proposed fit. A map point (x, y) is drawn at (x, 0, −y) inside a group turned by θ about the up
 * axis, scaled by s and moved to (x0, floor, −y0): exactly `plan = s·R(θ)·(x, y) + (x0, y0)` at glTF (plan.x, −plan.y).
 * Loaded only when Technical asks for the preview, so three stays out of the page's own chunk.
 */
export default function MapModelPreview({ source, fit, scan, showScan }: Props) {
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
  return (
    <Canvas camera={{ position: [center.x + reach * 0.6, bounds.min.y + reach * 0.8, center.z + reach * 0.9], fov: 45, near: 0.05, far: reach * 20 }} dpr={[1, 1.5]}>
      <ambientLight intensity={0.8} />
      <directionalLight position={[reach, reach * 2, reach]} intensity={1.4} />
      <primitive object={model} dispose={null} />
      {showScan && scan && <ScanPlane scan={scan} fit={fit} floor={bounds.min.y + 0.02} />}
      <OrbitControls makeDefault target={[center.x, bounds.min.y, center.z]} />
    </Canvas>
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
  const width = scan.width * scan.resolution
  const height = scan.height * scan.resolution
  const [originX, originY] = scan.origin
  return (
    <group position={[fit.x0, floor, -fit.y0]} rotation={[0, fit.theta, 0]} scale={fit.scale}>
      <mesh position={[originX + width / 2, 0, -(originY + height / 2)]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} transparent opacity={0.75} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
