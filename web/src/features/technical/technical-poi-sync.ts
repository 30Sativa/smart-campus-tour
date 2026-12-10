import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'

export const TECHNICAL_HUB_PATH = '/hubs/technical'
/** Sent after a POI proposal change committed (Staff create/submit/revise/retire, Technical import/verify); no payload. */
export const POI_QUEUE_UPDATED = 'PoiQueueUpdated'
/** Sent after a route change committed (Staff save/submit/stop/reopen, Technical test run); no payload. */
export const ROUTE_QUEUE_UPDATED = 'RouteQueueUpdated'
/** ADR-0092: a new frame of the map being built is ready; payload `{ sessionId, capturedAt }`. */
export const MAPPING_PREVIEW = 'MappingPreview'
/** ADR-0092: a mapping session changed state; payload `{ sessionId, state }`. */
export const MAPPING_SESSION_UPDATED = 'MappingSessionUpdated'
/** ADR-0092: a scan became a map version; payload `{ sessionId, mapVersionId }`, followed by MappingSessionUpdated. */
export const MAPPING_COMPLETED = 'MappingCompleted'
/** Sent when a robot's navigation state or StartNav/StopNav command updates. */
export const ROBOT_NAV_UPDATED = 'RobotNavUpdated'
/** Sent when a POI robot check run updates. */
export const POI_CHECK_RUN_UPDATED = 'PoiCheckRunUpdated'
/** Sent when a robot route test run updates; args `runId, routeRevisionId, status`, unused: the run views are re-read. */
export const ROUTE_TEST_RUN_UPDATED = 'RouteTestRunUpdated'
const RESTART_MS = 5_000
/** The preview image is re-read at most once a second per session, whatever the robot sends. */
export const PREVIEW_MIN_INTERVAL_MS = 1_000

/** Everything a POI change can move: the POI lists and queue, a POI's detail/history, and the dashboard counts. */
const POI_KEYS = [
  ['technical', 'poi-proposals'],
  ['technical', 'poi-proposal'],
  ['technical', 'poi-history'],
  ['technical', 'dashboard'],
] as const

/** Everything a route change can move: the route-test queues, lists and details, and the dashboard (the bell). */
const ROUTE_KEYS = [
  ['technical', 'route-tests'],
  ['technical', 'dashboard'],
] as const

/** A session's state moves its screen, the robot it holds, the area list (a new area) and the dashboard's work list. */
const MAPPING_KEYS = [
  ['technical', 'mapping-sessions'],
  ['technical', 'physical-robots'],
  ['technical', 'map-areas'],
  ['technical', 'dashboard'],
] as const

/** A finished scan adds a map version. */
const MAP_KEYS = [['technical', 'maps']] as const

const ROBOT_NAV_KEYS = [
  ['technical', 'physical-robots'],
  ['technical', 'poi-check-runs'],
  ['technical', 'route-test-runs'],
  ['technical', 'dashboard'],
] as const

const POI_CHECK_RUN_KEYS = [
  ['technical', 'poi-check-runs'],
  ['technical', 'poi-proposals'],
  ['technical', 'physical-robots'],
  ['technical', 'dashboard'],
] as const

/** A route test run moves its run and revision views, the route lists (a PASS), the robot it holds and the dashboard. */
const ROUTE_TEST_RUN_KEYS = [
  ['technical', 'route-test-runs'],
  ['technical', 'route-tests'],
  ['technical', 'physical-robots'],
  ['technical', 'dashboard'],
] as const

const sessionIdOf = (payload: unknown) =>
  typeof payload === 'object' && payload !== null && 'sessionId' in payload && typeof payload.sessionId === 'string' ? payload.sessionId : null

/**
 * One connection per Technical shell. The hub only says "re-read"; the POI, route and mapping APIs stay the source of truth.
 * Automatic reconnect covers short drops; a closed connection (e.g. its JWT expired) is restarted with the
 * current token after a pause, until the shell unmounts. Signals missed while down are caught up on (re)connect.
 */
