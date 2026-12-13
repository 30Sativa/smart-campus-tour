import type { RosPoint } from '../../../administration/pois/map/occupancy-grid'
import { pathAhead } from '../../../administration/pois/map/planned-path'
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
