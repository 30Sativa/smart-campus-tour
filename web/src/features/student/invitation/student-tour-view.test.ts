import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../../api/client'
import { readScanMap, robotOnRouteMap } from '../viewer-twin/scan-map'
import { buildLiveSnapshot, getStudentRobotPosition, getStudentTourView, readMapPose, readRobotPosition, readTwinModel, type StudentTourInfo, type StudentTourProgress, type StudentTourView, type ViewerRobotPosition } from './student-tour-view'
import { playableAudioUrl } from '../../narration/narration-audio'

const info: StudentTourInfo = { tourId: 't', tourName: 'Tour', tourState: 'RUNNING', scheduledStartAt: '2026-10-20T02:00:00Z',
  invitationExpiresAt: '2026-10-21T02:00:00Z', rowType: 'INDIVIDUAL', hasFallbackVideo: false }
const stop = (order: number, poiId: string, name: string) =>
  ({ order, poiId, name, description: `${name} mô tả`, narrationText: `${name} thuyết minh`, audioUrl: null, narrationSeconds: null, dwellSeconds: 60 })
const stops = [stop(2, 'b', 'B'), stop(1, 'a', 'A'), stop(3, 'c', 'C')]
const view = (progress: Partial<StudentTourProgress> | null): StudentTourView => ({
  stops,
  progress: progress && { step: null, currentPoiId: null, lastArrivedPoiId: null, needsAssistance: false, isHeld: false, ...progress },
})

