import type { PoiRevision } from '../../pois/api/pois'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type PoiCheckRunStatus = 'Queued' | 'Running' | 'Arrived' | 'Deviated' | 'Failed' | 'TimedOut' | 'Cancelled'

export type PoiCheckRunView = {
  id: string
  poiRevisionId: string
  proposalId: string
  mapVersionId: string
  physicalRobotId: string
  robotCode: string
  robotDisplayName: string | null
  robotCommandId: string | null
  startedByUserId: string
  startedAt: string
  status: PoiCheckRunStatus
  arrivedX: number | null
  arrivedY: number | null
  arrivedYawDeg: number | null
  distanceErrorM: number | null
  yawErrorDeg: number | null
  failureCode: string | null
  failureMessage: string | null
  cameraConfirmedAt: string | null
  cameraConfirmedByUserId: string | null
  cameraNote: string | null
  result: 'PASS' | 'FAIL' | null
  finishedAt: string | null
  /** ADR-0095 update 2026-12-10: the one who pressed "Chạy tới điểm" is also the one who confirms on site. */
  startedByName: string | null
  /** The on-site photo (an ADR-0078 evidence-photo URL); required on PASS, optional on FAIL. */
  photoRef: string | null
}

export type PoiRevisionCheckRunsView = {
  poiRevisionId: string
  canStart: boolean
  blockerCode: string | null
  blockerMessage: string | null
  mapAreaName: string | null
  mapVersionNumber: number | null
  readyRobotId: string | null
  readyRobotCode: string | null
  readyRobotDisplayName: string | null
  runs: PoiCheckRunView[]
}

export type PoiVerificationQueueItem = { proposalId: string; currentRevision: number; rowVersion: string; revision: PoiRevision; sourcePoiId?: string | null }

export const poiChecksApi = {
  listPoiVerificationQueue: (mapVersionId?: string) => apiClient<ApiResponse<PoiVerificationQueueItem[]>>(`/api/technical/poi-verifications${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  listPoiCheckRuns: (poiRevisionId: string) =>
    apiClient<ApiResponse<PoiRevisionCheckRunsView>>(`/api/technical/poi-revisions/${poiRevisionId}/check-runs`).then(response => response.data!),
  startPoiCheckRun: (poiRevisionId: string) =>
    apiClient<ApiResponse<PoiCheckRunView>>(`/api/technical/poi-revisions/${poiRevisionId}/check-runs`, { method: 'POST' }).then(response => response.data!),
  /** Only the run's starter may answer (403 STARTER_ONLY); `confirmed: true` needs `photoUrl` (400 PHOTO_REQUIRED). */
  confirmPoiCheckRunCamera: (runId: string, input: { confirmed: boolean; note: string | null; photoUrl: string | null }) =>
    apiClient<ApiResponse<PoiCheckRunView>>(`/api/technical/poi-check-runs/${runId}/camera`, { method: 'POST', json: input }).then(response => response.data!),
  cancelPoiCheckRun: (runId: string) =>
    apiClient<ApiResponse<PoiCheckRunView>>(`/api/technical/poi-check-runs/${runId}/cancel`, { method: 'POST' }).then(response => response.data!),
  verifyPoi: (input: {
    proposalId: string
    revisionNumber: number
    expectedRowVersion: string
    robotCode: string
    resultCode: 'PASS' | 'FAIL'
    reached: boolean
    stopped: boolean
    localizationPassed: boolean
    cameraPresetConfirmed: boolean
    reason?: string
    evidenceNote: string
    evidencePhotoUrls?: string[]
  }) => {
    const { proposalId, revisionNumber, expectedRowVersion, ...result } = input
    return apiClient<ApiResponse<unknown>>(
      `/api/technical/poi-proposals/${proposalId}/revisions/${revisionNumber}/verification`,
      { method: 'POST', json: { ...result, expectedRevisionNumber: revisionNumber, expectedRowVersion, requestId: crypto.randomUUID() } },
    )
  },
}
