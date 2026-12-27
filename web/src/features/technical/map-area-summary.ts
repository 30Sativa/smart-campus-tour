import type { MapVersionItem } from '../maps/api/maps'

/** The figures and list describe the same newest active version of each area. */
export function latestAreaVersions(items: MapVersionItem[]) {
  const latest = new Map<string, MapVersionItem>()
  for (const item of items) {
    const previous = latest.get(item.map.areaKey)
    if (!previous || previous.map.versionNumber < item.map.versionNumber) latest.set(item.map.areaKey, item)
  }
  return [...latest.values()]
}

export const hasAssignedMapRobot = (item: MapVersionItem) =>
  item.assignedRobots !== undefined ? item.assignedRobots.length > 0 : Boolean(item.runningRobot)
