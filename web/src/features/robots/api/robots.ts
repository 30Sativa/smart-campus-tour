import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type PhysicalRobotRegistration = { id: string; robotCode: string; displayName: string | null }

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

export type BridgeVersionView = {
  commit: string | null
  build: number | null
  seenAt: string | null
  status: 'CURRENT' | 'OUTDATED' | 'UNVERIFIABLE' | 'UNREPORTED'
  requiredCommit: string | null
  requiredBuild: number | null
}

export type ActiveMappingSession = { id: string; areaKey: string; areaName: string; state: 'RUNNING' | 'SAVING'; startedAt: string }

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

export const robotsApi = {
  listPhysicalRobots: () => apiClient<ApiResponse<PhysicalRobotOption[]>>('/api/technical/physical-robots').then(response => response.data ?? []),
  listAllPhysicalRobots: () => apiClient<ApiResponse<PhysicalRobotOption[]>>('/api/technical/physical-robots?includeDeactivated=true').then(response => response.data ?? []),
}
