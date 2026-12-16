import {
  headingFromPoints,
  imageToRos,
  quantizeMeters,
  quantizeYaw,
  type GridGeometry,
  type ImagePoint,
} from '../administration/pois/map/occupancy-grid'

export type InitialPoseInput = {
  x: number
  y: number
  yaw: number
  yawDeg: number
}

/** Where the person put the robot on the map image; `tip` is null until they show where its nose points. */
export type InitialPoseDraft = { start: ImagePoint; tip: ImagePoint | null }

/** A shorter press-and-move is a click, not a heading: a few pixels of hand shake must not turn into a direction. */
export const MIN_HEADING_DRAG_PX = 10

/** The point as a heading tip, or null when it is too close to `start`. `unit` is image pixels per screen pixel. */
export function headingTip(start: ImagePoint, point: ImagePoint, unit: number): ImagePoint | null {
  return Math.hypot(point.u - start.u, point.v - start.v) >= MIN_HEADING_DRAG_PX * unit ? point : null
}

/**
 * Convert a click-and-drag gesture on a map image (pixel coordinates, origin at top-left, y down)
 * into ROS map coordinates (metres, y flipped via `imageToRos`, yaw in degrees in (-180, 180]).
 */
export function computeInitialPoseFromImageDrag(
  grid: GridGeometry,
  startPixel: ImagePoint,
  endPixel: ImagePoint,
): InitialPoseInput {
  const from = imageToRos(grid, startPixel)
  const to = imageToRos(grid, endPixel)
  const heading = headingFromPoints(from, to) ?? 0
  const yaw = quantizeYaw(heading)
  const rawDeg = (yaw * 180) / Math.PI
  const roundedDeg = Math.round(rawDeg * 10) / 10
  const yawDeg = roundedDeg <= -180 ? roundedDeg + 360 : roundedDeg
  return {
    x: quantizeMeters(from.x),
    y: quantizeMeters(from.y),
    yaw,
    yawDeg,
  }
}
