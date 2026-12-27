/** The route as the Staff 3D view draws it, built from the route revision alone. Pure, so jsdom tests read it. */
import type { RouteStop } from '../../../api/contracts/staff'
import { mapConfigFor, type MapConfig } from '../../digital-twin/map-config'
import type { UploadedModelRef } from '../../digital-twin/use-uploaded-model'
import type { VersionedRoute } from './versioned-api'
import type { TwinRoute } from '../../digital-twin/twin-scene-types'

export type RouteShape = Pick<VersionedRoute, 'name' | 'mapKey' | 'endMode' | 'endX' | 'endY' | 'stops'>

/** A map-config entry fitted to a model wins over the uploaded one (ADR-0100 decision 8). */
export const configuredModel = (mapKey: string) => {
  const scene = mapConfigFor(mapKey)?.scene
  return scene?.calibrated && scene.modelKey ? scene.modelKey : null
}

/** The route's map can be drawn in 3D: from its hand-tuned entry or from the model uploaded for its map version. */
export const routeHas3d = (mapKey: string, model: UploadedModelRef | null | undefined) => Boolean(configuredModel(mapKey) || model?.url)

/** The route as the Twin draws it before any Tour runs: every stop ahead, nothing targeted, a flag where it ends apart from its stops. */
export function routeTwin(route: RouteShape, scene: MapConfig['scene']): TwinRoute {
  const sorted = [...route.stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const stops: RouteStop[] = sorted.map(stop => ({
    id: stop.poiRevisionId, name: stop.name, position: { x: stop.x, y: stop.y, yaw: stop.yaw },
    dwellSeconds: stop.dwellSeconds, headSteps: [], visits: 0, status: 'Upcoming',
  }))
  // A route ending at its last stop draws no flag there: it would cover that stop's number.
  const endPoint = route.endMode === 'POSE' && route.endX != null && route.endY != null ? { name: 'vị trí riêng', position: { x: route.endX, y: route.endY } } : undefined
  return {
    stops, endPoint, targetIndex: null, heading: 'none',
    transform: scene.transform, groundY: scene.groundY, markerScale: scene.robotScale,
  }
}
