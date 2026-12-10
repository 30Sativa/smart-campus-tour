import type { Affine2D } from './map-config'
import { BETA_FIT } from './campus-model'
import type { PlanPoint } from './fpt-plan'

/**
 * The ROS `map` metre frame of Tòa Beta (`betea-v2`: `map_test_edit.yaml` +
 * `map_test_edit.pgm`, 408×592 at 0.05 m, origin (−6.43, −15, 0)), which is the
 * exact 1:1 frame `public/models/fpt-beta/fpt-beta-lobby.glb` was built in
 * (glTF x = ROS x, glTF z = −ROS y, floor top y = 0).
 */
export const BETA_SCALE = 20 / BETA_FIT.width

/** ROS `map` metres -> 3D scene ground (u, v); `mapToScenePose` draws at (u, 0, −v). */
export const BETA_PLAN_TRANSFORM: Affine2D = {
  a: BETA_SCALE,
  b: 0,
  c: 0,
  d: BETA_SCALE,
  tx: -BETA_FIT.centerX * BETA_SCALE,
  ty: BETA_FIT.centerZ * BETA_SCALE,
}

/** A ROS `map` point `height` metres above the floor, as a Three.js scene position. */
export function betaToScene(x: number, y: number, height = 0): [number, number, number] {
  return [(x - BETA_FIT.centerX) * BETA_SCALE, height * BETA_SCALE, (-y - BETA_FIT.centerZ) * BETA_SCALE]
}

/**
 * Verified collision-free patrol loop inside `betea-v2` free space (`p >= 250`):
 * every 4 cm sample along every leg keeps >= 0.55 m clearance from all LiDAR walls
 * and all 11 structural columns, connecting the West Portal, Curved SW Glass Atrium,
 * and East Main Hall.
 */
export const BETA_RING: readonly PlanPoint[] = [
  { x: -0.15, y: 0.65 },
  { x: -0.35, y: -0.05 },
  { x: -0.55, y: -1.75 },
  { x: -1.35, y: -2.55 },
  { x: -0.85, y: -3.30 },
  { x: -0.25, y: -1.90 },
  { x: -0.10, y: 0.45 },
  { x: 0.55, y: 0.62 },
  { x: 2.25, y: -0.35 },
  { x: 6.35, y: -0.55 },
  { x: 6.15, y: 0.85 },
  { x: 2.15, y: 1.20 },
  { x: 0.50, y: 0.75 },
]
