import { Link } from 'react-router'
import { buttonClass } from '../../../components/ui/ui-classes'
import { useMapPoiProposals } from '../../technical/technical-hooks'
import { usableForRoute } from '../../technical/poi-labels'
import { latestRouteMap } from './route-map-update'
import type { VersionedRoute } from './versioned-api'
import { useMapVersions } from '../../maps/hooks'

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
  return <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0 text-[13px] leading-5">
      <p className="font-semibold text-[#334155]">Cập nhật bản đồ</p>
      <p id="route-map-update-reason" className="mt-1 break-words text-[#64748b]">{reason ?? 'Đã có bản đồ mới đủ điều kiện. Chọn lại các điểm dừng và lưu thành phiên bản tuyến mới.'}</p>
    </div>
    <div className="shrink-0 self-start">
      {reason ? <button type="button" disabled aria-describedby="route-map-update-reason" className={buttonClass('secondary')}>Cập nhật map mới nhất</button>
        : <Link aria-describedby="route-map-update-reason" className={buttonClass('secondary')} to={`/staff/manage/routes/${route.routeId}/edit?mapVersionId=${encodeURIComponent(latest!.map.id)}`}>Cập nhật map mới nhất</Link>}
    </div>
  </div>
}
