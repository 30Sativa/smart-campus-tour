import { useQuery } from '@tanstack/react-query'
import { toursApi } from '../../administration/tours/api/tours'
import { tourKeys } from '../../administration/tours/hooks'
import type { TourListQuery, TourSummary } from '../../administration/tours/types'
import { useRegistrationReviews, useStaffEmailChanges } from '../../administration/registrations/hooks'
import type { ReviewSummary, StaffEmailChange } from '../../administration/registrations/types'
import { formatDateTime, formatRelative } from '../../../components/ui/date-time'
import type { AttentionItem } from '../operations/attention'
import type { PendingReissueRequest, PendingResendRequest } from '../../registrations/invitations/api'
import { REQUEST_REASONS } from '../../registrations/invitations/reissue-request'
import { useStaffReissueRequests, useStaffResendRequests } from '../../registrations/invitations/use-reissue-requests'
import { RESEND_LIMIT } from '../../registrations/invitations/resend-request'

const HOUR = 3_600_000
/** BR-05: Staff review closes this long before a standard Tour (`TourSchedule.PendingDecisionClose`); a quick Tour has no such close. */
export const REVIEW_CLOSE_MS = 24 * HOUR
/** How far ahead the bell warns about a review close. */
export const CLOSING_WINDOW_MS = 24 * HOUR
/** Below this, a close or an email-change expiry is shown as urgent. */
export const URGENT_MS = 3 * HOUR
const CLOSING_SIZE = 50
const QUEUE = '/staff/manage/registrations/pending?sort=-submittedAt'
const review = (registrationId: string) => `/staff/manage/registrations/pending?review=${encodeURIComponent(registrationId)}`

export type RegistrationAttentionInput = {
  /** Live SUBMITTED total and the newest of them; null while unknown. */
  pendingTotal: number | null
  newest: ReviewSummary | undefined
  emailChanges: StaffEmailChange[]
  /** ADR-0086 new-code requests Staff can still review (`canReview`). */
  reissueRequests?: PendingReissueRequest[]
  /** ADR-0089 requests to resend an invitation Staff can still review (`canReview`). */
  resendRequests?: PendingResendRequest[]
  /** SUBMITTED registrations of standard Tours whose review closes inside the window. */
  closing: ReviewSummary[]
  now: number
}

const closesAt = (registration: ReviewSummary) => new Date(registration.tourScheduledStartAt).getTime() - REVIEW_CLOSE_MS

/**
 * What Staff has to decide about group registrations, one row per kind of work rather than one per registration:
 * registrations waiting, email-change requests waiting (urgent when one expires soon), new-code requests from
 * Representatives (urgent when their Tour starts within hours) and registrations whose review
 * closes within a day (urgent within hours). Built only from what the server returned.
 */
