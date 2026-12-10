import { FPT_COURT, FPT_POND, FPT_RING, FPT_SCALE, planToScene, type PlanPoint } from './fpt-plan'
import layout from './fpt-campus-layout.json'

/**
 * Pure 3D asset placement planner (plan metres: x east, y north, h up above floor y = 0)
 * for ĐH FPT HCM tầng 1 (Khu Công Nghệ Cao TP.HCM).
 *
 * Maps the collision-verified campus layout onto 41 real meshopt-compressed 3D models
 * in `public/models/fpt-hcm/fpt-tang1-assets.glb`, 4 high-detail EZ-Tree GLBs, and
 * life-size posed 3D campus avatars, plus curated Floor-1 eye-level camera presets.
 */

export const FPT_ASSET_NAMES = [
  'asset_SchoolDesk_01',
  'asset_SchoolChair_01',
  'asset_metal_office_desk',
  'asset_classic_laptop',
  'asset_Television_01',
  'asset_outdoor_table_chair_set_01',
  'asset_wooden_picnic_table',
  'asset_painted_wooden_bench',
  'asset_modular_street_seating',
  'asset_CoffeeCart_01',
  'asset_Sofa_01',
  'asset_GreenChair_01',
  'asset_ArmChair_01',
  'asset_Ottoman_01',
  'asset_wooden_stool_01',
  'asset_modern_coffee_table_01',
  'asset_dining_table',
  'asset_WoodenTable_01',
  'asset_round_wooden_table_01',
  'asset_gallinera_chair',
  'asset_wooden_bookshelf_worn',
  'asset_wooden_display_shelves_01',
  'asset_drawer_cabinet',
  'asset_potted_plant_04',
  'asset_calathea_orbifolia_01',
  'asset_pachira_aquatica_01',
  'asset_planter_box_01',
  'asset_shrub_02',
  'asset_fern_02',
  'asset_anthurium_botany_01',
  'asset_rock_moss_set_01',
  'asset_street_lamp_01',
  'asset_trong_dong',
  'asset_fpt_reception',
  'asset_fpt_parasol_cream',
  'asset_fpt_parasol_orange',
  'asset_fpt_pergola',
  'asset_fpt_7eleven_kiosk',
  'asset_fpt_totem',
  'asset_lotus_flower',
  'asset_lotus_pad',
] as const

export type FptAssetName = (typeof FPT_ASSET_NAMES)[number]

export type AssetInstance = {
  p: readonly [number, number, number]
  rotY: number
  scale: number | readonly [number, number, number]
}

export type DecorPart = {
  p: readonly [number, number, number]
  s: readonly [number, number, number]
  r?: number
  t?: number
  c?: string
}

export type TreePlacement = {
  x: number
  y: number
  species: 0 | 1 | 2 | 3
  height: number
  yaw: number
}

export type CampusPersonPlacement = {
  x: number
  y: number
  yaw: number
  avatar:
    | 'security-male-01'
    | 'female-adult-01'
    | 'female-adult-03'
    | 'female-adult-05'
    | 'female-adult-08'
    | 'female-adult-12'
    | 'male-adult-01'
    | 'male-adult-06'
    | 'male-adult-09'
    | 'male-adult-10'
  clip: string
  poseTime: number
}

export type FptCameraSpot = {
  key: string
  label: string
  /** Scene target [X, Y, Z]. */
  target: [number, number, number]
  /** Scene offset from target to camera [dX, dY, dZ] for a natural Floor-1 perspective. */
  cameraOffset: [number, number, number]
}

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function atPose(cx: number, cy: number, yaw: number, along: number, across: number, h = 0): [number, number, number] {
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  return [cx + along * cos + across * sin, cy + along * sin - across * cos, h]
}

const facePlusZ = (yaw: number) => yaw + Math.PI / 2
const faceMinusZ = (yaw: number) => yaw - Math.PI / 2
const wideAlongX = (yaw: number) => yaw + Math.PI / 2

export function pointInPolygon(px: number, py: number, poly: readonly PlanPoint[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) inside = !inside
  }
  return inside
}

export function polygonEdgeDistance(px: number, py: number, poly: readonly PlanPoint[], closed = true): number {
  let best = Infinity
  const limit = closed ? poly.length : poly.length - 1
  for (let i = 0; i < limit; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy)))
  }
  return best
}

export function patrolRingClearance(x: number, y: number): number {
  return polygonEdgeDistance(x, y, FPT_RING, true)
}

export const FPT_DECOR_META = layout.meta

