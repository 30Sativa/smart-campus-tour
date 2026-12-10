import { useState, type ReactNode } from 'react'
import type { TwinRoomStage } from '../components/TwinRoomLayout'
import type { PoiDetail } from '../student-types'
import { useFpsGuard, useTwinCapability } from './device-capability'
import { ViewerTwin } from './ViewerTwin'
import { journeyStops, placedPois, twinCalibrated } from './viewer-twin-model'

type Kind = 'preview' | 'journey'
type Props = {
  tourId: string
  pois: PoiDetail[]
  mapKey: string | null | undefined
  /** `preview`: the waiting room, before the Tour. `journey`: the end screen, the stops it went through. */
  kind: Kind
}

/** Said where the route's 3D map was once the slow-device guard closed it; there is no 2D map on these screens. */
export const ROUTE_TWIN_TOO_SLOW_TEXT = 'Bản đồ 3D chạy chậm trên thiết bị này nên trang đã tắt bản đồ 3D.'

export type RouteTwin = {
  /** Folded: the card that opens the 3D map, or the slow-device notice; null while open or where nothing is drawn. */
  card: ReactNode
  /** Open: the 3D map as the page's full-screen view (TwinRoomLayout). */
  stage?: TwinRoomStage
}

/**
 * ADR-0091 around the running Tour: the 3D Twin of the route with no robot. It stays a folded card until the viewer
 * opens it, so the waiting room and the end screen download no 3D model unasked; opened, it fills the window (owner
 * update 09/12/2026) until closed again. It is left out where there is nothing to draw: a device without 3D, a map not
 * calibrated for the model, or no stop on it. A device too slow for it loses it until a reload, as on the live page.
 * The open state belongs to one screen: the end screen does not open with the waiting room's preview left open.
 */
export function useTourRouteTwin({ tourId, pois, mapKey, kind }: Props): RouteTwin {
  const capability = useTwinCapability()
  const { tooSlow, onFrameDelta } = useFpsGuard()
  const [openKind, setOpenKind] = useState<Kind | null>(null)
  const stops = kind === 'journey' ? journeyStops(pois) : placedPois(pois)
  if (capability === 'none' || !twinCalibrated(mapKey) || stops.length === 0) return { card: null }
  if (tooSlow) return { card: <p className="st-vt__notice st-vt-slow" role="status">{ROUTE_TWIN_TOO_SLOW_TEXT}</p> }
  const twin = {
    tourId, pois, mapKey, ballot: null, locked: [], shared: false, preview: true,
    journey: kind === 'journey' ? stops : undefined, title: kind === 'journey' ? 'Hành trình của bạn' : 'Xem trước tuyến',
  }
  if (openKind !== kind) return { card: <ViewerTwin {...twin} collapsed onToggle={() => setOpenKind(kind)} /> }
  return {
    card: null,
    stage: inset => <ViewerTwin {...twin} variant="stage" collapsed={false} onToggle={() => setOpenKind(null)}
      closeLabel="Thu gọn bản đồ 3D" viewInset={inset} onFrameDelta={onFrameDelta} />,
  }
}
