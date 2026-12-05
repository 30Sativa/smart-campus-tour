import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../../api/client'
import { buildLiveSnapshot, getStudentTourView, playableAudioUrl, type StudentTourInfo, type StudentTourProgress, type StudentTourView } from './student-tour-view'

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

describe('playableAudioUrl', () => {
  it('sends the server voice path to the API and leaves any other file as it is', () => {
    expect(playableAudioUrl('/api/narration-audio/abc')).toMatch(/\/api\/narration-audio\/abc$/)
    expect(playableAudioUrl('/audio/lib.mp3')).toBe('/audio/lib.mp3')
    expect(playableAudioUrl('https://cdn.example.edu/a.mp3')).toBe('https://cdn.example.edu/a.mp3')
    expect(playableAudioUrl(null)).toBeUndefined()
  })
})
