import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { type MapVersionItem, mapsApi } from './api/maps'
import { duplicateAreaNames, mapShortLabel } from './map-labels'

/** Every map-version read starts with `all`; an area change also invalidates `areas`. */
export const mapKeys = {
  all: ['technical', 'maps'] as const,
  areas: ['technical', 'map-areas'] as const,
  /** One map version with its raster fields. */
  detail: (mapVersionId: string | null | undefined) => ['technical', 'map', mapVersionId] as const,
}

export function useMapVersions() {
  return useQuery({ queryKey: mapKeys.all, queryFn: mapsApi.listMaps })
}

/** Map Management: active and retired versions together, each with its status (ADR-0041). */
export function useAllMapVersions() {
  return useQuery({ queryKey: [...mapKeys.all, 'all'], queryFn: mapsApi.listAllMaps })
}

export function useMapAreas(enabled = true) {
  return useQuery({ queryKey: mapKeys.areas, queryFn: mapsApi.listMapAreas, enabled })
}

/**
 * Area names that more than one area uses; only those print their area key beside the name. Every map version names
 * its area too, so the versions (and any `extra` the caller already holds) count alongside the area list.
 */
export function useDuplicateAreaNames(extra?: MapVersionItem[]) {
  const areas = useMapAreas()
  const maps = useAllMapVersions()
  return useMemo(() => duplicateAreaNames([
    ...(areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })),
    ...[...(maps.data ?? []), ...(extra ?? [])].map(item => ({ areaKey: item.map.areaKey, name: item.map.areaName })),
  ]), [areas.data, maps.data, extra])
}

/** `mapLabel` with the shared-name check: pass a map version, get "{area} · v{n}" (with the area key when the name is shared). */
export function useMapLabel(extra?: MapVersionItem[]) {
  const duplicates = useDuplicateAreaNames(extra)
  return useMemo(() => (map: { areaName: string; areaKey: string; versionNumber: number }) => mapShortLabel(map, duplicates), [duplicates])
}

/**
 * "{area} · v{n}" of a map version by its MapKey, for summaries that carry only the key (dashboard robots, the last
 * deployment check); null while the version is unknown, so the caller falls back to the key.
 */
export function useMapLabelByKey() {
  const maps = useAllMapVersions()
  const duplicates = useDuplicateAreaNames()
  return useMemo(() => {
    const byKey = new Map((maps.data ?? []).map(item => [item.map.mapKey, item.map]))
    return (mapKey: string | null | undefined) => {
      const map = mapKey ? byKey.get(mapKey) : undefined
      return map ? mapShortLabel(map, duplicates) : null
    }
  }, [maps.data, duplicates])
}

/** "{area} · v{n}" of a map version by id, with the area key when the name is shared; null while the version is unknown. */
export function useMapShortLabel() {
  const maps = useAllMapVersions()
  const duplicates = useDuplicateAreaNames()
  return useMemo(() => {
    const byId = new Map((maps.data ?? []).map(item => [item.map.id, item.map]))
    return (mapVersionId: string | null | undefined) => {
      const map = mapVersionId ? byId.get(mapVersionId) : undefined
      return map ? mapShortLabel(map, duplicates) : null
    }
  }, [maps.data, duplicates])
}
