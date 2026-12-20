import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'
import type { RouteScheduledTour, VersionedRoute } from '../../administration/routes/versioned-api'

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

/** What retiring a version touches or is blocked by; nothing listed is changed (ADR-0041). */
export type MapRetirementImpact = {
  mapVersionId: string
  routes: { routeId: string; name: string; isActive: boolean }[]
  assignedRobots: { robotId: string; robotCode: string }[]
  pendingPois: { proposalId: string; name: string; revisionNumber: number }[]
  pendingRoutes: { routeId: string; revisionId: string; name: string; revisionNumber: number }[]
  upcomingTours: { tourId: string; name: string; scheduledStartAt: string; state: string }[]
}

export type RobotAffectedTour = { tourId: string; name: string; scheduledStartAt: string; state: string }
export type RobotLifecycleResult = { id: string; robotCode: string; deactivatedAt: string | null; deactivationReason: string | null; configVersion: number; affectedTours: RobotAffectedTour[] }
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
export type PhysicalRobotRegistration = { id: string; robotCode: string; displayName: string | null }
/** ADR-0085: only the name changes; the code stays as the server allocated it. */
export type RobotRenameResult = { id: string; robotCode: string; displayName: string; configVersion: number }
/** WRONG_MAP: the robot is sending fresh data, refused because it names another map than the assigned one (F2). */
export type PhysicalRobotConnectionStatus = 'UNCONFIRMED' | 'CONNECTED' | 'DISCONNECTED' | 'AWAITING_DATA' | 'WRONG_MAP'
/** The newest Fleet Sync report refused with MAP_CONTEXT_MISMATCH, kept in memory by the server while it is fresh. */
export type RejectedFleetReport = { mapKey: string; frameId: string; at: string; /** The server's sentence: what was sent, what is assigned, what to change. */ message?: string | null }
/**
 * Whether the robot may be used on its assigned map version, judged by the server's one rule (not deactivated,
 * connection confirmed, assigned to that version, and its latest deployment check passed there). The web never
 * re-derives it; NOT_SET_UP means not assigned or connection not confirmed yet.
 */
