import { useQuery } from '@tanstack/react-query'
import { robotsApi } from './api/robots'

/** Every physical-robot list starts with this key, so one invalidation refreshes the pickers, pages and dashboards. */
export const robotKeys = {
  all: ['technical', 'physical-robots'] as const,
}

export function usePhysicalRobots(enabled = true, refetchInterval: number | false = false) {
  return useQuery({ queryKey: robotKeys.all, queryFn: robotsApi.listPhysicalRobots, enabled, refetchInterval })
}

/** The robot page only; every picker uses usePhysicalRobots, which leaves deactivated robots out. */
export function useAllPhysicalRobots(refetchInterval: number | false = false) {
  return useQuery({ queryKey: [...robotKeys.all, 'all'], queryFn: robotsApi.listAllPhysicalRobots, refetchInterval })
}
