import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'

export const TECHNICAL_HUB_PATH = '/hubs/technical'
/** Sent after a POI proposal change committed (Staff create/submit/revise/retire, Technical import/verify); no payload. */
export const POI_QUEUE_UPDATED = 'PoiQueueUpdated'
/** Sent after a route change committed (Staff save/submit/stop/reopen, Technical test run); no payload. */
export const ROUTE_QUEUE_UPDATED = 'RouteQueueUpdated'
const RESTART_MS = 5_000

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

/**
 * One connection per Technical shell. The hub only says "re-read"; the POI and route APIs stay the source of truth.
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
    const refresh = () => invalidate([...POI_KEYS, ...ROUTE_KEYS])
    const schedule = () => {
      window.clearTimeout(restart)
      if (!disposed) restart = window.setTimeout(start, RESTART_MS)
    }
    const start = () => {
      if (!disposed) void connection.start().then(refresh, schedule)
    }
    connection.on(POI_QUEUE_UPDATED, refreshPois)
    connection.on(ROUTE_QUEUE_UPDATED, refreshRoutes)
    connection.onreconnected(refresh)
    connection.onclose(schedule)
    start()
    return () => {
      disposed = true
      window.clearTimeout(restart)
      connection.off(POI_QUEUE_UPDATED, refreshPois)
      connection.off(ROUTE_QUEUE_UPDATED, refreshRoutes)
      void connection.stop()
    }
  }, [client, user])
}
