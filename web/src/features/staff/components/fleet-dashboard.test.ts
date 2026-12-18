import { describe, expect, it } from 'vitest'
import type { FleetRobot } from '../operations/fleet-telemetry'
import { bucketOf, fleetAlerts, fleetCounts, fleetEvents, fleetLogState } from './fleet-dashboard'
import type { RealRobotView } from './fleet-twin'

const robot = (patch: Partial<FleetRobot> = {}): FleetRobot => ({
  id: 'amr_01', name: 'AMR 01', connectionState: 'Live', batteryPercent: 80, lastSeenAt: '2026-12-18T00:00:00Z',
  telemetryAgeSeconds: 0, source: 'Physical', pose: { x: 0, y: 0, yaw: 0, capturedAt: '2026-12-18T00:00:00Z' },
  poseAgeSeconds: 0.5, localized: true, motionReady: true, syncFresh: true, poseFresh: true, executionStatus: 'IDLE',
  mapKey: 'map2-v2', frameId: 'map', legId: null, faultCode: null, needsCheck: false, ...patch,
})
const view = (patch: Partial<RealRobotView> = {}, robotPatch: Partial<FleetRobot> = {}): RealRobotView => ({
  robot: robot(robotPatch), ageSeconds: 0.5, stale: false, scenePoint: null, tour: null,
  status: { key: 'idle', label: 'Đang chờ' }, color: '#000', ...patch,
})
const tour = { id: 't', name: 'Tour sáng' } as RealRobotView['tour']

describe('fleet dashboard', () => {
  it('puts a robot without a fresh pose under Mất tín hiệu whatever else it reports', () => {
    expect(bucketOf(view({}, { pose: null }))).toBe('offline')
    expect(bucketOf(view({ stale: true, tour, status: { key: 'fault', label: 'Lỗi' } }))).toBe('offline')
    expect(bucketOf(view({ tour, status: { key: 'fault', label: 'Lỗi' } }))).toBe('attention')
    expect(bucketOf(view({ tour }))).toBe('touring')
    expect(bucketOf(view())).toBe('ready')
  })

  it('counts every robot exactly once', () => {
    expect(fleetCounts([view(), view({ tour }), view({ stale: true }), view({}, { pose: null })]))
      .toEqual({ touring: 1, ready: 1, attention: 0, offline: 2 })
  })

  it('lists the urgent problems first', () => {
    const alerts = fleetAlerts([
      view({}, { id: 'amr_01', pose: null }),
      view({}, { id: 'amr_02', faultCode: 'E42', localized: false }),
    ])
    expect(alerts.map(alert => `${alert.robotId} ${alert.text}`)).toEqual([
      'amr_02 Lỗi thiết bị E42', 'amr_01 Chưa gửi vị trí', 'amr_02 Chưa định vị trên bản đồ',
    ])
    expect(fleetAlerts([view()])).toEqual([])
  })

  it('logs a first report, a Tour taken and finished, a state change and a robot that stops reporting', () => {
    const first = fleetLogState([view()])
    expect(fleetEvents(null, first, 1).map(event => event.text)).toEqual(['amr_01 báo về · Đang chờ'])
    expect(fleetEvents(first, first, 2)).toEqual([])
    const touring = fleetLogState([view({ tour, status: { key: 'navigating', label: 'Đang di chuyển' } })])
    expect(fleetEvents(first, touring, 3).map(event => event.text)).toEqual(['amr_01 nhận Tour "Tour sáng"', 'amr_01: Đang chờ → Đang di chuyển'])
    expect(fleetEvents(touring, first, 4).map(event => event.text)).toEqual(['amr_01 xong Tour "Tour sáng"', 'amr_01: Đang di chuyển → Đang chờ'])
    expect(fleetEvents(first, {}, 5).map(event => event.text)).toEqual(['amr_01 không còn báo về'])
  })
})
