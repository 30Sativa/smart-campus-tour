import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { notify } from '../../components/ui/toast-store'
import { versionedRoutesApi } from '../tour-routes/versioned-api'
import { robotKeys } from '../robots/hooks'
import { type RouteRobotTestRunStatus, type RouteRobotTestRunView, routeTestsApi } from './api/route-tests'
import { technicalKeys } from './technical-keys'

export function useRouteTestQueue() {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'queue'], queryFn: routeTestsApi.listRouteTestQueue })
}

/** Routes whose PASS was measured the old way and cannot be scheduled until a new run is recorded (ADR-0048). */
export function useRouteRerunQueue() {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'rerun'], queryFn: routeTestsApi.listRouteRerunQueue })
}

/** Current revisions, the only place recorded route results can be listed from. */
export function useSubmittedRoutes() {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'routes'], queryFn: () => versionedRoutesApi.list() })
}

export function useRouteRevision(routeId: string, revisionId: string) {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'detail', revisionId], queryFn: () => versionedRoutesApi.get(routeId, revisionId) })
}

/** The save before the one being tested, to show what changed; nothing is read until its id is known. */
export function usePreviousRevision(routeId: string, revisionId: string | undefined) {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'detail', revisionId], queryFn: () => versionedRoutesApi.get(routeId, revisionId), enabled: Boolean(revisionId) })
}

export function useRouteTestParticipants() {
  return useQuery({ queryKey: [...technicalKeys.routeTests, 'participants'], queryFn: routeTestsApi.listRouteTestParticipants })
}

/* ── Route test by robot (schema v1.34). Separate block so parallel POI work can append beside it. ── */

const routeTestRunKeys = {
  revision: (routeRevisionId: string) => [...technicalKeys.routeTestRuns, 'revision', routeRevisionId] as const,
  run: (runId: string) => [...technicalKeys.routeTestRuns, 'run', runId] as const,
  legs: (routeRevisionId: string) => [...technicalKeys.routeTestRuns, 'legs', routeRevisionId] as const,
}
const ROUTE_TEST_RUN_POLL_MS = 3_000

/** The robot is still on the run: waiting for it to take the command, or driving. */
export const isOpenRouteTestRun = (status: RouteRobotTestRunStatus) => status === 'Queued' || status === 'Running'

/** Whether a robot run can start on this revision (and why not), the robot that would drive it, and its runs, newest first. */
export function useRouteRobotTestRuns(routeRevisionId: string) {
  return useQuery({ queryKey: routeTestRunKeys.revision(routeRevisionId), queryFn: () => routeTestsApi.getRouteRobotTestRuns(routeRevisionId) })
}

/** How often each leg of the revision was driven on its map, by route tests and Tours, and how often within the threshold. */
export function useRouteLegEvidence(routeRevisionId: string) {
  return useQuery({ queryKey: routeTestRunKeys.legs(routeRevisionId), queryFn: () => routeTestsApi.getRouteLegEvidence(routeRevisionId) })
}

/** Everything a run can move: the revision's runs and legs, the route lists and details (PASS), the robots (busy) and the dashboard. */
function useRouteTestRunRefresh() {
  const client = useQueryClient()
  return (routeRevisionId: string) => Promise.all([
    routeTestRunKeys.revision(routeRevisionId), routeTestRunKeys.legs(routeRevisionId), technicalKeys.routeTests, robotKeys.all, technicalKeys.dashboard,
  ].map(queryKey => client.invalidateQueries({ queryKey })))
}

/**
 * One run, read every 3 s while the robot is on it; nothing is read for a run that already ended. When a read finds the
 * run just ended, the revision's list (canStart, the route's PASS) is re-read once, even if the hub signal is lost.
 */
export function useRouteRobotTestRun(run: Pick<RouteRobotTestRunView, 'id' | 'status'> | null) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  const runId = run?.id ?? ''
  return useQuery({
    queryKey: routeTestRunKeys.run(runId),
    queryFn: async () => {
      const before = client.getQueryData<RouteRobotTestRunView>(routeTestRunKeys.run(runId))
      const next = await routeTestsApi.getRouteRobotTestRun(runId)
      if (!isOpenRouteTestRun(next.status) && (!before || isOpenRouteTestRun(before.status))) void refresh(next.routeRevisionId)
      return next
    },
    enabled: Boolean(run && isOpenRouteTestRun(run.status)),
    refetchInterval: query => {
      const status = query.state.data?.status
      return status && !isOpenRouteTestRun(status) ? false : ROUTE_TEST_RUN_POLL_MS
    },
  })
}

/** Refusals (409) are shown by the caller beside the button; the list is re-read so its blocker matches the refusal. */
export function useStartRouteRobotTestRun(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: () => routeTestsApi.startRouteRobotTestRun(routeRevisionId),
    onSuccess: run => {
      client.setQueryData(routeTestRunKeys.run(run.id), run)
      notify({ title: 'Đã gửi lệnh chạy thử tuyến', detail: 'Robot đi hết các điểm theo thứ tự của tuyến. Theo dõi từng chặng ngay tại đây.' })
      return refresh(routeRevisionId)
    },
    onError: () => refresh(routeRevisionId),
  })
}

export function useCancelRouteRobotTestRun(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: (runId: string) => routeTestsApi.cancelRouteRobotTestRun(runId),
    onSuccess: run => {
      client.setQueryData(routeTestRunKeys.run(run.id), run)
      notify({ tone: 'info', title: 'Đã hủy lần chạy thử tuyến', detail: 'Robot bỏ lệnh chạy thử đang chạy. Có thể chạy lại khi sẵn sàng.' })
      return refresh(routeRevisionId)
    },
    onError: () => refresh(routeRevisionId),
  })
}

/** ADR-0102: Technical returns a revision still waiting for its run to Staff, with a reason of at least 10 characters. */
export function useReturnRouteToStaff(routeRevisionId: string) {
  const client = useQueryClient()
  const refresh = useRouteTestRunRefresh()
  return useMutation({
    mutationFn: (reason: string) => versionedRoutesApi.returnToStaff(routeRevisionId, reason),
    onSuccess: route => {
      notify({ title: `Đã trả lại tuyến ${route.name} cho Staff`, detail: 'Staff sửa tuyến rồi gửi phiên bản mới để chạy thử.' })
      return Promise.all([refresh(routeRevisionId), client.invalidateQueries({ queryKey: ['versioned-routes'] })])
    },
  })
}
