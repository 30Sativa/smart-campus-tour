import type { PoiDetail } from '../student-types'
import { ScanMap2D } from './ScanMap2D'
import { useScanMap, type ScanMapMeta } from './scan-map'

/** ADR-0099: the preview or journey stops on the scanned map. */
export function RouteScanMap({ tourId, scanMap, stops, title, showTitle = false }: {
  tourId: string; scanMap: ScanMapMeta; stops: PoiDetail[]; title: string; showTitle?: boolean
}) {
  const map = useScanMap(tourId, scanMap)
  if (!map.raster) return map.loading ? <p className="st-vt__caption" aria-busy="true">Đang tải bản đồ robot quét…</p> : null
  return <section className={showTitle ? 'st-route2d st-end__journey-card' : 'st-route2d'} aria-label={title}>
    {showTitle && <h3>{title}</h3>}
    <ScanMap2D raster={map.raster} pois={stops} title={title} />
  </section>
}
