import type { Affine2D } from './map-config'
import { FPT_HCM_F1_FIT } from './campus-model'
import corridors from './fpt-corridors.json'

/**
 * The plan frame of ĐH FPT HCM tầng 1: metres, x east, y north, the frame the GLB was
 * built in (glTF x = x, glTF z = −y). `fpt-corridors.json` (corridor patrol ring, LED
 * bars, courtyard, pond) is in this frame, generated from the same v13 plan.
 */
export type PlanPoint = { x: number; y: number }

/** Plan metres per scene unit: the model is fitted to 20 units across. */
export const FPT_SCALE = 20 / FPT_HCM_F1_FIT.width

/** Plan -> scene ground, for `mapToScenePose`: scene (u, 0, −v) lands on the fitted model. */
export const FPT_PLAN_TRANSFORM: Affine2D = {
  a: FPT_SCALE, b: 0, c: 0, d: FPT_SCALE,
  tx: -FPT_HCM_F1_FIT.centerX * FPT_SCALE, ty: FPT_HCM_F1_FIT.centerZ * FPT_SCALE,
}

/** A plan point `height` metres above the floor, as a scene position. */
export function planToScene(x: number, y: number, height = 0): [number, number, number] {
  return [(x - FPT_HCM_F1_FIT.centerX) * FPT_SCALE, height * FPT_SCALE, (-y - FPT_HCM_F1_FIT.centerZ) * FPT_SCALE]
}

const toPoints = (list: number[][]): PlanPoint[] => list.map(([x, y]) => ({ x, y }))

/** The corridor loop around the courtyard, counter-clockwise, about 330 m. */
export const FPT_RING = toPoints(corridors.ring)
/** One LED bar per entry, every 4 m along each corridor: centre, the bar's direction (across the corridor, radians) and length, plan metres. */
export const FPT_LEDS = corridors.leds.map(([x, y, angle, length]) => ({ x, y, angle, length }))
export const FPT_COURT = toPoints(corridors.court)
export const FPT_POND = toPoints(corridors.pond)
/** Ceiling height of the LED bars, metres (walls are 3.2 m). */
export const FPT_LED_HEIGHT = 2.9
