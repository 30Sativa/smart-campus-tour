import { ApiError, apiErrorDetail, apiServerErrorText } from '../../../api/client'
import { apiErrorCode, errorText } from '../../technical/technical-format'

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
