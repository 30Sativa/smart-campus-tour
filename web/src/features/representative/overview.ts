import type { RegistrationSummary, RepresentativeTour } from './api/types'
import { campusDateKey, formatTime } from '../../components/ui/date-time'
import { formatDateTime, isClosedRegistration, isReviewExpired } from './rep-format'
import { registrationClosesAt } from './registration-deadline'

const DAY = 24 * 60 * 60 * 1000
const startOf = (registration: RegistrationSummary) => Date.parse(registration.tourScheduledStartAt)
const byStart = (a: RegistrationSummary, b: RegistrationSummary) => startOf(a) - startOf(b)

export type OverviewTodo = { kind: 'fix' | 'soon'; registration: RegistrationSummary }

/**
 * "Cần bạn xử lý" on the overview, from the complete active list: refusals the Representative can still answer
 * (the Tour still takes changes and the refusal is not the T-24h expiry), then approved visits starting within
 * 24 hours. Waiting for review is not a task; the server decides on the record whether a resubmission is allowed.
 */
export function overviewTodos(active: readonly RegistrationSummary[], now = Date.now()): OverviewTodo[] {
  const fix = active.filter(r => r.state === 'REJECTED' && r.tourState === 'SCHEDULED' && !isReviewExpired(r)).sort(byStart)
  const soon = active.filter(r => r.state === 'APPROVED' && (r.tourState === 'SCHEDULED' || r.tourState === 'READY')
    && startOf(r) > now && startOf(r) - now <= DAY).sort(byStart)
  return [...fix.map(registration => ({ kind: 'fix' as const, registration })), ...soon.map(registration => ({ kind: 'soon' as const, registration }))]
}

/**
 * "Lịch tham quan của trường": open registrations whose visit is running or still ahead, earliest first. A closed
 * registration belongs to "Đã kết thúc gần đây" only, so one record never shows in both lists.
 */
export function upcomingAgenda(active: readonly RegistrationSummary[], now = Date.now()): RegistrationSummary[] {
  return active.filter(r => !isClosedRegistration(r) && (r.tourState === 'RUNNING' || (r.tourState !== 'COMPLETED' && startOf(r) > now))).sort(byStart)
}

/** Recently changed registrations that are over: closed (cancelled, expired, refused for good) or of a completed Tour. */
export function recentlyEnded(recent: readonly RegistrationSummary[]): RegistrationSummary[] {
  return recent.filter(r => isClosedRegistration(r) || r.tourState === 'COMPLETED')
}

/** Whole campus calendar days from today to an instant: 0 for today, 1 for tomorrow. */
export function campusDaysUntil(iso: string, now = Date.now()): number {
  const midnight = (value: string | number) => Date.parse(`${campusDateKey(value)}T00:00:00Z`)
  return Math.round((midnight(iso) - midnight(now)) / DAY)
}

/** "Hôm nay", "Ngày mai" or "Còn 6 ngày" until a visit. */
export function visitCountdown(iso: string, now = Date.now()): string {
  const days = campusDaysUntil(iso, now)
  return days <= 0 ? 'Hôm nay' : days === 1 ? 'Ngày mai' : `Còn ${days} ngày`
}

/** "14:30 hôm nay", "08:00 ngày mai", otherwise the full date and time. */
export function nearTime(iso: string, now = Date.now()): string {
  const days = campusDaysUntil(iso, now)
  return days === 0 ? `${formatTime(iso)} hôm nay` : days === 1 ? `${formatTime(iso)} ngày mai` : formatDateTime(iso)
}

/** When an open Tour stops taking new registrations; urgent within the last 24 hours. */
export function openTourDeadline(tour: Pick<RepresentativeTour, 'scheduledStartAt' | 'registrationClosesAt'>, now = Date.now()) {
  const closes = registrationClosesAt(tour)
  const left = closes.getTime() - now
  const urgent = left > 0 && left <= DAY
  return { urgent, text: urgent ? `Đóng đăng ký lúc ${nearTime(closes.toISOString(), now)}` : `Hạn đăng ký ${formatDateTime(closes.toISOString())}` }
}
