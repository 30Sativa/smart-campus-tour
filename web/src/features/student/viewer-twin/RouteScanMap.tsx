import type { PoiDetail } from '../student-types'
import { ScanMap2D } from './ScanMap2D'
import { useScanMap, type ScanMapMeta } from './scan-map'

/**
 * ADR-0099: the route on the scanned map, with no robot. The journey is the stops the Tour went through, drawn as one
 * line in their order whatever the route voted; the preview shows every stop of the route.
 */
export function RouteScanMap({ tourId, scanMap, stops, title, journey }: { tourId: string; scanMap: ScanMapMeta; stops: PoiDetail[]; title: string; journey: boolean }) {
  const map = useScanMap(tourId, scanMap)
  if (!map.raster) return map.loading ? <p className="st-vt__caption" aria-busy="true">Đang tải bản đồ robot quét…</p> : null
  return <section className="st-route2d" aria-label={title}>
    <ScanMap2D raster={map.raster} pois={journey ? stops.map(stop => ({ ...stop, progress: null })) : stops} title={title} />
  </section>
}