export type RobotReadinessState = 'READY' | 'NOT_READY' | 'NOT_SET_UP'
/** What to do next on the robot's assigned map, from the server; display only, null when READY. */
export type RobotReadinessNextStep = 'ASSIGN_MAP' | 'CONFIRM_CONNECTION' | 'CONFIGURE_MINIPC' | 'DEPLOYMENT_CHECK'
export type RobotReadiness = {
  state: RobotReadinessState
  reasonCode: string | null
  /** The main sentence: what is missing on the assigned map. */
  reason: string | null
  /** A secondary fact, such as where the newest deployment check was recorded; shown small in the setup dialog. */
  detail?: string | null
  nextStep?: RobotReadinessNextStep | null
  mapVersionId: string | null
  /** "{area} · v{n}" of the assigned version. */
  mapLabel: string | null
  /** When the robot's latest deployment check was recorded, on any map. */
  deploymentCheckedAt: string | null
  /** Fleet Sync has fresh data from the robot sent after the assignment, so fleet_bridge runs the assigned map. Display only. */
  reportingOnAssignedMap: boolean
}
export type RobotMapLoadState = 'UNASSIGNED' | 'LOADING' | 'LOADED' | 'FAILED' | 'NOT_LOADED'
export type RobotMapLoadStatus = {
  state: RobotMapLoadState
  loadedMapVersionId: string | null
  loadedPackageSha256: string | null
  mapLoadedAt: string | null
  openCommandId: string | null
  openCommandState: string | null
  lastErrorCode: string | null
  lastErrorAt: string | null
  matchesAssignedMap: boolean
  reportingAfterLoad: boolean
  /** When the open LoadMap reached the robot; null while it waits for the robot's next poll. Absent from an older server. */
  openCommandDeliveredAt?: string | null
}
export type PhysicalRobotOption = PhysicalRobotRegistration & {
  deactivatedAt?: string | null
  deactivationReason?: string | null
  firstAcceptedSyncAt: string | null
  firstAcceptedMapKey: string | null
  firstAcceptedFrameId: string | null
  connectionStatus: PhysicalRobotConnectionStatus
  lastSyncReceivedAt: string | null
  /** MapKey/FrameId of the newest accepted report (received at lastSyncReceivedAt); a refused one is lastRejectedReport. Absent from an older server. */
  latestReportMapKey?: string | null
  latestReportFrameId?: string | null
  /** Changes on every write, telemetry included: a display refresh key only, never sent back (ADR-0104). */
  rowVersion: string
  /** ADR-0104: changes only when the robot's configuration does; every robot change dialog sends it back. */
  configVersion: number
  assignedMapVersionId: string | null
  assignedAreaName: string | null
  assignedVersionNumber: number | null
  assignedMapKey: string | null
  assignedFrameId: string | null
  mapAssignedAt: string | null
  mapAssignedByName: string | null
  latestDeployedMapKey: string | null
  latestDeployedFrameId: string | null
  latestDeploymentPassed: boolean | null
  /** Set by End Early or Reconcile (ADR-0043 D13); with `currentTourId` it means the robot is held until released on site. */
  needsInspection: boolean
  currentTourId: string | null
  currentTourName: string | null
  currentTourState: string | null
  /** Tours may send commands to this robot (ADR-0049 Decision 8). Allowing it does not move the robot by itself. */
  isDispatchEnabled: boolean
  readiness: RobotReadiness
  /** Set with WRONG_MAP: what the refused report named. */
  lastRejectedReport?: RejectedFleetReport | null
  /** ADR-0090: robot self-load map state from RobotMapLoads + open LoadMap command. */
  mapLoad?: RobotMapLoadStatus | null
  /** NOT_ISSUED, ACTIVE or REVOKED: the MiniPC key, as the key dialog reads it. Absent from older fixtures. */
  credentialStatus?: string
  /** ADR-0092: the scan this robot is running (RUNNING or SAVING), or null. */
  activeMappingSession?: ActiveMappingSession | null
  /** Last poll the MiniPC made with the current key; null when none. Absent from an older server (no connection line, no gate). */
  lastPollAt?: string | null
  /** Whether the server would start a scan with this robot now, and why not. Absent from an older server. */
  mappingStart?: { allowed: boolean; reasonCode: string | null }
  /** Last MiniPC host identity reported by this robot, and whether that MiniPC has since moved to another robot. */
  lastHostId?: string | null
  lastHostname?: string | null
  hostSeenAt?: string | null
  hostMovedToRobotId?: string | null
  hostMovedToRobotCode?: string | null
  hostMovedToRobotDisplayName?: string | null
  hostMovedAt?: string | null
  /** Navigation state and gate on the robot's MiniPC. */
  navActive?: boolean
  navChangedAt?: string | null
  openNavCommandKind?: 'StartNav' | 'StopNav' | null
  lastNavErrorCode?: string | null
  lastNavErrorMessage?: string | null
  lastNavErrorAt?: string | null
  navStartGate?: { allowed: boolean; reasonCode: string | null } | null
  /** ADR-0096: the fleet_bridge runtime the robot last reported, compared with FleetCommands:MinBridgeBuild. */
  bridge?: BridgeVersionView | null
  /** Rule A2 (ADR-0099): lets the scan picker allow a robot holding an unchecked version of the chosen area. */
  assignedAreaKey?: string | null
  assignedMapVersionChecked?: boolean | null
  /** ADR-0100 update: the pose the robot saved before its last restart, only on the assigned map version. */
  lastSavedPose?: RobotSavedPose | null
}
export type RobotSavedPose = { x: number; y: number; yawDeg: number; mapVersionId: string; savedAt: string }
/** "manual" is picked on the map; "lastSaved" is "Dùng lại" (the server publishes the stored pose). */
export type InitialPoseSource = 'manual' | 'lastSaved'
export type BridgeVersionView = {
  commit: string | null
  build: number | null
  seenAt: string | null
  status: 'CURRENT' | 'OUTDATED' | 'UNVERIFIABLE' | 'UNREPORTED'
  requiredCommit: string | null
  requiredBuild: number | null
}
export type RobotNavCommandResult = {
  commandId: string
  robotId: string
  kind: 'StartNav' | 'StopNav'
  state: string
}
export type ActiveMappingSession = { id: string; areaKey: string; areaName: string; state: 'RUNNING' | 'SAVING'; startedAt: string }
export type SetRobotDispatchInput = { id: string; requestId: string; expectedConfigVersion: number; enabled: boolean; reason: string; evidenceRef?: string }
export type SetRobotDispatchResult = { robotId: string; isDispatchEnabled: boolean }
export type ReleaseRobotInspectionInput = { id: string; requestId: string; expectedConfigVersion: number; reason: string }
export type RobotMapAssignment = Pick<PhysicalRobotOption,
  'id' | 'robotCode' | 'assignedMapVersionId' | 'assignedAreaName' | 'assignedVersionNumber' |
  'assignedMapKey' | 'assignedFrameId' | 'mapAssignedAt' | 'mapAssignedByName' | 'configVersion'>
