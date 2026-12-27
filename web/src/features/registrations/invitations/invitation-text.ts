import { ApiError } from '../../../api/client'
import type { InvitationItem, InvitationWrite } from './api'
import { RESEND_LIMIT } from './resend-request'

/** What the email service said about the newest invitation email of a row. */
export const invitationEmailLabel = { NOT_REQUESTED: 'Chưa gửi', PENDING: 'Đang chờ gửi', ACCEPTED: 'Đã gửi đi (chưa biết đã nhận)', FAILED: 'Gửi thất bại', UNKNOWN: 'Chưa biết kết quả' }
/** A refused issue, resend, reissue or revoke. */
export function invitationErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.body.includes('RESEND_LIMIT_REACHED'))
      return `Bạn đã tự gửi lại ${RESEND_LIMIT} lần trong 24 giờ cho lời mời này. Tải lại rồi bấm “Nhờ Staff gửi lại”.`
    if (error.status === 409) return 'Dữ liệu hoặc quyền thao tác đã thay đổi. Tải lại trước khi tiếp tục; gửi lại cần cách nhau một phút.'
    if (error.status === 403 || error.status === 404) return 'Bạn không có quyền hỗ trợ đăng ký này.'
  }
  return 'Không xác nhận được kết quả. Thử lại cùng yêu cầu hoặc tải lại danh sách.'
}
/** A refused request to Staff, or a refused rejection of one. */
export function invitationRequestErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Yêu cầu hoặc lời mời đã thay đổi. Tải lại danh sách để xem trạng thái mới.'
    if (error.status === 403 || error.status === 404) return 'Bạn không có quyền với yêu cầu này.'
    if (error.status === 400) return 'Chọn một lý do trong danh sách.'
  }
  return 'Không xác nhận được kết quả. Thử lại cùng yêu cầu hoặc tải lại danh sách.'
}
/** Per-row action names, so a screen reader hears which row a button acts on. */
export const invitationActionName = { resend: 'Gửi lại email cho', reissue: 'Thu hồi và cấp mã mới cho', revoke: 'Thu hồi mã của' } as const

/** The dialog names the row and its email, shown in full as in the list. */
export function invitationDialogTitle(operation: InvitationWrite['operation'] | undefined, item: InvitationItem | null) {
  if (operation === 'issue' || !operation) return 'Cấp và gửi lời mời?'
  return item ? `${invitationActionName[operation]} ${item.displayName} (${item.email})?`
    : operation === 'resend' ? 'Gửi lại email?' : operation === 'reissue' ? 'Thu hồi và cấp mã mới?' : 'Thu hồi mã?'
}

/** What the confirmed action does to codes, sessions and email. Each area words the first issue for its own reader. */
export function invitationEffectText(operation: InvitationWrite['operation'] | undefined, issueText: string) {
  return operation === 'issue' ? issueText
    : operation === 'resend' ? 'Gửi cùng mã hiện hành tới email đã duyệt; phiên đang xem được giữ nguyên.'
      : operation === 'reissue' ? 'Mã và mọi phiên cũ sẽ bị thu hồi ngay. Mã mới giữ nguyên hạn; gửi email lỗi không khôi phục mã cũ.'
        : 'Mã và mọi phiên đang dùng lời mời này sẽ ngừng hiệu lực. Người nhận sẽ được báo qua email, không kèm mã.'
}

export const invitationConfirmLabel = (operation: InvitationWrite['operation'] | undefined) =>
  operation === 'resend' ? 'Gửi lại' : operation === 'issue' ? 'Cấp và gửi' : 'Xác nhận thu hồi'
