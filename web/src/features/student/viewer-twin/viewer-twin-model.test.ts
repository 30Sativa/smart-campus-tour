import { describe, expect, it } from 'vitest'
import { mapConfigFor } from '../../digital-twin/map-config'
import type { TourBallot } from '../../tour-vote/vote'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import {
  VIEWER_ROBOT_ID, ballotStopId, countdownFraction, framePoints, placedPois, stopStatesOf, twinAvailable, twinCalibrated, viewerModelKey, viewerLeadPoints, viewerStopViews, viewerTwinRobot, viewerTwinRoute, voteColumnsOf,
  type PlacedPoi,
} from './viewer-twin-model'

const scene = mapConfigFor('map2-v1')!.scene!
const poi = (id: string, extra: Partial<PoiDetail> = {}): PoiDetail => ({ id, title: id.toUpperCase(), order: 1, description: '', mapPose: { x: 1, y: 2, yaw: 0 }, ...extra })
const ballot: TourBallot = {
  stopVisitId: 'v1', open: true, closesAt: null, myVote: 'sc', locked: [], decision: null, paused: false,
  candidates: [{ stopId: 'sb', poiId: 'b', name: 'B', votes: 3 }, { stopId: 'sc', poiId: 'c', name: 'C', votes: 1 }],
}
const position: ViewerRobotPosition = { pose: { x: 1, y: 2, yaw: Math.PI / 2 }, headYaw: Math.PI, stale: false, at: '2026-12-08T03:00:00Z', mapKey: 'map2-v1' }