describe('buildLiveSnapshot', () => {
  it('orders stops and shows no position before the robot reports progress', () => {
    const s = buildLiveSnapshot(info, view(null))
    expect(s.pois.map(p => p.title)).toEqual(['A', 'B', 'C'])
    expect(s.step).toBe('in_progress')
    expect(s.currentPoi).toBeUndefined()
    expect(s.nextPoi).toBeUndefined()
    expect(s.narration).toBeUndefined()
  })

  it('points at the target while navigating and at the stop while observing', () => {
    const moving = buildLiveSnapshot(info, view({ step: 'NAVIGATING', currentPoiId: 'b', lastArrivedPoiId: 'a' }))
    expect(moving.step).toBe('navigating')
    expect(moving.currentPoi).toBeUndefined()
    expect(moving.nextPoi?.title).toBe('B')

    const observing = buildLiveSnapshot(info, view({ step: 'OBSERVING', currentPoiId: 'b', lastArrivedPoiId: 'b' }))
    expect(observing.step).toBe('narration')
    expect(observing.currentPoi?.title).toBe('B')
    expect(observing.nextPoi?.title).toBe('C')
    expect(observing.narration).toMatchObject({ title: 'B', text: 'B thuyết minh', isPlaying: true })

    expect(buildLiveSnapshot(info, view({ step: 'OBSERVING', currentPoiId: 'b', isHeld: true })).step).toBe('holding')
    expect(buildLiveSnapshot(info, view({ step: 'PREPARING_VIEW', currentPoiId: 'c' })).step).toBe('preparing_head')
    expect(buildLiveSnapshot(info, view({ step: 'RETURNING_TO_END' })).step).toBe('returning')
  })

  it('shows assistance over the step but keeps the position', () => {
    const s = buildLiveSnapshot(info, view({ step: 'OBSERVING', currentPoiId: 'a', needsAssistance: true }))
    expect(s.step).toBe('needs_assistance')
    expect(s.currentPoi?.title).toBe('A')
  })

  it('ignores progress outside RUNNING and maps terminal states', () => {
    expect(buildLiveSnapshot({ ...info, tourState: 'READY' }, view({ step: 'NAVIGATING', currentPoiId: 'a' })).step).toBe('scheduled_waiting')
    expect(buildLiveSnapshot({ ...info, tourState: 'CANCELLED' }, view(null)).tourState).toBe('Cancelled')
    expect(buildLiveSnapshot({ ...info, tourState: 'COMPLETED' }, view(null)).step).toBe('ended_completed')
  })

  it('tolerates a missing or malformed view', () => {
    expect(buildLiveSnapshot(info, null).pois).toEqual([])
    expect(buildLiveSnapshot(info, {} as StudentTourView).pois).toEqual([])
  })

  it('takes the next POI of a voting Tour from the server progress, not the StopOrder (ADR-0065)', () => {
    const progressed = (a: string, b: string, c: string) => ({ ...view({ step: 'OBSERVING', currentPoiId: 'a', lastArrivedPoiId: 'a' }),
      stops: [{ ...stop(1, 'a', 'A'), progress: a }, { ...stop(2, 'b', 'B'), progress: b }, { ...stop(3, 'c', 'C'), progress: c, lockReason: ' Đang sửa ' }] })
    const decided = buildLiveSnapshot(info, progressed('CURRENT', 'REMAINING', 'NEXT'))
    expect(decided.currentPoi?.title).toBe('A')
    expect(decided.nextPoi?.title).toBe('C')
    expect(decided.pois.map(p => p.progress)).toEqual(['CURRENT', 'REMAINING', 'NEXT'])
    expect(decided.pois[2].lockReason).toBe('Đang sửa')
    // Before the decision nothing is next, even though B follows A in StopOrder.
    expect(buildLiveSnapshot(info, progressed('CURRENT', 'REMAINING', 'REMAINING')).nextPoi).toBeUndefined()
    // An unknown progress value reads as none.
    expect(buildLiveSnapshot(info, progressed('LATER', 'LATER', 'LATER')).nextPoi?.title).toBe('B')
  })

  it('follows the POI the server re-chose when the target of a stopped leg is locked (ADR-0065)', () => {
    // The leg (and currentPoiId) still names C, which the Operator locked; the server marked B as NEXT.
    const leg = (b: string, c: string) => ({ ...view({ step: 'NAVIGATING', currentPoiId: 'c', lastArrivedPoiId: 'a' }),
      stops: [{ ...stop(1, 'a', 'A'), progress: 'VISITED' }, { ...stop(2, 'b', 'B'), progress: b }, { ...stop(3, 'c', 'C'), progress: c, lockReason: c === 'NEXT' ? null : 'Có lớp' }] })
    expect(buildLiveSnapshot(info, leg('REMAINING', 'NEXT')).nextPoi?.title).toBe('C')
    const rechosen = buildLiveSnapshot(info, leg('NEXT', 'REMAINING'))
    expect(rechosen.step).toBe('navigating')
    expect(rechosen.nextPoi?.title).toBe('B')
    expect(rechosen.pois[2]).toMatchObject({ progress: 'REMAINING', lockReason: 'Có lớp' })
    // Every POI ahead locked: nothing is next, not the locked leg target.
    expect(buildLiveSnapshot(info, leg('REMAINING', 'REMAINING')).nextPoi).toBeUndefined()
  })

  it('never plays a stored fallback address: the fallback video comes from the relay (ADR-0063)', () => {
    expect(buildLiveSnapshot({ ...info, tourState: 'RUNNING', hasFallbackVideo: true }, null).videoStreamUrl).toBe('')
  })
})

vi.mock('../../../api/client', async (actual) => ({
  ...await actual<typeof import('../../../api/client')>(),
  apiClient: vi.fn(),
}))

describe('narration clock', () => {
  afterEach(() => { vi.useRealTimers() })

  it('moves the narration start from the server clock to this browser clock', () => {
    const at = view({ step: 'OBSERVING', currentPoiId: 'b', narrationStartsAt: '2026-10-20T02:00:06Z' })
    // The server clock runs 4 s ahead of this browser.
    const s = buildLiveSnapshot(info, { ...at, clockOffsetMs: 4000 })
    expect(s.narration?.startsAt).toBe(Date.parse('2026-10-20T02:00:02Z'))
  })

  it('leaves the start unknown when an older server does not say', () => {
    const s = buildLiveSnapshot(info, view({ step: 'OBSERVING', currentPoiId: 'b' }))
    expect(s.narration?.startsAt).toBeUndefined()
  })

  it('works out how far the server clock is from this one around the request', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-10-20T02:00:00Z'))
    vi.mocked(apiClient).mockImplementation(async () => {
      vi.setSystemTime(Date.parse('2026-10-20T02:00:00.400Z')) // the answer takes 400 ms
      return { success: true, data: { stops: [], progress: null, serverTime: '2026-10-20T02:00:10.200Z' } }
    })
    const answer = await getStudentTourView('t')
    expect(answer?.clockOffsetMs).toBe(10000)
  })
})

