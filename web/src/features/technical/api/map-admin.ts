import type { MapVersion, MapModelLandmark, MapModelFitMethod, MapAreaOption, DeploymentCheck, MapVersionModel } from '../../maps/api/maps'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

/** What retiring a version touches or is blocked by; nothing listed is changed (ADR-0041). */
export type MapRetirementImpact = {
  mapVersionId: string
  routes: { routeId: string; name: string; isActive: boolean }[]
  assignedRobots: { robotId: string; robotCode: string }[]
  pendingPois: { proposalId: string; name: string; revisionNumber: number }[]
  pendingRoutes: { routeId: string; revisionId: string; name: string; revisionNumber: number }[]
  upcomingTours: { tourId: string; name: string; scheduledStartAt: string; state: string }[]
}

export type MapAreaRetirementResult = { areaKey: string; displayName: string; retiredVersionCount: number }
export type MapAreaRestoreSkippedVersion = {
  mapVersionId: string
  versionNumber: number
  reason: string
  conflictAreaName?: string | null
  conflictVersionNumber?: number | null
}
export type MapAreaRestoreResult = {
  areaKey: string
  displayName: string
  restoredVersion: MapVersion | null
  restoredVersions?: MapVersion[]
  skippedVersions?: MapAreaRestoreSkippedVersion[]
  summary?: string
}
export type MapAreaDeleteResult = { areaKey: string; displayName: string; deletedVersionCount: number; deletedMappingSessionCount: number }

/** What the backend signs for one direct upload of a model (ADR-0100 decision 3). */
export type MapModelUploadTicket = { uploadUrl: string; fields: Record<string, string>; storedUrl: string; maxBytes: number; budgetBytes: number }

export type SaveMapVersionModelInput = {
  mapVersionId: string
  requestId: string
  modelUrl: string
  sha256: string
  sizeBytes: number
  fitMethod: MapModelFitMethod
  landmarks: MapModelLandmark[] | null
  /** v1.43: lifts the scan along the model's vertical axis, metres (±50). */
  z0: number
}

export const mapAdminApi = {
  getMapRetirementImpact: (id: string) =>
    apiClient<ApiResponse<MapRetirementImpact>>(`/api/technical/map-versions/${id}/retirement-impact`).then(response => response.data!),
  retireMap: ({ map, reason }: { map: MapVersion; reason: string }) =>
    apiClient<ApiResponse<MapVersion>>(`/api/technical/map-versions/${map.id}/retire`, { method: 'POST', json: { reason, expectedRowVersion: map.rowVersion ?? '' } }).then(response => response.data!),
  reopenMap: (map: MapVersion) =>
    apiClient<ApiResponse<MapVersion>>(`/api/technical/map-versions/${map.id}/reopen`, { method: 'POST', json: { expectedRowVersion: map.rowVersion ?? null } }).then(response => response.data!),
  /** ADR-0100: signs one upload of a .glb straight to Cloudinary; 503 MAP_MODEL_UPLOAD_UNAVAILABLE without Cloudinary. */
  getMapModelUpload: (mapVersionId: string, signal?: AbortSignal) =>
    apiClient<ApiResponse<MapModelUploadTicket>>(`/api/technical/map-versions/${mapVersionId}/model-upload`, { method: 'POST', signal }).then(response => response.data!),
  /** Attaches the uploaded (or reused) model and its fit, replacing the version's active one. */
  saveMapVersionModel: ({ mapVersionId, ...json }: SaveMapVersionModelInput) =>
    apiClient<ApiResponse<MapVersionModel>>(`/api/technical/map-versions/${mapVersionId}/model`, { method: 'POST', json }).then(response => response.data!),
  removeMapVersionModel: (mapVersionId: string) =>
    apiClient<ApiResponse<{ mapVersionId: string; removed: boolean }>>(`/api/technical/map-versions/${mapVersionId}/model`, { method: 'DELETE' }).then(response => response.data!),
  /** ADR-0097: retires every version of the area still in use, or 409 AREA_IN_USE naming the robots and Tours. */
  /** The reason is optional (ADR-0097): sent only when the technician wrote one. */
  retireMapArea: (area: MapAreaOption & { reason?: string }) =>
    apiClient<ApiResponse<MapAreaRetirementResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}/retire`, { method: 'PUT', json: area.reason ? { reason: area.reason } : {} }).then(response => response.data!),
  /** Reopens the area's newest retired version; the others are reopened one by one. */
  restoreMapArea: (area: MapAreaOption) =>
    apiClient<ApiResponse<MapAreaRestoreResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}/restore`, { method: 'PUT' }).then(response => response.data!),
  /** Only an area nothing refers to; otherwise 409 AREA_HAS_DATA with what refers to it. */
  deleteMapArea: (area: MapAreaOption) =>
    apiClient<ApiResponse<MapAreaDeleteResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}`, { method: 'DELETE' }).then(response => response.data!),
  /** ADR-0092: a hand-edited package of a ROBOT_SCAN or EDITED version becomes the next version of the same area. */
  uploadEditedMapPackage: ({ mapVersionId, requestId, package: file }: { mapVersionId: string; requestId: string; package: File }) => {
    const formData = new FormData()
    formData.set('requestId', requestId)
    formData.set('package', file)
    return apiClient<ApiResponse<MapVersion>>(`/api/technical/map-versions/${mapVersionId}/edited-package`, { method: 'POST', formData }).then(response => response.data!)
  },
  uploadMap: (input: { areaKey: string; areaName: string; requestId: string; package: File; confirmDimensionMismatch?: boolean; createFirstVersion?: boolean }) => {
    const formData = new FormData()
    formData.set('areaKey', input.areaKey)
    formData.set('areaName', input.areaName)
    formData.set('requestId', input.requestId)
    formData.set('package', input.package)
    if (input.confirmDimensionMismatch) formData.set('confirmDimensionMismatch', 'true')
    if (input.createFirstVersion) formData.set('createFirstVersion', 'true')
    return apiClient<ApiResponse<MapVersion>>('/api/technical/map-versions', { method: 'POST', formData })
      .then(response => response.data!)
  },
  recordDeployment: ({ mapVersionId, requestId, ...input }: Omit<DeploymentCheck, 'id' | 'mapVersionId' | 'checkedAt' | 'passed' | 'displayPassed' | 'evidencePhotoUrls'> & { evidencePhotoUrls?: string[] } & { mapVersionId: string; requestId: string }) =>
    apiClient<ApiResponse<DeploymentCheck>>(`/api/technical/map-versions/${mapVersionId}/deployment-checks`, {
      method: 'POST', json: { ...input, requestId },
    }).then(response => response.data!),
}
