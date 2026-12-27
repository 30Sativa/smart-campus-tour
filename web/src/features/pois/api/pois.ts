import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type PoiVerificationMethod = 'MANUAL_CHECK' | 'POSE_CAPTURE' | 'ROBOT_RUN'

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

export type PoiVerification = {
  id: string; proposalId: string; proposalRevisionId: string; revisionNumber: number; mapVersionId: string
  mapKey: string; robotCode: string; resultCode: 'PASS' | 'FAIL'; reached: boolean | null; stopped: boolean | null
  localizationPassed: boolean | null; cameraPresetConfirmed: boolean | null; reason: string | null; evidenceNote: string
  checkedByUserId: string; checkedAt: string; verificationMethod: PoiVerificationMethod; sourceFileSha256: string | null
  /** ADR-0078: the photos saved with a manual check; an older server omits them. */
  evidencePhotoUrls?: string[]
}

export const poisApi = {
  listPoiProposals: (mapVersionId?: string) => apiClient<ApiResponse<PoiProposal[]>>(`/api/staff/poi-proposals${mapVersionId ? `?mapVersionId=${encodeURIComponent(mapVersionId)}` : ''}`).then(response => response.data ?? []),
  getPoiProposal: (id: string) => apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${id}`).then(response => response.data!),
  getPoiHistory: (id: string) => apiClient<ApiResponse<{ proposalId: string; revisions: PoiRevision[]; verificationRecords: PoiVerification[] }>>(`/api/staff/poi-proposals/${id}/history`).then(response => response.data!),
  /** ADR-0079: the POI and its first narration draft are saved together. */
  createPoiProposal: (draft: { mapVersionId: string; name: string; purpose: string; description: string | null; x: number; y: number; yaw: number; cameraPreset: string }, narration: { narrationText: string }) =>
    apiClient<ApiResponse<PoiProposal>>('/api/staff/poi-proposals', { method: 'POST', json: { requestId: crypto.randomUUID(), draft, narration } }).then(response => response.data!),
  revisePoiProposal: (id: string, current: PoiProposal, draft: { mapVersionId: string; name: string; purpose: string; description: string | null; x: number; y: number; yaw: number; cameraPreset: string }) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${id}/draft`, { method: 'PUT', json: { requestId: crypto.randomUUID(), expectedCurrentRevision: current.currentRevision, expectedRowVersion: current.rowVersion, draft } }).then(response => response.data!),
  discardPoiProposal: (proposal: PoiProposal) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/discard`, { method: 'POST', json: { expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  /** ADR-0102: delete a POI no route stops at, with its history (409 POI_IN_ROUTE otherwise). */
  deletePoiProposal: (proposal: PoiProposal) =>
    apiClient<ApiResponse<{ proposalId: string; name: string }>>(`/api/staff/poi-proposals/${proposal.id}`, { method: 'DELETE' }).then(response => response.data!),
  retirePoiProposal: (proposal: PoiProposal) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/retire`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  reactivatePoiProposal: (proposal: PoiProposal) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${proposal.id}/reactivate`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  submitPoiProposal: (id: string, proposal: PoiProposal) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/poi-proposals/${id}/submit`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  /**
   * After a FAIL blamed on the robot: the server copies the current revision unchanged and submits the copy, in one
   * transaction (POI_AWAITING_RESULT / POI_ALREADY_PASSED otherwise). Same body and answer as `submitPoiProposal`.
   */
  resubmitPoiSamePose: (id: string, proposal: PoiProposal) =>
    apiClient<ApiResponse<PoiProposal>>(`/api/staff/manage/pois/${id}/resubmit-same-pose`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRevisionNumber: proposal.currentRevision, expectedRowVersion: proposal.rowVersion } }).then(response => response.data!),
  listPoiNarrations: (proposalId: string) => apiClient<ApiResponse<PoiNarrationRevision[]>>(`/api/staff/poi-proposals/${proposalId}/narrations`).then(response => response.data ?? []),
  /** Creates the draft when `expectedRowVersion` is absent, otherwise edits the current draft in place. */
  savePoiNarrationDraft: ({ proposalId, ...body }: { proposalId: string; expectedRowVersion?: string; narrationText: string; fallbackVideoUrl: string | null }) =>
    apiClient<ApiResponse<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/draft`, { method: 'PUT', json: { requestId: crypto.randomUUID(), ...body } }).then(response => response.data!),
  approvePoiNarration: ({ proposalId, revisionNumber, expectedRowVersion }: NarrationVersionRef) =>
    apiClient<ApiResponse<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/${revisionNumber}/approve`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion } }).then(response => response.data!),
  discardPoiNarration: ({ proposalId, revisionNumber, expectedRowVersion }: NarrationVersionRef) =>
    apiClient<ApiResponse<PoiNarrationRevision>>(`/api/staff/poi-proposals/${proposalId}/narrations/${revisionNumber}/discard`, { method: 'POST', json: { requestId: crypto.randomUUID(), expectedRowVersion } }).then(response => response.data!),
}
