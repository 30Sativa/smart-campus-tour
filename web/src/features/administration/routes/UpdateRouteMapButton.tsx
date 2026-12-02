import { Link } from 'react-router'
import { buttonClass } from '../../../components/ui/ui-classes'
import { useMapPoiProposals, useMapVersions } from '../../technical/technical-hooks'
import { usableForRoute } from '../../technical/poi-labels'
import { latestRouteMap } from './route-map-update'
import type { VersionedRoute } from './versioned-api'

export function UpdateRouteMapButton({ route }: { route: Pick<VersionedRoute, 'routeId' | 'mapVersionId'> }) {
  const maps = useMapVersions()
  const latest = latestRouteMap(maps.data ?? [], route.mapVersionId)
  // Only that map's POIs: the unfiltered list stops at the 100 most recently updated POIs.
  const pois = useMapPoiProposals(latest?.canUseForPoiPreparation ? latest.map.id : null)
  const reason = maps.isPending ? 'Đang kiểm tra map mới…'
    : maps.isError ? 'Chưa kiểm tra được map mới. Tải lại trang để thử lại.'
    : !latest ? 'Tuyến đang dùng map mới nhất còn hoạt động của khu vực.'
    : !latest.canUseForPoiPreparation ? 'Map mới nhất chưa đạt kiểm tra kỹ thuật.'
    : pois.isPending ? 'Đang kiểm tra map mới…'
    : pois.isError ? 'Chưa kiểm tra được map mới. Tải lại trang để thử lại.'
    : !(pois.data ?? []).some(poi => poi.revision.mapVersionId === latest.map.id && usableForRoute(poi))
      ? 'Map mới nhất chưa có POI đạt kiểm chứng và có thuyết minh đã duyệt.' : null
  return <span className="flex max-w-xs flex-col items-end gap-1">
    {reason ? <button type="button" disabled aria-describedby="route-map-update-reason" className={buttonClass('secondary')}>Cập nhật map mới nhất</button>
      : <Link className={buttonClass('secondary')} to={`/staff/manage/routes/${route.routeId}/edit?mapVersionId=${encodeURIComponent(latest!.map.id)}`}>Cập nhật map mới nhất</Link>}
    {reason && <span id="route-map-update-reason" className="text-right text-xs text-[#64748b]">{reason}</span>}
  </span>
}