describe('viewer twin model (ADR-0091)', () => {
  it('picks the 3D model the Tour map is fitted to, and none for a map without one', () => {
    expect(viewerModelKey('map2-v1')).toBe('nvh-v3')
    expect(viewerModelKey('test123-v1')).toBe('nvh-v3')
    expect(viewerModelKey('tang-1-khu-1-v1')).toBe('fpt-hcm-f1')
    expect(viewerModelKey('betea-v2')).toBe('fpt-beta')
    expect(viewerModelKey('beta-v1')).toBe('fpt-beta')
    // Not fitted (campus_v1), fitted to no campus model (the Gazebo preview), unknown or missing: the 2D map stands in.
    for (const mapKey of ['campus_v1', 'map3d-preview-v1', 'unknown-v9', null, undefined]) {
      expect(viewerModelKey(mapKey)).toBeNull()
      expect(twinCalibrated(mapKey)).toBe(false)
    }
    expect(twinCalibrated('betea-v2')).toBe(true)
  })

  it('offers the 3D map for a fitted map or for a map version with an uploaded model (ADR-0100)', () => {
    const model = { url: 'https://res.cloudinary.com/demo/raw/upload/v1/tang-2.glb', theta: 0, scale: 1, x0: 0, y0: 0 }
    expect(twinAvailable('map2-v1', null)).toBe(true)
    expect(twinAvailable('tang-2-v1', model)).toBe(true)
    expect(twinAvailable('tang-2-v1', null)).toBe(false)
    expect(twinAvailable(null, model)).toBe(false)
  })

  it('names each stop from the server progress, the snapshot current/next and the ballot', () => {
    const pois = [poi('a', { stopId: 'sa', progress: 'CURRENT' }), poi('b', { stopId: 'sb', progress: 'REMAINING' }), poi('c', { stopId: 'sc' }), poi('d', { progress: 'VISITED' })]
    const views = viewerStopViews(pois, ballot, [], null, null)
    expect(stopStatesOf(views)).toEqual({ a: 'CURRENT', b: 'VOTABLE', c: 'VOTABLE', d: 'VISITED' })
    expect(views.c.mine).toBe(true)
    expect(voteColumnsOf(views)).toEqual({ b: 3, c: 1 })
    // A fixed-order Tour sends no progress: the snapshot's current and next POI stand in.
    expect(stopStatesOf(viewerStopViews([poi('x'), poi('y'), poi('z')], null, [], 'x', 'y'))).toEqual({ x: 'CURRENT', y: 'NEXT', z: 'REMAINING' })
  })

  it('locks a stop from the page lock list and draws no vote column once the server decided', () => {
    expect(viewerStopViews([poi('b', { stopId: 'sb' })], ballot, [{ stopId: 'sb', name: 'B', reason: 'Có lớp' }], null, null).b)
      .toMatchObject({ state: 'LOCKED', lockReason: 'Có lớp' })
    const decided = { ...ballot, open: false, decision: { stopId: 'sb', name: 'B', reason: 'VOTE', votes: 3 } }
    const views = viewerStopViews([poi('b', { stopId: 'sb' }), poi('c', { stopId: 'sc' })], decided, [], null, null)
    expect(voteColumnsOf(views)).toEqual({})
    expect(views.b.state).toBe('NEXT')
  })

  it('places only POIs with a map pose and aims at the current POI, else the next, with no end flag', () => {
    const pois = [poi('a', { mapPose: undefined }), poi('b'), poi('c')]
    const placed = placedPois(pois)
    expect(placed.map(item => item.id)).toEqual(['b', 'c'])
    const route = viewerTwinRoute(placed, viewerStopViews(pois, null, [], null, 'c'), scene)
    expect(route).toMatchObject({ targetIndex: 1, heading: 'poi', transform: scene.transform, groundY: scene.groundY })
    expect(route.endPoint).toBeUndefined()
    expect(route.stops.map(stop => [stop.id, stop.status])).toEqual([['b', 'Upcoming'], ['c', 'Upcoming']])
    expect(viewerTwinRoute(placed, viewerStopViews(pois, null, [], null, null), scene).heading).toBe('none')
    expect(route.legs).toBeUndefined()
  })

  it('draws the leg from the current stop to the next one once the next is known (ADR-0065)', () => {
    const pois = [poi('a', { mapPose: { x: 0, y: 0, yaw: 0 } }), poi('b'), poi('c', { mapPose: { x: 4, y: 1, yaw: 0 } })]
    const route = viewerTwinRoute(placedPois(pois), viewerStopViews(pois, null, [], 'a', 'c'), scene)
    expect(route.legs).toEqual([{ from: { x: 0, y: 0, yaw: 0 }, to: { x: 4, y: 1, yaw: 0 }, kind: 'next' }])
  })

  it('drops the stop-to-stop leg while the robot drives its own line to the stop', () => {
    const pois = [poi('a', { mapPose: { x: 0, y: 0, yaw: 0 } }), poi('c', { mapPose: { x: 4, y: 1, yaw: 0 } })]
    const route = viewerTwinRoute(placedPois(pois), viewerStopViews(pois, null, [], 'a', 'c'), scene, true)
    expect(route.legs).toBeUndefined()
    expect(route.targetIndex).toBe(0)
  })

  it('leads from the robot to the stop it drives to: along its Nav2 plan when the plan ends there, else straight', () => {
    const target = poi('c', { mapPose: { x: 10, y: 0, yaw: 0 } }) as PlacedPoi
    const at = (plannedPath: { x: number; y: number }[] | null, over: Partial<ViewerRobotPosition> = {}) =>
      viewerLeadPoints(target, { ...position, pose: { x: 2, y: 0.1, yaw: 0 }, plannedPath, ...over }, 'map2-v1')
    // No plan: the straight line to the stop, which shows where the robot will stop.
    expect(at(null)).toEqual([{ x: 2, y: 0.1 }, { x: 10, y: 0 }])
    // A plan to this stop is cut at the robot and kept from there on, corner included.
    expect(at([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0.5 }]))
      .toEqual([{ x: 2, y: 0.1 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0.5 }])
    // A plan that ends elsewhere (still the last goal's right after the leg changed) is not this leg's way.
    expect(at([{ x: 0, y: 0 }, { x: 3, y: 7 }])).toEqual([{ x: 2, y: 0.1 }, { x: 10, y: 0 }])
    // No line without a stop, without a robot, or with the robot on another map.
    expect(viewerLeadPoints(null, position, 'map2-v1')).toBeNull()
    expect(viewerLeadPoints(target, null, 'map2-v1')).toBeNull()
    expect(at(null, { mapKey: 'map2-v2' })).toBeNull()
  })

  it('finds the stop a vote is sent for', () => {
    expect(ballotStopId(poi('b', { stopId: 'sb' }), null)).toBe('sb')
    expect(ballotStopId(poi('c'), ballot)).toBe('sc')
    expect(ballotStopId(poi('z'), ballot)).toBeNull()
  })

  it('measures the countdown against the current stop dwell', () => {
    expect(countdownFraction(30, 60)).toBe(0.5)
    expect(countdownFraction(90, 60)).toBe(1)
    expect(countdownFraction(null, 60)).toBeNull()
    expect(countdownFraction(30, 0)).toBeNull()
    expect(countdownFraction(30, undefined)).toBeNull()
  })

  it('frames every point from their middle, never closer than the one-robot shot', () => {
    expect(framePoints([])).toBeNull()
    expect(framePoints([[1, 0, 1]])).toEqual({ position: [1, 0, 1], distance: 3 })
    const wide = framePoints([[-4, 0, 0], [4, 0, 0], [0, 0, 3]])!
    expect(wide.position).toEqual([0, 0, 1])
    // The farthest point is about 4.12 m from the middle: 4.12 * 3.2 + 1.5.
    expect(wide.distance).toBeCloseTo(Math.hypot(4, 1) * 3.2 + 1.5)
    // A portrait phone stage draws back in step with how much narrower it is; a landscape one does not.
    expect(framePoints([[-4, 0, 0], [4, 0, 0], [0, 0, 3]], 0.5)!.distance).toBeCloseTo(Math.hypot(4, 1) * 6.4 + 1.5)
    expect(framePoints([[-4, 0, 0], [4, 0, 0], [0, 0, 3]], 1.8)!.distance).toBeCloseTo(wide.distance)
  })

  it('draws the robot only on the route map, with the head against the body', () => {
    const robot = viewerTwinRobot(position, () => ({ x: 5, y: 6, yaw: 0 }), 'map2-v1', scene)!
    expect(robot).toMatchObject({ id: VIEWER_ROBOT_ID, stale: false, active: true, scale: scene.robotScale })
    expect(robot.headYaw).toBeCloseTo(Math.PI / 2)
    expect(robot.showViewCone).toBe(true)
    expect(robot.livePose?.()).toEqual({ x: 5, y: 6, yaw: 0 })
    expect(viewerTwinRobot(position, () => null, 'map2-v2', scene)).toBeNull()
    expect(viewerTwinRobot(null, () => null, 'map2-v1', scene)).toBeNull()
  })

  it('keeps a stale robot where it was last seen and a null head facing ahead', () => {
    const robot = viewerTwinRobot({ ...position, stale: true, headYaw: null }, () => ({ x: 9, y: 9, yaw: 0 }), 'map2-v1', scene)!
    expect(robot).toMatchObject({ stale: true, active: false, headYaw: 0, labelNote: 'vị trí cũ', showViewCone: false })
    expect(viewerTwinRobot({ ...position, headYaw: null }, () => null, 'map2-v1', scene)?.showViewCone).toBe(false)
    expect(robot.livePose).toBeUndefined()
  })
})