export function buildRegistrationAttention({ pendingTotal, newest, emailChanges, reissueRequests = [], resendRequests = [], closing, now }: RegistrationAttentionInput): AttentionItem[] {
  const items: AttentionItem[] = []
  const soonClosing = closing.filter(r => closesAt(r) > now).sort((a, b) => closesAt(a) - closesAt(b))
  if (soonClosing.length > 0) {
    const first = soonClosing[0]
    const at = closesAt(first)
    items.push({
      id: 'registrations-closing', tone: at - now <= URGENT_MS ? 'danger' : 'warn', subject: 'Đăng ký đoàn',
      headline: soonClosing.length === 1 ? 'Một đăng ký sắp hết hạn duyệt' : `${soonClosing.length} đăng ký sắp hết hạn duyệt`,
      detail: `Gần nhất: ${first.groupName} (${first.schoolName}), hạn duyệt ${formatDateTime(new Date(at).toISOString())}. Quá hạn thì các dòng chưa duyệt sẽ hết hạn.`,
      to: review(first.id), toLabel: 'Mở đăng ký gần hạn',
    })
  }
  if (emailChanges.length > 0) {
    const first = [...emailChanges].sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))[0]
    const left = new Date(first.expiresAt).getTime() - now
    items.push({
      id: 'email-changes', tone: left <= URGENT_MS ? 'danger' : 'warn', subject: 'Đổi email',
      headline: emailChanges.length === 1 ? 'Một yêu cầu đổi email chờ duyệt' : `${emailChanges.length} yêu cầu đổi email chờ duyệt`,
      detail: `Yêu cầu gần hạn nhất hết hạn lúc ${formatDateTime(first.expiresAt)}. Quá hạn thì yêu cầu tự hủy và Đại diện phải gửi lại.`,
      to: review(first.registrationId), toLabel: 'Mở yêu cầu gần hạn',
    })
  }
  if (reissueRequests.length > 0) {
    // The Tour closest to starting first: its viewers need the new code soonest. No expiry of its own (ADR-0086).
    const first = [...reissueRequests].sort((a, b) => a.tourStartAt.localeCompare(b.tourStartAt))[0]
    const left = new Date(first.tourStartAt).getTime() - now
    items.push({
      id: 'reissue-requests', tone: left <= URGENT_MS ? 'danger' : 'warn', subject: 'Cấp mã mới',
      headline: reissueRequests.length === 1 ? 'Một yêu cầu cấp mã mới chờ duyệt' : `${reissueRequests.length} yêu cầu cấp mã mới chờ duyệt`,
      detail: `Gần giờ Tour nhất: dòng ${first.rowNumber} (${first.displayName}), ${REQUEST_REASONS[first.reason] ?? first.reason}, Tour ${first.tourName} lúc ${formatDateTime(first.tourStartAt)}. Mã hiện tại vẫn dùng được tới khi Staff cấp mã mới.`,
      to: review(first.registrationId), toLabel: 'Mở yêu cầu',
    })
  }
  if (resendRequests.length > 0) {
    // Like new-code requests: the Tour closest to starting first, no expiry of its own (ADR-0089).
    const first = [...resendRequests].sort((a, b) => a.tourStartAt.localeCompare(b.tourStartAt))[0]
    const left = new Date(first.tourStartAt).getTime() - now
    items.push({
      id: 'resend-requests', tone: left <= URGENT_MS ? 'danger' : 'warn', subject: 'Gửi lại email',
      headline: resendRequests.length === 1 ? 'Một yêu cầu gửi lại email lời mời' : `${resendRequests.length} yêu cầu gửi lại email lời mời`,
      detail: `Gần giờ Tour nhất: dòng ${first.rowNumber} (${first.displayName}), Tour ${first.tourName} lúc ${formatDateTime(first.tourStartAt)}. Đại diện đã tự gửi lại ${RESEND_LIMIT} lần trong 24 giờ.`,
      to: review(first.registrationId), toLabel: 'Mở yêu cầu',
    })
  }
  if (pendingTotal && pendingTotal > 0) {
    items.push({
      id: 'registrations-pending', tone: 'info', subject: 'Đăng ký đoàn',
      headline: pendingTotal === 1 ? 'Một đăng ký chờ duyệt' : `${pendingTotal} đăng ký chờ duyệt`,
      detail: newest ? `Mới nhất: ${newest.groupName} (${newest.schoolName}), gửi ${formatRelative(newest.submittedAt, now)}.` : undefined,
      to: QUEUE, toLabel: 'Mở hàng chờ duyệt',
    })
  }
  return items
}

/** Rounds to the minute so the closing-window queries keep one cache key for a minute at a time. */
const minute = (now: number) => Math.floor(now / 60_000) * 60_000

/** Reads the bell's registration sources. `isError` when any failed, so the bell never shows a false all-clear. */
export function useRegistrationAttention(now: number) {
  const pending = useRegistrationReviews({ state: 'SUBMITTED', sort: '-submittedAt', page: 1, size: 1 })
  const emails = useStaffEmailChanges()
  const reissues = useStaffReissueRequests()
  const resends = useStaffResendRequests()
  const base = minute(now)
  // A review closes 24 hours before the Tour, so the window is on the Tour start: (now + 24 h, now + 48 h].
  const from = new Date(base + REVIEW_CLOSE_MS).toISOString()
  const to = new Date(base + REVIEW_CLOSE_MS + CLOSING_WINDOW_MS).toISOString()
  const closingRegs = useRegistrationReviews({ state: 'SUBMITTED', sort: 'submittedAt', from, to, page: 1, size: CLOSING_SIZE })
  const toursQuery: TourListQuery = { from, to, sort: 'scheduledStartAt', page: 1, size: CLOSING_SIZE }
  const tours = useQuery({ queryKey: tourKeys.list(toursQuery), queryFn: () => toursApi.list(toursQuery), refetchInterval: 60_000 })
  const quick = new Set((tours.data?.data ?? []).filter((tour: TourSummary) => tour.isShortNotice).map(tour => tour.id))
  const sources = [pending, emails, reissues, resends, closingRegs, tours]
  const items = buildRegistrationAttention({
    pendingTotal: pending.isSuccess ? pending.data.pagination.totalItems : null,
    newest: pending.data?.data?.[0],
    emailChanges: emails.data ?? [],
    reissueRequests: (reissues.data ?? []).filter(request => request.canReview),
    resendRequests: (resends.data ?? []).filter(request => request.canReview),
    closing: tours.isSuccess ? (closingRegs.data?.data ?? []).filter(r => !quick.has(r.tourId)) : [],
    now,
  })
  return { items, isError: sources.some(s => s.isError), isPending: sources.some(s => s.isPending) }
}