export type RobotCredentialAudit = {
  id: number; robotCode: string; action: string; actorUserId: string | null; actorName: string | null
  hint: string | null; reason: string | null; source: 'WEB' | 'CLI'; occurredAt: string; resultCode: string | null
}
export type RobotCredentialView = {
  robotCode: string; status: 'NOT_ISSUED' | 'ACTIVE' | 'REVOKED'; issuedAt: string | null
  issuedByUserId: string | null; issuedByName: string | null; hint: string | null
  revokedAt: string | null; revokedByUserId: string | null; revokedByName: string | null
  configVersion: number; history: RobotCredentialAudit[]
}
export type RobotCredentialSecret = { secret: string; hint: string; issuedAt: string }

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

export type MapRunningRobot = { id: string; robotCode: string; displayName: string | null; readiness: RobotReadiness }

export type PoiVerificationMethod = 'MANUAL_CHECK' | 'POSE_CAPTURE' | 'ROBOT_RUN'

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

export type PoiRevision = {
  id: string
  revisionNumber: number
  mapVersionId: string
  mapKey: string
  name: string
  purpose: string
  description: string | null
  x: number
  y: number
  yaw: number
  cameraPreset: string
  /** Hex of the server's navigation fingerprint; equal fingerprints keep the technical result. */
  navigationFingerprint?: string
  createdAt: string
  isSubmitted: boolean
  submittedAt: string | null
  navigationStatus: string
  verificationSourceRevisionId: string | null
  verificationMethod?: PoiVerificationMethod | null
  /**
   * Submitted, no result of its own yet, and the result in effect for its fingerprint is not PASS: it sits in
   * Technical's queue even while `navigationStatus` still reads the earlier FAIL. The form locks while this is true.
   */
  awaitingResult?: boolean
  /** The earlier FAIL in effect for this fingerprint, recorded on an older revision; null without one. */
  previousResult?: { recordedAt: string; reason: string | null } | null
}

export type PoiProposal = {
  id: string
  currentRevision: number
  rowVersion: string
  revision: PoiRevision
  sourcePoiId?: string | null
  /** No route revision uses any revision of it, so Staff may discard it (ADR-0051, amended by ADR-0062). */
  canDiscard?: boolean
  discardedAt?: string | null
  /** Passed once and a route uses it, so it cannot be discarded but may be retired ("Ngưng dùng", ADR-0062). */
  canRetire?: boolean
  /** Set while the POI is retired: no new work, and new routes cannot choose it. Saved routes and Tours are unchanged. */
  retiredAt?: string | null
  canReactivate?: boolean
  /** ADR-0102: deletable while no route, retired ones included, stops at it; otherwise those routes. An older server omits them. */
  canDelete?: boolean
  deleteBlockedBy?: string[] | null
  /** The current approved and draft narration versions (ADR-0060); the text itself is in the narration list. */
  narration?: PoiNarrationSummary | null
}

export type PoiNarrationSummary = {
  // narrationCharacters: the text's length as the narration estimate counts it (ADR-0076).
  approved: { revisionNumber: number; approvedByUserId: string; approvedByName: string; approvedAt: string; narrationCharacters?: number } | null
  draft: { revisionNumber: number; lastEditedByUserId: string; lastEditedByName: string; lastEditedAt: string; rowVersion: string; narrationCharacters?: number } | null
}

export type PoiNarrationState = 'DRAFT' | 'APPROVED' | 'SUPERSEDED' | 'DISCARDED'

/** One narration version of a POI (ADR-0060, docs/architecture.md). */
export type PoiNarrationRevision = {
  id: string; proposalId: string; revisionNumber: number; state: PoiNarrationState
  narrationText: string; fallbackVideoUrl: string | null
  createdByUserId: string; createdByName: string; createdAt: string
  lastEditedByUserId: string; lastEditedByName: string; lastEditedAt: string
  approvedByUserId: string | null; approvedByName: string | null; approvedAt: string | null
  rowVersion: string
}

export type NarrationVersionRef = { proposalId: string; revisionNumber: number; expectedRowVersion: string }

export type PoiVerificationQueueItem = { proposalId: string; currentRevision: number; rowVersion: string; revision: PoiRevision; sourcePoiId?: string | null }
export type PoiVerification = {
  id: string; proposalId: string; proposalRevisionId: string; revisionNumber: number; mapVersionId: string
  mapKey: string; robotCode: string; resultCode: 'PASS' | 'FAIL'; reached: boolean | null; stopped: boolean | null
  localizationPassed: boolean | null; cameraPresetConfirmed: boolean | null; reason: string | null; evidenceNote: string
  checkedByUserId: string; checkedAt: string; verificationMethod: PoiVerificationMethod; sourceFileSha256: string | null
  /** ADR-0078: the photos saved with a manual check; an older server omits them. */
  evidencePhotoUrls?: string[]
}

