/**
 * ADR-0091: the Viewer Twin's scene inputs, built from what the Student view already returned. Pure, so the WebGL-free
 * tests read it. The state of each stop comes from the server (progress, locks, ballot), never from the stop order.
 */
import type { RouteStop, StopStatus } from '../../../api/contracts/staff'
import { endsAt, pathAhead } from '../../administration/pois/map/planned-path'
import type { CampusModelKey } from '../../digital-twin/campus-model'
import { mapConfigFor, type MapConfig, type MapPose } from '../../digital-twin/map-config'
import type { TwinLeg, TwinRobot, TwinRoute } from '../../digital-twin/TwinScene'
import type { UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import { stopTwinState, type BallotLockedStop, type StopTwinState, type StopTwinView, type TourBallot } from '../../tour-vote/vote'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'

export const VIEWER_ROBOT_ID = 'tour-robot'
const ROBOT_COLOR = '#2f62b8'

export type PlacedPoi = PoiDetail & { mapPose: MapPose }
export type ViewerScene = NonNullable<MapConfig['scene']>

/** The 3D models a route's map can be fitted to: the Viewer draws the one its Tour's map is on, never another. */
const VIEWER_MODELS: readonly CampusModelKey[] = ['nvh-v3', 'fpt-hcm-f1', 'fpt-beta']

/** The 3D model the route's map is fitted to (NVH, FPT HCM floor 1 or Beta café), null when it has none. */
export function viewerModelKey(mapKey: string | null | undefined): CampusModelKey | null {
  const scene = mapConfigFor(mapKey)?.scene
  const model = scene?.modelKey
  return mapKey && scene?.calibrated && model && VIEWER_MODELS.includes(model) ? model : null
}

/** The route's map is fitted to a 3D model, so the Twin can draw on it; otherwise the 2D map stands in. */
export const twinCalibrated = (mapKey: string | null | undefined): boolean => viewerModelKey(mapKey) !== null

/**
 * ADR-0100: the Twin can draw the route's map, from its hand-tuned entry or else from the model uploaded for its map
 * version. Whether that model loads is only known once it is downloaded; the Twin says so if it does not.
 */
export const twinAvailable = (mapKey: string | null | undefined, model: UploadedModelRef | null | undefined): boolean =>
  twinCalibrated(mapKey) || Boolean(mapKey && model?.url)

/** POIs the robot can be drawn at: those with a pose in the route's map. */
export const placedPois = (pois: PoiDetail[]): PlacedPoi[] => pois.filter((poi): poi is PlacedPoi => Boolean(poi.mapPose))

/**
 * The stops a finished Tour went through, in route order. A voting Tour reports each stop's progress and only VISITED
 * ones count; a fixed-order Tour reports none, so all its placed stops do. Nothing records the robot's real path.
 */
export function journeyStops(pois: PoiDetail[]): PlacedPoi[] {
  const placed = [...placedPois(pois)].sort((a, b) => a.order - b.order)
  return pois.some(poi => poi.progress) ? placed.filter(poi => poi.progress === 'VISITED') : placed
}

/**
 * Each POI's state by POI id. A fixed-order Tour sends no progress per POI, so its current and next POI (the snapshot's
 * own `currentPoi`/`nextPoi`) stand in for it there.
 */
export function viewerStopViews(pois: PoiDetail[], ballot: TourBallot | null, locked: BallotLockedStop[], currentPoiId: string | null, nextPoiId: string | null): Record<string, StopTwinView> {
  const views: Record<string, StopTwinView> = {}
  for (const poi of pois) {
    const progress = poi.progress ?? (poi.id === currentPoiId ? 'CURRENT' : poi.id === nextPoiId ? 'NEXT' : null)
    views[poi.id] = stopTwinState({ id: poi.id, stopId: poi.stopId, progress, lockReason: poi.lockReason }, ballot, locked)
  }
  return views
}

/** The stop id a vote for this POI is sent with: its revision stop, else the ballot candidate at this POI. */
export const ballotStopId = (poi: PoiDetail, ballot: TourBallot | null): string | null =>
  poi.stopId || ballot?.candidates.find(candidate => candidate.poiId === poi.id)?.stopId || null

const STATUS: Partial<Record<StopTwinState, StopStatus>> = { CURRENT: 'Current', VISITED: 'Completed', SKIPPED: 'Skipped' }

/**
 * The route the scene draws: placed POIs as stops, aimed at the current POI, else the next. No end flag (ADR-0091).
 * While the robot drives a leg (`driving`) its own line to the stop replaces the stop-to-stop leg.
 */
export function viewerTwinRoute(pois: PlacedPoi[], views: Record<string, StopTwinView>, scene: ViewerScene, driving = false): TwinRoute {
  const stops: RouteStop[] = pois.map(poi => ({
    id: poi.id, name: poi.title, position: poi.mapPose, dwellSeconds: poi.dwellSeconds ?? 0, headSteps: [], visits: 0,
    status: STATUS[views[poi.id]?.state ?? 'REMAINING'] ?? 'Upcoming',
  }))
  const current = pois.findIndex(poi => views[poi.id]?.state === 'CURRENT')
  const next = pois.findIndex(poi => views[poi.id]?.state === 'NEXT')
  const target = current >= 0 ? current : next
  // The leg to the stop the server chose next (the vote's decision or the fixed order), from the stop the robot is at.
  const legs: TwinLeg[] | undefined = !driving && current >= 0 && next >= 0 ? [{ from: pois[current].mapPose, to: pois[next].mapPose, kind: 'next' }] : undefined
  return {
    stops, transform: scene.transform, groundY: scene.groundY, markerScale: scene.robotScale,
    targetIndex: target >= 0 ? target : null, heading: target >= 0 ? 'poi' : 'none', legs,
  }
}

/**
 * ADR-0091 update: the way the robot drives to `target`, the robot first and the stop last; null unless it drives to a
 * placed stop on the route's own map. The robot's Nav2 plan (ADR-0082) is followed from the robot on when it ends at
 * this stop; without one the straight line shows where the robot will stop, not the way it takes.
 */
export function viewerLeadPoints(target: PlacedPoi | null, position: ViewerRobotPosition | null, mapKey: string): { x: number; y: number }[] | null {
  if (!target || !position || position.mapKey !== mapKey) return null
  const robot = { x: position.pose.x, y: position.pose.y }
  const goal = { x: target.mapPose.x, y: target.mapPose.y }
  const path = position.plannedPath
  return path && path.length >= 2 && endsAt(path, goal) ? pathAhead(path, robot) : [robot, goal]
}

export const stopStatesOf = (views: Record<string, StopTwinView>): Record<string, StopTwinState> =>
  Object.fromEntries(Object.entries(views).map(([id, view]) => [id, view.state]))

/** The votes of each stop the ballot still takes votes for, by POI id. */
export const voteColumnsOf = (views: Record<string, StopTwinView>): Record<string, number> =>
  Object.fromEntries(Object.entries(views).flatMap(([id, view]) => view.state === 'VOTABLE' && view.votes !== null ? [[id, view.votes]] : []))

/**
 * A camera shot that keeps every point in view: aimed at their middle, from far enough back for the widest of them (the
 * view is 42 degrees tall, so a point r metres off-centre stays in at about 2.6 r; the rest is margin for the labels).
 * Never closer than the one-robot shot. Null without a point.
 */
export function framePoints(points: [number, number, number][], aspect = 1): { position: [number, number, number]; distance: number } | null {
  if (!points.length) return null
  const middle = points.reduce<[number, number, number]>((sum, [x, y, z]) => [sum[0] + x / points.length, sum[1] + y / points.length, sum[2] + z / points.length], [0, 0, 0])
  const radius = Math.max(...points.map(([x, , z]) => Math.hypot(x - middle[0], z - middle[2])))
  // A portrait screen is narrower than it is tall (the field of view is set vertically): draw back further so the spread
  // also fits across, clear of the camera lens in the corner and the sheet along the bottom.
  return { position: middle, distance: Math.max(3, radius * 3.2 / Math.min(1, Math.max(aspect, 0.3)) + 1.5) }
}

/** The share of the ballot time left against the current POI's dwell; null without a deadline or a dwell. */
export function countdownFraction(left: number | null, dwellSeconds: number | null | undefined): number | null {
  if (left === null || !dwellSeconds || dwellSeconds <= 0) return null
  return Math.min(1, Math.max(0, left / dwellSeconds))
}

/**
 * The Tour's robot, or null while there is none to draw: no position, or a position on another map than the route's
 * (never placed on the wrong floor). It glides between polls through `samplePose`. `headYaw` arrives in the map frame
 * and the scene wants it against the body.
 */
export function viewerTwinRobot(position: ViewerRobotPosition | null, samplePose: (now: number) => MapPose | null, mapKey: string, scene: ViewerScene): TwinRobot | null {
  if (!position || position.mapKey !== mapKey) return null
  const pose = position.pose
  return {
    id: VIEWER_ROBOT_ID, name: 'Robot dẫn tour', pose, transform: scene.transform, scale: scene.robotScale, groundY: scene.groundY,
    color: position.stale ? '#8a98ac' : ROBOT_COLOR, active: !position.stale, focused: true, stale: position.stale,
    headYaw: position.headYaw === null ? 0 : Math.atan2(Math.sin(position.headYaw - pose.yaw), Math.cos(position.headYaw - pose.yaw)),
    // Only a reported head angle is drawn: a guessed cone would point the viewer at the wrong thing.
    showViewCone: position.headYaw !== null && !position.stale,
    labelNote: position.stale ? 'vị trí cũ' : undefined,
    // A stale robot stays where it was last seen instead of gliding on.
    livePose: position.stale ? undefined : () => samplePose(performance.now()) ?? pose,
  }
}
