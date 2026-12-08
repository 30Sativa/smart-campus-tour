import { BETA_SCALE, betaToScene } from './beta-plan'
import {
  FPT_ASSET_NAMES,
  type AssetInstance,
  type CampusPersonPlacement,
  type FptAssetName,
  type FptCameraSpot,
} from './fpt-campus-decor'

/**
 * Pure indoor 3D detail & camera viewpoints for Quán Cafe Beta (`betea-v2`),
 * matched directly to the on-site photograph taken from the West frameless glass door ("chấm vàng"):
 * - All 11 square light-oak tables + grey-cushioned oak chairs, crimson-red upholstered wall
 *   banquettes, curved dark-walnut cashier counter on its raised black granite step, curved white
 *   drop-ceiling soffit, tilted hanging menu board, stainless prep bar, bright blue Pepsi fridge,
 *   low white ice-cream chest freezer, and polished grey-brown granite floor are baked directly into
 *   `fpt-beta-lobby.glb` (zero outdoor grass, trees, or parasols).
 * - This layer adds barista/cashier staff behind the counter, subtle indoor café accents, and
 *   one-click camera viewpoints including the exact "Góc cửa kính (Chấm vàng)" vantage point.
 */

const spot = (
  key: string,
  label: string,
  targetPlan: [number, number, number],
  camOffsetMeters: [number, number, number],
): FptCameraSpot => ({
  key,
  label,
  target: betaToScene(targetPlan[0], targetPlan[1], targetPlan[2]),
  cameraOffset: [
    camOffsetMeters[0] * BETA_SCALE,
    camOffsetMeters[1] * BETA_SCALE,
    -camOffsetMeters[2] * BETA_SCALE,
  ],
})

export const BETA_CAMERA_SPOTS: readonly FptCameraSpot[] = [
  spot('overview', 'Toàn cảnh quán', [2.2, -1.8, 0.4], [-11.5, 13.5, -2.2]),
  spot('yellow-dot', 'Góc cửa kính (Chấm vàng)', [3.4, -1.4, 1.05], [-5.85, 0.45, 1.95]),
  spot('cashier', 'Quầy thu ngân & Tủ Pepsi', [4.4, -3.1, 1.05], [-3.4, 1.6, 3.2]),
  spot('center-tables', 'Dãy bàn gỗ giữa quán', [0.8, -1.6, 0.75], [-2.8, 2.1, 2.4]),
  spot('curved-banquette', 'Ghế băng đỏ & Tường cong', [-1.2, -4.4, 0.75], [2.4, 2.2, 3.2]),
]

/** Exact measured LiDAR café table footprints (#2..#12) from `map_test_edit.pgm`. */
export const BETA_CAFE_TABLES: ReadonlyArray<{
  id: number
  x: number
  y: number
  w: number
  d: number
  yaw: number
}> = [
  { id: 2, x: 0.108, y: 3.040, w: 0.808, d: 0.537, yaw: 0.2144 },
  { id: 3, x: 0.330, y: 1.883, w: 0.830, d: 0.476, yaw: 0.1560 },
  { id: 9, x: 0.645, y: -0.625, w: 0.611, d: 0.431, yaw: 0.1711 },
  { id: 7, x: 0.822, y: -1.747, w: 0.701, d: 0.620, yaw: -0.5187 },
  { id: 8, x: 0.993, y: -2.719, w: 0.559, d: 0.451, yaw: 0.2415 },
  { id: 4, x: 1.182, y: -3.696, w: 0.756, d: 0.625, yaw: 1.3006 },
  { id: 10, x: -2.622, y: -3.328, w: 0.619, d: 0.477, yaw: -0.3301 },
  { id: 11, x: -2.148, y: -4.022, w: 0.655, d: 0.456, yaw: -0.0634 },
  { id: 12, x: -1.332, y: -4.688, w: 0.478, d: 0.359, yaw: -0.5316 },
  { id: 5, x: -0.380, y: -5.320, w: 0.663, d: 0.593, yaw: -0.8383 },
  { id: 6, x: 0.733, y: -5.670, w: 0.608, d: 0.586, yaw: -0.2283 },
]

export function buildBetaAssetPlan() {
  const assets = Object.fromEntries(
    FPT_ASSET_NAMES.map(name => [name, [] as AssetInstance[]]),
  ) as Record<FptAssetName, AssetInstance[]>

  const add = (
    name: FptAssetName,
    p: readonly [number, number, number],
    rotY: number,
    scale: number | readonly [number, number, number] = 1,
  ) => {
    assets[name].push({ p, rotY, scale })
  }

  // Subtle indoor corner plants & student laptops on 2 tables (strictly inside table footprints)
  add('asset_classic_laptop', [0.10, 3.04, 0.745], 0.21 + Math.PI / 2, 0.40)
  add('asset_classic_laptop', [0.82, -1.75, 0.745], -0.52 + Math.PI / 2, 0.40)
  add('asset_potted_plant_04', [8.15, -1.42, 0.0], 1.8, 0.85)
  add('asset_potted_plant_04', [1.85, -7.35, 0.0], 0.6, 0.85)

  // Cashier & Barista staff behind the walnut counter (strictly behind counter step, zero aisle obstruction!)
  const people: CampusPersonPlacement[] = [
    { x: 4.85, y: -3.05, yaw: Math.PI / 2 + 0.14, avatar: 'female-adult-03', clip: 'f_idle_neutral_01', poseTime: 0.9 },
    { x: 3.95, y: -3.35, yaw: Math.PI - 0.3, avatar: 'male-adult-06', clip: 'm_idle_neutral_01', poseTime: 1.8 },
  ]

  return { assets, people }
}
