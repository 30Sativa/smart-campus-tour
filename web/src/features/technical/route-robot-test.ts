import { ApiError } from '../../api/client'
import type { StatusTone } from '../../components/ui/status-tone'
import { formatTime } from '../../components/ui/date-time'
import type { RouteRobotTestAbortReason, RouteRobotTestFailedStop, RouteRobotTestLegView, RouteRobotTestRunStatus, RouteRobotTestRunView } from './api/route-tests'

/** The 409 codes of a robot route test start, each also a `blockerCode` of the revision's run list. */
export const ROUTE_TEST_BLOCKER_CODES = ['ROUTE_ALREADY_PASSED', 'ROUTE_RETURNED', 'POI_NOT_VERIFIED', 'NO_READY_ROBOT', 'NAV_OFF', 'ROBOT_HELD_FOR_TOUR', 'ROBOT_BUSY', 'NOT_LOCALIZED'] as const

export const isRouteTestBlockerCode = (code: string | null): boolean =>
  code !== null && (ROUTE_TEST_BLOCKER_CODES as readonly string[]).includes(code)

/** "0,12": meters with two decimals and the Vietnamese decimal comma; `-` when not measured. */
export const formatMeters = (value: number | null | undefined) => (value == null ? '-' : value.toFixed(2).replace('.', ','))

/** A node as people read it: the server's name, else what `S` and `CURRENT` stand for. */
export function routeNodeName(node: string, name: string | null | undefined) {
  if (name?.trim()) return name.trim()
  if (node === 'S') return 'Điểm xuất phát'
  if (node === 'CURRENT') return 'Vị trí hiện tại'
  return 'POI'
}

export function runStatusBadge(status: RouteRobotTestRunStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'Queued': return { label: 'Đang chờ', tone: 'muted' }
    case 'Running': return { label: 'Đang chạy', tone: 'info' }
    case 'Passed': return { label: 'Đạt', tone: 'ok' }
    case 'Failed': return { label: 'Không đạt', tone: 'danger' }
    case 'Aborted': return { label: 'Đã dừng', tone: 'warn' }
    case 'TimedOut': return { label: 'Quá giờ', tone: 'danger' }
    case 'Cancelled': return { label: 'Đã hủy', tone: 'muted' }
  }
}

/** Why a heavy error stopped the run (schema v1.41), in the words of the panel. */
export function abortReasonText(reason: RouteRobotTestAbortReason | null | undefined) {
  switch (reason) {
    case 'TIMEOUT': return 'quá giờ'
    case 'DISCONNECTED': return 'mất kết nối'
    case 'CANCELLED': return 'đã hủy'
    case 'ESTOP': return 'e-stop'
    default: return 'lỗi không xác định'
  }
}

/** The light errors of a run, in leg order; a run from before v1.41 has no list and counts none. */
export const failedStopsOf = (run: Pick<RouteRobotTestRunView, 'failedStops'>): RouteRobotTestFailedStop[] =>
  [...(run.failedStops ?? [])].sort((a, b) => a.legIndex - b.legIndex)

/** "lệch · 0,90 m" for a point reached off the threshold, "không tới được" when Nav2 could not get there. */
export function failedStopReasonText(stop: Pick<RouteRobotTestFailedStop, 'reason' | 'offsetM'>) {
  return stop.reason === 'DEVIATED' ? `lệch · ${formatMeters(stop.offsetM)} m` : 'không tới được'
}

/** History's result column: Đạt, Không đạt (N điểm lỗi), Đã dừng (lý do). */
export function runResultText(run: Pick<RouteRobotTestRunView, 'status' | 'abortReason' | 'failedStops'>) {
  const badge = runStatusBadge(run.status)
  if (run.status === 'Failed') {
    const count = failedStopsOf(run).length
    return count ? `${badge.label} (${count} điểm lỗi)` : badge.label
  }
  if (run.status === 'Aborted') return `${badge.label} (${abortReasonText(run.abortReason)})`
  return badge.label
}

/** The run's own reason when the server gave one, else what its legs show. Never a raw code. */
export function runFailureReason(run: Pick<RouteRobotTestRunView, 'status' | 'failureMessage' | 'legs'>) {
  if (run.failureMessage?.trim()) return run.failureMessage.trim()
  const deviated = run.legs.find(leg => leg.status === 'Deviated')
  if (deviated) return `lệch quá ngưỡng ở ${routeNodeName(deviated.toNode, deviated.toName)} (${formatMeters(deviated.distanceErrorM)} m)`
  const failed = run.legs.find(leg => leg.status === 'Failed')
  if (failed) return `robot không tới được ${routeNodeName(failed.toNode, failed.toName)}`
  return run.status === 'TimedOut' ? 'quá thời gian chờ robot tới điểm' : 'lỗi không xác định'
}

/** One leg's state on the point sequence. "Đã tới" shows the distance only, never the angle. */
/**
 * One leg's state on the point sequence: ✓ reached, ✕ deviated or not reached (the robot drove on from there), in
 * progress, not driven yet. "Đã tới" shows the distance only, never the angle. The leg a heavy error stopped the run on
 * carries the run's own reason.
 */
