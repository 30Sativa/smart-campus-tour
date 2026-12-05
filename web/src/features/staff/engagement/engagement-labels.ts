import { formatMinutesSeconds } from '../../../components/ui/date-time'
import type { AudienceSegment, EngagementSignal, EngagementTourOutcome, PoiEngagement, StopEngagement, TourTimelineEvent } from './engagement-api'

export const ROW_TYPE_LABEL: Record<string, string> = {
  INDIVIDUAL: 'Lời mời cá nhân',
  SHARED_VIEWING: 'Phòng xem chung',
}

export const STOP_OUTCOME_LABEL: Record<StopEngagement['outcome'], string> = {
  VISITED: 'Đã đến',
  SKIPPED: 'Đã bỏ qua',
  NOT_REACHED: 'Chưa đến',
}

export const TOUR_OUTCOME_META: Record<EngagementTourOutcome, { label: string; tone: 'good' | 'warn' | 'muted' | 'info' }> = {
  COMPLETED: { label: 'Hoàn thành', tone: 'good' },
  ENDED_EARLY: { label: 'Kết thúc sớm', tone: 'warn' },
  CANCELLED_BEFORE_START: { label: 'Đã hủy trước giờ chạy', tone: 'muted' },
  RUNNING: { label: 'Đang diễn ra', tone: 'info' },
  UPCOMING: { label: 'Chưa bắt đầu', tone: 'muted' },
}

export function deriveTourOutcome(state: string, startedAt: string | null | undefined, outcomeKind?: string): EngagementTourOutcome {
  if (outcomeKind && outcomeKind in TOUR_OUTCOME_META) return outcomeKind as EngagementTourOutcome
  if (state === 'COMPLETED' || state === 'ENDED') return 'COMPLETED'
  if (state === 'CANCELLED') return startedAt ? 'ENDED_EARLY' : 'CANCELLED_BEFORE_START'
  if (state === 'RUNNING') return 'RUNNING'
  return 'UPCOMING'
}

export type SignalActionKind = 'narration' | 'dwell' | 'route' | 'poi'

/** A short tag, its transparent triggering rule (FR-71), and what Staff should consider reviewing in Workflow A. */
export const SIGNAL: Record<EngagementSignal, {
  label: string
  tone: 'info' | 'warn' | 'good'
  rule: string
  advice: string
  actionKind: SignalActionKind
}> = {
  MOST_QUESTIONS: {
    label: 'Được hỏi nhiều nhất',
    tone: 'info',
    rule: 'Điểm có số câu hỏi (hoặc câu hỏi/lượt đến) cao nhất và có ít nhất 2 câu hỏi.',
    advice: 'Người xem đặt nhiều câu hỏi tại đây (có thể do quan tâm hoặc thuyết minh chưa đủ rõ): xem xét bổ sung thuyết minh hoặc điều chỉnh thời gian dừng.',
    actionKind: 'narration',
  },
  MOST_LEFT: {
    label: 'Nhiều người rời nhất',
    tone: 'warn',
    rule: 'Điểm có số lượt rời buổi cao nhất, ít nhất 2 lượt và chiếm từ 20% số dòng đã vào xem trở lên.',
    advice: 'Tỷ lệ rời buổi cao tại điểm này: rà soát nội dung thuyết minh, thời lượng dừng và chất lượng trải nghiệm.',
    actionKind: 'narration',
  },
  MOST_VOTED: {
    label: 'Được bầu nhiều nhất',
    tone: 'good',
    rule: 'Điểm nhận nhiều phiếu bầu làm điểm tiếp theo nhất và có ít nhất 2 phiếu.',
    advice: 'Người xem ưu tiên chọn điểm này: cân nhắc giữ vị trí nổi bật hoặc sắp xếp lên sớm hơn trong tuyến.',
    actionKind: 'route',
  },
  OVER_DWELL: {
    label: 'Dừng lâu hơn kế hoạch',
    tone: 'warn',
    rule: 'Thời gian dừng thực tế từ 1,5 lần trở lên và lâu hơn ít nhất 1 phút so với thời gian dừng kế hoạch.',
    advice: 'Thời gian dừng thực tế vượt đáng kể kế hoạch: xem xét cập nhật Thời gian dừng dự kiến trong tuyến cho sát thực tế.',
    actionKind: 'dwell',
  },
  SHORT_DWELL: {
    label: 'Rời sớm hơn kế hoạch',
    tone: 'info',
    rule: 'Robot rời điểm trước khi đạt 50% thời gian dừng dự kiến.',
    advice: 'Thời gian dừng thực tế ngắn hơn nửa dự kiến: xem xét rút ngắn Thời gian dừng dự kiến hoặc rà soát nhịp thuyết minh.',
    actionKind: 'dwell',
  },
  SKIPPED: {
    label: 'Bị bỏ qua',
    tone: 'warn',
    rule: 'Điểm bị bỏ qua trong buổi (ở tổng quan theo kỳ: bị bỏ qua ở từ 50% số buổi trở lên).',
    advice: 'Điểm này bị bỏ qua: kiểm tra nguyên nhân vận hành hoặc cân nhắc điều chỉnh lại cấu trúc tuyến.',
    actionKind: 'route',
  },
  NO_QUESTIONS: {
    label: 'Chưa có câu hỏi',
    tone: 'info',
    rule: 'Đã được ghé thăm ít nhất 2 lần trong kỳ nhưng chưa ghi nhận câu hỏi AI nào.',
    advice: 'Chưa ghi nhận câu hỏi (không đồng nghĩa người xem không quan tâm, có thể thuyết minh đã đủ rõ): cân nhắc thêm câu gợi mở nếu muốn tăng tương tác.',
    actionKind: 'narration',
  },
}

