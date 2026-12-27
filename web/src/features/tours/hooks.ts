import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { routeKeys } from '../tour-routes/hooks'
import { versionedRoutesApi } from '../tour-routes/versioned-api'
import { toursApi } from './api/tours'
import { dayEnd, dayStart } from '../../components/ui/campus-time'
import type { CreateTourInput, TourInput, TourListQuery } from './types'

// Separate from the labelled Tour demo's ['admin', 'tours'] cache; never used as its fallback.
export const tourKeys = {
  all: ['admin', 'tour-management'] as const,
  list: (query: TourListQuery) => ['admin', 'tour-management', 'list', query] as const,
  detail: (id: string) => ['admin', 'tour-management', 'detail', id] as const,
  slots: ['admin', 'tour-management', 'slots'] as const,
}

export function newRequestId(): string {
  return crypto.randomUUID()
}

export function useTours(query: TourListQuery) {
  return useQuery({ queryKey: tourKeys.list(query), queryFn: () => toursApi.list(query) })
}
const CALENDAR_SIZE = 100
/** The live Tours of a campus date range, with their robot holds. */
export function useTourCalendar(from: string, to: string, enabled = true) {
  const query: TourListQuery = { from: dayStart(from), to: dayEnd(to), sort: 'scheduledStartAt', page: 1, size: CALENDAR_SIZE }
  return useQuery({ queryKey: tourKeys.list(query), queryFn: () => toursApi.list(query), enabled })
}
/** `quick` also asks which Tour holds each robot over a quick Tour's hold from now; create remains the final check. */
export function useTourRobots(routeRevisionId: string, quick = false) {
  return useQuery({ queryKey: [...tourKeys.all, 'robots', routeRevisionId, quick], queryFn: () => toursApi.robots(routeRevisionId, quick), enabled: Boolean(routeRevisionId) })
}
/** The shifts of one campus date for this route and robot. Refreshed when a create is refused, because a shift was taken meanwhile. */
export function useTourSlots(routeRevisionId: string, robotCode: string, date: string, enabled = true) {
  return useQuery({ queryKey: [...tourKeys.slots, routeRevisionId, robotCode, date], queryFn: () => toursApi.slots(routeRevisionId, robotCode, date, date),
    enabled: enabled && Boolean(routeRevisionId && robotCode && date), retry: false })
}
/** The configured shifts of a campus date range, so the calendar can draw them. */
export function useTourShifts(from: string, to: string, enabled = true) {
  return useQuery({ queryKey: [...tourKeys.all, 'shifts', from, to], queryFn: () => toursApi.shifts(from, to), enabled })
}
export function useTour(id: string | undefined) {
  return useQuery({ queryKey: tourKeys.detail(id ?? ''), queryFn: () => toursApi.get(id!), enabled: Boolean(id), refetchOnWindowFocus: false })
}
/** ADR-0067: the Tour's narration against the newest approved one; refetched with the Tour after any Tour change. */
export function useTourNarration(id: string, enabled = true) {
  return useQuery({ queryKey: [...tourKeys.detail(id), 'narration'], queryFn: () => toursApi.narration(id), enabled: enabled && Boolean(id) })
}
/** ADR-0067: the server rechecks everything under its locks; a refusal can mean the Tour or route changed, so refresh either way. */
export function useRefreshTourNarration() {
  const refresh = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion }: { id: string; requestId: string; rowVersion: string }) =>
    toursApi.refreshNarration(id, { requestId, expectedRowVersion: rowVersion }), onSettled: refresh })
}
export function useTourOperators() {
  return useQuery({ queryKey: [...tourKeys.all, 'operators'], queryFn: toursApi.operators })
}
/** Revisions a new Tour can use; the server rechecks this when the Tour is created. */
export function useTestedRoutes() {
  return useQuery({ queryKey: [...tourKeys.all, 'tested-routes'], queryFn: () => versionedRoutesApi.list(1, true),
    select: page => page.data.filter(route => route.isSubmitted && route.verificationStatus === 'PASS') })
}
function useInvalidateTours() {
  const client = useQueryClient()
  // A Tour reference locks its Route, so Route usage changes too.
  return () => Promise.all([client.invalidateQueries({ queryKey: tourKeys.all }), client.invalidateQueries({ queryKey: routeKeys.all })])
}
export function useCreateTour() {
  const client = useQueryClient()
  // Marked stale, not refetched: the create form's own robot and shift reads would come back showing the new Tour as
  // a clash while the page still waits to leave. Not awaited, so the page's onSuccess runs at once; every list and
  // calendar fetches again when it next mounts.
  const onSuccess = () => {
    for (const queryKey of [tourKeys.all, routeKeys.all]) void client.invalidateQueries({ queryKey, refetchType: 'none' })
  }
  return useMutation({ mutationFn: ({ requestId, input }: { requestId: string; input: CreateTourInput }) =>
    toursApi.create(requestId, input), onSuccess, onError: () => client.invalidateQueries({ queryKey: tourKeys.slots }) })
}
export function useUpdateTour() {
  const onSuccess = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion, routeVersion, input }: { id: string; requestId: string; rowVersion: string; routeVersion: string | null; input: TourInput }) =>
    toursApi.update(id, { requestId, expectedRowVersion: rowVersion, expectedRouteVersion: routeVersion, configuration: input }), onSuccess })
}
export function useCancelTour() {
  const onSuccess = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion, reason }: { id: string; requestId: string; rowVersion: string; reason: string }) =>
    toursApi.cancel(id, { requestId, expectedRowVersion: rowVersion, reason }), onSuccess })
}
export function useChangeTourCapacity() {
  const refresh = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion, capacity }: { id: string; requestId: string; rowVersion: string; capacity: number }) =>
    toursApi.changeCapacity(id, { requestId, expectedRowVersion: rowVersion, capacity }), onSettled: refresh })
}
export function useChangeTourOperator() {
  const refresh = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion, operatorUserId }: { id: string; requestId: string; rowVersion: string; operatorUserId: string }) =>
    toursApi.changeOperator(id, { requestId, expectedRowVersion: rowVersion, operatorUserId }), onSettled: refresh })
}
/** SCHEDULED → READY. The server rechecks every READY condition under its locks. */
export function useMarkTourReady() {
  // A refusal can mean the Tour changed meanwhile (STALE_VERSION), so refresh either way.
  const refresh = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion }: { id: string; requestId: string; rowVersion: string }) =>
    toursApi.markReady(id, { requestId, expectedRowVersion: rowVersion }), onSettled: refresh })
}
/** READY → SCHEDULED, with a reason for the Tour log. */
export function useReopenTour() {
  const refresh = useInvalidateTours()
  return useMutation({ mutationFn: ({ id, requestId, rowVersion, reason }: { id: string; requestId: string; rowVersion: string; reason: string }) =>
    toursApi.reopen(id, { requestId, expectedRowVersion: rowVersion, reason }), onSettled: refresh })
}
/**
 * One idempotency key per attempt: kept while `scope` (action and the Tour's row
 * version) is the same, so a retry after a lost response replays instead of
 * acting twice; renewed once the Tour has changed.
 */
export function useRequestId(scope: string) {
  const [entry, setEntry] = useState(() => ({ scope, id: newRequestId() }))
  if (entry.scope !== scope) {
    const next = { scope, id: newRequestId() }
    setEntry(next)
    return next.id
  }
  return entry.id
}
