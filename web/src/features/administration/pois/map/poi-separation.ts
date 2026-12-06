/**
 * ADR-0083: two POIs on one map keep `Routes:MinStopSeparationMeters` apart. The server owns the rule
 * (POI_TOO_CLOSE_TO_EXISTING); this copy lets the picker and the form refuse early with the same sentence.
 */
export type SeparationPoint = { x: number; y: number; name: string }

const meters = (value: number) => value.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The nearest point strictly closer than `minMeters`, as the server compares. */
export function nearestTooClose<T extends SeparationPoint>(points: T[], x: number, y: number, minMeters: number | undefined) {
  if (minMeters == null) return null
  let best: { point: T; meters: number } | null = null
  for (const point of points) {
    const distance = Math.hypot(point.x - x, point.y - y)
    if (distance < minMeters && (!best || distance < best.meters)) best = { point, meters: distance }
  }
  return best
}

export const poiTooCloseMessage = (name: string, distance: number, minMeters: number) =>
  `Điểm quá gần POI "${name}" (cách ${meters(distance)} m). Các POI trên cùng bản đồ phải cách nhau ít nhất ${meters(minMeters)} m.`
