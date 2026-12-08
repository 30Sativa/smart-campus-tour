import { useState } from 'react'
import type { PoiDetail } from '../student-types'
import { useTwinCapability } from './device-capability'
import { ViewerTwin } from './ViewerTwin'
import { journeyStops, placedPois, twinCalibrated } from './viewer-twin-model'

type Props = {
  tourId: string
  pois: PoiDetail[]
  mapKey: string | null | undefined
  /** `preview`: the waiting room, before the Tour. `journey`: the end screen, the stops it went through. */
  kind: 'preview' | 'journey'
}

/**
 * ADR-0091 around the running Tour: the 3D Twin of the route with no robot, folded until the viewer opens it, so the
 * waiting room and the end screen download no 3D model unasked. It is left out where there is nothing to draw: a device
 * without 3D, a map not calibrated for the model, or no stop on it.
 */
export function TourRouteTwin({ tourId, pois, mapKey, kind }: Props) {
  const capability = useTwinCapability()
  const [open, setOpen] = useState(false)
  const stops = kind === 'journey' ? journeyStops(pois) : placedPois(pois)
  if (capability === 'none' || !twinCalibrated(mapKey) || stops.length === 0) return null
  return <ViewerTwin tourId={tourId} pois={pois} mapKey={mapKey} ballot={null} locked={[]} shared={false} preview
    journey={kind === 'journey' ? stops : undefined} title={kind === 'journey' ? 'Hành trình của bạn' : 'Xem trước tuyến'}
    collapsed={!open} onToggle={() => setOpen(value => !value)} />
}
