import { useQuery } from '@tanstack/react-query'
import { diagnosticsApi } from './api/diagnostics-api'
import { technicalKeys } from './technical-keys'

/** The bell (and the menu badges) re-read the Dashboard on their own; the Dashboard page polls faster while it is open. */
export const TECHNICAL_BELL_POLL_MS = 60_000

/**
 * Fleet overview and one robot's diagnostics. Both read the backend's latest in-memory snapshots, so they
 * poll; freshness is judged by the server (`syncFresh`, `diagnosticsFresh`), never by the browser clock.
 */
export function useTechnicalDashboard(refetchInterval: number | false) {
  return useQuery({ queryKey: technicalKeys.dashboard, queryFn: diagnosticsApi.getDashboard, refetchInterval })
}

export function useRobotDiagnostics(robotCode: string, refetchInterval: number | false) {
  return useQuery({ queryKey: [...technicalKeys.robotDiagnostics, robotCode], queryFn: () => diagnosticsApi.getRobotDiagnostics(robotCode), enabled: Boolean(robotCode), refetchInterval })
}
