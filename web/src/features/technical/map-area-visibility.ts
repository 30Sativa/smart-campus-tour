import type { MapVersionItem } from '../maps/api/maps'

/** A map version is retired when its status is RETIRED or retiredAt is stamped. */
export const isMapVersionRetired = (item: Pick<MapVersionItem, 'map'>): boolean =>
  item.map.status === 'RETIRED' || Boolean(item.map.retiredAt)

export type MapAreaVisibility = {
  activeMaps: MapVersionItem[]
  retiredMaps: MapVersionItem[]
  /** Areas that have at least one non-retired version. */
  activeAreaKeys: Set<string>
  /** Areas whose map versions are all retired (no non-retired version remains). */
  retiredAreaKeys: Set<string>
  byId: Map<string, MapVersionItem>
  byKey: Map<string, MapVersionItem>
  primaryActiveMapForArea: (areaKey: string) => MapVersionItem | undefined
  primaryRetiredMapForArea: (areaKey: string) => MapVersionItem | undefined
  areaMeta: (areaKey: string) => { areaKey: string; areaName: string } | undefined
  areaKeyOf: (mapVersionId?: string | null, mapKey?: string | null) => string | null
  /**
   * True only when the target resolves to a known map whose entire area is retired.
   * Unknown maps (e.g. minimal mocks returning `[]`) return false so existing screens never hide data falsely.
   */
  isRetiredAreaTarget: (mapVersionId?: string | null, mapKey?: string | null) => boolean
}

const hasAssignedRobot = (item: MapVersionItem) =>
  Boolean(item.runningRobot) || (item.assignedRobots?.length ?? 0) > 0

/**
 * Classifies map versions into active vs retired areas so POI and Route Tests pages can list only active areas
 * by default and expose retired areas in a read-only "Đã ngừng" view.
 */
export function classifyMapAreas(allMaps: MapVersionItem[] | undefined): MapAreaVisibility {
  const list = allMaps ?? []
  const activeMaps: MapVersionItem[] = []
  const retiredMaps: MapVersionItem[] = []
  const activeAreaKeys = new Set<string>()
  const retiredAreaKeys = new Set<string>()
  const byId = new Map<string, MapVersionItem>()
  const byKey = new Map<string, MapVersionItem>()
  const metaByArea = new Map<string, { areaKey: string; areaName: string }>()
  const activeByArea = new Map<string, MapVersionItem[]>()
  const retiredByArea = new Map<string, MapVersionItem[]>()

  for (const item of list) {
    byId.set(item.map.id, item)
    if (item.map.mapKey) byKey.set(item.map.mapKey, item)
    if (!metaByArea.has(item.map.areaKey)) {
      metaByArea.set(item.map.areaKey, { areaKey: item.map.areaKey, areaName: item.map.areaName })
    }
    if (isMapVersionRetired(item)) {
      retiredMaps.push(item)
      const group = retiredByArea.get(item.map.areaKey) ?? []
      group.push(item)
      retiredByArea.set(item.map.areaKey, group)
    } else {
      activeMaps.push(item)
      activeAreaKeys.add(item.map.areaKey)
      const group = activeByArea.get(item.map.areaKey) ?? []
      group.push(item)
      activeByArea.set(item.map.areaKey, group)
    }
  }

  for (const areaKey of retiredByArea.keys()) {
    if (!activeAreaKeys.has(areaKey)) retiredAreaKeys.add(areaKey)
  }

  const primaryActiveMapForArea = (areaKey: string): MapVersionItem | undefined => {
    const group = activeByArea.get(areaKey)
    if (!group?.length) return undefined
    return [...group].sort((a, b) =>
      Number(hasAssignedRobot(b)) - Number(hasAssignedRobot(a)) ||
      Number(b.canUseForPoiPreparation) - Number(a.canUseForPoiPreparation) ||
      b.map.versionNumber - a.map.versionNumber,
    )[0]
  }

  const primaryRetiredMapForArea = (areaKey: string): MapVersionItem | undefined => {
    const group = retiredByArea.get(areaKey)
    if (!group?.length) return undefined
    return [...group].sort((a, b) => b.map.versionNumber - a.map.versionNumber)[0]
  }

  const resolve = (mapVersionId?: string | null, mapKey?: string | null) =>
    (mapVersionId ? byId.get(mapVersionId) : undefined) ?? (mapKey ? byKey.get(mapKey) : undefined)

  const areaKeyOf = (mapVersionId?: string | null, mapKey?: string | null): string | null =>
    resolve(mapVersionId, mapKey)?.map.areaKey ?? null

  const isRetiredAreaTarget = (mapVersionId?: string | null, mapKey?: string | null): boolean => {
    const item = resolve(mapVersionId, mapKey)
    if (!item) return false
    return retiredAreaKeys.has(item.map.areaKey)
  }

  return {
    activeMaps,
    retiredMaps,
    activeAreaKeys,
    retiredAreaKeys,
    byId,
    byKey,
    primaryActiveMapForArea,
    primaryRetiredMapForArea,
    areaMeta: areaKey => metaByArea.get(areaKey),
    areaKeyOf,
    isRetiredAreaTarget,
  }
}
