/**
 * What a refused request says: the one place that reads the backend's error body into a code or a sentence.
 * Features map their own codes to Vietnamese on top of these.
 */
import { ApiError, apiErrorDetail, apiServerErrorText } from './client'

/** The sentence to show for any failed request: the server's own explanation when it sent one. */
export function errorText(error: unknown) {
  const server = apiServerErrorText(error)
  if (server) return server
  const detail = apiErrorDetail(error)
  if (detail) return detail
  if (error instanceof ApiError && error.body) {
    try {
      const payload = JSON.parse(error.body) as { message?: unknown }
      if (typeof payload.message === 'string' && payload.message.trim()) return payload.message
    } catch { /* Non-JSON responses use the transport error below. */ }
  }
  return error instanceof Error ? error.message : 'Không lưu được. Thử lại.'
}

/** The `errors.code` of a refused request, when the backend sent one. */
export function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try {
    const code = (JSON.parse(error.body) as { errors?: { code?: unknown } }).errors?.code
    return typeof code === 'string' ? code : null
  } catch { return null }
}

/** The refusal's own `message`, whatever the status. */
export function serverMessage(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try {
    const message = (JSON.parse(error.body) as { message?: unknown }).message
    return typeof message === 'string' && message.trim() ? message : null
  } catch { return null }
}

/** The parsed error body; `{}` when it is not a JSON object. */
type ErrorBody = { message?: unknown; errors?: { code?: string } | Record<string, string[]> }

export function errorBody(error: ApiError): ErrorBody {
  try {
    const decoded: unknown = JSON.parse(error.body)
    return decoded && typeof decoded === 'object' ? decoded as ErrorBody : {}
  } catch { return {} }
}

/** The backend's own explanation of a 4xx; null when it sent none, which is what a route the server lacks looks like. */
export function backendMessage(error: ApiError): string | null {
  if (error.status < 400 || error.status >= 500) return null
  const { message } = errorBody(error)
  return typeof message === 'string' && message.trim() ? message.trim() : null
}

export const MISSING_ENDPOINT_MESSAGE = 'Không kết nối được chức năng này, có thể máy chủ chưa cập nhật.'