/** Curated one-click Floor 1 camera viewpoints so Staff can jump straight into eye-level 3D campus spaces. */
export const FPT_CAMERA_SPOTS: readonly FptCameraSpot[] = [
  {
    key: 'overview',
    label: 'Toàn cảnh',
    target: [0, 0.1, 0],
    cameraOffset: [0, 16.5, 10.5],
  },
  {
    key: 'lotus-courtyard',
    label: 'Hồ sen & Sân vườn',
    target: planToScene(34.5, 25.5, 0.9),
    cameraOffset: [-21 * FPT_SCALE, 10.5 * FPT_SCALE, 15 * FPT_SCALE],
  },
  {
    key: 'pergola-plaza',
    label: 'Quảng trường & Giàn gỗ',
    target: planToScene(-2.0, 25.0, 1.1),
    cameraOffset: [-16 * FPT_SCALE, 9.5 * FPT_SCALE, 19 * FPT_SCALE],
  },
  {
    key: 'drum-lobby',
    label: 'Sảnh Trống Đồng',
    target: planToScene(layout.meta.drum[0], layout.meta.drum[1], 1.0),
    cameraOffset: [-7.5 * FPT_SCALE, 6.2 * FPT_SCALE, 10.5 * FPT_SCALE],
  },
  {
    key: 'north-reception',
    label: 'Sảnh Bắc & Lễ tân FPT',
    target: planToScene(layout.meta.reception[0], layout.meta.reception[1], 1.1),
    cameraOffset: [8.5 * FPT_SCALE, 7.5 * FPT_SCALE, 11.5 * FPT_SCALE],
  },
  {
    key: 'library-7eleven',
    label: 'Thư viện · 7-Eleven · Canteen',
    target: planToScene(74.0, 35.0, 1.1),
    cameraOffset: [-15 * FPT_SCALE, 12.5 * FPT_SCALE, 15 * FPT_SCALE],
  },
  {
    key: 'auditorium-lab',
    label: 'Hội trường & Phòng Lab',
    target: planToScene(-55.0, 47.0, 1.1),
    cameraOffset: [14 * FPT_SCALE, 12.0 * FPT_SCALE, 13 * FPT_SCALE],
  },
]

export const FPT_TREES: readonly TreePlacement[] = (() => {
  const rand = seeded(404)
  return layout.trees.map(([x, y, sp, h]) => ({
    x,
    y,
    species: sp as 0 | 1 | 2 | 3,
    height: h,
    yaw: rand() * Math.PI * 2,
  }))
})()

export type FptAssetPlan = {
  assets: Record<FptAssetName, AssetInstance[]>
  stoneBoxes: DecorPart[]
  zoneRugs: DecorPart[]
  deckPlanks: DecorPart[]
  bambooParts: DecorPart[]
  hedgeBoxes: DecorPart[]
  statueBoxes: DecorPart[]
  palmTrunks: DecorPart[]
  palmFronds: DecorPart[]
  stageBoxes: DecorPart[]
  people: CampusPersonPlacement[]
}

let cachedPlan: FptAssetPlan | null = null

