import type { MapVersionItem } from '../../technical/api/technical'

/** Only a newer active version of the same area can replace a route's map. */
export function latestRouteMap(items: MapVersionItem[], currentMapId: string) {
  const current = items.find(item => item.map.id === currentMapId)
  if (!current) return null
  return items.filter(item => item.map.areaKey === current.map.areaKey && item.map.versionNumber > current.map.versionNumber
    && item.map.status !== 'RETIRED' && !item.map.retiredAt)
    .sort((a, b) => b.map.versionNumber - a.map.versionNumber)[0] ?? null
}