export function useTechnicalPoiSync() {
  const client = useQueryClient()
  const user = useAuthStore(state => state.user?.userId)
  useEffect(() => {
    if (!user) return
    let disposed = false
    let restart: number | undefined
    let connection: ReturnType<typeof createHubConnection>
    try {
      connection = createHubConnection(TECHNICAL_HUB_PATH, {
        accessTokenFactory: () => useAuthStore.getState().accessToken ?? '',
      })
    } catch (error) {
      // A realtime hint is optional: without it the pages still read on navigation.
      console.error('[technical-poi-sync] cannot create the technical hub connection', error)
      return
    }
    const invalidate = (keys: ReadonlyArray<readonly string[]>) => {
      if (disposed) return
      for (const queryKey of keys) void client.invalidateQueries({ queryKey })
    }
    const refreshPois = () => invalidate(POI_KEYS)
    const refreshRoutes = () => invalidate(ROUTE_KEYS)
    const refreshMapping = () => invalidate(MAPPING_KEYS)
    const refreshCompleted = () => invalidate([...MAPPING_KEYS, ...MAP_KEYS])
    const refreshRobotNav = () => invalidate(ROBOT_NAV_KEYS)
    const refreshPoiCheckRun = () => invalidate(POI_CHECK_RUN_KEYS)
    const refreshRouteTestRun = () => invalidate(ROUTE_TEST_RUN_KEYS)
    // Per session: when its image was last re-read, and the one trailing re-read waiting for the second to pass.
    const previewAt = new Map<string, number>()
    const previewTimers = new Map<string, number>()
    const reloadPreview = (sessionId: string) => {
      previewTimers.delete(sessionId)
      previewAt.set(sessionId, Date.now())
      invalidate([['technical', 'mapping-preview', sessionId]])
    }
    const refreshPreview = (payload: unknown) => {
      const sessionId = sessionIdOf(payload)
      if (!sessionId || disposed || previewTimers.has(sessionId)) return
      const wait = (previewAt.get(sessionId) ?? 0) + PREVIEW_MIN_INTERVAL_MS - Date.now()
      if (wait <= 0) reloadPreview(sessionId)
      else previewTimers.set(sessionId, window.setTimeout(() => reloadPreview(sessionId), wait))
    }
    const refresh = () => invalidate([...POI_KEYS, ...ROUTE_KEYS, ...MAPPING_KEYS, ...MAP_KEYS, ['technical', 'mapping-preview'], ['technical', 'poi-check-runs'], ['technical', 'route-test-runs']])
    const schedule = () => {
      window.clearTimeout(restart)
      if (!disposed) restart = window.setTimeout(start, RESTART_MS)
    }
    const start = () => {
      if (!disposed) void connection.start().then(refresh, schedule)
    }
    connection.on(POI_QUEUE_UPDATED, refreshPois)
    connection.on(ROUTE_QUEUE_UPDATED, refreshRoutes)
    connection.on(MAPPING_PREVIEW, refreshPreview)
    connection.on(MAPPING_SESSION_UPDATED, refreshMapping)
    connection.on(MAPPING_COMPLETED, refreshCompleted)
    connection.on(ROBOT_NAV_UPDATED, refreshRobotNav)
    connection.on(POI_CHECK_RUN_UPDATED, refreshPoiCheckRun)
    connection.on(ROUTE_TEST_RUN_UPDATED, refreshRouteTestRun)
    connection.onreconnected(refresh)
    connection.onclose(schedule)
    start()
    return () => {
      disposed = true
      window.clearTimeout(restart)
      for (const timer of previewTimers.values()) window.clearTimeout(timer)
      connection.off(POI_QUEUE_UPDATED, refreshPois)
      connection.off(ROUTE_QUEUE_UPDATED, refreshRoutes)
      connection.off(MAPPING_PREVIEW, refreshPreview)
      connection.off(MAPPING_SESSION_UPDATED, refreshMapping)
      connection.off(MAPPING_COMPLETED, refreshCompleted)
      connection.off(ROBOT_NAV_UPDATED, refreshRobotNav)
      connection.off(POI_CHECK_RUN_UPDATED, refreshPoiCheckRun)
      connection.off(ROUTE_TEST_RUN_UPDATED, refreshRouteTestRun)
      void connection.stop()
    }
  }, [client, user])
}