export function legStateText(leg: RouteRobotTestLegView, run: Pick<RouteRobotTestRunView, 'failureMessage' | 'status' | 'currentLegIndex' | 'abortReason'>): { label: string; tone: StatusTone } {
  switch (leg.status) {
    case 'Pending': return { label: 'Chưa đi', tone: 'muted' }
    case 'Running': return { label: 'Đang đi', tone: 'info' }
    case 'Arrived': return { label: leg.distanceErrorM == null ? '✓ Đã tới' : `✓ Đã tới · lệch ${formatMeters(leg.distanceErrorM)} m`, tone: 'ok' }
    case 'Deviated': return { label: `✕ lệch · ${formatMeters(leg.distanceErrorM)} m`, tone: 'danger' }
    case 'Failed':
      if (run.status === 'Aborted' && leg.legIndex === run.currentLegIndex) return { label: `Dừng: ${abortReasonText(run.abortReason)}`, tone: 'danger' }
      if (run.status === 'Failed' || run.status === 'TimedOut' || run.status === 'Cancelled') {
        // A run ended before v1.41 stopped on its failed leg; its message is the reason.
        if (!leg.failureCode) return { label: `Thất bại: ${run.failureMessage?.trim() || 'robot không tới được điểm này'}`, tone: 'danger' }
      }
      return { label: '✕ không tới được', tone: 'danger' }
  }
}

/** The leg the robot is on: the one the server marks running, else the run's current index. */
const currentLeg = (run: Pick<RouteRobotTestRunView, 'legs' | 'currentLegIndex'>) =>
  run.legs.find(leg => leg.status === 'Running') ?? run.legs.find(leg => leg.legIndex === run.currentLegIndex)

/**
 * The run in one line. A running run counts scored legs only, so the approach leg to the start point is not
 * "Chặng 1": "Chặng 3/6 · đang đi B → C", or "Đang về điểm xuất phát" while on the approach leg.
 */
export function runSummaryText(run: RouteRobotTestRunView) {
  switch (run.status) {
    case 'Queued': return 'Đang chờ robot nhận lệnh'
    case 'Running': {
      const leg = currentLeg(run)
      if (!leg) return 'Đang chạy'
      if (leg.isApproach) return 'Đang về điểm xuất phát'
      const scored = sortedLegs(run).filter(item => !item.isApproach)
      return `Chặng ${scored.indexOf(leg) + 1}/${scored.length} · đang đi ${routeNodeName(leg.fromNode, leg.fromName)} → ${routeNodeName(leg.toNode, leg.toName)}`
    }
    case 'Passed': return `Tuyến PASS lúc ${formatTime(run.finishedAt)} bởi ${run.startedByName?.trim() || 'Technical Staff'}`
    case 'Failed': {
      const count = failedStopsOf(run).length
      return count ? `Tuyến chưa đạt · ${count} điểm lỗi` : `Tuyến FAIL: ${runFailureReason(run)}`
    }
    case 'Aborted': return `Lần chạy đã dừng · ${abortReasonText(run.abortReason)}`
    case 'TimedOut': return `Tuyến FAIL: ${runFailureReason(run)}`
    case 'Cancelled': return 'Đã hủy lần chạy này'
  }
}

export const sortedLegs = (run: Pick<RouteRobotTestRunView, 'legs'>) => [...run.legs].sort((a, b) => a.legIndex - b.legIndex)

/** The largest measured distance of the scored legs, for the history table; the approach leg is not part of the test. */
export function largestDeviation(run: Pick<RouteRobotTestRunView, 'legs'>): number | null {
  const measured = run.legs.filter(leg => !leg.isApproach && leg.distanceErrorM != null).map(leg => leg.distanceErrorM as number)
  return measured.length ? Math.max(...measured) : null
}

/** Why the run cannot start, in Vietnamese. The server's sentence wins, except for POI_NOT_VERIFIED, whose POIs are listed below it. */
export function routeTestBlockerText(code: string | null, message: string | null, mapLabel: string | null) {
  if (code === 'POI_NOT_VERIFIED') return 'Còn POI của tuyến chưa kiểm chứng đạt. Kiểm chứng các POI này trước khi chạy thử tuyến:'
  if (message?.trim()) return message.trim().replace(/chưa bật Nav2/gi, 'chưa bật dẫn đường')
  switch (code) {
    case 'ROUTE_ALREADY_PASSED': return 'Phiên bản tuyến này đã đạt, không cần chạy thử lại.'
    case 'ROUTE_RETURNED': return 'Tuyến đã bị trả lại cho Staff nên không chạy thử được. Chờ Staff sửa và gửi phiên bản mới.'
    case 'NO_READY_ROBOT': return `Chưa có robot sẵn sàng trên ${mapLabel ?? 'bản đồ của tuyến'}.`
    case 'NAV_OFF': return 'Robot chưa bật dẫn đường.'
    case 'ROBOT_HELD_FOR_TOUR': return 'Robot đang được giữ cho một Tour, chưa chạy thử được.'
    case 'ROBOT_BUSY': return 'Robot đang bận chạy lệnh khác.'
    case 'NOT_LOCALIZED': return 'Robot chưa có vị trí trên bản đồ. Đặt vị trí ban đầu cho robot rồi chạy lại.'
    default: return 'Chưa thể chạy thử lúc này.'
  }
}

type RefusalBody = { message?: unknown; errors?: { blockers?: unknown } }

function refusalBody(error: unknown): RefusalBody | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try { return JSON.parse(error.body) as RefusalBody } catch { return null }
}

/** The refusal's own sentence, or null so the fixed text is used (never "API request failed"). */
export function refusalMessage(error: unknown): string | null {
  const message = refusalBody(error)?.message
  return typeof message === 'string' && message.trim() ? message.trim() : null
}

/** POI_NOT_VERIFIED names its POIs in `errors.blockers`, as names or as `{ message }` items. */
export function refusalPoiNames(error: unknown): string[] {
  const blockers = refusalBody(error)?.errors?.blockers
  if (!Array.isArray(blockers)) return []
  return blockers.flatMap((item: unknown) => {
    if (typeof item === 'string') return item.trim() ? [item.trim()] : []
    if (typeof item === 'object' && item !== null && 'message' in item && typeof item.message === 'string' && item.message.trim()) return [item.message.trim()]
    return []
  })
}
