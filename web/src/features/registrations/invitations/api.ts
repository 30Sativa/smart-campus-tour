import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type InvitationItem = {
  id: string; rowNumber: number; rowType: string; displayName: string; email: string
  rowVersion: string; accessVersion: number; expiresAt: string; revokedAt: string | null
  emailStatus: 'NOT_REQUESTED' | 'PENDING' | 'ACCEPTED' | 'FAILED' | 'UNKNOWN'
  lastEmailAt: string | null; canSend: boolean; canReissue: boolean; canRevoke: boolean
  /** Viewer presence (docs/architecture.md §3.2.3, since 2026-11-16). Optional: an older backend omits them. */
  viewerPresence?: ViewerPresence; firstEnteredAt?: string | null; lastSeenAt?: string | null; sessionExpiresAt?: string | null
  /** Reissue request (ADR-0086, since 2026-12-05). Optional: an older backend omits them. */
  reissueRequest?: ReissueRequest | null; canRequestReissue?: boolean; canRejectReissueRequest?: boolean
}
export type ReissueRequestReason = 'CODE_LEAKED' | 'DEVICE_CONFLICT' | 'CODE_NOT_WORKING' | 'OTHER'
export type ReissueRejectReason = 'CODE_STILL_VALID' | 'STAFF_WILL_CONTACT' | 'OTHER'
export type ReissueRequest = { state: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'RESOLVED'; reason: ReissueRequestReason
  requestedAt: string; decidedAt: string | null; rejectReason: ReissueRejectReason | null }
/** `reject` false: the Representative asks for a new code; true: Staff turn the pending request down. */
export type ReissueRequestWrite = { invitationId: string; reject: boolean; requestId: string; expectedRowVersion: string
  reason: ReissueRequestReason | ReissueRejectReason }
/** A pending request in the Staff work queue (GET /api/staff/manage/invitation-reissue-requests). */
export type PendingReissueRequest = { requestId: string; registrationId: string; invitationId: string; rowNumber: number
  displayName: string; reason: ReissueRequestReason; requestedAt: string; tourName: string; tourStartAt: string; canReview: boolean }
export type ViewerPresence = 'NOT_ENTERED' | 'CONNECTED' | 'DISCONNECTED' | 'LEFT'
export type InvitationDetails = { enabled: boolean; canIssue: boolean; items: InvitationItem[] }
export type InvitationOperation = 'issue' | 'resend' | 'reissue' | 'revoke'
export type InvitationWrite = { operation: InvitationOperation; invitationId?: string; requestId: string
  expectedRowVersion: string; expectedTourRowVersion?: string }
const path = (registrationId: string) => `/api/registrations/${encodeURIComponent(registrationId)}/invitations`
export const invitationsApi = {
  get: async (id: string, signal?: AbortSignal) => (await apiClient<ApiResponse<InvitationDetails>>(path(id), { signal })).data,
  write: (id: string, input: InvitationWrite) => {
    const { operation, invitationId, ...json } = input
    return apiClient<ApiResponse<null>>(`${path(id)}${invitationId ? '/' + encodeURIComponent(invitationId) : ''}/${operation}`, { method: 'POST', json })
  },
  reissueRequest: (id: string, input: ReissueRequestWrite) => {
    const { invitationId, reject, ...json } = input
    return apiClient<ApiResponse<null>>(`${path(id)}/${encodeURIComponent(invitationId)}/reissue-request${reject ? '/reject' : ''}`, { method: 'POST', json })
  },
  pendingReissueRequests: async (signal?: AbortSignal) =>
    (await apiClient<ApiResponse<PendingReissueRequest[]>>('/api/staff/manage/invitation-reissue-requests', { signal })).data ?? [],
}
