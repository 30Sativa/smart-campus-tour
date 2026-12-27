import type { PhysicalRobotOption, PhysicalRobotRegistration, RobotCredentialAudit, RobotCredentialView } from '../../robots/api/robots'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type RobotAffectedTour = { tourId: string; name: string; scheduledStartAt: string; state: string }
export type RobotLifecycleResult = { id: string; robotCode: string; deactivatedAt: string | null; deactivationReason: string | null; configVersion: number; affectedTours: RobotAffectedTour[] }
/** ADR-0085: only the name changes; the code stays as the server allocated it. */
export type RobotRenameResult = { id: string; robotCode: string; displayName: string; configVersion: number }
/** "manual" is picked on the map; "lastSaved" is "Dùng lại" (the server publishes the stored pose). */
export type InitialPoseSource = 'manual' | 'lastSaved'
export type RobotNavCommandResult = {
  commandId: string
  robotId: string
  kind: 'StartNav' | 'StopNav'
  state: string
}
export type SetRobotDispatchInput = { id: string; requestId: string; expectedConfigVersion: number; enabled: boolean; reason: string; evidenceRef?: string }
export type SetRobotDispatchResult = { robotId: string; isDispatchEnabled: boolean }
export type ReleaseRobotInspectionInput = { id: string; requestId: string; expectedConfigVersion: number; reason: string }
export type RobotMapAssignment = Pick<PhysicalRobotOption,
  'id' | 'robotCode' | 'assignedMapVersionId' | 'assignedAreaName' | 'assignedVersionNumber' |
  'assignedMapKey' | 'assignedFrameId' | 'mapAssignedAt' | 'mapAssignedByName' | 'configVersion'>
export type RobotCredentialSecret = { secret: string; hint: string; issuedAt: string }

export const robotAdminApi = {
  listRobotAffectedTours: (id: string, mapVersionId?: string) =>
    apiClient<ApiResponse<RobotAffectedTour[]>>(`/api/technical/physical-robots/${id}/affected-tours${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  deactivateRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; reason: string }) =>
    apiClient<ApiResponse<RobotLifecycleResult>>(`/api/technical/physical-robots/${id}/deactivate`, { method: 'POST', json: input }).then(response => response.data!),
  activateRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number }) =>
    apiClient<ApiResponse<RobotLifecycleResult>>(`/api/technical/physical-robots/${id}/activate`, { method: 'POST', json: input }).then(response => response.data!),
  // Picks the body fields explicitly, so a caller passing extra display fields never sends them.
  releaseRobotInspection: ({ id, requestId, expectedConfigVersion, reason }: ReleaseRobotInspectionInput) =>
    apiClient<ApiResponse<{ robotId: string }>>(`/api/technical/physical-robots/${id}/release-inspection`, { method: 'POST', json: { requestId, expectedConfigVersion, reason } }).then(response => response.data!),
  // Picks the body fields explicitly, like releaseRobotInspection.
  setRobotDispatch: ({ id, requestId, expectedConfigVersion, enabled, reason, evidenceRef }: SetRobotDispatchInput) =>
    apiClient<ApiResponse<SetRobotDispatchResult>>(`/api/technical/physical-robots/${id}/dispatch`, { method: 'POST', json: { requestId, expectedConfigVersion, enabled, reason, evidenceRef } }).then(response => response.data!),
  assignRobotMap: (id: string, input: { requestId: string; expectedConfigVersion: number; mapVersionId: string }) =>
    apiClient<ApiResponse<RobotMapAssignment>>(`/api/technical/physical-robots/${id}/map-assignment`, { method: 'PUT', json: input }).then(response => response.data!),
  clearRobotMap: (id: string, input: { requestId: string; expectedConfigVersion: number }) =>
    apiClient<ApiResponse<RobotMapAssignment>>(`/api/technical/physical-robots/${id}/map-assignment`, { method: 'DELETE', json: input }).then(response => response.data!),
  reloadRobotMap: (id: string) =>
    apiClient<ApiResponse<{ commandId: string }>>(`/api/technical/physical-robots/${id}/reload-map`, { method: 'POST' }).then(response => response.data!),
  setRobotNav: (id: string, active: boolean) =>
    apiClient<ApiResponse<RobotNavCommandResult>>(`/api/technical/physical-robots/${id}/nav`, { method: 'PUT', json: { active } }).then(response => response.data!),
  setRobotInitialPose: (id: string, input: { x: number; y: number; yawDeg: number; source?: InitialPoseSource }) =>
    apiClient<ApiResponse<{ commandId: string; robotId: string; mapKey: string; frameId: string; x: number; y: number; yaw: number; yawDeg: number; state: string }>>(
      `/api/technical/physical-robots/${id}/initial-pose`, { method: 'POST', json: input },
    ).then(response => response.data!),
  /** ADR-0085: the server allocates the robot code (`amr_NN`) and returns it. */
  registerPhysicalRobot: (input: { displayName: string }) =>
    apiClient<ApiResponse<PhysicalRobotRegistration>>('/api/technical/physical-robots', { method: 'POST', json: input }).then(response => response.data!),
  renamePhysicalRobot: ({ id, ...input }: { id: string; requestId: string; expectedConfigVersion: number; displayName: string }) =>
    apiClient<ApiResponse<RobotRenameResult>>(`/api/technical/physical-robots/${id}/display-name`, { method: 'PUT', json: input }).then(response => response.data!),
  getRobotCredential: (robotCode: string) => apiClient<ApiResponse<RobotCredentialView>>(`/api/robots/${encodeURIComponent(robotCode)}/credential`).then(response => response.data!),
  issueRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason?: string }) =>
    apiClient<ApiResponse<RobotCredentialSecret>>(`/api/technical/robots/${encodeURIComponent(robotCode)}/credential`, { method: 'POST', json: input }).then(response => response.data!),
  rotateRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason?: string }) =>
    apiClient<ApiResponse<RobotCredentialSecret>>(`/api/technical/robots/${encodeURIComponent(robotCode)}/credential/rotate`, { method: 'POST', json: input }).then(response => response.data!),
  revokeRobotCredential: (robotCode: string, input: { requestId: string; expectedConfigVersion: number; reason: string }) =>
    apiClient<ApiResponse<{ robotCode: string; status: string; hint: string | null }>>(`/api/robots/${encodeURIComponent(robotCode)}/credential/revoke`, { method: 'POST', json: input }),
  listRobotCredentialAudit: (filter: { action?: string; robotCode?: string; actorUserId?: string; from?: string; to?: string; page: number }) => {
    const query = new URLSearchParams()
    Object.entries(filter).forEach(([key, value]) => { if (value) query.set(key, String(value)) })
    return apiClient<ApiResponse<{ data: RobotCredentialAudit[]; page: number; pageSize: number; totalItems: number }>>(`/api/admin/audit-logs?${query}`).then(response => response.data!)
  },
}
