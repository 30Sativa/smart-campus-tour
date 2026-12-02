import type { RosPoint } from '../../../administration/pois/map/occupancy-grid'
import type { TourLeg } from '../../components/fleet-twin'

/** A leg of the mini map: the points it is drawn through, first to last. */
export type MiniMapLeg = TourLeg & { points: RosPoint[] }

/**
 * The legs as the mini map draws them. While the robot drives, the leg it is on is split at its reported position:
 * from the leg's start to the robot counts as driven, and the rest is the leg it is on. That rest follows the path the
 * robot itself planned (Nav2, ADR-0082) when one is given, else it is a straight line to the target.
 */
export function miniMapLegs(legs: TourLeg[], robot: RosPoint | null, plannedPath: RosPoint[] | null): MiniMapLeg[] {
  return legs.flatMap((leg): MiniMapLeg[] => {
    if (leg.kind !== 'next' || !robot) return [{ ...leg, points: [leg.from, leg.to] }]
    const at = { x: robot.x, y: robot.y }
    const ahead = plannedPath && plannedPath.length >= 2 ? pathAhead(plannedPath, at) : [at, leg.to]
    return [
      { from: leg.from, to: at, kind: 'visited', points: [leg.from, at] },
      { from: at, to: ahead.at(-1)!, kind: 'next', points: ahead },
    ]
  })
}

/**
 * The part of a planned path still ahead of the robot, starting at the robot. The plan was made up to a second ago
 * from where the robot was then, so the points up to the one nearest the robot are already behind it.
 */
export function pathAhead(path: RosPoint[], robot: RosPoint): RosPoint[] {
  let nearest = 0
  path.forEach((point, index) => {
    if (Math.hypot(point.x - robot.x, point.y - robot.y) < Math.hypot(path[nearest].x - robot.x, path[nearest].y - robot.y)) nearest = index
  })
  const rest = path.slice(nearest + 1)
  return [robot, ...(rest.length ? rest : [path.at(-1)!])]
}

type ImagePoint = { u: number; v: number }

/**
 * The line shortened at its end by `distance` (at most half its length), so an arrowhead ends at the edge of the stop
 * it points to and the stop's dot does not hide it.
 */
export function trimEnd(points: ImagePoint[], distance: number): ImagePoint[] {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.u - points[index].u, point.v - points[index].v))
  let left = Math.min(distance, lengths.reduce((sum, length) => sum + length, 0) / 2)
  const kept = [...points]
  while (kept.length > 1 && left > 0) {
    const last = kept.at(-1)!, before = kept.at(-2)!
    const length = Math.hypot(last.u - before.u, last.v - before.v)
    if (length > left) {
      const keep = (length - left) / length
      kept[kept.length - 1] = { u: before.u + (last.u - before.u) * keep, v: before.v + (last.v - before.v) * keep }
      break
    }
    left -= length
    kept.pop()
  }
  return kept
}
