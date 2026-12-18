import { planPoint, turnFitAbout, type MapModelFit } from './map-model-file'

/** A point on the model plan (metres): glTF (x, floor, z) is plan (x, −z). */
export type PlanPoint = { x: number; y: number }

/** A scan cell darker than this is a wall (the map package raster stores occupied 0, unknown 128, free 255). */
const WALL_BELOW = 100

/**
 * The scan's walls alone as RGBA, for a layer drawn over the model: wall cells opaque in `color`, every other cell
 * clear. Rows are turned bottom-up, the order a three.js `DataTexture` reads, since the raster stores the top row first.
 */
export function wallOverlayRgba(pixels: Uint8ClampedArray, width: number, height: number, color: readonly [number, number, number] = [15, 23, 42]) {
  const out = new Uint8Array(width * height * 4)
  for (let row = 0; row < height; row++) {
    const from = row * width * 4
    const to = (height - 1 - row) * width * 4
    for (let col = 0; col < width; col++) {
      const i = from + col * 4
      if (pixels[i + 3] === 0 || pixels[i] >= WALL_BELOW) continue
      const o = to + col * 4
      out[o] = color[0]
      out[o + 1] = color[1]
      out[o + 2] = color[2]
      out[o + 3] = 255
    }
  }
  return out
}

/** Dragging the scan from `start` to `now` on the model floor moves it by the same distance; turn and scale stay. */
export function moveByDrag(fit: MapModelFit, start: PlanPoint, now: PlanPoint): MapModelFit {
  return { ...fit, x0: fit.x0 + now.x - start.x, y0: fit.y0 + now.y - start.y, medianResidualMeters: null, maxResidualMeters: null }
}

/**
 * Dragging with Shift turns the scan about `pivot` (a map point, the scan centre) by the angle the pointer swept around
 * where that pivot sits on the model, so the scan follows the pointer like a dial.
 */
export function turnByDrag(fit: MapModelFit, pivot: PlanPoint, start: PlanPoint, now: PlanPoint): MapModelFit {
  const centre = planPoint(fit, pivot.x, pivot.y)
  const from = Math.atan2(start.y - centre.y, start.x - centre.x)
  const to = Math.atan2(now.y - centre.y, now.x - centre.x)
  return turnFitAbout(fit, pivot, fit.theta + to - from, fit.scale)
}
