import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

/** One Technical Staff outcome Staff acts on (`GET /api/staff/notifications`, docs/architecture.md). */
export type StaffNotification = {
  id: number
  occurredAt: string
  action: string
  resultCode: string | null
  /** The POI proposal, Route, map version or robot to open; null when it is gone. */
  targetId: string | null
  subject: string | null
  revisionNumber: number | null
  robotCode: string | null
  actorName: string | null
  /** The points a robot route test run failed (ROUTE_TEST_RUN_FAILED); null or absent otherwise. */
  failedPoints?: StaffNotificationFailedPoint[] | null
}

/** A point the robot reached off target (`DEVIATED`, with `offsetM`) or not at all (the robot's Nav2 code). */
export type StaffNotificationFailedPoint = {
  poiName: string
  fromPoiName: string
  reason: string
  offsetM: number | null
}

export const STAFF_NOTIFICATION_SIZE = 30
/**
 * Sent on `/hubs/operations` after a Technical Staff outcome committed (no payload, docs/architecture.md §3.1.2);
 * the Staff shell's hub subscription re-reads the bell on it. The poll stays as the fallback for a lost signal.
 */
export const STAFF_NOTIFICATIONS_UPDATED = 'StaffNotificationsUpdated'
const POLL_MS = 20_000

export const staffNotificationKeys = { list: ['staff', 'notifications'] as const }

export function useStaffNotifications() {
  return useQuery({
    queryKey: staffNotificationKeys.list,
    queryFn: () => apiClient<ApiResponse<StaffNotification[]>>(`/api/staff/notifications?size=${STAFF_NOTIFICATION_SIZE}`)
      .then(response => response.data ?? []),
    refetchInterval: POLL_MS,
  })
}
