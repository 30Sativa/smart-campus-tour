/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { BETA_FIT, TWIN_CAMPUSES, prepareCampusModel } from './campus-model'
import { MAP_CONFIGS, mapToScenePose } from './map-config'
import { BETA_RING, BETA_SCALE, betaToScene } from './beta-plan'
import { BETA_SAFE_GAP, betaRobotPose, createBetaPatrol, stepBetaPatrol } from './beta-patrol'
import { BETA_CAFE_TABLES, BETA_CAMERA_SPOTS, buildBetaAssetPlan } from './beta-decor'

const ASSET = 'public/models/fpt-beta/fpt-beta-lobby.glb'

async function loadBetaAsset() {
  const bytes = readFileSync(ASSET)
  const data = new ArrayBuffer(bytes.length)
  new Uint8Array(data).set(bytes)
  const gltf = await new GLTFLoader().parseAsync(data, '')
  gltf.scene.updateMatrixWorld(true)
  return { size: bytes.length, scene: gltf.scene }
}

describe('Quán Cafe Beta 3D model (betea-v2)', () => {
  it('is a compact quantized indoor café GLB (< 400 KB) matching BETA_FIT and the on-site photo', async () => {
    const { size, scene } = await loadBetaAsset()
    expect(size).toBeLessThan(400 * 1024)
    const bounds = new Box3().setFromObject(scene)
    const span = bounds.getSize(new Vector3())
    const center = bounds.getCenter(new Vector3())
    expect(Math.max(span.x, span.z)).toBeCloseTo(BETA_FIT.width, 3)
    expect(center.x).toBeCloseTo(BETA_FIT.centerX, 3)
    expect(center.z).toBeCloseTo(BETA_FIT.centerZ, 3)

    const fitted = prepareCampusModel(scene, undefined, BETA_FIT)
    expect(fitted.scale.x).toBeCloseTo(20 / BETA_FIT.width)
    const materials = new Set<string>()
    const casters = new Set<string>()
    fitted.traverse(obj => {
      if (obj instanceof Mesh) {
        const name = (obj.material as MeshStandardMaterial).name
        materials.add(name)
        if (obj.castShadow) casters.add(name)
      }
    })
    expect(materials.has('Beta columns')).toBe(false)
    expect(materials.has('Beta patio green')).toBe(false)
    expect(materials.has('Beta granite floor')).toBe(true)
    expect(materials.has('Beta walnut counter')).toBe(true)
    expect(materials.has('Beta pepsi blue')).toBe(true)
    expect(materials.has('Beta crimson red')).toBe(true)
    expect([...casters].sort()).toEqual(['Beta room walls', 'Beta shell walls'])
  })

  it('calibrates betea-v2 1:1 onto Quán Cafe Beta without drift', () => {
    expect(TWIN_CAMPUSES.some(item => item.key === 'fpt-beta' && item.label === 'Quán Cafe Beta')).toBe(true)
    const betaConfig = MAP_CONFIGS['betea-v2']
    expect(betaConfig.grid).toEqual({ resolution: 0.05, originX: -6.43, originY: -15, widthPx: 408, heightPx: 592 })
    expect(betaConfig.scene).toMatchObject({ calibrated: true, modelKey: 'fpt-beta', robotScale: BETA_SCALE, groundY: 0 })

    for (const pt of [{ x: 0, y: 0, yaw: 0 }, { x: 4.75, y: -0.55, yaw: -0.175 }, { x: -1.35, y: -2.55, yaw: 1.2 }]) {
      const placed = mapToScenePose(pt, betaConfig.scene.transform)
      const expected = betaToScene(pt.x, pt.y, 0)
      expect(placed.position[0]).toBeCloseTo(expected[0], 6)
      expect(placed.position[2]).toBeCloseTo(expected[2], 6)
      expect(placed.rotation).toBeCloseTo(pt.yaw, 6)
    }
  })

  it('includes the Yellow Dot glass-door viewpoint and keeps robot aisles clear', () => {
    const plan = buildBetaAssetPlan()
    expect(BETA_CAFE_TABLES).toHaveLength(11)
    expect(BETA_CAMERA_SPOTS.some(spot => spot.key === 'yellow-dot')).toBe(true)
    expect(plan.people.length).toBeGreaterThanOrEqual(2)

    expect(BETA_RING.length).toBeGreaterThanOrEqual(10)
    let state = createBetaPatrol()
    expect(state.robots).toHaveLength(2)
    for (let i = 0; i < 400; i++) state = stepBetaPatrol(state)
    const p1 = betaRobotPose(state.robots[0])
    const p2 = betaRobotPose(state.robots[1])
    expect(Math.hypot(p1.x - p2.x, p1.y - p2.y)).toBeGreaterThan(0.5)
    expect(BETA_SAFE_GAP).toBeGreaterThanOrEqual(2)
  })
})
