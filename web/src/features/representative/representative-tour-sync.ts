import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'
import { repQueryKeys } from './representative-hooks'

/** One connection per Representative shell; the API still decides which Tours this owner may read. */
export function useRepresentativeTourSync() {
  const client = useQueryClient()
  const owner = useAuthStore(state => state.user?.userId)
  useEffect(() => {
    if (!owner) return
    let disposed = false
    let restart: number | undefined
    const connection = createHubConnection('/hubs/representative-tours', {
      accessTokenFactory: () => useAuthStore.getState().accessToken ?? '',
    })
    const refresh = () => {
      if (disposed) return
      void client.invalidateQueries({ queryKey: repQueryKeys.owner(owner),
        predicate: query => query.queryKey[2] === 'tours' || query.queryKey[2] === 'tour' })
    }
    const schedule = () => {
      window.clearTimeout(restart)
      if (!disposed) restart = window.setTimeout(start, 5_000)
    }
    const start = () => {
      if (!disposed) void connection.start().then(refresh, schedule)
    }
    connection.on('TourUpdated', refresh)
    connection.onreconnected(refresh)
    connection.onclose(schedule)
    start()
    return () => {
      disposed = true
      window.clearTimeout(restart)
      connection.off('TourUpdated', refresh)
      void connection.stop()
    }
  }, [client, owner])
}
