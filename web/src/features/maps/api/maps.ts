import type { RobotReadiness } from '../../robots/api/robots'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type MapVersion = {
  id: string
  areaKey: string
  areaName: string
  versionNumber: number
  mapKey: string
  packageFileName: string
  packageSha256: string
  imageFileName: string
  imageWidth: number
  imageHeight: number
  resolution: number
  originX: number
  originY: number
  originYaw: number
  negate: boolean
  occupiedThreshold: number
  freeThreshold: number
  frameId: string
  validationStatus: string
  uploadedAt: string
  /** ADR-0041: a retired version stays readable but takes no new work. Older fixtures may omit these. */
  status?: MapVersionStatus
  retiredAt?: string | null
  retiredByName?: string | null
  retirementReason?: string | null
  /** Opaque version the retire call echoes back. */
  rowVersion?: string
  /** ADR-0092: how the package came in. Absent from an older server, which only had uploads. */
  source?: MapVersionSource
  /** EDITED: the version this one was edited from, and its number. */
  sourceMapVersionId?: string | null
  sourceVersionNumber?: number | null
  /** ROBOT_SCAN: the robot that scanned it and when. */
  scannedByRobotId?: string | null
  scannedByRobotCode?: string | null
  scanStartedAt?: string | null
  scanEndedAt?: string | null
  /** Rule A1 (ADR-0099): populated when this new version replaced an unchecked version and auto-reassigned its robot. */
  replacedVersionNumber?: number | null
  reassignedRobotId?: string | null
  reassignedRobotCode?: string | null
}

export type MapVersionSource = 'UPLOAD' | 'ROBOT_SCAN' | 'EDITED'

export type MapVersionStatus = 'ACTIVE' | 'RETIRED'

export type MapAreaOption = {
  areaKey: string
  displayName: string
  activeVersionCount?: number
  /** Nothing refers to the area yet, so "Xóa khu vực" is offered; the delete itself counts again (ADR-0097). */
  canDelete?: boolean
  /** Every version, retired ones included; 0 is an area with no map yet. An older server omits it. */
  versionCount?: number
  /** What keeps the area from being deleted, one kind per entry with its count; empty when `canDelete`. */
  deleteBlockedBy?: MapAreaDeleteBlocker[] | null
}
export type MapAreaDeleteBlocker = { code: string; count: number }

export type DeploymentCheck = {
  id: string
  mapVersionId: string
  robotCode: string
  packageSha256: string
  localizationPassed: boolean
  displayPassed: boolean
  passed: boolean
  evidenceNote: string
  checkedAt: string
  /** ADR-0078: the photos saved with the check; an older server omits them. */
  evidencePhotoUrls?: string[]
}

export type LatestPassedDeployment = {
  robotCode: string
  /** When the check passed. */
  recordedAt: string
  packageSha256: string
  /** Newer servers also name the robot by id. */
  robotId?: string
}

export type MapVersionItem = {
  map: MapVersion
  latestDeployment: DeploymentCheck | null
  latestPassedDeployment?: LatestPassedDeployment | null
  technicalCheckStatus: 'PENDING' | 'FAILED' | 'PASSED'
  canUseForPoiPreparation: boolean
  preparationBlockReasonCode: string | null
  preparationBlockReason: string | null
  preparationEvidence: DeploymentCheck | null
  /** Kept for older readers; the web shows `runningRobot` instead. */
  currentlyDeployedOn: Array<{ robotCode: string; checkedAt: string }>
  /** The robot assigned to this version, with its readiness, or null. */
  runningRobot: MapRunningRobot | null
  /** Active robots whose assigned map is this version; the area header reads it. Absent from an older server. */
  assignedRobots?: Array<{ robotId: string; robotCode: string }>
  poiClearanceMeters: number
  // Route rules sent with the map, like the clearance, so the form never hard-codes them (docs/lich-tour-theo-ca.md §2).
  routeMinStops: number
  routeMinStopSeparationMeters: number
  /** ADR-0076: the reading pace (characters per second) the server's READY check estimates narration length with. */
  routeNarrationCharsPerSecond?: number
  /** ADR-0100: the version's active 3D model and its fit, or null. Absent from an older server. */
  model?: MapVersionModel | null
}

/** ADR-0100: one landmark pair, a point of the ROS `map` frame and the same point of the model (glTF x and z, metres). */
export type MapModelLandmark = { mapX: number; mapY: number; modelX: number; modelZ: number }

export type MapModelFitMethod = 'IDENTITY' | 'LANDMARKS'

/** ADR-0100: a public .glb on Cloudinary drawn with `plan = scale·R(theta)·(x, y) + (x0, y0)`. */
export type MapVersionModel = {
  id: string
  mapVersionId: string
  url: string
  sha256: string
  sizeBytes: number
  fitMethod: MapModelFitMethod
  theta: number
  scale: number
  x0: number
  y0: number
  /** v1.43: the scan's height on the model (glTF y above its lowest point), metres; absent from an older server = 0. */
  z0?: number
  landmarks: MapModelLandmark[] | null
  medianResidualMeters: number | null
  maxResidualMeters: number | null
  uploadedAt: string
}

export type MapRunningRobot = { id: string; robotCode: string; displayName: string | null; readiness: RobotReadiness }

export const mapsApi = {
  listMaps: () => apiClient<ApiResponse<MapVersionItem[]>>('/api/maps/versions').then(response => response.data ?? []),
  /** Map Management only: every picker uses listMaps, which leaves retired versions out (ADR-0041). */
  listAllMaps: () => apiClient<ApiResponse<MapVersionItem[]>>('/api/maps/versions?includeRetired=true&take=100').then(response => response.data ?? []),
  getMap: (id: string) => apiClient<ApiResponse<MapVersionItem>>(`/api/maps/versions/${id}`).then(response => response.data!),
  listMapAreas: () => apiClient<ApiResponse<MapAreaOption[]>>('/api/technical/map-areas').then(response => response.data ?? []),
  getMapPackage: (id: string) => apiClient<Blob>(`/api/maps/versions/${id}/package`, { responseType: 'blob' }),
}