describe('robot position and stop poses (ADR-0091)', () => {
  const robot = (over: Partial<ViewerRobotPosition> = {}): ViewerRobotPosition =>
    ({ pose: { x: 1, y: 2, yaw: 0 }, headYaw: null, stale: false, at: '2026-12-08T09:00:00Z', mapKey: 'map2-v1', ...over })
  const placedView = (mapKey: string | null): StudentTourView => ({
    ...view(null), mapKey, stops: [{ ...stop(1, 'a', 'A'), position: { x: 1, y: 1, yaw: 0 } }, { ...stop(2, 'b', 'B'), position: { x: 'bad' } }],
  })

  it('reads a pose only when x, y and yaw are all numbers', () => {
    expect(readMapPose({ x: 1.5, y: -2.25, yaw: 0.785 })).toEqual({ x: 1.5, y: -2.25, yaw: 0.785 })
    expect(readMapPose({ x: 1, y: 2 })).toBeNull()
    expect(readMapPose({ x: '1', y: 2, yaw: 0 })).toBeNull()
    expect(readMapPose(null)).toBeNull()
  })

  it('reads the robot position tolerantly; a missing pose or map key is no robot', () => {
    expect(readRobotPosition({ x: 7, y: 2, yaw: 0.5, headYaw: null, stale: false, at: 'T', mapKey: 'campus-f2' }))
      .toEqual({ pose: { x: 7, y: 2, yaw: 0.5 }, headYaw: null, stale: false, at: 'T', mapKey: 'campus-f2', plannedPath: null })
    expect(readRobotPosition({ x: 7, y: 2, yaw: 0.5, headYaw: 1.2, mapKey: 'm' })).toMatchObject({ headYaw: 1.2, stale: true })
    expect(readRobotPosition({ x: 7, y: 2, yaw: 0.5 })).toBeNull()
    expect(readRobotPosition(null)).toBeNull()
  })

  it('reads the robot Nav2 plan (ADR-0091 update) only as two or more finite points', () => {
    const at = (plannedPath: unknown) => readRobotPosition({ x: 7, y: 2, yaw: 0.5, mapKey: 'm', plannedPath })?.plannedPath
    expect(at([{ x: 1, y: 2 }, { x: 3, y: 4, extra: true }])).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }])
    expect(at([{ x: 1, y: 2 }, { x: 'bad', y: 4 }, { x: 5, y: 6 }])).toEqual([{ x: 1, y: 2 }, { x: 5, y: 6 }])
    expect(at([{ x: 1, y: 2 }])).toBeNull()
    expect(at(null)).toBeNull()
    expect(at(undefined)).toBeNull()
    expect(at({ x: 1, y: 2 })).toBeNull()
  })

  it('asks the Tour robot-position endpoint with the Student cookie, never the account token', async () => {
    vi.mocked(apiClient).mockResolvedValueOnce({ success: true, data: null })
    expect(await getStudentRobotPosition('t 1')).toBeNull()
    expect(vi.mocked(apiClient)).toHaveBeenLastCalledWith('/api/student/tours/t%201/robot-position',
      expect.objectContaining({ credentials: 'include', auth: false }))
  })

  it('keeps every stop pose that reads; a stop without one is not placed on any map', () => {
    const s = buildLiveSnapshot(info, placedView('map2-v1'))
    expect(s.mapKey).toBe('map2-v1')
    expect(s.pois[0].mapPose).toEqual({ x: 1, y: 1, yaw: 0 })
    expect(s.pois[1].mapPose).toBeUndefined()
  })

  it('draws the robot on the scanned map (ADR-0099) only when it reports the map the route runs on', () => {
    expect(robotOnRouteMap(robot(), 'map2-v1')).toEqual(robot())
    expect(robotOnRouteMap(robot({ stale: true }), 'map2-v1')?.stale).toBe(true)
    expect(robotOnRouteMap(robot({ mapKey: 'map2-v2' }), 'map2-v1')).toBeNull()
    expect(robotOnRouteMap(robot(), null)).toBeNull()
    expect(robotOnRouteMap(null, 'map2-v1')).toBeNull()
  })
})

