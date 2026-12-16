import { versionedRoutesApi, type VersionedRoute } from './versioned-api'

export type CatalogGroup = 'ready' | 'waiting' | 'issues' | 'stopped'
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

/** What the server already reported against this route, robots aside. The audio completeness flag no longer decides scheduling, as on the detail page. */
function blocked(route: VersionedRoute) {
  return !route.isSubmitted || route.verificationStatus !== 'PASS' || !route.stops.length
    || Boolean(route.retiredPoiNames?.length) || route.scheduleFit === 'TOO_LONG_FOR_SHIFT'
    || route.eligibilityIssues.some(issue => issue !== 'INCOMPLETE_CONTENT_AUDIO_DATA')
}

/** A presentation group of server fields. `hasReadyRobot` comes with the list (ADR-0066); only `false` blocks. */
export function catalogGroup(route: VersionedRoute): CatalogGroup {
  if (!route.isActive) return 'stopped'
  if (blocked(route)) return 'issues'
  return route.hasReadyRobot === false ? 'waiting' : 'ready'
}

/** A passed route still takes no new Tour while no robot on its map is ready (D1). */
export const waitsForRobot = (route: VersionedRoute) =>
  !route.retiredPoiNames?.length && route.isSubmitted && route.verificationStatus === 'PASS' && route.hasReadyRobot === false

/** The one thing Staff reads first at the foot of a card. */
export function catalogReason(route: VersionedRoute) {
  const group = catalogGroup(route)
  if (group === 'stopped') return 'Không nhận Tour mới'
  if (group === 'ready') return 'Có thể chuyển sang lập lịch'
  if (waitsForRobot(route)) return 'Chưa có robot sẵn sàng'
  if (route.retiredPoiNames?.length) return `${route.retiredPoiNames.length} POI ngưng dùng`
  if (!route.stops.length) return 'Chưa có điểm dừng'
  if (!route.isSubmitted) return 'Cần gửi chạy thử'
  if (route.verificationStatus === 'RETURNED') return 'Bị trả lại, cần sửa và gửi lại'
  if (route.verificationStatus !== 'PASS') return 'Cần chạy thử đạt'
  if (route.scheduleFit === 'TOO_LONG_FOR_SHIFT') return 'Cần rút ngắn cho vừa 1 ca'
  const issues = route.eligibilityIssues.filter(issue => issue !== 'INCOMPLETE_CONTENT_AUDIO_DATA').length
  return `${issues} điều kiện chưa đạt để lập lịch`
}

export const catalogLabels: Record<CatalogGroup, string> = {
  ready: 'Đủ điều kiện', waiting: 'Chờ robot', issues: 'Cần xử lý', stopped: 'Ngừng sử dụng',
}

export const CATALOG_SORTS: Array<{ value: CatalogSort; label: string }> = [
  { value: 'ready', label: 'Ưu tiên đủ điều kiện' }, { value: 'name', label: 'Tên tuyến A-Z' },
  { value: 'stops-desc', label: 'Nhiều điểm dừng trước' }, { value: 'stops-asc', label: 'Ít điểm dừng trước' },
]

const priority: Record<CatalogGroup, number> = { ready: 0, waiting: 1, issues: 2, stopped: 3 }
/** Ties keep the server's order, which is already by name; `Array.sort` is stable. */
export function sortCatalog(routes: VersionedRoute[], sort: CatalogSort) {
  if (sort === 'name') return routes
  return [...routes].sort((a, b) => sort === 'stops-desc' ? b.stops.length - a.stops.length
    : sort === 'stops-asc' ? a.stops.length - b.stops.length
      : priority[catalogGroup(a)] - priority[catalogGroup(b)])
}
