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
