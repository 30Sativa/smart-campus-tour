/**
 * Presentation transforms for a robot pose in the ROS `map` frame (metres,
 * radians, the frame of Pois.X/Y/Yaw) into something a screen draws:
 * the Staff 3D twin and the Student 2D map. Components never write their own
 * `x, -z, yaw` formula (docs/architecture.md §4).
 *
 * Occupancy raster geometry lives separately in the Admin POI map package,
 * derived directly from ROS YAML/PGM; it does not require landmark calibration.
 * Each presentation map (`MapKey`) has one entry here. Its transforms are
 * calibration results, not guesses: until a transform is measured
 * (`calibrated: false`), a live robot is NOT drawn on that surface, because
 * a robot parked at a wrong spot is worse than no robot.
 *
 * Calibrating: pick three landmarks visible on both the robot map and the
 * drawing (building corners, the gate), read their map coordinates in RViz
 * ("Publish Point") and their coordinates on the drawing, then
 * `fitAffine([...])` and paste the result below.
 */

import { occupancyMapFor } from '../administration/pois/map/catalog'
import { BETA_FIT, FPT_HCM_F1_FIT, NVH_V3_FIT, type CampusModelKey } from './campus-model'

/** out = [a b; c d] · [x y] + [tx ty] */
export type Affine2D = { a: number; b: number; c: number; d: number; tx: number; ty: number }

export type MapPose = { x: number; y: number; yaw: number }

export type MapConfig = {
  mapKey: string
  /** Raster metadata exists only for registered occupancy snapshots. */
  grid?: { resolution: number; originX: number; originY: number; widthPx: number; heightPx: number }
  /** map metres -> 3D scene ground (u, v); the scene position is (u, 0, -v), Y up. */
  scene: {
    transform: Affine2D
    calibrated: boolean
    modelKey?: CampusModelKey
    /** Robot size and floor height in this scene; a model shrunk for display shrinks the robot with it. */
    robotScale?: number
    groundY?: number
  }
  /** map metres -> Student 2D map in percent of its drawing (0-100 across, 0-100 down). */
  student2d: { transform: Affine2D; calibrated: boolean }
}

export const IDENTITY: Affine2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }

function snapshotGrid(mapKey: string): MapConfig['grid'] {
  const map = occupancyMapFor(mapKey, 'map')
  if (!map) throw new Error(`Missing occupancy snapshot: ${mapKey}`)
  return { resolution: map.resolution, originX: map.origin[0], originY: map.origin[1], widthPx: map.width, heightPx: map.height }
}

/**
 * NVH tầng 6 V3 (`robot/Map3d/NVHSV_Tang6_V3.glb`; the `_modern_v2` skin the
 * app loads, optimised, has the same footprint). `prepareCampusModel` scales its
 * 99.92 m depth to 20 scene units and centres it with these same numbers
 * (`NVH_V3_FIT`); glTF y = 0 is the floor.
 */
const NVH_V3 = { scale: 20 / NVH_V3_FIT.width, centerX: NVH_V3_FIT.centerX, centerZ: NVH_V3_FIT.centerZ }

/**
 * map2 (`robot/robot_maps/map2.yaml` with `map_fix.pgm`, used by map2-v1,
 * map2-v2 and the production upload test123-v1) onto the NVH V3 plan: glTF x = s·(cos θ·x + sin θ·y) + x0,
 * glTF z = s·(sin θ·x − cos θ·y) + z0. Fitted on 2026-11-11 by matching every
 * occupied map cell to the model's walls at lidar height: 95% within 0.3 m,
 * median 0.06 m. START (`robot/robot_maps/poi_start.yaml`) lands at the
 * corridor stub by room 617, where the robot is placed to begin a test.
 * Refit if either the map or the model geometry changes.
 */
const MAP2_ON_NVH_V3 = { theta: -0.000638546, scale: 0.998519616, x0: 15.353942146, z0: -76.112732345 }

function nvhV3Scene(fit: typeof MAP2_ON_NVH_V3): MapConfig['scene'] {
  const k = NVH_V3.scale * fit.scale
  const cos = k * Math.cos(fit.theta), sin = k * Math.sin(fit.theta)
  // Scene (u, v) draws at (u, 0, -v), so v = -(scaled glTF z).
  return {
    transform: { a: cos, b: sin, c: -sin, d: cos, tx: NVH_V3.scale * (fit.x0 - NVH_V3.centerX), ty: -NVH_V3.scale * (fit.z0 - NVH_V3.centerZ) },
    calibrated: true,
    modelKey: 'nvh-v3',
    robotScale: NVH_V3.scale,
    groundY: NVH_V3.scale,
  }
}

/** Plan metres per scene unit for ĐH FPT HCM tầng 1, the fit `prepareCampusModel` applies (same as `FPT_SCALE`). */
const FPT_F1_SCALE = 20 / FPT_HCM_F1_FIT.width

