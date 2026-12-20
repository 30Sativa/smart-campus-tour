import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three'
import { measureCampusModel, prepareCampusModel } from './campus-model'
import { mapToScenePose, uploadedModelScene } from './map-config'

/** A box model 40 m by 24 m whose floor is at y = −0.5, off the glTF origin, as a 3D tool may leave it. */
function boxModel() {
  const root = new Group()
  const box = new Mesh(new BoxGeometry(40, 3, 24), new MeshBasicMaterial())
  box.position.set(7, 1, -12)
  root.add(box)
  return root
}

describe('uploadedModelScene (ADR-0100)', () => {
  it('draws a map point where the saved fit puts it on the prepared model', () => {
    const model = boxModel()
    const footprint = measureCampusModel(model)
    const fit = { theta: 0.4, scale: 1.08, x0: 3.5, y0: -6.25 }
    const scene = uploadedModelScene(fit, footprint)!
    const map = { x: 2.3, y: -1.7 }
    // plan = s·R(θ)·(x, y) + (x0, y0), at glTF (plan.x, floor, −plan.y).
    const planX = fit.scale * (Math.cos(fit.theta) * map.x - Math.sin(fit.theta) * map.y) + fit.x0
    const planY = fit.scale * (Math.sin(fit.theta) * map.x + Math.cos(fit.theta) * map.y) + fit.y0
    const marker = new Object3D()
    marker.position.set(planX, footprint.floorY, -planY)
    model.add(marker)
    const prepared = prepareCampusModel(model, undefined, footprint)
    prepared.updateMatrixWorld(true)
    const expected = prepared.children[1].getWorldPosition(new Vector3())
    const { position } = mapToScenePose({ ...map, yaw: 0 }, scene.transform)
    expect(position[0]).toBeCloseTo(expected.x, 6)
    expect(position[2]).toBeCloseTo(expected.z, 6)
    expect(expected.y).toBeCloseTo(scene.groundY!, 6)
    expect(scene).toMatchObject({ calibrated: true, modelKey: 'uploaded', robotScale: 20 / 40 })
  })

  it('stands the robot at the saved height of the scan on the model (v1.43 z0)', () => {
    const model = boxModel()
    const footprint = measureCampusModel(model)
    const scene = uploadedModelScene({ theta: 0, scale: 1, x0: 0, y0: 0, z0: 3.2 }, footprint)!
    const marker = new Object3D()
    marker.position.set(0, footprint.floorY + 3.2, 0)
    model.add(marker)
    const prepared = prepareCampusModel(model, undefined, footprint)
    prepared.updateMatrixWorld(true)
    expect(scene.groundY).toBeCloseTo(prepared.children[1].getWorldPosition(new Vector3()).y, 6)
  })

  it('keeps a heading turned by the fit angle', () => {
    const scene = uploadedModelScene({ theta: 0.5, scale: 1, x0: 0, y0: 0 }, { width: 20, centerX: 0, centerZ: 0, floorY: 0 })!
    expect(mapToScenePose({ x: 0, y: 0, yaw: 0.2 }, scene.transform).rotation).toBeCloseTo(0.7, 6)
  })
})
