import { useState, type ReactNode } from 'react'

const READ_KEY = 'staff-notices-read:'
/** More than the bell ever lists, so an id only drops out once its notice has. */
const READ_CAP = 200

function load(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

function save(key: string, ids: string[], cap: number) {
  try { localStorage.setItem(key, JSON.stringify(ids.slice(-cap))) } catch { /* private mode: reads last for this visit */ }
}

type ReadState = { owner: string; ids: string[]; cleared: string[] }

/**
 * Which notices this account has read, and which it cleared from the bell, on
 * this browser (Staff and Representative bells): there is no server read state,
 * and a notice is news, not a task, so losing it on another device costs
 * nothing. `prefix` keeps each bell's ids apart; an empty owner remembers nothing.
 */
export function useReadNotices(owner: string, prefix = READ_KEY, cap = READ_CAP) {
  const readKey = prefix + owner
  const clearedKey = `${prefix}${owner}:cleared`
  const loadAll = (): ReadState => owner ? { owner, ids: load(readKey), cleared: load(clearedKey) } : { owner, ids: [], cleared: [] }
  const [read, setRead] = useState(loadAll)
  if (read.owner !== owner) setRead(loadAll())
  const markRead = (ids: string[]) => {
    const fresh = ids.filter(id => !read.ids.includes(id))
    if (fresh.length === 0) return
    const next = [...read.ids, ...fresh]
    if (owner) save(readKey, next, cap)
    setRead({ ...read, ids: next })
  }
  /** Takes notices off the bell for good; a cleared notice is read too, so the count never comes back. */
  const clear = (ids: string[]) => {
    const freshRead = ids.filter(id => !read.ids.includes(id))
    const freshCleared = ids.filter(id => !read.cleared.includes(id))
    if (freshRead.length === 0 && freshCleared.length === 0) return
    const next = { owner, ids: [...read.ids, ...freshRead], cleared: [...read.cleared, ...freshCleared] }
    if (owner) { save(readKey, next.ids, cap); save(clearedKey, next.cleared, cap) }
    setRead(next)
  }
  return { readIds: new Set(read.ids), clearedIds: new Set(read.cleared), markRead, clear }
}

/** One notice, already worded for a person: what the bell prints for it. */
export type BellNotice = {
  id: string
  tone: BellTone
  title: ReactNode
  subject?: ReactNode
  detail?: ReactNode
  time?: ReactNode
  to?: string | null
  toLabel?: string
}

/**
 * The one read rule every bell with notices follows (Staff, Representative):
 * opening the bell is seeing it, so the count clears at once, while what was new
 * stays marked until the panel closes. Read and cleared ids live on this browser
 * per account (`useReadNotices`); `prefix` keeps each bell's ids apart.
 */
export function useBellNotices(all: readonly BellNotice[], owner: string, prefix?: string, cap?: number) {
  const { readIds, clearedIds, markRead, clear } = useReadNotices(owner, prefix, cap)
  const [newOnOpen, setNewOnOpen] = useState<ReadonlySet<string>>(new Set())
  const notices = all.filter((notice) => !clearedIds.has(notice.id))
  const unread = notices.filter((notice) => !readIds.has(notice.id))
  // Still marked new until the panel closes, so not yet offered for clearing.
  const read = notices.filter((notice) => readIds.has(notice.id) && !newOnOpen.has(notice.id))
  const onOpen = () => {
    setNewOnOpen(new Set(unread.map((notice) => notice.id)))
    markRead(unread.map((notice) => notice.id))
  }
  return {
    total: all.length,
    notices,
    unread,
    read,
    isNew: (id: string) => !readIds.has(id) || newOnOpen.has(id),
    onOpen,
    markRead,
    clear,
  }
}

export type BellNoticeState = ReturnType<typeof useBellNotices>

export type BellTone = 'danger' | 'warn' | 'info' | 'ok' | 'muted'
