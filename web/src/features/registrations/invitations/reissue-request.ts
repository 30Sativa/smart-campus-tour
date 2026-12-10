import type { ReissueRejectReason, ReissueRequest, ReissueRequestReason } from './api'
import { time } from './viewer-presence'

/** ADR-0086 reason codes, in the order the dialogs list them. */
export const REQUEST_REASONS: Record<ReissueRequestReason, string> = {
  CODE_LEAKED: 'Mã bị lộ',
  DEVICE_CONFLICT: 'Có máy khác đang dùng mã',
  CODE_NOT_WORKING: 'Người nhận không dùng được mã',
  OTHER: 'Lý do khác',
}
export const REJECT_REASONS: Record<ReissueRejectReason, string> = {
  CODE_STILL_VALID: 'Mã hiện tại vẫn dùng được',
  STAFF_WILL_CONTACT: 'Staff sẽ liên hệ trao đổi',
  OTHER: 'Lý do khác',
}

/** One line on the row: what was asked and what Staff answered. Null when nothing was ever requested. */
export function reissueRequestLine(request: ReissueRequest | null | undefined): { text: string; tone: 'info' | 'ok' | 'muted' | 'warn' } | null {
  if (!request) return null
  const asked = `Yêu cầu cấp mã mới (${REQUEST_REASONS[request.reason] ?? 'Lý do khác'}) lúc ${time(request.requestedAt)}`
  if (request.state === 'PENDING') return { text: `${asked}: đang chờ Staff duyệt.`, tone: 'info' }
  if (request.state === 'ACCEPTED') return { text: `${asked}: Staff đã cấp mã mới${request.decidedAt ? ` lúc ${time(request.decidedAt)}` : ''}.`, tone: 'ok' }
  if (request.state === 'REJECTED') return { text: `${asked}: Staff từ chối (${(request.rejectReason && REJECT_REASONS[request.rejectReason]) ?? 'Lý do khác'}).`, tone: 'warn' }
  return { text: `${asked}: mã đã được đổi theo cách khác.`, tone: 'muted' }
}
