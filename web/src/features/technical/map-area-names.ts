import { sameAreaName } from '../maps/map-labels'

/** Lower-case ASCII slug for the area key, derived from the Vietnamese area name (map upload and robot scan). */
export function areaKeyFrom(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
}

/**
 * An area keeps its name from new areas unless every one of its versions is retired (ADR-0066): an area with no
 * map yet still holds it. An older server without the counts is taken to hold it, as before.
 */
export const holdsAreaName = (area: { activeVersionCount?: number; versionCount?: number }) =>
  !(area.versionCount !== undefined && area.versionCount > 0 && area.activeVersionCount === 0)

/** The area still in use whose name equals `name`, or none: a new area may not take it (MAP_AREA_NAME_TAKEN). */
export const areaHoldingName = <T extends { displayName: string; activeVersionCount?: number; versionCount?: number }>(areas: readonly T[], name: string) =>
  name.trim() ? areas.find(area => holdsAreaName(area) && sameAreaName(area.displayName, name)) : undefined

/**
 * The key a new area named `name` is created under: the slug, or "slug-2", "slug-3"… when an area retired as a whole
 * already has that key, since an area key is never reused (the name may be, the key may not).
 */
export function freeAreaKeyFrom(name: string, areas: ReadonlyArray<{ areaKey: string; activeVersionCount?: number; versionCount?: number }>) {
  const base = areaKeyFrom(name)
  const owner = areas.find(area => area.areaKey === base)
  if (!base || !owner || holdsAreaName(owner)) return base
  const keys = new Set(areas.map(area => area.areaKey))
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`
    const key = `${base.slice(0, 80 - suffix.length).replace(/-+$/, '')}${suffix}`
    if (!keys.has(key)) return key
  }
}