export const SIGNAL_TONE_CLASS: Record<'info' | 'warn' | 'good' | 'muted', string> = {
  info: 'border-[#cfe0ee] bg-[#f2f8fc] text-[#235b80]',
  warn: 'border-[#f3d9a8] bg-[#fff8eb] text-[#8a5a00]',
  good: 'border-[#bfe3d2] bg-[#effaf4] text-[#1f6b49]',
  muted: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]',
}

export const VOTE_REASON_LABEL: Record<string, string> = {
  VOTE: 'theo đa số phiếu bầu',
  TIE_DEFAULT: 'hòa phiếu, chọn theo thứ tự tuyến',
  NO_VOTES: 'không có phiếu, chọn theo thứ tự tuyến',
  SINGLE_CANDIDATE: 'chỉ còn 1 điểm khả dụng',
  LOCKED_FALLBACK: 'chọn lại sau khi khóa điểm',
}

export function timelineEventText(event: TourTimelineEvent): { title: string; detail?: string } {
  const stop = event.stopName ? ` ${event.stopName}` : ''
  switch (event.type) {
    case 'TOUR_STARTED':
      return { title: 'Bắt đầu Tour', detail: event.note ?? undefined }
    case 'TOUR_DEPARTED':
      return { title: 'Robot bắt đầu di chuyển chặng đầu tiên' }
    case 'STOP_ARRIVED':
      return { title: `Robot đến điểm${stop}` }
    case 'BALLOT_OPENED':
      return { title: `Mở bình chọn điểm tiếp theo tại${stop}` }
    case 'NEXT_STOP_CHOSEN': {
      const reason = event.reasonCode ? VOTE_REASON_LABEL[event.reasonCode] : undefined
      const votes = event.votes != null && event.votes > 0 ? `${event.votes} phiếu` : undefined
      const detail = [votes, reason].filter(Boolean).join(', ')
      return { title: `Chốt điểm tiếp theo:${stop || ' điểm kế tiếp'}`, detail: detail || undefined }
    }
    case 'STOP_SKIPPED':
      return { title: `Bỏ qua điểm${stop}`, detail: event.note ?? undefined }
    case 'STOP_LOCKED':
      return { title: `Khóa điểm${stop}`, detail: event.note ?? undefined }
    case 'STOP_UNLOCKED':
      return { title: `Mở khóa điểm${stop}`, detail: event.note ?? undefined }
    case 'TOUR_PAUSED':
      return { title: 'Tạm dừng di chuyển', detail: event.note ?? undefined }
    case 'VIDEO_FALLBACK_STARTED':
      return { title: 'Chuyển sang video dự phòng', detail: event.note ?? undefined }
    case 'VIDEO_LIVE_RESTORED':
      return { title: 'Khôi phục hình ảnh trực tiếp', detail: event.note ?? undefined }
    case 'LEG_FAILED':
    case 'LEG_REJECTED':
      return { title: `Sự cố chặng di chuyển${stop ? ` tới${stop}` : ''}`, detail: event.note ?? undefined }
    case 'COMMAND_EXPIRED':
      return { title: 'Lệnh di chuyển quá hạn phản hồi', detail: event.note ?? undefined }
    case 'COMMAND_UNKNOWN':
      return { title: 'Trạng thái lệnh không xác định, cần đối soát', detail: event.note ?? undefined }
    case 'TOUR_BACKEND_RESTARTED':
      return { title: 'Hệ thống khởi động lại trong lúc Tour chạy', detail: event.note ?? undefined }
    case 'LEG_RETRIED':
      return { title: `Thử lại chặng di chuyển${stop ? ` tới${stop}` : ''}`, detail: event.note ?? undefined }
    case 'COMMAND_RECONCILED':
      return { title: 'Đã đối soát trạng thái lệnh robot', detail: event.note ?? undefined }
    case 'TOUR_COMPLETED':
      return { title: 'Hoàn thành Tour' }
    case 'TOUR_ENDED_EARLY':
      return { title: 'Kết thúc Tour sớm', detail: event.note ?? undefined }
    default:
      return { title: 'Sự kiện vận hành', detail: event.note ?? undefined }
  }
}

