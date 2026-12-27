import { ApiError, apiErrorDetail, apiServerErrorText } from '../../api/client'
import { apiErrorCode, errorText } from '../../api/error-text'

type ApiFailure = { message?: unknown; errors?: unknown }

function readFailure(error: ApiError): ApiFailure | null {
  try {
    const value: unknown = JSON.parse(error.body)
    return typeof value === 'object' && value !== null ? value as ApiFailure : null
  } catch {
    return null
  }
}

export function poiRequestError(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback
  const server = apiServerErrorText(error)
  if (server) return server
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'
  if (error.status === 403) return 'Tài khoản hiện tại không có quyền quản lý POI.'
  const detail = apiErrorDetail(error)
  if (detail) return detail
  const message = readFailure(error)?.message
  return error.status < 500 && typeof message === 'string' && message.trim() ? message : fallback
}

/** POI refusals that carry their own code, in Staff's words; anything else keeps the server's sentence. */
const poiRefusals: Record<string, string> = {
  POI_AWAITING_RESULT: 'POI đang chờ Kỹ thuật kiểm tra nên chưa sửa được. Chờ có kết quả rồi sửa tiếp.',
  POI_ALREADY_PASSED: 'POI đã đạt kiểm chứng nên không cần gửi kiểm lại.',
}

export function poiErrorText(error: unknown): string {
  const code = apiErrorCode(error)
  return (code && poiRefusals[code]) || errorText(error)
}

const narrationConflicts: Record<string, string> = {
  NARRATION_SELF_APPROVAL_FORBIDDEN: 'Bạn là người sửa bản này lần cuối nên không duyệt được. Cần một Staff khác duyệt. Dữ liệu mới nhất đã được tải lại.',
  STALE_VERSION: 'Thuyết minh vừa được người khác thay đổi. Dữ liệu mới nhất đã được tải lại, hãy kiểm tra rồi thử lại.',
  NARRATION_NOT_DRAFT: 'Bản này không còn là bản đang soạn, có thể đã được duyệt hoặc bỏ. Dữ liệu mới nhất đã được tải lại.',
  POI_PROPOSAL_DISCARDED: 'POI này đã bị xoá khỏi danh sách nên không sửa được thuyết minh.',
  POI_RETIRED: 'POI này đã ngưng dùng nên không sửa được thuyết minh. Dùng lại POI trước.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu này đã được gửi với nội dung khác. Tải lại trang rồi thử lại.',
  // ADR-0079: the only narration of a POI with none approved.
  NARRATION_LAST_VERSION: 'POI cần có thuyết minh. Sửa bản nháp này thay vì bỏ.',
}

/** Vietnamese text for a refused narration write, and whether the page should reload its data. */
export function narrationErrorText(error: unknown): { text: string; reload: boolean } {
  const code = apiErrorCode(error)
  if (code && narrationConflicts[code]) return { text: narrationConflicts[code], reload: code !== 'IDEMPOTENCY_CONFLICT' }
  if (error instanceof ApiError && error.status === 400) return { text: 'Thuyết minh cần 1 đến 4000 ký tự.', reload: false }
  return { text: errorText(error), reload: false }
}
