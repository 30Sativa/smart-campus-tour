/**
 * The single entry point for backend HTTP access.
 * No component should call `fetch` directly (web/AGENTS.md §3).
 */
import { useAuthStore } from '../stores/auth-store'

/** Backend base URL. Comes from the environment, never hard-coded. */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

/** Thrown for any non-2xx response so callers can branch on `status`. */
export class ApiError extends Error {
  readonly status: number
  readonly body: string
  readonly traceId: string | null

  constructor(status: number, body: string, traceId?: string | null) {
    super(`API request failed: ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
    this.traceId = traceId?.trim() || null
  }
}

/** Extract the server correlation id from the response header or JSON error body. */
export function apiErrorTraceId(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  if (error.traceId) return error.traceId
  if (!error.body) return null
  try {
    const parsed = JSON.parse(error.body) as { traceId?: unknown; errors?: { traceId?: unknown } }
    if (typeof parsed.traceId === 'string' && parsed.traceId.trim()) return parsed.traceId.trim()
    if (typeof parsed.errors?.traceId === 'string' && parsed.errors.traceId.trim()) return parsed.errors.traceId.trim()
  } catch { /* Ignore non-JSON bodies. */ }
  return null
}

/** Never show raw "An unexpected error occurred" to users; format 500s with traceId for log lookup. */
export function apiServerErrorText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  let isRawUnexpected = false
  if (error.body) {
    try {
      const msg = (JSON.parse(error.body) as { message?: unknown }).message
      if (typeof msg === 'string' && /^an unexpected error occurred\.?$/i.test(msg.trim())) isRawUnexpected = true
    } catch { /* Ignore non-JSON bodies. */ }
  }
  if (error.status !== 500 && !isRawUnexpected) return null
  const traceId = apiErrorTraceId(error)
  return traceId ? `Lỗi hệ thống, mã ${traceId}, thử lại hoặc báo kỹ thuật` : 'Lỗi hệ thống, thử lại hoặc báo kỹ thuật'
}

/**
 * The refusal's own explanation (`detail`) when the server sent one: a rule checked in a handler that names no
 * field, which would otherwise reach the screen only as the generic "One or more validation errors occurred.".
 */
export function apiErrorDetail(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.body) return null
  try {
    const detail = (JSON.parse(error.body) as { detail?: unknown }).detail
    return typeof detail === 'string' && detail.trim() ? detail : null
  } catch { return null }
}

/** Resolve an API path against the configured base URL. */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`
}

export type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  json?: unknown
  /** Multipart form data; the browser supplies the boundary header. */
  formData?: FormData
  responseType?: 'json' | 'blob' | 'arrayBuffer'
  auth?: boolean
}

export type AuthResponse = {
  accessToken: string
  userId: string
  username: string
  role: string
}

/**
 * Single-flight refresh per session: concurrent 401s share one refresh call. The shared
 * promise is what callers await, so a failed refresh rejects every waiter
 * instead of leaving them pending forever.
 */
let refreshInFlight: { revision: number; promise: Promise<AuthResponse> } | null = null

async function requestRefresh(revision: number): Promise<AuthResponse> {
  // credentials: 'include' sends the HttpOnly refresh cookie.
  const response = await fetch(apiUrl('/api/auth/refresh'), { method: 'POST', credentials: 'include' })
  if (!response.ok) {
    // Only a confirmed rejection of this session signs it out. Network/5xx
    // failures and an old session's rejection must not clear a newer login.
    if ([401, 403].includes(response.status) && useAuthStore.getState().sessionRevision === revision)
      useAuthStore.getState().logout()
    throw new ApiError(response.status, await response.text().catch(() => ''), response.headers.get('X-Trace-Id'))
  }

  const data = (await response.json()) as AuthResponse
  if (!isAuthResponse(data)) throw new Error('Invalid authentication response')
  const applied = useAuthStore.getState().applyRefresh(data.accessToken, {
    userId: data.userId,
    username: data.username,
    role: data.role,
  }, revision)
  if (!applied) throw new DOMException('Authentication session changed', 'AbortError')
  return data
}

function refreshSession(): Promise<AuthResponse> {
  const revision = useAuthStore.getState().sessionRevision
  if (refreshInFlight?.revision === revision) return refreshInFlight.promise
  const promise = requestRefresh(revision).finally(() => {
    if (refreshInFlight?.promise === promise) refreshInFlight = null
  })
  refreshInFlight = { revision, promise }
  return promise
}

function isAuthResponse(value: unknown): value is AuthResponse {
  if (typeof value !== 'object' || value === null) return false
  const response = value as Partial<AuthResponse>
  return typeof response.accessToken === 'string'
    && response.accessToken.length > 0
    && typeof response.userId === 'string'
    && response.userId.length > 0
    && typeof response.username === 'string'
    && response.username.length > 0
    && ['Admin', 'Staff', 'Representative', 'TechnicalStaff'].includes(response.role ?? '')
}
/** Restore the current session from its HttpOnly cookie; stale responses reject with AbortError. */
export async function restoreAuthSession(): Promise<void> {
  await refreshSession()
}

/**
 * Sends JSON and retries one authenticated 401 after a shared cookie refresh.
 * `auth: false` isolates Student/public requests from account tokens and refresh.
 * A session switch discards authenticated results with AbortError. Cancelling a
 * caller's request does not cancel the refresh shared by other callers.
 */
export async function apiClient<T>(
  path: string,
  { json, formData, headers, auth = true, responseType = 'json', ...options }: ApiRequestOptions = {},
): Promise<T> {
  const revision = useAuthStore.getState().sessionRevision
  const ensureCurrentSession = () => {
    if (auth && useAuthStore.getState().sessionRevision !== revision)
      throw new DOMException('Authentication session changed', 'AbortError')
  }
  const doRequest = (token?: string | null) => {
    const requestHeaders = new Headers(headers)
    if (json !== undefined && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json')
    if (token && !requestHeaders.has('Authorization')) requestHeaders.set('Authorization', `Bearer ${token}`)
    return fetch(apiUrl(path), {
      ...options,
      headers: requestHeaders,
      body: formData ?? (json === undefined ? undefined : JSON.stringify(json)),
    })
  }

  let response = await doRequest(auth ? useAuthStore.getState().accessToken : null)
  ensureCurrentSession()

  if (response.status === 401 && auth && !path.startsWith('/api/auth/')) {
    let refreshed: AuthResponse | undefined
    try { refreshed = await refreshSession() } catch { /* Keep the original 401; refresh owns session rejection. */ }
    if (refreshed) {
      ensureCurrentSession()
      options.signal?.throwIfAborted()
      // Cancellation/offline errors from the retry are request failures, not logout.
      response = await doRequest(refreshed.accessToken)
      ensureCurrentSession()
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, await response.text().catch(() => ''), response.headers.get('X-Trace-Id'))
  }

  if (response.status === 204) {
    return undefined as T
  }

  if (responseType === 'blob') return await response.blob() as T
  if (responseType === 'arrayBuffer') return await response.arrayBuffer() as T
  const body = await response.text()
  ensureCurrentSession()
  return body.trim() ? (JSON.parse(body) as T) : (undefined as T)
}

/** Authenticate an account and accept only the supported application roles. */
export async function login(username: string, password: string): Promise<AuthResponse> {
  // Wait for any in-flight bootstrap refresh so a late 401 cannot race with the new login cookie.
  if (refreshInFlight) await refreshInFlight.promise.catch(() => {})
  const response = await apiClient<unknown>('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    json: { username, password },
  })
  if (!isAuthResponse(response)) throw new Error('Invalid authentication response')
  return response
}
