import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Bell, CheckCheck, ChevronRight } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { buttonClass } from './ui-classes'

export type BellTone = 'danger' | 'warn' | 'info' | 'ok' | 'muted'

const DOT: Record<BellTone, string> = { danger: 'bg-[#dc2626]', warn: 'bg-[#f59e0b]', info: 'bg-[#3b82f6]', ok: 'bg-[#16a34a]', muted: 'bg-[#94a3b8]' }
const HEADLINE: Record<BellTone, string> = { danger: 'text-[#b91c1c]', warn: 'text-[#b45309]', info: 'text-[#2d719e]', ok: 'text-[#15803d]', muted: 'text-[#64748b]' }

/**
 * The bell at the top right of every console that has something to tell
 * (Staff, Technical, Representative): one round button with a count, one white
 * panel under it. Each area decides what goes in the panel and when a notice
 * counts as read; this only draws it, and closes it on a click outside, on
 * Escape (focus goes back to the bell) and on moving to another page.
 */
export function NotificationBell({ count, urgent = false, label, onOpen, children }: {
  /** Shown on the bell; 0 hides the pill. */
  count: number
  /** Something needs a person now: the pill turns red. */
  urgent?: boolean
  /** The accessible name, saying what the count is made of. */
  label: string
  /** Runs as the panel opens (Staff marks its notices seen here). */
  onOpen?: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()
  const [seenPath, setSeenPath] = useState(location.pathname)
  if (seenPath !== location.pathname) {
    setSeenPath(location.pathname)
    if (open) setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => { if (!wrapRef.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); buttonRef.current?.focus() } }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey) }
  }, [open])

  const toggle = () => {
    if (!open) onOpen?.()
    setOpen(!open)
  }

  return (
    <div ref={wrapRef} className="relative">
      <button ref={buttonRef} type="button" onClick={toggle} aria-expanded={open} aria-controls={panelId} aria-label={label} title="Thông báo"
        className={`relative grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] ${open ? 'bg-[#eceef1] text-[#374151]' : 'text-[#6b7280] hover:bg-[#eceef1] hover:text-[#374151]'}`}>
        <Bell size={17} aria-hidden="true" />
        {count > 0 && (
          <span aria-hidden="true" className={`absolute top-0.5 right-0 grid min-w-4 place-items-center rounded-full px-1 text-[9.5px] leading-4 font-bold text-white tabular-nums ring-2 ring-[#f6f7f9] ${urgent ? 'bg-[#dc2626]' : 'bg-[#2d719e]'}`}>{count > 9 ? '9+' : count}</span>
        )}
      </button>
      {open && (
        // On a phone the panel spans the screen under the header instead of hanging off the bell, which sits too far left to fit it.
        <div id={panelId} role="region" aria-label="Bảng thông báo"
          className="fixed top-[84px] right-4 left-4 z-50 flex max-h-[calc(100dvh-104px)] flex-col overflow-hidden rounded-xl border border-[#e5e7eb] bg-white text-left shadow-[0_16px_40px_-16px_rgba(17,24,39,0.3)] transition-[opacity,scale] duration-200 ease-out starting:scale-95 starting:opacity-0 motion-reduce:transition-none sm:absolute sm:top-[calc(100%+10px)] sm:right-0 sm:left-auto sm:max-h-[min(560px,75vh)] sm:w-[380px] sm:origin-top-right">
          {children}
        </div>
      )}
    </div>
  )
}

/** The scrolling part of the panel; a footer link stays below it. */
export function BellBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
}

