import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Map as MapIcon } from 'lucide-react'
import type { TwinRoomStage } from '../components/TwinRoomLayout'
import type { PoiDetail } from '../student-types'
import { useFpsGuard, useTwinCapability } from './device-capability'
import { RouteScanMap } from './RouteScanMap'
import type { ScanMapMeta } from './scan-map'
import { ViewerTwin } from './ViewerTwin'
import type { UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import { journeyStops, placedPois, twinAvailable } from './viewer-twin-model'

type Kind = 'preview' | 'journey'
type Props = {
  tourId: string
  pois: PoiDetail[]
  mapKey: string | null | undefined
  /** ADR-0099: the route's scanned map, drawn where the 3D map is left out. */
  scanMap?: ScanMapMeta | null
  /** ADR-0100: the model uploaded for the route's map version. */
  model?: UploadedModelRef | null
  /** `preview`: the waiting room, before the Tour. `journey`: the end screen, the stops it went through. */
  kind: Kind
}

/** Said where the route's 3D map was once the slow-device guard closed it; the 2D scanned map takes its place. */
export const ROUTE_TWIN_TOO_SLOW_TEXT = 'Bản đồ 3D chạy chậm trên thiết bị này nên trang đã tắt bản đồ 3D.'

export type RouteTwin = {
  /** Folded: the card that opens the 3D map, or the 2D scanned map in its place; null while open or where nothing is drawn. */
  card: ReactNode
  /** Open: the 3D map as the page's full-screen view (TwinRoomLayout). */
  stage?: TwinRoomStage
}

/**
 * ADR-0091 around the running Tour: the 3D Twin of the route with no robot. It stays a folded card until the viewer
 * opens it, so the waiting room and the end screen download no 3D model unasked; opened, it fills the window (owner
 * update 09/12/2026) until closed again. It is left out where there is nothing to draw: a device without 3D, a map not
 * calibrated for the model, or no stop on it. A device too slow for it loses it until a reload, as on the live page.
 * ADR-0099: wherever the 3D map is left out, the route is drawn on the robot's scanned 2D map instead, when it has one.
 * The open state belongs to one screen: the end screen does not open with the waiting room's preview left open.
 */
export function useTourRouteTwin({ tourId, pois, mapKey, scanMap = null, model = null, kind }: Props): RouteTwin {
  const capability = useTwinCapability()
  const { tooSlow, onFrameDelta } = useFpsGuard()
  const [openKind, setOpenKind] = useState<Kind | null>(null)
  const stops = kind === 'journey' ? journeyStops(pois) : placedPois(pois)
  const title = kind === 'journey' ? 'Hành trình của bạn' : 'Xem trước tuyến'
  if (stops.length === 0) return { card: null }
  const flat = scanMap ? <RouteScanMap tourId={tourId} scanMap={scanMap} stops={stops} title={title} showTitle={kind === 'journey'} /> : null
  if (capability === 'none' || !twinAvailable(mapKey, model)) return { card: flat }
  if (tooSlow) return { card: <><p className="st-vt__notice st-vt-slow" role="status">{ROUTE_TWIN_TOO_SLOW_TEXT}</p>{flat}</> }
  const twin = {
    tourId, pois, mapKey, model, ballot: null, locked: [], shared: false, preview: true,
    journey: kind === 'journey' ? stops : undefined, title,
  }
  if (openKind !== kind) {
    const open = () => setOpenKind(kind)
    return { card: kind === 'journey'
      ? <section className="st-end__journey-card" aria-label={title}>
        <span className="st-end__journey-icon" aria-hidden="true"><MapIcon size={25} /></span>
        <h3>{title}</h3>
        <p>Xem lại các điểm đã ghé trên bản đồ 3D.</p>
        <button type="button" className="st-btn" aria-expanded={false} onClick={open}>Mở bản đồ 3D<ArrowUpRight size={17} aria-hidden="true" /></button>
      </section>
      : <ViewerTwin {...twin} collapsed onToggle={open} /> }
  }
  return {
    card: null,
    stage: inset => <ViewerTwin {...twin} variant="stage" collapsed={false} onToggle={() => setOpenKind(null)}
      closeLabel="Thu gọn bản đồ 3D" viewInset={inset} onFrameDelta={onFrameDelta} />,
  }
}