export type PoiImportAction = 'CREATE' | 'NEW_REVISION' | 'NO_CHANGE'
export type PoiImportPreviewFile = {
  fileName: string; fileSha256: string; poiId: string | null; name: string | null
  x: number | null; y: number | null; yaw: number | null; verified: boolean | null
  action: PoiImportAction | null; errorCode: string | null; errorMessage: string | null
}
/** Whether the chosen robot may record a pass on the chosen map; when it may not, verified files go to the queue. */
export type PoiImportRobotReadiness = { ready: boolean; code: string | null; message: string | null }
/** `robotReadiness` is optional only for an older server that did not send it. */
export type PoiImportPreview = { mapVersionId: string; robotCode: string; canImport: boolean; files: PoiImportPreviewFile[]; robotReadiness?: PoiImportRobotReadiness | null }
export type PoiImportResult = {
  requestId: string; mapVersionId: string; createdProposalIds: string[]; updatedProposalIds: string[]
  files: { fileName: string; poiId: string; action: PoiImportAction; verified: boolean; proposalId: string; proposalRevisionId: string }[]
}
type PoiImportInput = { mapVersionId: string; robotCode: string; files: File[] }

function poiImportForm({ mapVersionId, robotCode, files }: PoiImportInput) {
  const formData = new FormData()
  formData.set('mapVersionId', mapVersionId)
  formData.set('robotCode', robotCode)
  for (const file of files) formData.append('files', file)
  return formData
}

export type RouteTestParticipant = { userId: string; fullName: string; username: string }

type Envelope<T> = ApiResponse<T>

