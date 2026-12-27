import type { RosPoint } from './occupancy-grid'

/**
 * Drawing the Nav2 path a robot reports (ADR-0082) on a map raster. Shared by the Staff live mini map and the
 * Technical route test, which draw the same reported path on the same kind of map.
 */

/** How far from a leg's target a planned path may end and still be the plan for that leg. */
export const PATH_GOAL_TOLERANCE_M = 1

/**
 * Whether a planned path is the robot's plan to `target`. Nav2 plans to its goal, so the path ends there; a path that
 * ends elsewhere was planned for another goal, for example the previous stop.
 */
export function endsAt(path: RosPoint[], target: RosPoint, tolerance = PATH_GOAL_TOLERANCE_M): boolean {
  const end = path.at(-1)
  return !!end && Math.hypot(end.x - target.x, end.y - target.y) <= tolerance
}

/**
 * The part of a planned path still ahead of the robot, starting at the robot. The plan was made up to a second ago
 * from where the robot was then. The robot is on the segment nearest to it, so the points up to that segment's start
 * are behind it. Measuring to segments, not points, keeps a corner the robot has not reached yet: the nearest point
 * can be the corner just ahead, and dropping it would cut the corner.
 */
export function pathAhead(path: RosPoint[], robot: RosPoint): RosPoint[] {
  let nearest = 0
  let best = Infinity
  for (let index = 0; index < path.length - 1; index++) {
    const distance = distanceToSegment(robot, path[index], path[index + 1])
    if (distance < best) { best = distance; nearest = index }
  }
  return [robot, ...path.slice(nearest + 1)]
}

function distanceToSegment(point: RosPoint, start: RosPoint, end: RosPoint): number {
  const dx = end.x - start.x, dy = end.y - start.y
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSq))
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy))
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
