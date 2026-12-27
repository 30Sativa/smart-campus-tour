/** Two areas may share a display name; pass `duplicates` (useDuplicateAreaNames) so the area key keeps them apart. */
export const mapVersionLabel = (map: MapLabelInput, duplicates: Set<string> = new Set()) => mapLabel(map, duplicates)

export const mapCheckLabel = (status: string) => status === 'PASSED' ? 'Từng kiểm tra triển khai đạt' : status === 'FAILED' ? 'Kiểm tra triển khai chưa đạt' : 'Chưa kiểm tra triển khai'

/** An area name as the server compares it for MAP_AREA_NAME_TAKEN: trimmed, case ignored. */
const normalizedAreaName = (name: string) => name.trim().toLocaleLowerCase('vi')
export const sameAreaName = (a: string, b: string) => normalizedAreaName(a) === normalizedAreaName(b)

/** Display names used by more than one area key. Only those need the key beside the name to be told apart. */
export function duplicateAreaNames(areas: Array<{ areaKey: string; name: string }>): Set<string> {
  const keysByName = new Map<string, Set<string>>()
  for (const { areaKey, name } of areas) {
    const normalized = normalizedAreaName(name)
    keysByName.set(normalized, (keysByName.get(normalized) ?? new Set()).add(areaKey))
  }
  return new Set([...keysByName].filter(([, keys]) => keys.size > 1).map(([name]) => name))
}

/** "Tầng 6", or "Tầng 6 · tang-6" when another area shares the name. */
export const areaLabel = (name: string, areaKey: string, duplicates: Set<string>) =>
  duplicates.has(normalizedAreaName(name)) ? `${name.trim()} · ${areaKey}` : name.trim()

type MapLabelInput = { areaName: string; areaKey: string; versionNumber: number }

/**
 * The one way a map version is named on every screen (round 7, 2.6): "Tầng 6 · v1", or "Tầng 6 · tang-6 · v1" when
 * another area shares the name. MapKey and FrameId are printed only where someone types them on the MiniPC.
 */
export const mapLabel = (map: MapLabelInput, duplicates: Set<string> = new Set()) =>
  `${areaLabel(map.areaName, map.areaKey, duplicates)} · v${map.versionNumber}`

/** Older names of `mapLabel`, kept so callers read the same. */
export const exactMapLabel = mapLabel
export const mapShortLabel = mapLabel
