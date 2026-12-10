import type { StudentTourInfo, StudentTourView } from '../../src/features/student/invitation/student-tour-view'
import type { StudentAiAnswer } from '../../src/features/student/ai/student-ai-api'
import { at, NOW, ok, type Handler } from '../support/mock-api'

export const STUDENT_TOUR_ID = '6f1c2a90-4b7e-4c11-9a52-0d3e5f6a7b81'

export const runningTour: StudentTourInfo = {
  tourId: STUDENT_TOUR_ID,
  tourName: 'Tham quan Thư viện và Khu thực hành',
  tourState: 'RUNNING',
  scheduledStartAt: at(-20),
  invitationExpiresAt: at(240),
  rowType: 'INDIVIDUAL',
  // The e2e run has no relay (WebRTC); a fallback video would play only through it (ADR-0063).
  hasFallbackVideo: false,
}

export const runningView: StudentTourView = {
  stops: [
    { order: 1, poiId: 'poi-sanh', name: 'Sảnh chính', description: 'Nơi đón khách và quầy thông tin.', narrationText: 'Chào mừng các bạn tới sảnh chính của campus.', audioUrl: null, narrationSeconds: 40, dwellSeconds: 60 },
    { order: 2, poiId: 'poi-thu-vien', name: 'Thư viện', description: 'Không gian đọc sách bốn tầng.', narrationText: 'Thư viện mở cửa từ 7 giờ sáng tới 9 giờ tối, có khu tự học yên tĩnh.', audioUrl: null, narrationSeconds: 50, dwellSeconds: 90 },
    { order: 3, poiId: 'poi-lab', name: 'Khu thực hành', description: 'Phòng lab robot và điện tử.', narrationText: 'Đây là nơi sinh viên lắp ráp và thử robot.', audioUrl: null, narrationSeconds: 45, dwellSeconds: 90 },
  ],
  progress: { step: 'OBSERVING', currentPoiId: 'poi-thu-vien', lastArrivedPoiId: 'poi-thu-vien', needsAssistance: false, isHeld: false },
}

export const aiAnswer = (questionId: string): StudentAiAnswer => ({
  questionId,
  answer: 'Robot dùng cảm biến LiDAR để đo khoảng cách và một camera để quay hình buổi tham quan.',
  outOfScope: false,
  poi: { id: 'poi-thu-vien', name: 'Thư viện' },
  answeredAt: NOW.toISOString(),
})

const base = `/api/student/tours/${STUDENT_TOUR_ID}`

/** Not signed in yet: no Student cookie, and a wrong code is refused with 400. */
export const wrongCodeHandlers: Handler[] = [
  { method: 'POST', path: `${base}/session`, reply: { status: 401, json: { success: false, message: 'No session', data: null, errors: null } } },
  { method: 'POST', path: `${base}/join`, reply: { status: 400, json: { success: false, message: 'Invalid code', data: null, errors: null } } },
]

/** The first session check never answers. */
export const hangingSessionHandlers: Handler[] = [
  { method: 'POST', path: `${base}/session`, reply: { hang: true } },
]

export const runningHandlers: Handler[] = [
  { method: 'POST', path: `${base}/session`, reply: { json: ok(runningTour) } },
  { method: 'GET', path: `${base}/view`, reply: { json: ok(runningView) } },
  // No relay in e2e: the page may not watch the live stream, so the player shows its poster.
  { method: 'GET', path: `${base}/stream-access`, reply: { status: 409, json: { success: false, message: 'Stream not available', data: null, errors: { code: 'STREAM_NOT_AVAILABLE' } } } },
  {
    method: 'POST', path: `${base}/questions`,
    reply: (_route, _url, body) => ({ json: ok(aiAnswer((body as { questionId?: string })?.questionId ?? 'q-1')) }),
  },
]

/**
 * ADR-0091: the running Tour on map2-v1, the map the 3D campus model is fitted to. The stops sit on the robot's
 * recorded poses (`robot/robot_maps/poi_start.yaml`, `poi_01.yaml`, `poi_records/poi_02.yaml`).
 */
export const viewerTwinView: StudentTourView = {
  ...runningView,
  mapKey: 'map2-v1',
  stops: runningView.stops.map((stop, index) => ({
    ...stop, position: [{ x: -0.319, y: -0.535, yaw: 0.077 }, { x: 8.164, y: 7.965, yaw: -1.37 }, { x: 29.692, y: -5.439, yaw: 0 }][index],
  })),
}

/** The Tour's own robot between the first two stops, camera head turned left of its heading. */
export const viewerRobotPosition = { x: 4.2, y: 3.8, yaw: 0.8, headYaw: 1.6, stale: false, at: NOW.toISOString(), mapKey: 'map2-v1' }

export const viewerTwinHandlers: Handler[] = [
  ...runningHandlers.filter(handler => handler.path !== `${base}/view`),
  { method: 'GET', path: `${base}/view`, reply: { json: ok(viewerTwinView) } },
  { method: 'GET', path: `${base}/robot-position`, reply: { json: ok(viewerRobotPosition) } },
  { method: 'GET', path: `${base}/talk`, reply: { json: ok({ epoch: 'twin', lastSeq: 0, open: true, canSend: true, messages: [] }) } },
]

const viewerTwinPhase = (tourState: string, scheduledStartAt: string): Handler[] => [
  { method: 'POST', path: `${base}/session`, reply: { json: ok({ ...runningTour, tourState, scheduledStartAt }) } },
  { method: 'GET', path: `${base}/view`, reply: { json: ok({ ...viewerTwinView, progress: null }) } },
  { method: 'GET', path: `${base}/talk`, reply: { json: ok({ epoch: 'twin', lastSeq: 0, open: true, canSend: true, messages: [] }) } },
]

/** ADR-0091 around the Tour: the waiting room ten minutes before the start, and the end screen of a Tour that ran. */
export const viewerTwinWaitingHandlers = viewerTwinPhase('SCHEDULED', at(10))
export const viewerTwinEndedHandlers = viewerTwinPhase('COMPLETED', at(-90))

/** ADR-0065 at the second stop: the next-stop ballot is open, with this row not voted yet. */
/** A vote is kept for the scenario that made it, so the view read after it says the same. */
export function viewerTwinBallotHandlers(): Handler[] {
  let myVote: string | null = null
  // The page clock runs from NOW, and software WebGL makes a Twin scenario last well over a minute, so the ballot
  // closes far enough out that it is still taking votes when the scenario casts one.
  const ballot = () => ({
    stopVisitId: 'visit-2', open: true, closesAt: at(15), myVote, locked: [], decision: null, paused: false,
    candidates: [{ stopId: 'stop-3', poiId: 'poi-lab', name: 'Khu thực hành', votes: myVote ? 3 : 2 }],
  })
  return [
    ...viewerTwinHandlers.filter(handler => handler.path !== `${base}/view`),
    { method: 'GET', path: `${base}/view`, reply: () => ({ json: ok({ ...viewerTwinView, ballot: ballot() }) }) },
    { method: 'PUT', path: `${base}/vote`, reply: (_route, _url, body) => {
      myVote = (body as { stopId: string }).stopId
      return { json: ok(ballot()) }
    } },
  ]
}
