import type { InvitationItem, ResendRejectReason, ResendRequest } from './api'
import { time } from './viewer-presence'

/** ADR-0087: own resends per invitation in a rolling 24 hours before the Representative has to ask Staff. */
export const RESEND_LIMIT = 3
export const RESEND_REJECT_REASONS: Record<ResendRejectReason, string> = {
  ALREADY_SENT: 'Email đã gửi, nhờ người nhận kiểm tra cả thư rác',
  STAFF_WILL_CONTACT: 'Staff sẽ liên hệ trao đổi',
  OTHER: 'Lý do khác',
}

/** One line on the row: the request to Staff and its answer. Null when nothing was ever requested. */
export function resendRequestLine(request: ResendRequest | null | undefined): { text: string; tone: 'info' | 'ok' | 'muted' | 'warn' } | null {
  if (!request) return null
  const asked = `Nhờ Staff gửi lại email lúc ${time(request.requestedAt)}`
  if (request.state === 'PENDING') return { text: `${asked}: đang chờ Staff gửi.`, tone: 'info' }
  if (request.state === 'ACCEPTED') return { text: `${asked}: Staff đã gửi lại${request.decidedAt ? ` lúc ${time(request.decidedAt)}` : ''}.`, tone: 'ok' }
  if (request.state === 'REJECTED') return { text: `${asked}: Staff từ chối (${(request.rejectReason && RESEND_REJECT_REASONS[request.rejectReason]) ?? 'Lý do khác'}).`, tone: 'warn' }
  if (request.state === 'WITHDRAWN') return { text: `${asked}: Đại diện đã tự gửi lại.`, tone: 'muted' }
  return { text: `${asked}: mã đã được đổi, email gửi theo mã mới.`, tone: 'muted' }
}

/** The Representative's own resends left; null on the Staff path or an older backend. */
export function resendQuotaLine(item: InvitationItem): string | null {
  if (item.resendsLeft == null) return null
  if (item.resendsLeft > 0) return `Còn ${item.resendsLeft}/${RESEND_LIMIT} lần tự gửi lại trong 24 giờ.`
  return `Đã dùng hết ${RESEND_LIMIT} lần tự gửi lại trong 24 giờ${item.resendLimitResetAt ? `; tự gửi lại được từ ${time(item.resendLimitResetAt)}` : ''}.`
}
