import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../api/client'
import type { ApiResponse } from '../../api/contracts/shared'
import { useAuthStore } from '../../stores/auth-store'
import { REJECT_REASONS } from '../registrations/invitations/reissue-request'
import { RESEND_REJECT_REASONS } from '../registrations/invitations/resend-request'
import type { ReissueRejectReason, ResendRejectReason } from '../registrations/invitations/api'
import type { RepNotice } from './rep-notices'

/**
 * One Staff decision on the Representative's own invitations or email-change
 * requests (`GET /api/representative/notifications`, docs/architecture.md).
 * `reason` is a fixed code, only on a rejected new-code or resend request.
 */
export type RepStaffNotification = {
  id: number
  occurredAt: string
  action: string
  resultCode: string | null
  registrationId: string
  tourName: string
  tourScheduledStartAt: string
  groupName: string
  rowName: string | null
  reason: string | null
}

export const REP_NOTIFICATION_SIZE = 30
const POLL_MS = 20_000

export function useRepStaffNotifications() {
  const owner = useAuthStore((s) => s.user?.userId)
  return useQuery({
    queryKey: ['representative', 'notifications', owner ?? ''],
    queryFn: ({ signal }) => apiClient<ApiResponse<RepStaffNotification[] | null>>(`/api/representative/notifications?size=${REP_NOTIFICATION_SIZE}`, { signal })
      .then((response) => response.data ?? []),
    enabled: Boolean(owner),
    refetchInterval: POLL_MS,
  })
}

/**
 * Words one Staff decision for the Representative: what Staff did, for whom,
 * and what it means for the code. An action this screen does not know is left
 * out rather than shown as a raw code.
 */
export function toRepStaffNotice(n: RepStaffNotification): RepNotice | null {
  const who = n.rowName ? `Lời mời của ${n.rowName}` : 'Một lời mời'
  const base = { id: `staff-${n.id}`, subject: [n.tourName, n.groupName].filter(Boolean).join(', '), at: n.occurredAt,
    to: `/dai-dien/dang-ky/${n.registrationId}`, toLabel: 'Xem lời mời' }
  switch (n.action) {
    case 'INVITATION_REISSUE_REQUEST_DECIDED':
      if (n.resultCode === 'ACCEPTED')
        return { ...base, tone: 'ok', title: 'Staff đã duyệt yêu cầu cấp mã mới', detail: `${who}: mã cũ đã ngừng hiệu lực, mã mới được gửi tới email đã duyệt.` }
      if (n.resultCode === 'REJECTED')
        return { ...base, tone: 'bad', title: 'Yêu cầu cấp mã mới bị từ chối',
          detail: `${who}: ${REJECT_REASONS[n.reason as ReissueRejectReason] ?? 'Lý do khác'}. Mã hiện tại vẫn dùng được; bạn có thể gửi yêu cầu khác.` }
      return null
    case 'INVITATION_RESEND_REQUEST_DECIDED':
      if (n.resultCode === 'ACCEPTED')
        return { ...base, tone: 'ok', title: 'Staff đã gửi lại email lời mời', detail: `${who}: email với mã hiện tại đã được gửi lại tới email đã duyệt.` }
      if (n.resultCode === 'REJECTED')
        return { ...base, tone: 'bad', title: 'Yêu cầu gửi lại bị từ chối',
          detail: `${who}: ${RESEND_REJECT_REASONS[n.reason as ResendRejectReason] ?? 'Lý do khác'}. Mã hiện tại vẫn dùng được.` }
      return null
    case 'INVITATION_REISSUE':
      return { ...base, tone: 'info', title: 'Staff đã cấp mã mời mới', detail: `${who}: mã cũ đã ngừng hiệu lực, mã mới được gửi tới email đã duyệt.` }
    case 'INVITATION_REVOKE':
      return { ...base, tone: 'bad', title: 'Staff đã thu hồi mã mời', detail: `${who}: mã này không còn vào được buổi tham quan. Liên hệ Staff nếu cần cấp lại.` }
    case 'ROSTER_EMAIL_CHANGE_ACCEPTED':
      return { ...base, tone: 'ok', title: 'Yêu cầu đổi email được chấp nhận', detail: `${who}: email mới đã được duyệt. Nếu đã có mã mời, mã cũ ngừng hiệu lực và mã mới được gửi tới email mới.`, toLabel: 'Xem hồ sơ' }
    case 'ROSTER_EMAIL_CHANGE_REJECTED':
      return { ...base, tone: 'bad', title: 'Yêu cầu đổi email bị từ chối', detail: `${who}: email giữ nguyên. Mở hồ sơ để xem lý do của Staff.`, toLabel: 'Xem lý do' }
    default:
      return null
  }
}

export function toRepStaffNotices(rows: readonly RepStaffNotification[]): RepNotice[] {
  return rows.flatMap((row) => toRepStaffNotice(row) ?? [])
}