export const technicalApi = {
  listMaps: () => apiClient<Envelope<MapVersionItem[]>>('/api/maps/versions').then(response => response.data ?? []),
  /** Map Management only: every picker uses listMaps, which leaves retired versions out (ADR-0041). */
  listAllMaps: () => apiClient<Envelope<MapVersionItem[]>>('/api/maps/versions?includeRetired=true&take=100').then(response => response.data ?? []),
  getMap: (id: string) => apiClient<Envelope<MapVersionItem>>(`/api/maps/versions/${id}`).then(response => response.data!),
  getMapRetirementImpact: (id: string) =>
    apiClient<Envelope<MapRetirementImpact>>(`/api/technical/map-versions/${id}/retirement-impact`).then(response => response.data!),
  retireMap: ({ map, reason }: { map: MapVersion; reason: string }) =>
    apiClient<Envelope<MapVersion>>(`/api/technical/map-versions/${map.id}/retire`, { method: 'POST', json: { reason, expectedRowVersion: map.rowVersion ?? '' } }).then(response => response.data!),
  reopenMap: (map: MapVersion) =>
    apiClient<Envelope<MapVersion>>(`/api/technical/map-versions/${map.id}/reopen`, { method: 'POST', json: { expectedRowVersion: map.rowVersion ?? null } }).then(response => response.data!),
  /** ADR-0100: signs one upload of a .glb straight to Cloudinary; 503 MAP_MODEL_UPLOAD_UNAVAILABLE without Cloudinary. */
  getMapModelUpload: (mapVersionId: string, signal?: AbortSignal) =>
    apiClient<Envelope<MapModelUploadTicket>>(`/api/technical/map-versions/${mapVersionId}/model-upload`, { method: 'POST', signal }).then(response => response.data!),
  /** Attaches the uploaded (or reused) model and its fit, replacing the version's active one. */
  saveMapVersionModel: ({ mapVersionId, ...json }: SaveMapVersionModelInput) =>
    apiClient<Envelope<MapVersionModel>>(`/api/technical/map-versions/${mapVersionId}/model`, { method: 'POST', json }).then(response => response.data!),
  removeMapVersionModel: (mapVersionId: string) =>
    apiClient<Envelope<{ mapVersionId: string; removed: boolean }>>(`/api/technical/map-versions/${mapVersionId}/model`, { method: 'DELETE' }).then(response => response.data!),
  listMapAreas: () => apiClient<Envelope<MapAreaOption[]>>('/api/technical/map-areas').then(response => response.data ?? []),
  /** ADR-0097: retires every version of the area still in use, or 409 AREA_IN_USE naming the robots and Tours. */
  /** The reason is optional (ADR-0097): sent only when the technician wrote one. */
  retireMapArea: (area: MapAreaOption & { reason?: string }) =>
    apiClient<Envelope<MapAreaRetirementResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}/retire`, { method: 'PUT', json: area.reason ? { reason: area.reason } : {} }).then(response => response.data!),
  /** Reopens the area's newest retired version; the others are reopened one by one. */
  restoreMapArea: (area: MapAreaOption) =>
    apiClient<Envelope<MapAreaRestoreResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}/restore`, { method: 'PUT' }).then(response => response.data!),
  /** Only an area nothing refers to; otherwise 409 AREA_HAS_DATA with what refers to it. */
  deleteMapArea: (area: MapAreaOption) =>
    apiClient<Envelope<MapAreaDeleteResult>>(`/api/technical/map-areas/${encodeURIComponent(area.areaKey)}`, { method: 'DELETE' }).then(response => response.data!),
  listPhysicalRobots: () => apiClient<Envelope<PhysicalRobotOption[]>>('/api/technical/physical-robots').then(response => response.data ?? []),
  listAllPhysicalRobots: () => apiClient<Envelope<PhysicalRobotOption[]>>('/api/technical/physical-robots?includeDeactivated=true').then(response => response.data ?? []),
  listRobotAffectedTours: (id: string, mapVersionId?: string) =>
    apiClient<Envelope<RobotAffectedTour[]>>(`/api/technical/physical-robots/${id}/affected-tours${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  deactivateRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; reason: string }) =>
    apiClient<Envelope<RobotLifecycleResult>>(`/api/technical/physical-robots/${id}/deactivate`, { method: 'POST', json: input }).then(response => response.data!),
  activateRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number }) =>
    apiClient<Envelope<RobotLifecycleResult>>(`/api/technical/physical-robots/${id}/activate`, { method: 'POST', json: input }).then(response => response.data!),
  // Picks the body fields explicitly, so a caller passing extra display fields never sends them.
  releaseRobotInspection: ({ id, requestId, expectedConfigVersion, reason }: ReleaseRobotInspectionInput) =>
    apiClient<Envelope<{ robotId: string }>>(`/api/technical/physical-robots/${id}/release-inspection`, { method: 'POST', json: { requestId, expectedConfigVersion, reason } }).then(response => response.data!),
  // Picks the body fields explicitly, like releaseRobotInspection.
  setRobotDispatch: ({ id, requestId, expectedConfigVersion, enabled, reason, evidenceRef }: SetRobotDispatchInput) =>
    apiClient<Envelope<SetRobotDispatchResult>>(`/api/technical/physical-robots/${id}/dispatch`, { method: 'POST', json: { requestId, expectedConfigVersion, enabled, reason, evidenceRef } }).then(response => response.data!),
  assignRobotMap: (id: string, input: { requestId: string; expectedConfigVersion: number; mapVersionId: string }) =>
    apiClient<Envelope<RobotMapAssignment>>(`/api/technical/physical-robots/${id}/map-assignment`, { method: 'PUT', json: input }).then(response => response.data!),
  clearRobotMap: (id: string, input: { requestId: string; expectedConfigVersion: number }) =>
    apiClient<Envelope<RobotMapAssignment>>(`/api/technical/physical-robots/${id}/map-assignment`, { method: 'DELETE', json: input }).then(response => response.data!),
  reloadRobotMap: (id: string) =>
    apiClient<Envelope<{ commandId: string }>>(`/api/technical/physical-robots/${id}/reload-map`, { method: 'POST' }).then(response => response.data!),
  setRobotNav: (id: string, active: boolean) =>
    apiClient<Envelope<RobotNavCommandResult>>(`/api/technical/physical-robots/${id}/nav`, { method: 'PUT', json: { active } }).then(response => response.data!),
  setRobotInitialPose: (id: string, input: { x: number; y: number; yawDeg: number; source?: InitialPoseSource }) =>
    apiClient<Envelope<{ commandId: string; robotId: string; mapKey: string; frameId: string; x: number; y: number; yaw: number; yawDeg: number; state: string }>>(
      `/api/technical/physical-robots/${id}/initial-pose`, { method: 'POST', json: input },
    ).then(response => response.data!),
  /** ADR-0085: the server allocates the robot code (`amr_NN`) and returns it. */
  registerPhysicalRobot: (input: { displayName: string }) =>
    apiClient<Envelope<PhysicalRobotRegistration>>('/api/technical/physical-robots', { method: 'POST', json: input }).then(response => response.data!),
  renamePhysicalRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; displayName: string }) =>
    apiClient<Envelope<RobotRenameResult>>(`/api/technical/physical-robots/${id}/display-name`, { method: 'PUT', json: input }).then(response => response.data!),
  getRobotCredential: (robotCode: string) => apiClient<Envelope<RobotCredentialView>>(`/api/robots/${encodeURIComponent(robotCode)}/credential`).then(response => response.data!),
  issueRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason?: string }) =>
    apiClient<Envelope<RobotCredentialSecret>>(`/api/technical/robots/${encodeURIComponent(robotCode)}/credential`, { method: 'POST', json: input }).then(response => response.data!),
  rotateRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason?: string }) =>
    apiClient<Envelope<RobotCredentialSecret>>(`/api/technical/robots/${encodeURIComponent(robotCode)}/credential/rotate`, { method: 'POST', json: input }).then(response => response.data!),
  revokeRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason: string }) =>
    apiClient<Envelope<{ robotCode: string; status: string; hint: string | null }>>(`/api/robots/${encodeURIComponent(robotCode)}/credential/revoke`, { method: 'POST', json: input }),
  listRobotCredentialAudit: (filter: { action?: string; robotCode?: string; actorUserId?: string; from?: string; to?: string; page: number }) => {
    const query = new URLSearchParams()
    Object.entries(filter).forEach(([key, value]) => { if (value) query.set(key, String(value)) })
    return apiClient<Envelope<{ data: RobotCredentialAudit[]; page: number; pageSize: number; totalItems: number }>>(`/api/admin/audit-logs?${query}`).then(response => response.data!)
  },
  /** ADR-0092: a hand-edited package of a ROBOT_SCAN or EDITED version becomes the next version of the same area. */
  uploadEditedMapPackage: ({ mapVersionId, requestId, package: file }: { mapVersionId: string; requestId: string; package: File }) => {
    const formData = new FormData()
    formData.set('requestId', requestId)
    formData.set('package', file)
    return apiClient<Envelope<MapVersion>>(`/api/technical/map-versions/${mapVersionId}/edited-package`, { method: 'POST', formData }).then(response => response.data!)
  },
  getMapPackage: (id: string) => apiClient<Blob>(`/api/maps/versions/${id}/package`, { responseType: 'blob' }),
  uploadMap: (input: { areaKey: string; areaName: string; requestId: string; package: File; confirmDimensionMismatch?: boolean; createFirstVersion?: boolean }) => {
    const formData = new FormData()
    formData.set('areaKey', input.areaKey)
    formData.set('areaName', input.areaName)
    formData.set('requestId', input.requestId)
    formData.set('package', input.package)
    if (input.confirmDimensionMismatch) formData.set('confirmDimensionMismatch', 'true')
    if (input.createFirstVersion) formData.set('createFirstVersion', 'true')
    return apiClient<Envelope<MapVersion>>('/api/technical/map-versions', { method: 'POST', formData })
      .then(response => response.data!)
  },
  previewPoiImport: (input: PoiImportInput) =>
    apiClient<Envelope<PoiImportPreview>>('/api/technical/poi-imports/preview', { method: 'POST', formData: poiImportForm(input) }).then(response => response.data!),
  importPoiFiles: ({ requestId, evidenceNote, ...input }: PoiImportInput & { requestId: string; evidenceNote: string }) => {
    const formData = poiImportForm(input)
    formData.set('requestId', requestId)
    formData.set('evidenceNote', evidenceNote)
    return apiClient<Envelope<PoiImportResult>>('/api/technical/poi-imports', { method: 'POST', formData }).then(response => response.data!)
  },
  recordDeployment: ({ mapVersionId, requestId, ...input }: Omit<DeploymentCheck, 'id' | 'mapVersionId' | 'checkedAt' | 'passed' | 'displayPassed' | 'evidencePhotoUrls'> & { evidencePhotoUrls?: string[] } & { mapVersionId: string; requestId: string }) =>
    apiClient<Envelope<DeploymentCheck>>(`/api/technical/map-versions/${mapVersionId}/deployment-checks`, {
      method: 'POST', json: { ...input, requestId },
    }).then(response => response.data!),
  listPoiProposals: (mapVersionId?: string) => apiClient<Envelope<PoiProposal[]>>(`/api/staff/poi-proposals${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  getPoiProposal: (id: string) => apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${id}`).then(response => response.data!),
  getPoiHistory: (id: string) => apiClient<Envelope<{ proposalId: string; revisions: PoiRevision[]; verificationRecords: PoiVerification[] }>>(`/api/staff/poi-proposals/${id}/history`).then(response => response.data!),
  listPoiVerificationQueue: (mapVersionId?: string) => apiClient<Envelope<PoiVerificationQueueItem[]>>(`/api/technical/poi-verifications${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  /** ADR-0079: the POI and its first narration draft are saved together. */
  createPoiProposal: (draft: { mapVersionId: string; name: string; purpose: string; description: string | null; x: number; y: number; yaw: number; cameraPreset: string }, narration: { narrationText: string }) =>
    apiClient<Envelope<PoiProposal>>('/api/staff/poi-proposals', { method: 'POST', json: { requestId: crypto.randomUUID(), draft, narration } }).then(response => response.data!),
  revisePoiProposal: (id: string, current: PoiProposal, draft: { mapVersionId: string; name: string; purpose: string; description: string | null; x: number; y: number; yaw: number; cameraPreset: string }) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${id}/draft`, { method: 'PUT', json: { requestId: crypto.randomUUID(), expectedCurrentRevision: current.currentRevision, expectedRowVersion: current.rowVersion, draft } }).then(response => response.data!),
  discardPoiProposal: (proposal: PoiProposal) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/discard`, { method: 'POST', json: { expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  /** ADR-0102: delete a POI no route stops at, with its history (409 POI_IN_ROUTE otherwise). */
  deletePoiProposal: (proposal: PoiProposal) =>
    apiClient<Envelope<{ proposalId: string; name: string }>>(`/api/staff/poi-proposals/${proposal.id}`, { method: 'DELETE' }).then(response => response.data!),
  retirePoiProposal: (proposal: PoiProposal) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/retire`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  /** SCHEDULED and READY Tours whose route stops at this POI, for the "Ngưng dùng" dialog. Same shape as a route's list. */
  poiScheduledTours: (proposalId: string) =>
    apiClient<Envelope<RouteScheduledTour[]>>(`/api/staff/poi-proposals/${proposalId}/scheduled-tours`).then(response => response.data ?? []),
  reactivatePoiProposal: (proposal: PoiProposal) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/reactivate`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  submitPoiProposal: (id: string, proposal: PoiProposal) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/poi-proposals/${id}/submit`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  /**
   * After a FAIL blamed on the robot: the server copies the current revision unchanged and submits the copy, in one
   * transaction (POI_AWAITING_RESULT / POI_ALREADY_PASSED otherwise). Same body and answer as `submitPoiProposal`.
   */
  resubmitPoiSamePose: (id: string, proposal: PoiProposal) =>
    apiClient<Envelope<PoiProposal>>(`/api/staff/manage/pois/${id}/resubmit-same-pose`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  listPoiNarrations: (proposalId: string) => apiClient<Envelope<PoiNarrationRevision[]>>(`/api/staff/poi-proposals/${proposalId}/narrations`).then(response => response.data ?? []),
  /** Creates the draft when `expectedRowVersion` is absent, otherwise edits the current draft in place. */
  savePoiNarrationDraft: ({ proposalId, ...body }: { proposalId: string; expectedRowVersion?: string; narrationText: string; fallbackVideoUrl: string | null }) =>
    apiClient<Envelope<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/draft`, { method: 'PUT', json: { requestId: crypto.randomUUID(), ...body } }).then(response => response.data!),
  approvePoiNarration: ({ proposalId, revisionNumber, expectedRowVersion }: NarrationVersionRef) =>
    apiClient<Envelope<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/${revisionNumber}/approve`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion } }).then(response => response.data!),
  discardPoiNarration: ({ proposalId, revisionNumber, expectedRowVersion }: NarrationVersionRef) =>
    apiClient<Envelope<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/${revisionNumber}/discard`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion } }).then(response => response.data!),
  listRouteTestQueue: () => apiClient<Envelope<VersionedRoute[]>>('/api/technical/route-verifications/queue').then(response => response.data ?? []),
  listRouteRerunQueue: () => apiClient<Envelope<VersionedRoute[]>>('/api/technical/route-verifications/rerun-queue').then(response => response.data ?? []),
  listRouteTestParticipants: () => apiClient<Envelope<RouteTestParticipant[]>>('/api/technical/route-verifications/participants').then(response => response.data ?? []),
  listPoiCheckRuns: (poiRevisionId: string) =>
    apiClient<Envelope<PoiRevisionCheckRunsView>>(`/api/technical/poi-revisions/${poiRevisionId}/check-runs`).then(response => response.data!),
  startPoiCheckRun: (poiRevisionId: string) =>
    apiClient<Envelope<PoiCheckRunView>>(`/api/technical/poi-revisions/${poiRevisionId}/check-runs`, { method: 'POST' }).then(response => response.data!),
  /** Only the run's starter may answer (403 STARTER_ONLY); `confirmed: true` needs `photoUrl` (400 PHOTO_REQUIRED). */
  confirmPoiCheckRunCamera: (runId: string, input: { confirmed: boolean; note: string | null; photoUrl: string | null }) =>
    apiClient<Envelope<PoiCheckRunView>>(`/api/technical/poi-check-runs/${runId}/camera`, { method: 'POST', json: input }).then(response => response.data!),
  cancelPoiCheckRun: (runId: string) =>
    apiClient<Envelope<PoiCheckRunView>>(`/api/technical/poi-check-runs/${runId}/cancel`, { method: 'POST' }).then(response => response.data!),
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
    return apiClient<Envelope<unknown>>(
      `/api/technical/poi-proposals/${proposalId}/revisions/${revisionNumber}/verification`,
      { method: 'POST', json: { ...result, expectedRevisionNumber: revisionNumber, expectedRowVersion, requestId: crypto.randomUUID() } },
    )
  },
}

