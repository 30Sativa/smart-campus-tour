import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { TechnicalActionItem } from './api/diagnostics-api'

const KEY = 'technical-work-viewed:'

/** What an item said when it was opened: how many POIs/routes were waiting, or its whole text when it counts nothing. */
type Viewed = Record<string, number | string>

const idOf = (item: TechnicalActionItem) => `${item.type}:${item.targetId ?? ''}`

/** The server sends the counts only inside its sentences; a sentence worded another way is compared as text. */
function contentOf(item: TechnicalActionItem): number | string {
  const counted = item.type === 'MAP_WITHOUT_ROBOT' ? /(\d+) POI\/tuyến đang chờ/.exec(item.description)
    : ['POI_QUEUE', 'ROUTE_QUEUE', 'ROUTE_RERUN'].includes(item.type) ? /^(\d+) /.exec(item.title) : null
  return counted ? Number(counted[1]) : [item.severity, item.title, item.description].join('\n')
}

/** A queue that only got shorter is not news; a longer one, or any other change of text, is. */
function isViewed(viewed: Viewed, item: TechnicalActionItem): boolean {
  const before = Object.hasOwn(viewed, idOf(item)) ? viewed[idOf(item)] : undefined
  const now = contentOf(item)
  return typeof before === 'number' && typeof now === 'number' ? now <= before : before === now
}

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function parse(raw: string | null): Viewed {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Viewed : {}
  } catch {
    return {}
  }
}

const listeners = new Set<() => void>()

function write(key: string, viewed: Viewed) {
  const raw = JSON.stringify(viewed)
  if (raw === (read(key) ?? '{}')) return
  try { localStorage.setItem(key, raw) } catch { return /* storage blocked: the item stays on the bell */ }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener) }
}

/**
 * Which work items this account has opened from the Technical bell, on this
 * browser. Opening one only takes it off the bell: the work itself stays on the
 * Dashboard and its own page until it is done.
 */
export function useViewedWork(owner: string) {
  const key = KEY + owner
  const raw = useSyncExternalStore(subscribe, () => read(key))
  const viewed = useMemo(() => parse(raw), [raw])
  const markViewed = (item: TechnicalActionItem) => write(key, { ...parse(read(key)), [idOf(item)]: contentOf(item) })
  /**
   * Call with every fresh list. Work that is gone is forgotten, so it is new again if it comes back, and a shorter
   * queue is remembered at its new length, so the next addition shows.
   */
  const syncViewed = useCallback((items: readonly TechnicalActionItem[]) => {
    const before = parse(read(key))
    write(key, Object.fromEntries(items.filter((item) => isViewed(before, item)).map((item) => [idOf(item), contentOf(item)])))
  }, [key])
  return { isViewed: (item: TechnicalActionItem) => isViewed(viewed, item), markViewed, syncViewed }
}