/** One titled group in the panel, with how many it holds or a way to mark it read. */
export function BellSection({ title, count, urgent = false, action, children }: {
  title: string
  count?: number
  urgent?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="border-t border-[#e5e7eb] first:border-t-0">
      <div className="flex items-center justify-between gap-3 border-b border-[#f1f2f4] px-4 py-3">
        <h2 id={headingId} className="text-sm font-bold text-[#111827]">{title}</h2>
        {action ?? (count ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${urgent ? 'bg-[#fdecea] text-[#b23e31]' : 'bg-[#e8f1f8] text-[#245e84]'}`}>{count}</span> : null)}
      </div>
      {children}
    </section>
  )
}

export function BellMarkRead({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonClass('ghost', 'sm')}>
      Đánh dấu đã đọc ({count})
    </button>
  )
}

/** Takes the read notices off the panel for good, so old news does not pile up. */
export function BellClearRead({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonClass('ghost', 'sm')}>
      Xóa đã đọc ({count})
    </button>
  )
}

/** Mark-read and clear-read side by side in a section heading; nothing when neither applies. */
export function BellNoticeActions({ unread, read, onMarkRead, onClearRead }: {
  unread: number
  read: number
  onMarkRead: () => void
  onClearRead: () => void
}) {
  if (unread === 0 && read === 0) return null
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {unread > 0 && <BellMarkRead count={unread} onClick={onMarkRead} />}
      {read > 0 && <BellClearRead count={read} onClick={onClearRead} />}
    </span>
  )
}

export function BellList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-[#f3f4f6]">{children}</ul>
}

/**
 * One line in the bell. `unread` is for notices only: left out, the row is open
 * work, which is never "read" and always drawn in full.
 */
export function BellRow({ tone, title, headline, subject, detail, time, to, linkLabel, unread, onOpen }: {
  tone: BellTone
  title: ReactNode
  /** What happened, in the tone's colour, under the title. */
  headline?: ReactNode
  /** Which Tour, group or record it is about. */
  subject?: ReactNode
  detail?: ReactNode
  time?: ReactNode
  to?: string | null
  linkLabel?: string
  unread?: boolean
  onOpen?: () => void
}) {
  const read = unread === false
  const body = (
    <>
      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${read ? 'bg-[#d1d5db]' : DOT[tone]} ${tone === 'danger' && unread === undefined ? 'animate-pulse motion-reduce:animate-none' : ''}`} />
      <span className="min-w-0 flex-1">
        <span className={`block text-[13px] leading-5 ${read ? 'font-medium text-[#4b5563]' : 'font-semibold text-[#111827]'}`}>
          {unread && <span className="sr-only">Chưa đọc: </span>}{title}
        </span>
        {headline && <span className={`block text-xs font-semibold ${HEADLINE[tone]}`}>{headline}</span>}
        {subject && <span className="block text-xs text-[#374151] [overflow-wrap:anywhere]">{subject}</span>}
        {detail && <span className="mt-0.5 line-clamp-2 block text-xs text-[#6b7280]">{detail}</span>}
        {(time || (to && linkLabel)) && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            {time && <span className="text-[#6b7280]">{time}</span>}
            {to && linkLabel && <span className="inline-flex items-center gap-0.5 font-bold text-[#2d719e] group-hover:underline">{linkLabel}<ChevronRight size={13} aria-hidden="true" /></span>}
          </span>
        )}
      </span>
    </>
  )
  const rowClass = `group flex gap-3 px-4 py-3 transition-colors ${unread ? 'bg-[#f5f9fd]' : ''}`
  return (
    <li>
      {to
        ? <Link to={to} onClick={onOpen} className={`${rowClass} hover:bg-[#f8f9fb] focus-visible:bg-[#f1f8fe] focus-visible:outline-none`}>{body}</Link>
        : <div className={rowClass}>{body}</div>}
    </li>
  )
}

/** What the panel says instead of a list: still loading, could not read, or nothing there. */
export function BellMessage({ kind, children }: { kind: 'loading' | 'error' | 'clear' | 'empty'; children: ReactNode }) {
  if (kind === 'clear') return <p className="flex items-center gap-2.5 px-4 py-4 text-sm font-semibold text-[#16a34a]"><CheckCheck size={18} className="shrink-0" aria-hidden="true" />{children}</p>
  return <p className={`px-4 py-4 text-sm ${kind === 'error' ? 'font-semibold text-[#b45309]' : 'text-[#6b7280]'}`}>{children}</p>
}

export function BellFooter({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="block shrink-0 border-t border-[#e5e7eb] px-4 py-3 text-center text-sm font-semibold text-[#2d719e] hover:bg-[#f8f9fb] focus-visible:bg-[#f1f8fe] focus-visible:outline-none">
      {children}
    </Link>
  )
}

/** A note under the list, smaller than a row. */
export function BellNote({ children }: { children: ReactNode }) {
  return <p className="border-t border-[#f1f2f4] px-4 py-2.5 text-xs text-[#6b7280]">{children}</p>
}