/* ── Route test by robot (schema v1.34): the robot drives the route's default order once and the server measures
 * each arrival. Separate block so parallel POI work can append beside it without touching these lines. ── */

/**
 * `Aborted` (schema v1.41) is a run stopped by a heavy error, its `abortReason` says which; a light error (deviation,
 * Nav2 could not get there) only fails its leg and the robot drives on, so the run ends `Failed`. `Cancelled` and
 * `TimedOut` are kept for runs ended before v1.41.
 */
export type RouteRobotTestRunStatus = 'Queued' | 'Running' | 'Passed' | 'Failed' | 'Aborted' | 'Cancelled' | 'TimedOut'
export type RouteRobotTestAbortReason = 'TIMEOUT' | 'DISCONNECTED' | 'CANCELLED' | 'ESTOP'
export type RouteRobotTestLegStatus = 'Pending' | 'Running' | 'Arrived' | 'Deviated' | 'Failed'

/**
 * One leg of a robot route test. Nodes: `S` is the revision's start pose, `CURRENT` wherever the robot stood (only as
 * the start of the approach leg), otherwise a POI revision id. The approach leg is not scored.
 */
export type RouteRobotTestLegView = {
  legIndex: number
  fromNode: string
  toNode: string
  fromName: string | null
  toName: string | null
  isApproach: boolean
  status: RouteRobotTestLegStatus
  distanceErrorM: number | null
  /** Why the leg failed: `DEVIATED`, a Nav2 code, or the heavy reason that stopped the run on it. */
  failureCode: string | null
  startedAt: string | null
  finishedAt: string | null
}

