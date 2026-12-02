import { versionedRoutesApi, type VersionedRoute } from './versioned-api'

export type CatalogGroup = 'ready' | 'waiting' | 'issues' | 'checking' | 'unknown' | 'stopped'
export type RobotCheck = { state: 'pending' } | { state: 'error' } | { state: 'success'; usable: boolean }
export type CatalogFilter = 'all' | 'ready' | 'waiting' | 'issues'
export type CatalogSort = 'ready' | 'name' | 'stops-desc' | 'stops-asc'

/** Fetch every server page before filtering, so a match is never hidden on another page. */
export async function loadRouteCatalog(active: boolean) {
  const first = await versionedRoutesApi.list(1, active)
  const rows = [...first.data]
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    const next = await versionedRoutesApi.list(page, active)
    rows.push(...next.data)
  }
  return rows
}

export function needsRobotCheck(route: VersionedRoute) {
  return route.isActive && route.isSubmitted && route.verificationStatus === 'PASS' && route.stops.length > 0
    && !route.retiredPoiNames?.length && route.scheduleFit !== 'TOO_LONG_FOR_SHIFT'
    && route.eligibilityIssues.length === 0
}

export function catalogGroup(route: VersionedRoute, robot?: RobotCheck): CatalogGroup {
  if (!route.isActive) return 'stopped'
  if (!needsRobotCheck(route)) return 'issues'
  if (!robot || robot.state === 'pending') return 'checking'
  if (robot.state === 'error') return 'unknown'
  return robot.usable ? 'ready' : 'waiting'
}

export const catalogLabels: Record<CatalogGroup, string> = {
  ready: 'Đủ điều kiện lập lịch', waiting: 'Chờ robot', issues: 'Cần xử lý',
  checking: 'Đang kiểm tra robot', unknown: 'Chưa rõ trạng thái robot', stopped: 'Ngừng sử dụng',
}
const priority: Record<CatalogGroup, number> = { ready: 0, waiting: 1, checking: 2, unknown: 3, issues: 4, stopped: 5 }
export function compareCatalogRoutes(a: VersionedRoute, b: VersionedRoute, sort: CatalogSort, groups: ReadonlyMap<string, CatalogGroup>) {
  const byName = () => a.name.localeCompare(b.name, 'vi') || a.routeId.localeCompare(b.routeId)
  if (sort === 'name') return byName()
  if (sort === 'stops-desc') return b.stops.length - a.stops.length || byName()
  if (sort === 'stops-asc') return a.stops.length - b.stops.length || byName()
  return priority[groups.get(a.routeId) ?? 'checking'] - priority[groups.get(b.routeId) ?? 'checking'] || byName()
}