export function buildFptAssetPlan(): FptAssetPlan {
  if (cachedPlan) return cachedPlan
  const rand = seeded(202612)

  const assets = Object.fromEntries(FPT_ASSET_NAMES.map(name => [name, [] as AssetInstance[]])) as Record<FptAssetName, AssetInstance[]>
  const add = (name: FptAssetName, p: readonly [number, number, number], rotY = 0, scale: AssetInstance['scale'] = 1) => {
    assets[name].push({ p, rotY, scale })
  }

  const stoneBoxes: DecorPart[] = []
  const zoneRugs: DecorPart[] = []
  const deckPlanks: DecorPart[] = []
  const bambooParts: DecorPart[] = []
  const hedgeBoxes: DecorPart[] = []
  const statueBoxes: DecorPart[] = []
  const palmTrunks: DecorPart[] = []
  const palmFronds: DecorPart[] = []
  const stageBoxes: DecorPart[] = []

  const courtAngle = layout.meta.courtAngle
  const [plazaCx, plazaCy] = layout.meta.plazaCenter
  const cosC = Math.cos(courtAngle), sinC = Math.sin(courtAngle)
  const courtAt = (u: number, v: number, h = 0): [number, number, number] => [
    plazaCx + u * cosC - v * sinC,
    plazaCy + u * sinC + v * cosC,
    h,
  ]

  /* ---------- 1. Courtyard Stone Promenades, Architectural Inlays, Pergolas & Pond Deck ---------- */

  stoneBoxes.push(
    // Main North-South & East-West sandstone promenades
    { p: courtAt(1.0, 1.0, 0.008), s: [3.6, 0.024, 43.5], r: courtAngle, c: '#d2cdc2' },
    { p: courtAt(-4.5, 2.0, 0.008), s: [83.0, 0.024, 3.6], r: courtAngle, c: '#d2cdc2' },
    // Diagonal courtyard garden walkways connecting corners to the central sculpture square
    { p: courtAt(-12.5, -6.5, 0.007), s: [22.0, 0.02, 2.1], r: courtAngle + 0.52, c: '#c8c2b6' },
    { p: courtAt(-12.5, 10.5, 0.007), s: [22.0, 0.02, 2.1], r: courtAngle - 0.52, c: '#c8c2b6' },
    { p: courtAt(15.0, -6.0, 0.007), s: [20.0, 0.02, 2.1], r: courtAngle - 0.48, c: '#c8c2b6' },
    { p: courtAt(15.0, 10.0, 0.007), s: [20.0, 0.02, 2.1], r: courtAngle + 0.48, c: '#c8c2b6' },
    // South Main Entrance Arrival Plaza & South-East Walkway
    { p: [-19.5, -13.5, -0.012], s: [18.5, 0.025, 17.5], r: 0.095, c: '#cbc5b9' },
    { p: [88.0, 12.2, -0.012], s: [12.0, 0.025, 5.2], r: 0.14, c: '#cbc5b9' },
  )

  // Subtle architectural terracotta & travertine plaza border inlays (replaces harsh cartoon stripes)
  for (const [bu, bv, bw, bd, col] of [
    [0.5, -11.8, 38.6, 0.55, '#c9784d'],
    [0.5, 12.8, 38.6, 0.55, '#c9784d'],
    [-18.6, 0.5, 0.55, 25.0, '#c9784d'],
    [19.6, 0.5, 0.55, 25.0, '#c9784d'],
    [1.0, 2.0, 10.6, 10.6, '#dcd7cc'],
  ] as const) {
    zoneRugs.push({ p: courtAt(bu, bv, 0.011), s: [bw, 0.014, bd], r: courtAngle, c: col })
  }

  // 4 Timber Courtyard Study Pergola Pavilions (`asset_fpt_pergola`) with outdoor sofa/armchair lounges underneath!
  const pergolaSpots: ReadonlyArray<readonly [number, number]> = [
    [-23.5, 11.5], [-23.5, -7.5], [24.5, 12.5], [24.5, -8.5],
  ]
  for (const [idx, [pu, pv]] of pergolaSpots.entries()) {
    const [px, py] = courtAt(pu, pv, 0)
    if (!pointInPolygon(px, py, FPT_COURT) || pointInPolygon(px, py, FPT_POND)) continue
    // Teak timber deck pad under each pergola pavilion
    zoneRugs.push({ p: [px, py, 0.014], s: [4.6, 0.025, 3.8], r: courtAngle, c: '#9d6b43' })
    add('asset_fpt_pergola', [px, py, 0.02], courtAngle, 1.0)
    add('asset_modern_coffee_table_01', [px, py, 0.025], courtAngle, 1.05)
    add('asset_Sofa_01', atPose(px, py, courtAngle, -0.95, 0, 0.025), facePlusZ(courtAngle), 1.05)
    add('asset_ArmChair_01', atPose(px, py, courtAngle, 0.95, -0.52, 0.025), facePlusZ(courtAngle + Math.PI - 0.25), 0.95)
    add('asset_Ottoman_01', atPose(px, py, courtAngle, 0.90, 0.55, 0.025), courtAngle, 0.85)
    if (idx % 2 === 0) {
      add('asset_anthurium_botany_01', atPose(px, py, courtAngle, -1.65, 1.35, 0.025), rand() * 6.28, 1.3)
    }
  }

  // FPT Orange Campus Wayfinding Totems (`asset_fpt_totem`) at key courtyard & lobby intersections
  for (const [tu, tv, tyaw] of [[-3.2, -1.2, 0], [5.2, 5.2, Math.PI], [30.5, 4.4, -Math.PI / 2]] as const) {
    const [tx, ty] = courtAt(tu, tv, 0)
    add('asset_fpt_totem', [tx, ty, 0], courtAngle + tyaw, 1.0)
  }

  // Teak Wood Pond Viewing Deck on the West bank of Hồ Sen
  const [deckX, deckY] = layout.meta.pondDeck
  stoneBoxes.push({ p: [deckX, deckY, 0.04], s: [4.4, 0.08, 9.4], r: 0.08, c: '#8c867c' })
  for (let plank = -4.4; plank <= 4.4; plank += 0.36) {
    deckPlanks.push({ p: atPose(deckX, deckY, 0.08, 0, plank, 0.095), s: [4.2, 0.035, 0.31], r: 0.08, c: '#a86b3e' })
  }

  // Self-Made Man Courtyard Sculpture & Trimmed Boxwood Hedge
  const [stX, stY] = layout.meta.statue
  stoneBoxes.push(
    { p: [stX, stY, 0.08], s: [6.4, 0.16, 6.4], r: courtAngle, c: '#bcb6aa' },
    { p: [stX, stY, 0.65], s: [2.2, 1.1, 1.8], r: courtAngle, c: '#9e998f' },
  )
  for (const [hu, hv, hw, hd] of [
    [0, -2.45, 5.4, 0.65], [0, 2.45, 5.4, 0.65], [-2.45, 0, 0.65, 4.2], [2.45, 0, 0.65, 4.2],
  ] as const) {
    hedgeBoxes.push({ p: atPose(stX, stY, courtAngle, hu, hv, 0.42), s: [hw, 0.68, hd], r: courtAngle, c: '#3d7833' })
  }
  statueBoxes.push(
    { p: atPose(stX, stY, courtAngle, -0.2, 0, 1.65), s: [1.25, 1.35, 0.95], r: courtAngle, c: '#8d8980' },
    { p: atPose(stX, stY, courtAngle, 0.32, 0, 2.35), s: [0.56, 1.45, 0.48], r: courtAngle, c: '#9b978e' },
    { p: atPose(stX, stY, courtAngle, 0.62, 0.14, 2.72), s: [0.54, 0.18, 0.18], r: courtAngle, t: -0.35, c: '#9b978e' },
    { p: atPose(stX, stY, courtAngle, 0.34, 0, 3.24), s: [0.38, 0.44, 0.38], r: courtAngle, c: '#a5a097' },
  )

  /* ---------- 2. Hồ Sen: Natural Mossy Boulders, Ferns, Bamboo Guardrail & 3D Lotus ---------- */

  for (let i = 0; i < FPT_POND.length; i++) {
    const a = FPT_POND[i], b = FPT_POND[(i + 1) % FPT_POND.length]
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
    const segLen = Math.hypot(b.x - a.x, b.y - a.y)
    const yaw = Math.atan2(b.y - a.y, b.x - a.x)
    stoneBoxes.push({ p: [mx, my, 0.11], s: [segLen + 0.18, 0.24, 0.42], r: yaw, c: '#a69e91' })

    const onDeck = mx < 39.2 && my > 21.8 && my < 31.2
    if (!onDeck && mx < 51.8 && i % 2 === 0) {
      const next = FPT_POND[(i + 2) % FPT_POND.length]
      const spanLen = Math.hypot(next.x - a.x, next.y - a.y)
      const bYaw = Math.atan2(next.y - a.y, next.x - a.x)
      const bx = (a.x + next.x) / 2, by = (a.y + next.y) / 2
      bambooParts.push(
        { p: [a.x, a.y, 0.54], s: [0.085, 0.86, 0.085], c: '#c8a464' },
        { p: [bx, by, 0.88], s: [spanLen, 0.06, 0.06], r: bYaw, c: '#d1af70' },
        { p: [bx, by, 0.46], s: [spanLen, 0.055, 0.055], r: bYaw, c: '#c49f5e' },
        { p: [bx, by, 0.67], s: [Math.hypot(spanLen, 0.38), 0.045, 0.045], r: bYaw, t: Math.atan2(0.38, spanLen), c: '#cca868' },
        { p: [bx, by, 0.67], s: [Math.hypot(spanLen, 0.38), 0.045, 0.045], r: bYaw, t: -Math.atan2(0.38, spanLen), c: '#cca868' },
      )
    }

    // Natural mossy boulders, tropical ferns & flowering anthuriums along the pond bank!
    if (!onDeck && i % 7 === 1) {
      const dx = mx - 45.2, dy = my - 26.6, dLen = Math.hypot(dx, dy) || 1
      const rx = mx + (dx / dLen) * 1.15, ry = my + (dy / dLen) * 1.15
      if (pointInPolygon(rx, ry, FPT_COURT) && !pointInPolygon(rx, ry, FPT_POND)) {
        add('asset_rock_moss_set_01', [rx, ry, -0.05], rand() * 6.28, 0.52 + rand() * 0.22)
        add('asset_fern_02', [rx + 0.55, ry + 0.35, 0], rand() * 6.28, 1.35)
        add('asset_anthurium_botany_01', [rx - 0.45, ry + 0.45, 0], rand() * 6.28, 1.45)
      }
    }
  }

  for (const [lx, ly, rad, yaw] of layout.lotusPads) {
    add('asset_lotus_pad', [lx, ly, 0.015 + rand() * 0.025], yaw, rad * 1.95)
  }
  for (const [bx, by, bh] of layout.lotusBlossoms) {
    add('asset_lotus_flower', [bx, by, 0.03 + bh * 0.45], rand() * Math.PI * 2, 1.25 + rand() * 0.45)
  }

  /* ---------- 3. Courtyard Outdoor Café Sets, Parasols, Picnic Tables, Benches & Coffee Cart ---------- */

  for (const [idx, [cx, cy, yaw, colorIdx]] of layout.cafeSets.entries()) {
    // Skip any cafe set that overlaps our 4 new Pergola pavilions
    const nearPergola = pergolaSpots.some(([pu, pv]) => {
      const [px, py] = courtAt(pu, pv, 0)
      return Math.hypot(px - cx, py - cy) < 3.4
    })
    if (nearPergola) continue
    add('asset_outdoor_table_chair_set_01', [cx, cy, 0], yaw, 1.15)
    if (idx % 2 === 0) {
      add('asset_gallinera_chair', atPose(cx, cy, yaw, -0.74, 0, 0), facePlusZ(yaw), 0.94)
      add('asset_gallinera_chair', atPose(cx, cy, yaw, 0.74, 0, 0), facePlusZ(yaw + Math.PI), 0.94)
    }
    const parasolName: FptAssetName = colorIdx % 2 === 0 ? 'asset_fpt_parasol_cream' : 'asset_fpt_parasol_orange'
    add(parasolName, [cx, cy, 0], yaw, 1.02)
  }

  for (const [idx, [px, py, yaw]] of layout.picnicSets.entries()) {
    const nearPergola = pergolaSpots.some(([pu, pv]) => {
      const [gx, gy] = courtAt(pu, pv, 0)
      return Math.hypot(gx - px, gy - py) < 3.4
    })
    if (nearPergola) continue
    add('asset_wooden_picnic_table', [px, py, 0], yaw, 0.78)
    if (idx % 2 === 0) {
      add('asset_classic_laptop', atPose(px, py, yaw, -0.18, 0.28, 0.58), facePlusZ(yaw), 0.52)
    }
  }

  for (const [idx, [bx, by, yaw]] of layout.gardenBenches.entries()) {
    if (idx >= 2 && idx <= 5) {
      add('asset_modular_street_seating', [bx, by, 0], facePlusZ(yaw), 0.52)
    } else {
      add('asset_painted_wooden_bench', [bx, by, 0], faceMinusZ(yaw), 1.35)
    }
  }

  const [coffeeCourtX, coffeeCourtY] = courtAt(21.5, 0.2, 0)
  add('asset_CoffeeCart_01', [coffeeCourtX, coffeeCourtY, 0], courtAngle + Math.PI, 1.12)

  for (const [lu, lv, rot] of [
    [-17, 4.1, -Math.PI / 2], [-7, 4.1, -Math.PI / 2], [11, 4.1, -Math.PI / 2],
    [20, 4.1, -Math.PI / 2], [30, 4.1, -Math.PI / 2], [-1.2, -10, 0], [-1.2, 13, 0],
  ] as const) {
    const [lx, ly] = courtAt(lu, lv, 0)
    if (pointInPolygon(lx, ly, FPT_COURT) && !pointInPolygon(lx, ly, FPT_POND)) {
      add('asset_street_lamp_01', [lx, ly, 0], courtAngle + rot, 0.95)
    }
  }
  add('asset_street_lamp_01', [-26.2, -11.5, 0], 0.1, 1.0)
  add('asset_street_lamp_01', [-12.8, -10.2, 0], Math.PI + 0.1, 1.0)

  /* ---------- 4. Võ Trọng Nghĩa Ground & Upper-Parapet Hanging Greenery + Potted Plants ---------- */

  for (const [bIdx, [px, py, pyaw, plen]] of layout.planterBoxes.entries()) {
    const units = Math.max(1, Math.min(4, Math.round(plen / 1.15)))
    const inCourt = pointInPolygon(px, py, FPT_COURT)
    for (let k = 0; k < units; k++) {
      const along = (k - (units - 1) / 2) * 1.08
      const spot = atPose(px, py, pyaw, along, 0, 0)
      add('asset_planter_box_01', spot, pyaw, [1.14, 1.15, 1.45])
      if (k % 2 === 0) {
        add('asset_shrub_02', [spot[0], spot[1], 0.34], pyaw + rand() * 3.14, 0.62 + rand() * 0.18)
      } else {
        add('asset_anthurium_botany_01', [spot[0], spot[1], 0.36], rand() * 6.28, 1.55)
        add('asset_fern_02', [spot[0], spot[1], 0.34], rand() * 6.28, 1.15)
      }
      // VTN Signature Upper-Parapet Hanging Garden Planters (`h = 2.92 m`) along the courtyard facade!
      if (inCourt && bIdx % 1 === 0) {
        add('asset_planter_box_01', [spot[0], spot[1], 2.86], pyaw, [1.14, 0.95, 1.15])
        add('asset_shrub_02', [spot[0], spot[1], 3.12], pyaw + k, 0.54)
        if (k % 2 === 1) {
          add('asset_fern_02', [spot[0], spot[1], 3.05], pyaw, 1.35)
        }
      }
    }
  }

  for (const [idx, [px, py, sc]] of layout.indoorPots.entries()) {
    if (idx % 3 === 0) {
      add('asset_pachira_aquatica_01', [px, py, 0], rand() * 6.28, 1.55 * sc)
    } else if (idx % 3 === 1) {
      add('asset_calathea_orbifolia_01', [px, py, 0], rand() * 6.28, 1.45 * sc)
    } else {
      add('asset_potted_plant_04', [px, py, 0], rand() * 6.28, 3.0 * sc)
    }
  }

  for (const [px, py, ph] of layout.palms) {
    stoneBoxes.push({ p: [px, py, 0.1], s: [1.5, 0.2, 1.5], r: courtAngle, c: '#b8b1a4' })
    palmTrunks.push({ p: [px, py, ph / 2], s: [0.38, ph, 0.38], c: '#8b7b65' })
    const frondCount = 13
    for (let i = 0; i < frondCount; i++) {
      const yaw = (i / frondCount) * Math.PI * 2 + rand() * 0.35
      const tilt = i % 2 === 0 ? 0.52 + rand() * 0.28 : 0.05 + rand() * 0.25
      const len = 2.6 + rand() * 0.65
      palmFronds.push({ p: [px, py, ph + 0.08], s: [len, len, 1.05], r: yaw, t: tilt, c: '#4c8b38' })
    }
  }
  for (const tree of FPT_TREES) {
    if (pointInPolygon(tree.x, tree.y, FPT_COURT)) {
      stoneBoxes.push({ p: [tree.x, tree.y, 0.05], s: [1.35, 0.1, 1.35], r: tree.yaw, c: '#afa89b' })
    }
  }

  /* ---------- 5. Sảnh Trống Đồng Hy Cương, Sảnh Bắc Lễ Tân FPT & Khu Lounge Sinh Viên ---------- */

  // Sảnh Trống Đồng Hy Cương with ceremonial bronze-terracotta floor medallion & FPT Totem
  const [drumX, drumY] = layout.meta.drum
  zoneRugs.push(
    { p: [drumX, drumY, 0.008], s: [3.8, 0.014, 3.8], r: 0.095, c: '#b85d35' },
    { p: [drumX, drumY, 0.015], s: [3.1, 0.014, 3.1], r: 0.095, c: '#e8dcc8' },
  )
  add('asset_trong_dong', [drumX, drumY, 0.02], 0.095, 1.18)
  add('asset_fpt_totem', [drumX - 1.9, drumY - 1.4, 0], 0.095, 1.0)

  // Sảnh Bắc: 3-Color FPT Reception Counter + Lounge Rug + Waiting Sofas
  const [recX, recY, recYaw] = layout.meta.reception
  zoneRugs.push({ p: [recX, recY, 0.007], s: [3.6, 0.012, 4.6], r: recYaw, c: '#c9bfa9' })
  add('asset_fpt_reception', [recX, recY, 0.01], recYaw, 1.08)
  add('asset_classic_laptop', atPose(recX, recY, recYaw, 0.05, -0.55, 1.15), facePlusZ(recYaw + Math.PI), 0.52)
  for (const zOff of [-0.72, 0.72]) {
    add('asset_SchoolChair_01', atPose(recX, recY, recYaw, -0.68, zOff, 0.01), facePlusZ(recYaw), 0.88)
  }

  for (const [idx, [lx, ly, lyaw]] of layout.lobbyCoworkTables.entries()) {
    if (idx % 2 === 0) {
      zoneRugs.push({ p: [lx, ly, 0.006], s: [2.8, 0.012, 2.8], r: lyaw, c: idx % 4 === 0 ? '#3a5a78' : '#b86b3e' })
      add('asset_modern_coffee_table_01', [lx, ly, 0.01], lyaw, 1.05)
      add('asset_Sofa_01', atPose(lx, ly, lyaw, -0.82, 0, 0.01), facePlusZ(lyaw), 1.05)
      add('asset_ArmChair_01', atPose(lx, ly, lyaw, 0.82, -0.45, 0.01), facePlusZ(lyaw + Math.PI - 0.2), 0.92)
      add('asset_GreenChair_01', atPose(lx, ly, lyaw, 0.82, 0.45, 0.01), facePlusZ(lyaw + Math.PI + 0.2), 0.92)
      if (idx === 0 || idx === 2) {
        add('asset_wooden_display_shelves_01', atPose(lx, ly, lyaw, 0, 1.5, 0), lyaw + Math.PI / 2, 1.15)
      }
    } else {
      add('asset_dining_table', [lx, ly, 0], wideAlongX(lyaw), 0.92)
      for (const zOff of [-0.52, 0.52]) {
        add('asset_gallinera_chair', atPose(lx, ly, lyaw, -0.68, zOff, 0), facePlusZ(lyaw), 0.90)
        add('asset_gallinera_chair', atPose(lx, ly, lyaw, 0.68, zOff, 0), facePlusZ(lyaw + Math.PI), 0.90)
      }
      add('asset_classic_laptop', atPose(lx, ly, lyaw, -0.22, -0.45, 0.80), facePlusZ(lyaw), 0.50)
    }
  }

  /* ---------- 6. All 38 Floor 1 Interior Rooms (Library, 7-Eleven, Canteen, Labs, Auditorium, Classrooms) ---------- */

  // A. 24 Standard Classrooms
  for (const [dx, dy, yaw] of layout.rooms.classDesks) {
    for (const zOff of [-0.37, 0.37]) {
      add('asset_SchoolDesk_01', atPose(dx, dy, yaw, 0, zOff, 0), wideAlongX(yaw), 0.96)
      add('asset_SchoolChair_01', atPose(dx, dy, yaw, -0.52, zOff, 0), facePlusZ(yaw), 0.86)
    }
  }

  // B. 3 Computer / AI Labs
  for (const [dx, dy, yaw] of layout.rooms.labDesks) {
    add('asset_metal_office_desk', [dx, dy, 0], wideAlongX(yaw), [0.76, 0.95, 0.72])
    for (const zOff of [-0.38, 0.38]) {
      add('asset_classic_laptop', atPose(dx, dy, yaw, 0.04, zOff, 0.75), facePlusZ(yaw + Math.PI), 0.50)
      add('asset_SchoolChair_01', atPose(dx, dy, yaw, -0.56, zOff, 0), facePlusZ(yaw), 0.86)
    }
  }

  // C. 25 Lecturer Stations
  for (const [tx, ty, yaw] of layout.rooms.teacherDesks) {
    add('asset_metal_office_desk', [tx, ty, 0], wideAlongX(yaw), [0.74, 0.95, 0.72])
    add('asset_classic_laptop', atPose(tx, ty, yaw, 0.05, 0.15, 0.75), facePlusZ(yaw + Math.PI), 0.48)
    add('asset_GreenChair_01', atPose(tx, ty, yaw, -0.58, 0, 0), facePlusZ(yaw), 0.85)
    add('asset_Television_01', atPose(tx, ty, yaw, -1.02, 0, 1.25), wideAlongX(yaw), [3.4, 2.5, 0.45])
  }

  // D. Room #1 (871 m² East Wing overlooking Hồ Sen) — Divided into 3 Authentic FPT Floor 1 Zones!
  const eastAngle = 0.14
  // Zone Floor Carpets / Tile Inlays so Library (North), 7-Eleven & Passio Café (Center), and Canteen (South) read distinctly!
  zoneRugs.push(
    // North Library deep slate-blue carpet zone (y ~ 42..53)
    { p: [71.8, 47.2, 0.006], s: [17.5, 0.012, 11.8], r: eastAngle, c: '#354f6b' },
    // Center 7-Eleven & Passio Café warm sand-terracotta tile zone (y ~ 29..40)
    { p: [73.4, 34.5, 0.006], s: [17.5, 0.012, 10.5], r: eastAngle, c: '#d4c3aa' },
    // South Canteen warm terracotta accent runner (y ~ 15..27)
    { p: [75.2, 21.0, 0.006], s: [17.5, 0.012, 11.8], r: eastAngle, c: '#c99b78' },
  )

  // 7-Eleven Convenience Store Kiosk & Chiller Fridges + Passio Coffee Cart in Center Zone!
  add('asset_fpt_7eleven_kiosk', [80.8, 35.8, 0.01], eastAngle + Math.PI, 1.05)
  add('asset_CoffeeCart_01', [81.2, 29.8, 0.01], wideAlongX(eastAngle + Math.PI), 1.18)
  // High bar counter + wooden stools in front of Passio Coffee Cart
  add('asset_WoodenTable_01', [78.4, 30.2, 0.01], eastAngle, [1.5, 1.65, 0.85])
  for (const sOff of [-0.85, 0, 0.85]) {
    add('asset_wooden_stool_01', [77.6, 30.2 + sOff, 0.01], 0, 1.35)
  }

  // Tall Filled Wooden Bookcases (`asset_wooden_bookshelf_worn`) lining the North Open Library Zone!
  for (let k = 0; k < 7; k++) {
    const by = 42.5 + k * 1.65
    add('asset_wooden_bookshelf_worn', [79.8 - k * 0.22, by, 0.01], wideAlongX(eastAngle + Math.PI), 1.08)
  }
  for (let k = 0; k < 4; k++) {
    const bx = 66.5 + k * 2.6
    add('asset_wooden_bookshelf_worn', [bx, 52.4 + k * 0.35, 0.01], wideAlongX(eastAngle - Math.PI / 2), 1.08)
  }

  // Canteen Service Counter in South Zone
  for (const [cx, cy, cyaw] of layout.rooms.commonsCounters) {
    add('asset_fpt_reception', [cx, cy, 0.01], cyaw + Math.PI, [1.0, 1.0, 1.8])
  }

  // Populate the 3 East Wing zones distinctly using the collision-verified `commonsTables` slots!
  for (const [idx, [tx, ty, yaw, variant]] of layout.rooms.commonsTables.entries()) {
    // Skip slots right in front of the 7-Eleven Kiosk & Library wall shelves (`tx > 77.5 && ty > 32`)
    if (tx > 77.5 && ty > 28.5) continue

    if (ty >= 41.2) {
      // ZONE 1 (NORTH): Open FPT Library — Reading Tables with Laptops & Cozy Armchair/Ottoman Circles!
      if (idx % 3 === 0) {
        add('asset_ArmChair_01', atPose(tx, ty, yaw, -0.58, -0.35, 0.01), facePlusZ(yaw + 0.3), 0.94)
        add('asset_ArmChair_01', atPose(tx, ty, yaw, 0.58, -0.35, 0.01), facePlusZ(yaw + Math.PI - 0.3), 0.94)
        add('asset_Ottoman_01', atPose(tx, ty, yaw, 0, 0.48, 0.01), yaw, 0.88)
        add('asset_modern_coffee_table_01', [tx, ty, 0.01], yaw, 0.88)
      } else {
        add('asset_metal_office_desk', [tx, ty, 0.01], wideAlongX(yaw), [0.85, 0.95, 0.85])
        add('asset_classic_laptop', atPose(tx, ty, yaw, -0.1, -0.32, 0.76), facePlusZ(yaw), 0.48)
        add('asset_classic_laptop', atPose(tx, ty, yaw, 0.1, 0.32, 0.76), facePlusZ(yaw + Math.PI), 0.48)
        for (const zOff of [-0.38, 0.38]) {
          add('asset_SchoolChair_01', atPose(tx, ty, yaw, -0.58, zOff, 0.01), facePlusZ(yaw), 0.86)
          add('asset_SchoolChair_01', atPose(tx, ty, yaw, 0.58, zOff, 0.01), facePlusZ(yaw + Math.PI), 0.86)
        }
      }
    } else if (ty >= 28.5) {
      // ZONE 2 (CENTER): 7-Eleven & Passio Café Seating — Pond-view High Bar Tables with Stools & Café Tables!
      if (idx % 3 === 0) {
        add('asset_round_wooden_table_01', [tx, ty, 0.01], yaw, [0.80, 1.02, 0.80])
        for (let k = 0; k < 4; k++) {
          const a = yaw + (k * Math.PI) / 2
          add('asset_wooden_stool_01', atPose(tx, ty, a, -0.62, 0, 0.01), a, 1.32)
        }
      } else {
        add('asset_round_wooden_table_01', [tx, ty, 0.01], yaw, [0.92, 0.76, 0.92])
        for (let k = 0; k < 4; k++) {
          const a = yaw + (k * Math.PI) / 2
          const chairAsset: FptAssetName = k % 2 === 0 ? 'asset_GreenChair_01' : 'asset_gallinera_chair'
          add(chairAsset, atPose(tx, ty, a, -0.76, 0, 0.01), facePlusZ(a), 0.86)
        }
      }
    } else {
      // ZONE 3 (SOUTH): Student Canteen Dining Tables
      if (variant === 1) {
        add('asset_round_wooden_table_01', [tx, ty, 0.01], yaw, [0.95, 0.76, 0.95])
        for (let k = 0; k < 4; k++) {
          const a = yaw + (k * Math.PI) / 2
          add('asset_gallinera_chair', atPose(tx, ty, a, -0.78, 0, 0.01), facePlusZ(a), 0.88)
        }
      } else {
        add('asset_dining_table', [tx, ty, 0.01], wideAlongX(yaw), [0.74, 0.86, 0.70])
        for (const zOff of [-0.42, 0.42]) {
          add('asset_gallinera_chair', atPose(tx, ty, yaw, -0.62, zOff, 0.01), facePlusZ(yaw), 0.88)
          add('asset_gallinera_chair', atPose(tx, ty, yaw, 0.62, zOff, 0.01), facePlusZ(yaw + Math.PI), 0.88)
        }
      }
    }
  }

  // E. Room #2 (381 m² North-West Wing): FPT Auditorium with Red Carpet Runner, Stage, Podium, Giant Screen & 136 Seats
  for (const [sx, sy, syaw, sw, sd] of layout.rooms.auditoriumStage) {
    zoneRugs.push({ p: atPose(sx, sy, syaw, 12.0, 0, 0.006), s: [22.0, 0.012, 1.4], r: syaw, c: '#8f2d2d' })
    stageBoxes.push({ p: [sx, sy, 0.20], s: [sw, 0.40, sd], r: syaw, c: '#7c4f2e' })
    add('asset_Television_01', atPose(sx, sy, syaw, -sw * 0.40, 0, 1.05), wideAlongX(syaw), [6.8, 4.4, 0.5])
    add('asset_metal_office_desk', atPose(sx, sy, syaw, 0.75, 1.4, 0.40), wideAlongX(syaw + Math.PI), [0.55, 1.05, 0.65])
  }
  for (const [ax, ay, ayaw] of layout.rooms.auditoriumSeats) {
    add('asset_SchoolChair_01', [ax, ay, 0], facePlusZ(ayaw), 0.86)
  }

  // F. 9 Admissions Counseling / Faculty / Student Services Offices
  for (const [mx, my, myaw, mlen] of layout.rooms.meetingTables) {
    add('asset_WoodenTable_01', [mx, my, 0], wideAlongX(myaw), [mlen / 1.79, 1.34, 1.45])
    const count = mlen >= 2.4 ? 3 : 2
    for (let k = 0; k < count; k++) {
      const zOff = count === 3 ? (k - 1) * 0.76 : (k - 0.5) * 0.80
      add('asset_gallinera_chair', atPose(mx, my, myaw, -0.74, zOff, 0), facePlusZ(myaw), 0.88)
      add('asset_gallinera_chair', atPose(mx, my, myaw, 0.74, zOff, 0), facePlusZ(myaw + Math.PI), 0.88)
    }
    add('asset_drawer_cabinet', atPose(mx, my, myaw, 0, mlen * 0.5 + 0.58, 0), wideAlongX(myaw + Math.PI / 2), 0.88)
  }

  /* ---------- 7. Life-Size 3D FPT Students, Lecturers & Security Guard ---------- */

  const [pPlaza1X, pPlaza1Y] = courtAt(-5.5, 2.2, 0)
  const [pPlaza2X, pPlaza2Y] = courtAt(-4.5, 2.5, 0)
  const [pPlaza3X, pPlaza3Y] = courtAt(8.5, -2.5, 0)
  const [pPlaza4X, pPlaza4Y] = courtAt(9.4, -2.1, 0)
  const [pCoffee1X, pCoffee1Y] = courtAt(19.6, 0.1, 0)
  const [pCoffee2X, pCoffee2Y] = courtAt(18.8, 0.7, 0)

  const people: CampusPersonPlacement[] = [
    { x: drumX + 1.6, y: drumY - 0.4, yaw: Math.PI / 2, avatar: 'security-male-01', clip: 'm_idle_neutral_01', poseTime: 1.2 },
    { x: drumX - 1.5, y: drumY + 0.8, yaw: 0.4, avatar: 'female-adult-01', clip: 'f_gestic_talk_neutral_01', poseTime: 2.1 },
    { x: drumX - 0.7, y: drumY + 1.2, yaw: -2.5, avatar: 'male-adult-09', clip: 'm_idle_neutral_01', poseTime: 3.4 },
    { x: recX - 0.5, y: recY - 0.6, yaw: recYaw, avatar: 'female-adult-03', clip: 'f_idle_neutral_01', poseTime: 0.8 },
    { x: recX + 1.2, y: recY - 0.2, yaw: recYaw + Math.PI, avatar: 'male-adult-06', clip: 'm_gestic_talk_neutral_01', poseTime: 1.9 },
    { x: deckX + 1.1, y: deckY - 1.2, yaw: 0.1, avatar: 'female-adult-05', clip: 'f_gestic_talk_neutral_01', poseTime: 2.8 },
    { x: deckX + 1.0, y: deckY - 0.3, yaw: -0.3, avatar: 'female-adult-08', clip: 'f_cell_phone_textmessage', poseTime: 1.5 },
    { x: deckX + 1.1, y: deckY + 1.8, yaw: 0.05, avatar: 'male-adult-01', clip: 'm_idle_neutral_01', poseTime: 4.1 },
    { x: pPlaza1X, y: pPlaza1Y, yaw: 0.3, avatar: 'male-adult-10', clip: 'm_gestic_talk_neutral_01', poseTime: 1.1 },
    { x: pPlaza2X, y: pPlaza2Y, yaw: -2.7, avatar: 'female-adult-12', clip: 'f_idle_neutral_01', poseTime: 2.6 },
    { x: pPlaza3X, y: pPlaza3Y, yaw: 0.4, avatar: 'female-adult-01', clip: 'f_cell_phone_textmessage', poseTime: 3.0 },
    { x: pPlaza4X, y: pPlaza4Y, yaw: -2.6, avatar: 'male-adult-06', clip: 'm_gestic_talk_neutral_01', poseTime: 0.7 },
    { x: pCoffee1X, y: pCoffee1Y, yaw: 0.1, avatar: 'female-adult-03', clip: 'f_idle_neutral_01', poseTime: 2.0 },
    { x: pCoffee2X, y: pCoffee2Y, yaw: -0.4, avatar: 'male-adult-09', clip: 'm_cell_phone_textmessage', poseTime: 1.4 },
    // Students at 7-Eleven, Library & Canteen
    { x: 78.6, y: 35.6, yaw: 0.14, avatar: 'male-adult-10', clip: 'm_idle_neutral_01', poseTime: 1.7 },
    { x: 78.2, y: 34.5, yaw: 0.25, avatar: 'female-adult-12', clip: 'f_cell_phone_textmessage', poseTime: 2.9 },
    { x: 71.0, y: 45.8, yaw: 0.5, avatar: 'female-adult-05', clip: 'f_gestic_talk_neutral_01', poseTime: 3.8 },
    { x: 73.5, y: 22.0, yaw: -1.4, avatar: 'female-adult-08', clip: 'f_idle_neutral_01', poseTime: 2.3 },
  ]

  cachedPlan = {
    assets,
    stoneBoxes,
    zoneRugs,
    deckPlanks,
    bambooParts,
    hedgeBoxes,
    statueBoxes,
    palmTrunks,
    palmFronds,
    stageBoxes,
    people,
  }
  return cachedPlan
}
