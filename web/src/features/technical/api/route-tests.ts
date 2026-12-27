import { apiClient } from '../../../api/client'
import type { VersionedRoute } from '../../tour-routes/versioned-api'
import type { ApiResponse } from '../../../api/contracts/shared'

export type RouteTestParticipant = { userId: string; fullName: string; username: string }

/* ── Route test by robot (schema v1.34): the robot drives the route's default order once and the server measures
 * each arrival. ── */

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

export const routeTestsApi = {
  listRouteTestQueue: () => apiClient<ApiResponse<VersionedRoute[]>>('/api/technical/route-verifications/queue').then(response => response.data ?? []),
  listRouteRerunQueue: () => apiClient<ApiResponse<VersionedRoute[]>>('/api/technical/route-verifications/rerun-queue').then(response => response.data ?? []),
  listRouteTestParticipants: () => apiClient<ApiResponse<RouteTestParticipant[]>>('/api/technical/route-verifications/participants').then(response => response.data ?? []),
  getRouteRobotTestRuns: (routeRevisionId: string) =>
    apiClient<ApiResponse<RouteRevisionRobotTestRunsView>>(`/api/technical/route-revisions/${routeRevisionId}/test-runs`).then(response => response.data!),
  /** 409 codes: ROUTE_ALREADY_PASSED, POI_NOT_VERIFIED, NO_READY_ROBOT, NAV_OFF, ROBOT_HELD_FOR_TOUR, ROBOT_BUSY, NOT_LOCALIZED. */
  startRouteRobotTestRun: (routeRevisionId: string) =>
    apiClient<ApiResponse<RouteRobotTestRunView>>(`/api/technical/route-revisions/${routeRevisionId}/test-runs`, { method: 'POST' }).then(response => response.data!),
  getRouteRobotTestRun: (runId: string) =>
    apiClient<ApiResponse<RouteRobotTestRunView>>(`/api/technical/route-test-runs/${runId}`).then(response => response.data!),
  cancelRouteRobotTestRun: (runId: string) =>
    apiClient<ApiResponse<RouteRobotTestRunView>>(`/api/technical/route-test-runs/${runId}/cancel`, { method: 'POST' }).then(response => response.data!),
  getRouteLegEvidence: (routeRevisionId: string) =>
    apiClient<ApiResponse<RouteLegEvidenceView>>(`/api/technical/route-revisions/${routeRevisionId}/leg-evidence`).then(response => response.data!),
}
