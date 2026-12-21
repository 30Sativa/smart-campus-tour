import { useEffect, useMemo, useSyncExternalStore } from 'react'

const KEY = 'technical-nav-seen:'

/** For each menu entry, how many were waiting when this account last had its page open. */
type Seen = Record<string, number>

export type NavCount = { value: number; label: (count: number) => string }
export type NavBadge = { value: number; label: string; tone: 'info' | 'danger' }

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function parse(raw: string | null): Seen {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Seen : {}
  } catch {
    return {}
  }
}

const listeners = new Set<() => void>()

function write(key: string, seen: Seen) {
  const raw = JSON.stringify(seen)
  if (raw === (read(key) ?? '{}')) return
  try { localStorage.setItem(key, raw) } catch { return /* storage blocked: the badge keeps the full count */ }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener) }
}

/**
 * What is left of a count once the page was seen: the page open takes the badge off; a queue that only got shorter
 * is remembered at its new length, so the next POI or route sent shows again.
 */
export function nextSeen(before: Seen, counts: Record<string, NavCount>, current: string | null): Seen {
  const next: Seen = {}
  for (const [path, { value }] of Object.entries(counts)) {
    next[path] = path === current ? value : Math.min(before[path] ?? 0, value)
  }
  return next
}

export function unseenBadges(seen: Seen, counts: Record<string, NavCount>): Record<string, NavBadge> {
  return Object.fromEntries(Object.entries(counts).map(([path, { value, label }]) => {
    const unseen = Math.max(0, value - (seen[path] ?? 0))
    return [path, { value: unseen, label: label(unseen), tone: 'info' as const }]
  }))
}

/**
 * The menu badges of this account on this browser: the work sent since it last opened that page, like the bell's
 * viewed items. The work itself stays on its page until it is done.
 */
export function useSeenNavBadges(owner: string, counts: Record<string, NavCount>, current: string | null) {
  const key = KEY + owner
  const raw = useSyncExternalStore(subscribe, () => read(key))
  const seen = useMemo(() => parse(raw), [raw])
  const signature = JSON.stringify(Object.entries(counts).map(([path, { value }]) => [path, value]))
  useEffect(() => {
    if (!owner || signature === '[]') return
    write(key, nextSeen(parse(read(key)), counts, current))
    // `counts` is a fresh object each render; `signature` is what changes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, owner, signature, current])
  return unseenBadges(seen, counts)
}