/** "62%" or "-" when nothing was measured. */
export function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '-'
}

/** The rate as a percentage, or "-". */
export function rate(value: number | null | undefined): string {
  return value == null ? '-' : `${Math.round(value * 100)}%`
}

/** A count with one decimal at most, in Vietnamese notation: 1,5. */
export function decimal(value: number | null | undefined): string {
  if (value == null) return '-'
  return (Math.round(value * 10) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
}

/** "+3 phút", "-45 giây", "Đúng kế hoạch" (0s), or "-" when unmeasured. */
export function formatSignedDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '-'
  const rounded = Math.round(seconds)
  if (rounded === 0) return 'Đúng kế hoạch'
  const sign = rounded > 0 ? '+' : '-'
  return `${sign}${formatMinutesSeconds(Math.abs(rounded))}`
}

export function sortedAudience(audience: AudienceSegment[]): AudienceSegment[] {
  const order = ['INDIVIDUAL', 'SHARED_VIEWING']
  return [...audience].sort((a, b) => (order.indexOf(a.rowType) + 1 || 99) - (order.indexOf(b.rowType) + 1 || 99))
}

export type WorkflowActionLink = { label: string; to: string }

export type ActionableInsightItem = {
  poiId: string
  poi: string
  signal: EngagementSignal
  rule: string
  advice: string
  evidence: string
  links: WorkflowActionLink[]
}

const SIGNAL_WEIGHT: Record<EngagementSignal, number> = {
  MOST_LEFT: 0, SKIPPED: 1, MOST_QUESTIONS: 2, OVER_DWELL: 3, NO_QUESTIONS: 4, SHORT_DWELL: 5, MOST_VOTED: 6,
}

function linksForSignal(poiId: string, signal: EngagementSignal, routeId?: string | null, routeRevisionId?: string | null, routeCount = 1): WorkflowActionLink[] {
  const poiDetails: WorkflowActionLink = { label: 'Chi tiết POI', to: `/staff/manage/pois/${poiId}` }
  const narration: WorkflowActionLink = { label: 'Xem thuyết minh', to: `/staff/manage/pois/${poiId}?tab=thuyet-minh` }
  const multiRoute = routeCount > 1
  const routeUrl = routeId
    ? `/staff/manage/routes/${routeId}${routeRevisionId ? `?revisionId=${encodeURIComponent(routeRevisionId)}` : ''}`
    : '/staff/manage/routes'
  const dwellLinks: WorkflowActionLink[] = multiRoute && routeId
    ? [{ label: 'Xem tuyến gần nhất', to: routeUrl }, { label: 'Danh mục tuyến', to: '/staff/manage/routes' }]
    : [{ label: routeId ? 'Xem thời gian dừng & tuyến' : 'Danh mục tuyến', to: routeUrl }]
  const routeLinks: WorkflowActionLink[] = multiRoute && routeId
    ? [{ label: 'Xem tuyến gần nhất', to: routeUrl }, { label: 'Danh mục tuyến', to: '/staff/manage/routes' }]
    : [{ label: routeId ? 'Xem chi tiết tuyến' : 'Danh mục tuyến', to: routeUrl }]

  switch (SIGNAL[signal].actionKind) {
    case 'narration':
      return [narration, poiDetails, ...(routeId ? routeLinks : [])]
    case 'dwell':
      return [...dwellLinks, poiDetails]
    case 'route':
      return [...routeLinks, poiDetails]
    default:
      return [poiDetails, narration]
  }
}

