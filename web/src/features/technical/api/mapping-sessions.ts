import { ApiError, apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

/** ADR-0092: a robot scanning an area from the web. RUNNING and SAVING are open; the other three are final. */
export type MappingSessionState = 'RUNNING' | 'SAVING' | 'COMPLETED' | 'CANCELLED' | 'FAILED'

export type MappingSessionView = {
  id: string
  robotId: string
  robotCode: string
  robotDisplayName: string | null
  areaKey: string
  areaName: string
  state: MappingSessionState
  /** Why a session ended without a version (FAILED) or was cancelled; an UPPER_SNAKE code, null while open or done. */
  endReason: string | null
  startedAt: string
  startedByUserId: string | null
  startedByName: string | null
  endedAt: string | null
  lastPreviewAt: string | null
  /**
   * When the robot sent the first picture of this scan; "Thời gian đã quét" counts from it. Optional so the page works
   * before the server sends it: missing reads as null (still waiting for the robot), never guessed from lastPreviewAt.
   */
  firstPreviewAt?: string | null
  resultMapVersionId: string | null
  resultVersionNumber: number | null
  /** True once the robot reported the scan running and until the stop finished. */
  robotMapRunning: boolean
  rowVersion: string
  /** The note typed when cancelling (ADR-0092 contract: endNote). */
  endNote: string | null
}

export type StartMappingSessionInput =
  | { requestId: string; robotId: string; areaKey: string }
  | { requestId: string; robotId: string; newArea: { areaKey: string; displayName: string } }

type Envelope<T> = ApiResponse<T>
const base = '/api/technical/mapping-sessions'

export const mappingSessionsApi = {
  start: (input: StartMappingSessionInput) =>
    apiClient<Envelope<MappingSessionView>>(base, { method: 'POST', json: input }).then(response => response.data!),
  stop: (id: string) =>
    apiClient<Envelope<MappingSessionView>>(`${base}/${id}/stop`, { method: 'POST', json: {} }).then(response => response.data!),
  cancel: ({ id, reason }: { id: string; reason: string }) =>
    apiClient<Envelope<MappingSessionView>>(`${base}/${id}/cancel`, { method: 'POST', json: { reason } }).then(response => response.data!),
  get: (id: string) => apiClient<Envelope<MappingSessionView>>(`${base}/${id}`).then(response => response.data!),
  /** `active`: RUNNING and SAVING only; otherwise the newest 20 of any state. */
  list: (active: boolean) =>
    apiClient<Envelope<MappingSessionView[]>>(active ? `${base}?active=true` : base).then(response => response.data ?? []),
  /** The newest frame of the map being built; null while the robot has sent none (404). */
  preview: async (id: string): Promise<Blob | null> => {
    try {
      return await apiClient<Blob>(`${base}/${id}/preview`, { responseType: 'blob' })
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null
      throw error
    }
  },
}