/** A point the run did not reach within the threshold; `fromPoiName` is the point the robot drove there from. */
export type RouteRobotTestFailedStop = {
  legIndex: number
  poiRevisionId: string | null
  /** Filled by the revision's run list only, so the point can link to its POI page. */
  proposalId: string | null
  poiName: string
  fromPoiName: string
  reason: string
  offsetM: number | null
}

export type RouteRobotTestRunView = {
  id: string
  routeRevisionId: string
  mapVersionId: string
  robotId: string
  robotCode: string
  robotDisplayName: string | null
  startedByUserId: string
  startedByName: string | null
  startedAt: string
  status: RouteRobotTestRunStatus
  currentLegIndex: number
  legCount: number
  failureCode: string | null
  failureMessage: string | null
  abortReason: RouteRobotTestAbortReason | null
  finishedAt: string | null
  passedRouteTestRunId: string | null
  legs: RouteRobotTestLegView[]
  failedStops: RouteRobotTestFailedStop[]
}

/** A POI of the route whose revision has not passed its check yet (blocker POI_NOT_VERIFIED). */
export type RouteUnverifiedPoi = { proposalId: string; poiRevisionId: string; name: string }

export type RouteRevisionRobotTestRunsView = {
  routeRevisionId: string
  canStart: boolean
  blockerCode: string | null
  blockerMessage: string | null
  unverifiedPois: RouteUnverifiedPoi[]
  readyRobotId: string | null
  readyRobotCode: string | null
  readyRobotDisplayName: string | null
  mapAreaName: string | null
  mapVersionNumber: number | null
  /** Newest first. */
  runs: RouteRobotTestRunView[]
}

