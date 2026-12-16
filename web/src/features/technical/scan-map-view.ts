import { placeView, type FittedView } from '../administration/pois/map/fit-view'
import type { ImagePoint } from '../administration/pois/map/occupancy-grid'
import type { MappingPreviewImage } from './api/mapping-sessions'

/** A part of the picture, in picture pixels. */
export type PixelBox = { x: number; y: number; width: number; height: number }
/** Where one picture sits in the map frame: its size and the metres one of its pixels covers. */
export type ScanFrame = { width: number; height: number; originX: number; originY: number; metresPerPixel: number }

/** Picture pixels kept around the scanned part, so a wall on the edge is not cut. */
const KNOWN_PAD = 8
/** The cropped part is never smaller than this (a first frame is only a few cells), unless the picture is. */
const KNOWN_MIN = 48
/** "Theo robot" from the whole map zooms in this much, so following means something. */
export const FOLLOW_ZOOM = 2.5
/** A drag that moves the view's centre this far (share of the view) while following stops following. */
const FOLLOW_BREAK = 0.15

/**
 * The part of the robot's grey picture it has seen (ROS: 0 occupied, 254 free, 205 or 128 unknown), with a margin.
 * Null while nothing is seen yet, so the caller shows the whole picture.
 */
export function knownBounds(pixels: Uint8ClampedArray, width: number, height: number): PixelBox | null {
  let left = width, top = height, right = -1, bottom = -1
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      const i = (v * width + u) * 4
      const grey = pixels[i]!
      if (pixels[i + 3] === 0 || (grey > 100 && grey < 240)) continue
      if (u < left) left = u
      if (u > right) right = u
      if (v < top) top = v
      if (v > bottom) bottom = v
    }
  }
  if (right < 0) return null
  const grow = (start: number, end: number, size: number) => {
    let from = Math.max(0, start - KNOWN_PAD), to = Math.min(size, end + 1 + KNOWN_PAD)
    const short = Math.min(KNOWN_MIN, size) - (to - from)
    if (short > 0) {
      from = Math.max(0, from - Math.ceil(short / 2))
      to = Math.min(size, from + Math.min(KNOWN_MIN, size))
      from = Math.max(0, to - Math.min(KNOWN_MIN, size))
    }
    return [from, to - from] as const
  }
  const [x, w] = grow(left, right, width)
  const [y, h] = grow(top, bottom, height)
  return { x, y, width: w, height: h }
}

/** A view of a box, with the marker unit the fit views use until the map measures itself. */
export const viewOf = (box: PixelBox): FittedView => ({ ...box, unit: Math.max(box.width, box.height) / 560 })

/** The picture's place in the map frame from the session, when it describes this picture. */
export function scanFrame(image: MappingPreviewImage | null | undefined, resolution: number | null | undefined, size: { width: number; height: number }): ScanFrame | null {
  if (!image || !resolution || image.originX == null || image.originY == null || !image.cellsPerPixel) return null
  if (image.width !== size.width || image.height !== size.height) return null
  return { width: image.width, height: image.height, originX: image.originX, originY: image.originY, metresPerPixel: resolution * image.cellsPerPixel }
}

/**
 * A view made on one picture, on the next one. The map grows while scanning, so its origin moves and the robot may
 * shrink a large picture; going through metres keeps what the person zoomed on in place. Without both frames the
 * view stays in pixels.
 */
export function carryView(view: FittedView, from: ScanFrame | null, to: ScanFrame | null, map: { width: number; height: number }): FittedView {
  if (!from || !to) return placeView(map, view)
  const ratio = from.metresPerPixel / to.metresPerPixel
  const left = from.originX + view.x * from.metresPerPixel
  const top = from.originY + (from.height - view.y) * from.metresPerPixel
  return placeView(map, {
    x: (left - to.originX) / to.metresPerPixel,
    y: to.height - (top - to.originY) / to.metresPerPixel,
    width: view.width * ratio,
    height: view.height * ratio,
  })
}

/** The same view moved so the point is in its centre (as near as the map's edge allows). */
export const centreOn = (map: { width: number; height: number }, view: FittedView, point: ImagePoint): FittedView =>
  placeView(map, { ...view, x: point.u - view.width / 2, y: point.v - view.height / 2 })

/** True when the person moved the view away (a drag), not only zoomed it in place. */
export function movedAway(before: FittedView, after: FittedView): boolean {
  const dx = Math.abs(after.x + after.width / 2 - (before.x + before.width / 2))
  const dy = Math.abs(after.y + after.height / 2 - (before.y + before.height / 2))
  return dx > after.width * FOLLOW_BREAK || dy > after.height * FOLLOW_BREAK
}

/** The longest round length (metres) that still fits in `maxPixels` at this many screen pixels per metre. */
export function scaleBarMetres(pixelsPerMetre: number, maxPixels = 110): number | null {
  if (!(pixelsPerMetre > 0)) return null
  const steps = [0.5, 1, 2, 5, 10, 20, 50, 100]
  const fits = steps.filter(metres => metres * pixelsPerMetre <= maxPixels)
  return fits.length ? fits[fits.length - 1]! : null
}