function poiEvidence(poi: PoiEngagement, signal: EngagementSignal): string {
  switch (signal) {
    case 'MOST_QUESTIONS':
      return `${poi.questions} câu hỏi qua ${poi.visits} lượt đến (${decimal(poi.questionsPerVisit)} câu/lượt).`
    case 'MOST_LEFT':
      return `${poi.viewersLeft} lượt rời buổi tại điểm này${poi.dropOffRate != null ? ` (${rate(poi.dropOffRate)} dòng đã vào)` : ''}.`
    case 'MOST_VOTED':
      return `${poi.votesReceived} phiếu bầu chọn điểm này làm điểm tiếp theo.`
    case 'OVER_DWELL':
    case 'SHORT_DWELL':
      return `Trung bình ${formatMinutesSeconds(poi.averageDwellSeconds)} so với kế hoạch ${formatMinutesSeconds(poi.averagePlannedDwellSeconds)} (${formatSignedDuration(poi.averageDwellDifferenceSeconds)}).`
    case 'SKIPPED':
      return `Bị bỏ qua ${poi.skips}/${poi.tours} buổi (${rate(poi.skipRate)}).`
    case 'NO_QUESTIONS':
      return `Đã ghé thăm ${poi.visits} lượt trong kỳ nhưng chưa có câu hỏi nào.`
  }
}

function stopEvidence(stop: StopEngagement, signal: EngagementSignal): string {
  switch (signal) {
    case 'MOST_QUESTIONS':
      return `${stop.questions} câu hỏi tại điểm dừng này.`
    case 'MOST_LEFT':
      return `${stop.viewersLeft} lượt rời buổi khi robot dừng tại điểm này.`
    case 'MOST_VOTED':
      return `${stop.votesReceived} phiếu bầu chọn điểm này.`
    case 'OVER_DWELL':
    case 'SHORT_DWELL':
      return `Thực tế ${formatMinutesSeconds(stop.actualDwellSeconds)} so với kế hoạch ${formatMinutesSeconds(stop.plannedDwellSeconds)} (${formatSignedDuration(stop.dwellDifferenceSeconds)}).`
    case 'SKIPPED':
      return 'Điểm này đã bị bỏ qua trong buổi tham quan.'
    case 'NO_QUESTIONS':
      return 'Không ghi nhận câu hỏi tại điểm dừng này.'
  }
}

/** One suggestion per POI and signal, strongest first, with Workflow A review links. */
export function suggestions(pois: PoiEngagement[]): ActionableInsightItem[] {
  return pois
    .flatMap(poi => poi.signals.map(signal => ({
      poiId: poi.poiId,
      poi: poi.name,
      signal,
      rule: SIGNAL[signal].rule,
      advice: SIGNAL[signal].advice,
      evidence: poiEvidence(poi, signal),
      links: linksForSignal(poi.poiId, signal, poi.latestRouteId, undefined, poi.routeCount ?? 1),
    })))
    .sort((a, b) => SIGNAL_WEIGHT[a.signal] - SIGNAL_WEIGHT[b.signal] || a.poi.localeCompare(b.poi, 'vi'))
}

/** One suggestion per stop and signal for an individual Tour report, with Workflow A review links. */
export function stopSuggestions(stops: StopEngagement[], routeId?: string | null, routeRevisionId?: string | null): ActionableInsightItem[] {
  return stops
    .flatMap(stop => stop.signals.map(signal => ({
      poiId: stop.poiId,
      poi: stop.name,
      signal,
      rule: SIGNAL[signal].rule,
      advice: SIGNAL[signal].advice,
      evidence: stopEvidence(stop, signal),
      links: linksForSignal(stop.poiId, signal, routeId, routeRevisionId),
    })))
    .sort((a, b) => SIGNAL_WEIGHT[a.signal] - SIGNAL_WEIGHT[b.signal] || a.poi.localeCompare(b.poi, 'vi'))
}
