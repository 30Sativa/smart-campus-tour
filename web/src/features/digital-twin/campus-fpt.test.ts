/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Box3, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FPT_HCM_F1_FIT, TWIN_CAMPUSES, prepareCampusModel } from './campus-model'
import { MAP_CONFIGS, mapToScenePose } from './map-config'
import { FPT_SCALE, planToScene } from './fpt-plan'
import { TwinScene } from './TwinScene'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'

const ASSET = 'public/models/fpt-hcm/fpt-hcm-tang1.glb'

async function loadAsset() {
  const bytes = readFileSync(ASSET)
  // A fresh ArrayBuffer: GLTFLoader tells binary from JSON with instanceof, and Node's Buffer comes from another realm under jsdom.
  const data = new ArrayBuffer(bytes.length)
  new Uint8Array(data).set(bytes)
  const gltf = await new GLTFLoader().parseAsync(data, '')
  gltf.scene.updateMatrixWorld(true)
  return { size: bytes.length, scene: gltf.scene }
}

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap(child => isValidElement<Record<string, unknown>>(child)
    ? [child, ...elements(child.props.children as ReactNode)] : [])
}

describe('ĐH FPT HCM tầng 1 campus model', () => {
  it('is a small quantized GLB whose drawn bounds are the fit the twin places it with', async () => {
    const { size, scene } = await loadAsset()
    expect(size).toBeLessThan(3 * 1024 * 1024)
    const box = new Box3(), point = new Vector3()
    const materials = new Set<string>()
    scene.traverse(object => {
      if (!(object instanceof Mesh)) return
      materials.add((object.material as MeshStandardMaterial).name)
      const position = object.geometry.attributes.position
      for (let i = 0; i < position.count; i++) box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld))
    })
    expect(box.max.x - box.min.x).toBeCloseTo(FPT_HCM_F1_FIT.width, 1)
    expect(box.max.z - box.min.z).toBeLessThan(FPT_HCM_F1_FIT.width)
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(FPT_HCM_F1_FIT.centerX, 1)
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(FPT_HCM_F1_FIT.centerZ, 1)
    // Floor slab top at y = 0 (2 cm thick), walls 3.2 m, the stair to the upper floor about 4.5 m.
    expect(box.min.y).toBeCloseTo(-0.02, 2)
    expect(box.max.y).toBeLessThan(5)
    for (const name of ['FPT shell walls', 'FPT room walls', 'FPT columns', 'FPT stair', 'FPT steel railings', 'FPT floor']) expect([...materials]).toContain(name)
  })

  it('fits into the twin at 20 scene units across, with the shell casting the baked shadow', async () => {
    const { scene } = await loadAsset()
    const fitted = prepareCampusModel(scene, undefined, FPT_HCM_F1_FIT)
    expect(fitted.scale.x).toBeCloseTo(20 / FPT_HCM_F1_FIT.width)
    expect(fitted.position.x).toBeCloseTo(-FPT_HCM_F1_FIT.centerX * 20 / FPT_HCM_F1_FIT.width)
    expect(fitted.position.z).toBeCloseTo(-FPT_HCM_F1_FIT.centerZ * 20 / FPT_HCM_F1_FIT.width)
    const casters: string[] = []
    fitted.traverse(object => { if (object instanceof Mesh && object.castShadow) casters.push((object.material as MeshStandardMaterial).name) })
    expect(casters.sort()).toEqual(['FPT columns', 'FPT room walls', 'FPT shell walls', 'FPT stair'])
  })

  it('is offered in the map picker with the Tầng 1 khu 1 robot map calibrated to it', () => {
    expect(TWIN_CAMPUSES.map(item => item.key)).toEqual(['nvh-v3', 'fpt-hcm-f1'])
    expect(Object.values(MAP_CONFIGS).filter(config => config.scene.modelKey === 'fpt-hcm-f1').map(config => config.mapKey)).toEqual(['tang-1-khu-1-v1'])
    const scene = MAP_CONFIGS['tang-1-khu-1-v1'].scene
    expect(scene).toMatchObject({ calibrated: true, robotScale: FPT_SCALE, groundY: 0 })
  })

  it('puts the junction of the south and east corridors of the robot map on the model junction', () => {
    const { transform } = MAP_CONFIGS['tang-1-khu-1-v1'].scene
    // Corridor centre lines crossing, measured on khu1.pgm (map metres) and on the model's corridor floor (plan metres).
    const placed = mapToScenePose({ x: 85.6, y: 21.49, yaw: 0 }, transform).position
    const model = planToScene(64.52, 9.24)
    const metres = Math.hypot(placed[0] - model[0], placed[2] - model[2]) / FPT_SCALE
    expect(metres).toBeLessThan(0.6)
    // A heading along the south corridor (about 16° in the map) stays along it on the model (about 8°).
    const along = mapToScenePose({ x: 0, y: 0, yaw: Math.atan2(0.285, 1) }, transform).rotation
    expect(Math.abs(along - Math.atan2(0.14, 1)) * 180 / Math.PI).toBeLessThan(1.5)
  })

  it('opens seen from the south with the whole floor inside desktop and mobile frames', () => {
    for (const overhead of [false, true]) {
      const scene = TwinScene({ robots: [], overhead, showLabels: false, modelKey: 'fpt-hcm-f1' })
      const controls = elements(scene).find(node => node.props.makeDefault)!
      expect(controls.props.target).toEqual([0, 0.1, 0])
      for (const [width, height] of [[1150, 610], [310, 450]]) {
        const camera = new PerspectiveCamera(42, width / height)
        scene.props.onCreated!({ camera, size: { width, height } } as Parameters<NonNullable<typeof scene.props.onCreated>>[0])
        camera.updateMatrixWorld()
        expect(camera.position.z).toBeGreaterThan(overhead ? 0 : 5)
        // The footprint corners, in scene units (20 across, about 9.7 deep).
        for (const [x, z] of [[-10, -4.86], [10, -4.86], [-10, 4.86], [10, 4.86]]) {
          const ndc = new Vector3(x, 0, z).project(camera)
          expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1)
          expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1)
        }
      }
    }
  })
})
