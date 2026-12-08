import { describe, expect, it } from 'vitest'
import { IDENTITY, applyAffine, calibrateStudent2d, fitAffine, mapConfigFor, mapToScenePose, mapToStudentPose, type MapConfig } from './map-config'
import { occupancyMapFor } from '../administration/pois/map/catalog'

const config = (student: MapConfig['student2d']): MapConfig => ({
  mapKey: 'test',
  scene: { transform: IDENTITY, calibrated: true },
  student2d: student,
})

describe('map-config', () => {
  it.each(['map2-v1', 'map2-v2'])('retains raster geometry and is calibrated only for the NVH 3D model for %s', mapKey => {
    const map = occupancyMapFor(mapKey, 'map')!
    const presentation = mapConfigFor(mapKey)!
    expect(presentation.grid).toEqual({ resolution: map.resolution, originX: map.origin[0],
      originY: map.origin[1], widthPx: map.width, heightPx: map.height })
    expect(presentation.scene).toMatchObject({ calibrated: true, modelKey: 'nvh-v3' })
    expect(presentation.student2d.calibrated).toBe(false)
  })

  it('draws the production upload of map2 (test123-v1) exactly like map2', () => {
    expect(mapConfigFor('test123-v1')!.scene).toEqual(mapConfigFor('map2-v2')!.scene)
    expect(mapConfigFor('test123-v1')!.student2d.calibrated).toBe(false)
  })

  it('places map2 START at the corridor stub by room 617 on the NVH model', () => {
    // Inverse of the display fit in campus-model.ts: scene -> glTF plan metres.
    const k = 20 / (2.14561939 + 97.7707138)
    const scene = mapConfigFor('map2-v2')!.scene
    const { position, rotation } = mapToScenePose({ x: -0.319, y: -0.535, yaw: 0.077 }, scene.transform)
    expect(position[0] / k + 35.803092385).toBeCloseTo(15.04, 1)
    expect(position[2] / k - 47.812547205).toBeCloseTo(-75.58, 1)
    // The map's y axis is the model's -z, so a heading keeps its sign in the scene.
    expect(rotation).toBeCloseTo(0.077, 2)
    expect(scene.robotScale).toBeCloseTo(k, 6)
  })

  it('keeps the old map-to-scene convention with the identity transform', () => {
    const scene = mapToScenePose({ x: 3, y: 4, yaw: 0.5 })
    expect(scene.position).toEqual([3, 0, -4])
    expect(scene.rotation).toBeCloseTo(0.5)
  })

  it('rotates position and heading together', () => {
    const quarter: typeof IDENTITY = { a: 0, b: -1, c: 1, d: 0, tx: 10, ty: 0 }
    const scene = mapToScenePose({ x: 1, y: 0, yaw: 0 }, quarter)
    expect(scene.position[0]).toBeCloseTo(10)
    expect(scene.position[2]).toBeCloseTo(-1)
    expect(scene.rotation).toBeCloseTo(Math.PI / 2)
  })

  it('does not place a robot on an uncalibrated drawing', () => {
    expect(mapToStudentPose(config({ transform: IDENTITY, calibrated: false }), { x: 1, y: 1, yaw: 0 })).toBeNull()
    expect(mapToStudentPose(null, { x: 1, y: 1, yaw: 0 })).toBeNull()
  })

  it('gives the student map a clockwise heading with 0 pointing up', () => {
    // Metres -> percent with y flipped (north is up on the drawing).
    const cfg = config({ transform: { a: 1, b: 0, c: 0, d: -1, tx: 50, ty: 50 }, calibrated: true })
    const east = mapToStudentPose(cfg, { x: 0, y: 0, yaw: 0 }, 1)!
    expect(east).toMatchObject({ x: 50, y: 50 })
    expect(east.heading).toBeCloseTo(90)
    expect(mapToStudentPose(cfg, { x: 0, y: 0, yaw: Math.PI / 2 }, 1)!.heading).toBeCloseTo(0)
  })

  it('fits an affine transform from three landmarks and reproduces them', () => {
    const truth = { a: 0.8, b: -0.2, c: 0.3, d: -0.9, tx: 12, ty: 40 }
    const from = [{ x: 0, y: 0 }, { x: 30, y: 5 }, { x: 4, y: -25 }]
    const fitted = fitAffine(from.map((p) => ({ from: p, to: applyAffine(truth, p.x, p.y) })))
    for (const key of Object.keys(truth) as Array<keyof typeof truth>) expect(fitted[key]).toBeCloseTo(truth[key], 6)
    expect(() => fitAffine([{ from: { x: 0, y: 0 }, to: { x: 0, y: 0 } }, { from: { x: 1, y: 1 }, to: { x: 1, y: 1 } }, { from: { x: 2, y: 2 }, to: { x: 2, y: 2 } }])).toThrow(/collinear/)
  })

  it('turns measured landmark pairs into a calibrated Student drawing entry (ADR-0088)', () => {
    // Map metres -> percent of the drawing, y flipped: 4 % per metre, the map origin at (20 %, 80 %).
    const truth = { a: 4, b: 0, c: 0, d: -4, tx: 20, ty: 80 }
    const landmarks = [{ x: 0, y: 0 }, { x: 15, y: 2 }, { x: 3, y: 12 }, { x: 10, y: 10 }]
    const student = calibrateStudent2d(landmarks.map((p) => ({ from: p, to: applyAffine(truth, p.x, p.y) })))
    expect(student.calibrated).toBe(true)
    expect(mapToStudentPose(config(student), { x: 5, y: 5, yaw: 0 })).toMatchObject({ x: 40, y: 60 })
    expect(() => calibrateStudent2d(landmarks.slice(0, 2).map((p) => ({ from: p, to: p })))).toThrow(/three/)
  })
})