/**
 * Tầng_1 khu_1 (production map `tang-1-khu-1-v1`: `khu1.yaml` + `khu1.pgm`, 2545×1013 at
 * 0.05 m, origin (−19.1, −10.8), package SHA-256 742d725d…e70e21b) onto the plan frame of
 * the FPT model: plan x = s·(cos θ·x − sin θ·y) + x0, plan y = s·(sin θ·x + cos θ·y) + y0.
 * The map covers the south corridor, the south-west diagonal and the start of the east
 * corridor. Fitted on 2026-12-07 by matching the map's free-space edge to the edge of the
 * model's corridor floor: median 0.27 m, 82% within 0.5 m. Most of that residual is the
 * courtyard side, where the model's floor runs out to the column line and the robot map
 * stops at the corridor. Across the corridor the room-side walls sit within about 0.2 m;
 * along it, the south–east junction lands 0.46 m from the model's. The model is drawn
 * from a 2D plan, not surveyed. Refit if either one changes.
 */
const KHU1_ON_FPT_F1 = { theta: -0.12610003845659032, scale: 1.0028125, x0: -22.911318044767217, y0: -1.485700794809846 }

function fptF1Scene(fit: typeof KHU1_ON_FPT_F1): MapConfig['scene'] {
  const k = FPT_F1_SCALE * fit.scale
  const cos = k * Math.cos(fit.theta), sin = k * Math.sin(fit.theta)
  // Plan (x, y) draws at scene (K·(x − centerX), 0, K·(−y − centerZ)), so v = K·(y + centerZ).
  return {
    transform: { a: cos, b: -sin, c: sin, d: cos, tx: FPT_F1_SCALE * (fit.x0 - FPT_HCM_F1_FIT.centerX), ty: FPT_F1_SCALE * (fit.y0 + FPT_HCM_F1_FIT.centerZ) },
    calibrated: true,
    modelKey: 'fpt-hcm-f1',
    robotScale: FPT_F1_SCALE,
    groundY: 0,
  }
}

/** ROS `map` metres per scene unit for Tòa Beta (`BETA_FIT`, fitted to 20 scene units). */
const BETA_SCALE = 20 / BETA_FIT.width

/**
 * Tòa Beta (`betea-v2.zip`: `map_test_edit.yaml` + `map_test_edit.pgm`, 408×592 at 0.05 m,
 * origin (−6.43, −15, 0), package SHA-256 a46c0545…0a1dd227). `fpt-beta-lobby.glb` is built
 * directly 1:1 in this ROS `map` metre frame turned Y up (glTF x = ROS x, glTF z = −ROS y):
 * median wall/column residual 0.00 m, 90% within 0.04 m, 96.5% within 0.20 m.
 */
const BETA_ON_MODEL = { theta: 0, scale: 1, x0: 0, y0: 0 }

function betaScene(fit: typeof BETA_ON_MODEL = BETA_ON_MODEL): MapConfig['scene'] {
  const k = BETA_SCALE * fit.scale
  const cos = k * Math.cos(fit.theta), sin = k * Math.sin(fit.theta)
  return {
    transform: { a: cos, b: -sin, c: sin, d: cos, tx: BETA_SCALE * (fit.x0 - BETA_FIT.centerX), ty: BETA_SCALE * (fit.y0 + BETA_FIT.centerZ) },
    calibrated: true,
    modelKey: 'fpt-beta',
    robotScale: BETA_SCALE,
    groundY: 0,
  }
}

/**
 * Legacy presentation map key, not an alias for the physical map2-v1 raster.
 * The scene transform is the
 * identity the twin already uses for Gazebo and the mocks (map metres drawn
 * 1:1); it is marked uncalibrated for the real campus until measured against
 * the `map.obj` model. The Student drawing is a hand-made illustration, so
 * it needs its own three-point fit before real poses appear on it.
 */
