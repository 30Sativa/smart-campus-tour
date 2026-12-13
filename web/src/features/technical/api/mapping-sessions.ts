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
  /**
   * ADR-0092 status line (all optional so the page works before the server sends them; a missing field keeps the older
   * page). The robot commands that start and stop the scan, with the server's command state.
   */
  startCommand?: MappingCommandView | null
  stopCommand?: MappingCommandView | null
  /** Last poll the MiniPC made; older than 30 s reads as lost. */
  lastPollAt?: string | null
  /** Known (free or occupied) cells in the newest picture, and the metres per cell: area = knownCells × resolution². */
  knownCells?: number | null
  resolution?: number | null
  /** When the picture last changed; a running scan with no change for 30 s means the robot stands still. */
  lastMapChangeAt?: string | null
  /** The robot in the map frame (metres; yaw in radians, counter-clockwise from the map x axis). */
  robotPose?: { x: number; y: number; yaw: number } | null
  /** The newest picture: its pixel size and where its grid sits in the map frame (grid fields null from an older robot). */
  previewImage?: MappingPreviewImage | null
  resultMapVersionId: string | null
  resultVersionNumber: number | null
  /** True once the robot reported the scan running and until the stop finished. */
  robotMapRunning: boolean
  rowVersion: string
  /** The note typed when cancelling (ADR-0092 contract: endNote). */
  endNote: string | null
  /** Rule A2 (ADR-0099): true when scanning an area whose unchecked version was auto-unassigned to reassign after save. */
  reassignRobotAfterSave?: boolean
  replacedVersionNumber?: number | null
  reassignedRobotCode?: string | null
}

/** A robot command as a scan shows it: the server's command state (PENDING, DELIVERED, ACCEPTED, FAILED...) and why it failed. */
export type MappingCommandView = { id?: string; status: string; failureReason: string | null; updatedAt: string | null }

export type MappingPreviewImage = {
  width: number
  height: number
  capturedAt: string | null
  gridWidth: number | null
  gridHeight: number | null
  originX: number | null
  originY: number | null
  /** Map cells per picture pixel (the robot may shrink a large grid). */
  cellsPerPixel: number | null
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