describe('the scanned map of /view (ADR-0099)', () => {
  const sha = 'AB'.repeat(32)
  const meta = { width: 40, height: 30, resolution: 0.05, originX: -1, originY: -2.5, originYaw: 0.1, negate: false,
    occupiedThreshold: 0.65, freeThreshold: 0.196, sha256: sha }

  it('reads the map settings, with the hash in lower case', () => {
    expect(readScanMap(meta)).toEqual({ width: 40, height: 30, resolution: 0.05, origin: [-1, -2.5, 0.1], negate: false,
      occupiedThreshold: 0.65, freeThreshold: 0.196, sha256: 'ab'.repeat(32) })
  })

  it('treats anything incomplete or impossible as no map', () => {
    expect(readScanMap(null)).toBeNull()
    expect(readScanMap(undefined)).toBeNull()
    expect(readScanMap({ ...meta, width: 0 })).toBeNull()
    expect(readScanMap({ ...meta, height: 2.5 })).toBeNull()
    expect(readScanMap({ ...meta, resolution: 0 })).toBeNull()
    expect(readScanMap({ ...meta, originX: '1' })).toBeNull()
    expect(readScanMap({ ...meta, originYaw: Number.NaN })).toBeNull()
    expect(readScanMap({ ...meta, negate: 0 })).toBeNull()
    expect(readScanMap({ ...meta, occupiedThreshold: 1.2 })).toBeNull()
    expect(readScanMap({ ...meta, freeThreshold: 0.7 })).toBeNull()
    expect(readScanMap({ ...meta, sha256: 'abc' })).toBeNull()
  })

  it('puts the map on the live snapshot, and none for a legacy Tour', () => {
    expect(buildLiveSnapshot(info, { ...view(null), map: meta }).scanMap?.sha256).toBe('ab'.repeat(32))
    expect(buildLiveSnapshot(info, view(null)).scanMap).toBeNull()
    expect(buildLiveSnapshot({ ...info, tourState: 'COMPLETED' }, { ...view(null), map: meta }).scanMap).not.toBeNull()
  })
})

describe('playableAudioUrl', () => {
  it('sends the server voice path to the API and leaves any other file as it is', () => {
    expect(playableAudioUrl('/api/narration-audio/abc')).toMatch(/\/api\/narration-audio\/abc$/)
    expect(playableAudioUrl('/audio/lib.mp3')).toBe('/audio/lib.mp3')
    expect(playableAudioUrl('https://cdn.example.edu/a.mp3')).toBe('https://cdn.example.edu/a.mp3')
    expect(playableAudioUrl(null)).toBeUndefined()
  })
})

describe('the 3D model of /view (ADR-0100)', () => {
  const model = { url: 'https://res.cloudinary.com/demo/raw/upload/v1/tang-2.glb', theta: 0.3, scale: 1.02, x0: 4, y0: -1.5, fitMethod: 'LANDMARKS' }

  it('reads the model address and its fit, and passes it to the live snapshot', () => {
    const read = { url: model.url, theta: 0.3, scale: 1.02, x0: 4, y0: -1.5, z0: 0 }
    expect(readTwinModel(model)).toEqual(read)
    // v1.43: the scan's height on the model; a server without it, or a bad value, is the floor.
    expect(readTwinModel({ ...model, z0: 1.2 })).toEqual({ ...read, z0: 1.2 })
    expect(readTwinModel({ ...model, z0: 'x' })).toEqual(read)
    expect(buildLiveSnapshot(info, { ...view(null), model }).model).toEqual(read)
    expect(buildLiveSnapshot(info, view(null)).model).toBeNull()
  })

  it('treats a model without an https address or a whole fit as none', () => {
    for (const raw of [null, undefined, 'x', { ...model, url: 'http://example.com/a.glb' }, { ...model, url: '' }, { ...model, theta: null },
      { ...model, scale: 0 }, { ...model, x0: Number.NaN }, { ...model, y0: '1' }]) {
      expect(readTwinModel(raw)).toBeNull()
    }
  })
})