/** How often a leg of the route was driven on this map version, by route tests and Tours together, and how often within the threshold. */
export type RouteLegEvidenceRow = { fromNode: string; toNode: string; fromName: string | null; toName: string | null; timesRun: number; timesWithin: number }
export type RouteLegEvidenceView = { routeRevisionId: string; legs: RouteLegEvidenceRow[] }

export const routeRobotTestApi = {
  getRouteRobotTestRuns: (routeRevisionId: string) =>
    apiClient<Envelope<RouteRevisionRobotTestRunsView>>(`/api/technical/route-revisions/${routeRevisionId}/test-runs`).then(response => response.data!),
  /** 409 codes: ROUTE_ALREADY_PASSED, POI_NOT_VERIFIED, NO_READY_ROBOT, NAV_OFF, ROBOT_HELD_FOR_TOUR, ROBOT_BUSY, NOT_LOCALIZED. */
  startRouteRobotTestRun: (routeRevisionId: string) =>
    apiClient<Envelope<RouteRobotTestRunView>>(`/api/technical/route-revisions/${routeRevisionId}/test-runs`, { method: 'POST' }).then(response => response.data!),
  getRouteRobotTestRun: (runId: string) =>
    apiClient<Envelope<RouteRobotTestRunView>>(`/api/technical/route-test-runs/${runId}`).then(response => response.data!),
  cancelRouteRobotTestRun: (runId: string) =>
    apiClient<Envelope<RouteRobotTestRunView>>(`/api/technical/route-test-runs/${runId}/cancel`, { method: 'POST' }).then(response => response.data!),
  getRouteLegEvidence: (routeRevisionId: string) =>
    apiClient<Envelope<RouteLegEvidenceView>>(`/api/technical/route-revisions/${routeRevisionId}/leg-evidence`).then(response => response.data!),
}