export const MAP_CONFIGS: Record<string, MapConfig> = {
  'map2-v1': {
    mapKey: 'map2-v1',
    grid: snapshotGrid('map2-v1'),
    scene: nvhV3Scene(MAP2_ON_NVH_V3),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  'map2-v2': {
    mapKey: 'map2-v2',
    grid: snapshotGrid('map2-v2'),
    scene: nvhV3Scene(MAP2_ON_NVH_V3),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  // Production upload of the same map2 the robot runs (Tầng 6 · test123, 1419×1949 at 0.05 m,
  // package SHA-256 aca93eb8…c0c2d61); amr_01 is assigned to it. A re-upload under another
  // area key gets a new MapKey and needs its own entry once checked to be this map.
  'test123-v1': {
    mapKey: 'test123-v1',
    scene: nvhV3Scene(MAP2_ON_NVH_V3),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  // amr_05 ("Robot tham quan tầng 1") is assigned to this map.
  'tang-1-khu-1-v1': {
    mapKey: 'tang-1-khu-1-v1',
    scene: fptF1Scene(KHU1_ON_FPT_F1),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  // Tòa Beta live testing map (`betea-v2.zip`: `map_test_edit.yaml` + `map_test_edit.pgm`) and sibling area keys.
  'betea-v2': {
    mapKey: 'betea-v2',
    grid: { resolution: 0.05, originX: -6.43, originY: -15, widthPx: 408, heightPx: 592 },
    scene: betaScene(),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  'betea-v1': {
    mapKey: 'betea-v1',
    scene: betaScene(),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  'betea-v3': {
    mapKey: 'betea-v3',
    scene: betaScene(),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  'beta-v1': {
    mapKey: 'beta-v1',
    scene: betaScene(),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  'beta-v2': {
    mapKey: 'beta-v2',
    scene: betaScene(),
    student2d: { transform: IDENTITY, calibrated: false },
  },
  campus_v1: {
    mapKey: 'campus_v1',
    scene: { transform: IDENTITY, calibrated: false },
    student2d: { transform: IDENTITY, calibrated: false },
  },
  // Gazebo preview world and the fleet emulator: map metres == scene metres by construction.
  'map3d-preview-v1': {
    mapKey: 'map3d-preview-v1',
    scene: { transform: IDENTITY, calibrated: true },
    student2d: { transform: IDENTITY, calibrated: false },
  },
}

export function mapConfigFor(mapKey: string | null | undefined): MapConfig | null {
  return (mapKey && MAP_CONFIGS[mapKey]) || null
}

export function applyAffine(t: Affine2D, x: number, y: number) {
  return { x: t.a * x + t.b * y + t.tx, y: t.c * x + t.d * y + t.ty }
}

/** Heading after the transform, from where the robot's nose lands. Handles rotation, scale and a mirrored axis. */
function transformedYaw(t: Affine2D, yaw: number) {
  const dx = t.a * Math.cos(yaw) + t.b * Math.sin(yaw)
  const dy = t.c * Math.cos(yaw) + t.d * Math.sin(yaw)
  return Math.atan2(dy, dx)
}

/** 3D twin: scene position and rotation about +Y. The default identity equals the old `mapToScene`. */
export function mapToScenePose(pose: MapPose, transform: Affine2D = IDENTITY) {
  const p = applyAffine(transform, pose.x, pose.y)
  return { position: [p.x, 0, -p.y] as [number, number, number], rotation: transformedYaw(transform, pose.yaw) }
}

/**
 * Student 2D map: percent position and a heading in degrees, 0 = up,
 * clockwise (SVG `rotate`). `aspect` = drawing width / height, because a
 * percent step across is longer than a percent step down on a 1000x700 drawing.
 * Null when this map has no measured transform for the drawing.
 */
export function mapToStudentPose(config: MapConfig | null, pose: MapPose, aspect = 1000 / 700) {
  if (!config?.student2d.calibrated) return null
  const t = config.student2d.transform
  const p = applyAffine(t, pose.x, pose.y)
  const nose = applyAffine(t, pose.x + Math.cos(pose.yaw), pose.y + Math.sin(pose.yaw))
  const dx = (nose.x - p.x) * aspect
  const dy = nose.y - p.y
  const heading = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
  return { x: p.x, y: p.y, heading }
}

/**
 * Affine transform that maps `from` points onto `to` points: exact for three
 * points, least squares for more. Throws when the points are collinear.
 */
export function fitAffine(pairs: LandmarkPair[]): Affine2D {
  if (pairs.length < 3) throw new Error('fitAffine needs at least three landmark pairs')
  // Normal equations for [a b tx] and [c d ty] against rows [x y 1].
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const rx = [0, 0, 0]
  const ry = [0, 0, 0]
  for (const { from, to } of pairs) {
    const row = [from.x, from.y, 1]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j]
      rx[i] += row[i] * to.x
      ry[i] += row[i] * to.y
    }
  }
  const [a, b, tx] = solve3(m, rx)
  const [c, d, ty] = solve3(m, ry)
  return { a, b, c, d, tx, ty }
}

export type LandmarkPair = { from: { x: number; y: number }; to: { x: number; y: number } }

/**
 * ADR-0091: the Student 2D entry of a map from measured landmark pairs. `from` is a landmark in the robot `map`
 * frame (metres, read in RViz with "Publish Point"), `to` is the same landmark on the Student drawing in percent
 * (0-100 across, 0-100 down of its 1000x700 viewBox). Use at least three landmarks that form a triangle, spread over
 * the area the robot drives. Run it once, then paste the printed `{ transform, calibrated: true }` into the map's
 * `student2d` above; never type a transform that was not measured.
 */
export function calibrateStudent2d(pairs: LandmarkPair[]): MapConfig['student2d'] {
  return { transform: fitAffine(pairs), calibrated: true }
}

function solve3(m: number[][], r: number[]): [number, number, number] {
  const det = (k: number[][]) =>
    k[0][0] * (k[1][1] * k[2][2] - k[1][2] * k[2][1]) - k[0][1] * (k[1][0] * k[2][2] - k[1][2] * k[2][0]) + k[0][2] * (k[1][0] * k[2][1] - k[1][1] * k[2][0])
  const d = det(m)
  if (Math.abs(d) < 1e-9) throw new Error('Landmarks are collinear; pick three points that form a triangle')
  const col = (i: number) => m.map((row, k) => row.map((value, j) => (j === i ? r[k] : value)))
  return [det(col(0)) / d, det(col(1)) / d, det(col(2)) / d]
}
