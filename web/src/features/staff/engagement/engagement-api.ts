import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

/**
 * Viewer engagement report for Staff (ADR-0071, docs/architecture.md §7.3). Aggregates only: no row here
 * names a viewer, and questions are counted, never stored as text (BR-42).
 */
export type RowType = 'INDIVIDUAL' | 'SHARED_VIEWING'

export type EngagementTourOutcome = 'COMPLETED' | 'ENDED_EARLY' | 'CANCELLED_BEFORE_START' | 'RUNNING' | 'UPCOMING'
export type EngagementOutcomeFilter = '' | 'COMPLETED' | 'ENDED_EARLY'

export type AudienceSegment = {
  rowType: RowType | string
  acceptedRows: number
  joinedRows: number
  votedRows: number
  questions: number
}

export type QuestionTotals = { total: number; waitingRoom: number; duringTour: number; atStops: number; outOfScope: number }

export type EngagementSignal = 'MOST_QUESTIONS' | 'MOST_LEFT' | 'MOST_VOTED' | 'OVER_DWELL' | 'SHORT_DWELL' | 'SKIPPED' | 'NO_QUESTIONS'

export type TourTimelineEvent = {
  type: string
  category: 'LIFECYCLE' | 'STOP' | 'VOTING' | 'INCIDENT' | 'RECOVERY' | string
  at: string
  stopName?: string | null
  reasonCode?: string | null
  note?: string | null
  votes?: number | null
}

export type StopEngagement = {
  stopId: string
  poiId: string
  name: string
  plannedOrder: number
  visitOrder: number | null
  outcome: 'VISITED' | 'SKIPPED' | 'NOT_REACHED'
  arrivedAt: string | null
  actualDwellSeconds: number | null
  plannedDwellSeconds: number
  questions: number
  ballotVoters: number
  votesReceived: number
  viewersLeft: number
  signals: EngagementSignal[]
  dwellDifferenceSeconds?: number | null
  ballotOpened?: boolean
  eligibleAsVoteCandidate?: boolean
}

export type TourEngagement = {
  tourId: string
  name: string
  state: string
  scheduledStartAt: string
  startedAt: string | null
  endedAt: string | null
  routeName: string | null
  audience: AudienceSegment[]
  questions: QuestionTotals
  viewersLeftDuringTour: number
  stops: StopEngagement[]
  routeId?: string | null
  routeRevisionId?: string | null
  outcomeKind?: EngagementTourOutcome | string
  endReason?: string | null
  viewerChoosesNextStop?: boolean
  plannedDurationSeconds?: number | null
  actualDurationSeconds?: number | null
  visitedStops?: number
  skippedStops?: number
  notReachedStops?: number
  routeCompletionRate?: number | null
  joinRate?: number | null
  votingParticipationRate?: number | null
  ballotsOpened?: number
  timeline?: TourTimelineEvent[] | null
}

export type PoiEngagement = {
  poiId: string
  name: string
  tours: number
  visits: number
  skips: number
  questions: number
  questionsPerVisit: number | null
  averageDwellSeconds: number | null
  averagePlannedDwellSeconds: number | null
  votesReceived: number
  viewersLeft: number
  signals: EngagementSignal[]
  notReached?: number
  skipRate?: number | null
  averageDwellDifferenceSeconds?: number | null
  voteEligibleTours?: number
  joinedInVisitedTours?: number
  dropOffRate?: number | null
  latestRouteId?: string | null
  routeCount?: number
}

export type EngagementTourRow = {
  tourId: string
  name: string
  state: string
  startedAt: string | null
  routeName: string | null
  acceptedRows: number
  joinedRows: number
  questions: number
  viewersLeft: number
  outcomeKind?: EngagementTourOutcome | string
  actualDurationSeconds?: number | null
  visitedStops?: number
  totalStops?: number
  votedRows?: number
  viewerChoosesNextStop?: boolean
}

export type EngagementTrendPoint = {
  bucketStart: string
  label: string
  tourCount: number
  completedCount: number
  endedEarlyCount: number
  acceptedRows: number
  joinedRows: number
  joinRate: number | null
  questions: number
  questionsPerTour: number | null
  viewersLeft: number
}

export type EngagementRouteOption = {
  routeId: string
  name: string
}

export type EngagementOverview = {
  from: string
  to: string
  tourCount: number
  joinRate: number | null
  questionsPerTour: number | null
  audience: AudienceSegment[]
  questions: QuestionTotals
  pois: PoiEngagement[]
  tours: EngagementTourRow[]
  truncated: boolean
  completedTourCount?: number
  endedEarlyTourCount?: number
  cancelledBeforeStartTourCount?: number
  totalScheduledTourCount?: number
  completionRate?: number | null
  executedCompletionRate?: number | null
  votingTourCount?: number
  votingParticipationRate?: number | null
  averageDwellSeconds?: number | null
  averagePlannedDwellSeconds?: number | null
  trends?: EngagementTrendPoint[] | null
  routes?: EngagementRouteOption[] | null
}

export type OverviewFilters = {
  routeId?: string
  outcome?: EngagementOutcomeFilter
}

export const engagementKeys = {
  all: ['staff', 'engagement'] as const,
  overview: (from: string, to: string, filters: OverviewFilters = {}) =>
    [...engagementKeys.all, 'overview', from, to, filters.routeId ?? '', filters.outcome ?? ''] as const,
  tour: (tourId: string) => [...engagementKeys.all, 'tour', tourId] as const,
}

export const engagementApi = {
  overview: (from: string, to: string, filters: OverviewFilters = {}) => {
    const params = new URLSearchParams({ from, to })
    if (filters.routeId) params.set('routeId', filters.routeId)
    if (filters.outcome) params.set('outcome', filters.outcome)
    return apiClient<ApiResponse<EngagementOverview>>(`/api/staff/engagement?${params}`).then(r => r.data!)
  },
  tour: (tourId: string) =>
    apiClient<ApiResponse<TourEngagement>>(`/api/staff/manage/tours/${encodeURIComponent(tourId)}/engagement`).then(r => r.data!),
}

export function useEngagementOverview(from: string, to: string, filters: OverviewFilters = {}, enabled = true) {
  return useQuery({
    queryKey: engagementKeys.overview(from, to, filters),
    queryFn: () => engagementApi.overview(from, to, filters),
    enabled,
  })
}

/** A running Tour is re-read every 30 s; an ended one does not change. */
export function useTourEngagement(tourId: string) {
  return useQuery({
    queryKey: engagementKeys.tour(tourId),
    queryFn: () => engagementApi.tour(tourId),
    refetchInterval: query => (query.state.data?.state === 'RUNNING' ? 30_000 : false),
  })
}
