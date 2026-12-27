import type { RouteRobotRunFailedPoint, VersionedRoute } from './versioned-api'

const meters = (value: number | null) => (value == null ? '-' : value.toFixed(2).replace('.', ','))

/** How the robot missed the point, in Staff words. */
export function robotRunFailedPointText(point: Pick<RouteRobotRunFailedPoint, 'reason' | 'offsetM'>) {
  return point.reason === 'DEVIATED' ? `dừng lệch ${meters(point.offsetM)} m` : 'robot không tới được'
}

/** The failed points of the revision's latest robot run, in route order; empty when the run passed or there is none. */
export function robotRunFailedPoints(route: Pick<VersionedRoute, 'latestRobotRunFailure' | 'verificationStatus'>) {
  if (route.verificationStatus === 'PASS') return []
  return [...(route.latestRobotRunFailure?.failedPoints ?? [])].sort((a, b) => a.legIndex - b.legIndex)
}
