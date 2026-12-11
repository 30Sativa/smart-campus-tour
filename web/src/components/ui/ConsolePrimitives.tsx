import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertCircle, ArrowLeft, Check, ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Search, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { buttonClass, inputClass } from './ui-classes'
import { usePageTitle } from './use-page-title'
import { dotClass } from './status-tone'
import { useSlidingMarker } from './console-motion'



export const panelClass =
  // `ct-panel` is a hook, not a style: the Staff shell turns it into a Purity card.
  'ct-panel overflow-hidden rounded-xl border border-[#e2e8f0] bg-white transition-[box-shadow,border-color] duration-200'



/**
 * The page's own heading, kept to a few lines so the work starts high on the
 * screen: a short context line, the title, one supporting sentence, and the
 * page's actions on the right. Every console page opens with it, so the title
 * sits at the same size and place wherever an operator goes.
 *
 * `eyebrow` names the sidebar group the page belongs to (the breadcrumb's
 * first crumb); a page of one Tour may name that Tour instead. `back` is the
 * one way back to the list a page was opened from, drawn above the eyebrow,
 * the same link the Tour pages' stepper draws.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  action,
  back,
  badge,
}: {
  eyebrow: string
  title: string
  description?: ReactNode
  action?: ReactNode
  back?: { to: string; label: string }
  /** A status pill printed beside the title. */
  badge?: ReactNode
}) {
  usePageTitle(title)
  return (
    <header className="mb-6">
      {back && <Link to={back.to} className={`${buttonClass('ghost', 'sm')} group mb-2 -ml-2`}><ArrowLeft size={15} aria-hidden="true" className="transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none" />{back.label}</Link>}
      <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-end">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-[#2d719e]">{eyebrow}</p>
          <h1 className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl leading-tight font-bold tracking-[-0.025em] text-[#0f172a] sm:text-[28px]">
            {badge ? <><span className="min-w-0 break-words">{title}</span>{badge}</> : title}
          </h1>
          {description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#64748b]">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
    </header>
  )
}



// Lucian UX/UI Prompt #439 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#439
/** One loading bone: `--i` puts its shimmer a step behind the one above it. */
const bone = (index: number) => ({ '--i': index }) as CSSProperties

/**
 * A panel still loading. Port of Lucian #439: instead of one spinner in the
 * middle, bones hold the shape of the rows that are coming and a light sweeps
 * along them in order. The element's crossfade into the real content is left
 * out: the rows arrive with the query, and React swaps this panel for them.
 */
export function LoadingPanel({ label = 'Đang tải dữ liệu vận hành…' }: { label?: string }) {
  return (
    <div className={`${panelClass} min-h-40 space-y-2.5 p-4`} aria-busy="true">
      <span className="ui-bone block h-4 w-40 rounded-lg" style={bone(0)} />
      <span className="ui-bone block h-9 rounded-xl" style={bone(1)} />
      <span className="ui-bone block h-9 rounded-xl" style={bone(2)} />
      <p className="pt-0.5 text-[13px] font-semibold text-[#64748b]">{label}</p>
    </div>
  )
}



export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-[#64748b]">{label}</dt>
      <dd className="mt-0.5 text-[13px] font-semibold break-words text-[#0f172a]">{children}</dd>
    </div>
  )
}



// Lucian UX/UI Prompt #019 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#019
/**
 * The chips that narrow a list. One of them at a time by default (`value` +
 * `onChange`); several at once when the page passes `values` + `onToggle`,
 * which is what the conditions inside `FilterPopover` use.
 *
 * A check slides out from the left of a chip that is on (port of Lucian #019),
 * so "on" is never carried by colour alone.
 */
type FilterChipsProps<T extends string> = {
  options: Array<{ value: T; label: string; count?: number }>
  label: string
  className?: string
} & ({ value: T; onChange: (value: T) => void } | { values: T[]; onToggle: (value: T) => void })

export function FilterChips<T extends string>(props: FilterChipsProps<T>) {
  const { options, label, className = '' } = props
  const on = (value: T) => ('values' in props ? props.values.includes(value) : props.value === value)
  const press = (value: T) => {
    if ('values' in props) props.onToggle(value)
    else props.onChange(value)
  }
  return (
    <div role="group" aria-label={label} className={`flex gap-1.5 overflow-x-auto py-0.5 ${className}`}>
      {options.map((option) => {
        const selected = on(option.value)
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => press(option.value)}
            aria-pressed={selected}
            className={`inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-[background-color,color,border-color,transform] duration-200 ease-[cubic-bezier(0.34,1.45,0.64,1)] active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] ${
              selected
                ? 'border-[#d9e9f5] bg-[#f1f8fe] text-[#285c7d]'
                : 'border-[#e2e8f0] bg-white text-[#475569] hover:border-[#cbd5e1] hover:text-[#2d3748]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`grid h-3.5 place-items-center overflow-hidden transition-[width,margin-left,opacity] duration-[320ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${
                selected ? '-ml-0.5 w-3.5 opacity-100' : 'ml-0 w-0 opacity-0'
              }`}
            >
              <Check size={13} strokeWidth={3} />
            </span>
            {option.label}
            {option.count != null && (
              <span
                className={`text-[11px] font-semibold tabular-nums ${selected ? 'text-[#285c7d]/75' : 'text-muted'}`}
              >
                {option.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}



/**
 * The one toolbar row above a list: the search box first, the page's own main
 * chips beside it, and at the end of the row whatever opens the rest of the
 * conditions (`FilterPopover`) and the sort select. Conditions that are on are
 * printed under the row, then the count line.
 *
 * It owns no state: every part is passed in by the page that owns its filters.
 */
export function FilterBar({ search, primary, trailing, conditions, note, divider = true, padding = 'px-3 py-2.5', className = '' }: {
  search?: ReactNode
  /** The page's main chips, read at a glance beside the search box. */
  primary?: ReactNode
  /** The "Lọc" button and the sort select, pushed to the end of the row. */
  trailing?: ReactNode
  /** `ActiveFilters` for the conditions switched on; drawn only when there are any. */
  conditions?: ReactNode
  /** The count line, e.g. "26 trên 48 đăng ký". */
  note?: ReactNode
  /** The rule under the row, for a bar at the head of the list panel. A toolbar that is its own card turns it off. */
  divider?: boolean
  /** Inset of the row. A bar that is not inside a panel passes `''` so it lines up with the list under it. */
  padding?: string
  className?: string
}) {
  return (
    <div className={`flex flex-col gap-2 ${padding} ${divider ? 'border-b border-[#eef1f4]' : ''} ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {search && <div className="min-w-44 flex-1 basis-56">{search}</div>}
        {primary}
        {trailing && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{trailing}</div>}
      </div>
      {conditions}
      {note && <p className="text-[11.5px] text-muted">{note}</p>}
    </div>
  )
}



export function SummaryTile({
  label,
  value,
  hint,
  icon: Icon,
  selected = false,
  onSelect,
}: {
  label: string
  value: ReactNode
  hint?: string
  icon: LucideIcon
  selected?: boolean
  onSelect?: () => void
}) {
  const body = (
    <>
      <span
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#f1f8fe] text-[#2d719e]"
        aria-hidden="true"
      >
        <Icon size={16} strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xl leading-tight font-bold tracking-[-0.01em] text-[#0f172a] tabular-nums">
          {value}
        </span>
        <span className="block truncate text-[11.5px] text-[#64748b]">{label}</span>
        {hint && <span className="block text-[11px] leading-4 text-muted">{hint}</span>}
      </span>
    </>
  )

  const shape =
    'flex items-center gap-3 rounded-xl border bg-white px-3.5 py-2.5 text-left transition-[background-color,border-color,transform] duration-200'

  if (!onSelect) return <div className={`${shape} border-[#e2e8f0]`}>{body}</div>

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`${shape} active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] ${
        selected
          ? 'border-[#2d719e] bg-[#f1f8fe] ring-1 ring-[#2d719e]'
          : 'border-[#e2e8f0] hover:border-[#cbd5e1] hover:bg-[#f8fafc]'
      }`}
    >
      {body}
    </button>
  )
}



export function CellIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span
      className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#f1f8fe] text-[#2d719e]"
      aria-hidden="true"
    >
      <Icon size={15} strokeWidth={2} />
    </span>
  )
}



export function PanelHead({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eef1f4] px-3.5 py-2.5">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-[#0f172a]">{title}</h2>
        {description && <p className="text-[11.5px] text-[#64748b]">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}



export function PageSkeleton() {
  return (
    <div
      className="flex flex-1 items-start justify-center bg-[#f6f7f9] px-4 py-5 lg:px-8"
      aria-busy="true"
      aria-label="Đang tải trang"
    >
      {/* The bones sit where the title, the toolbar and the table will be (Lucian #439). */}
      <div className="w-full max-w-[1500px] space-y-4">
        <div className="ui-bone h-12 max-w-md rounded-xl" style={bone(0)} />
        <div className="ui-bone h-16 rounded-xl" style={bone(1)} />
        <div className="ui-bone h-72 rounded-xl" style={bone(2)} />
      </div>
    </div>
  )
}



/* ── Shared page parts (second consumer: administration) ─────────────────── */

const STAT_TONE = { info: 'text-[#2563eb]', danger: 'text-[#b23e31]', warn: 'text-[#b45309]' } as const



/**
 * One figure in a `StatStrip`. A strip of figures in one panel rather than a
 * card per number: the eye reads across one row, and the page keeps its cards
 * for content. `tone` only colours the figure when it asks for work (>0).
 */
export function StatTile({ to, onClick, pressed, icon: Icon, label, value, hint, tone, toneClassName, dot }: { to?: string; onClick?: () => void; pressed?: boolean; icon: LucideIcon; label: string; value: ReactNode; hint?: string; tone?: keyof typeof STAT_TONE
  /** The text colour of an active tone, for a page with a palette of its own; the shared one otherwise. */
  toneClassName?: string
  /** A red dot after the label: something behind this figure needs someone, while another view is the default. */
  dot?: boolean }) {
  const active = tone && typeof value === 'number' && value > 0
  const toneText = tone ? toneClassName ?? STAT_TONE[tone] : ''
  // "Đã đạt: 8": label and figure sit in separate blocks, so the name is given whole rather than left to the reader.
  const name = typeof value === 'string' || typeof value === 'number' ? `${label}: ${value}` : undefined
  const body = (
    <>
      <span className={`flex items-center gap-1.5 text-[11.5px] ${active ? toneText : 'text-[#64748b]'}`}><Icon size={13} aria-hidden="true" />{label}{dot && <span data-testid="stat-dot" aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#d14343]" />}</span>
      <span className={`block text-xl leading-tight font-bold tracking-[-0.01em] tabular-nums transition-colors duration-300 ${active ? toneText : 'text-[#0f172a]'}`}><span key={name} className="ui-value-in inline-block">{value}</span></span>
      {hint && <span className="block truncate text-[11.5px] text-muted">{hint}</span>}
    </>
  )
  const shape = 'block min-w-0 bg-white px-3.5 py-2.5'
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={pressed} aria-label={name} className={`${shape} w-full cursor-pointer text-left transition-[background-color,box-shadow] duration-150 hover:bg-[#fafcfe] active:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5b9dc9] ${pressed ? 'shadow-[inset_0_-2px_0_#2d719e]' : ''}`}>{body}</button>
  if (!to) return <div className={shape}>{body}</div>
  return <Link to={to} aria-label={name} className={`${shape} transition-colors duration-150 hover:bg-[#fafcfe] active:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5b9dc9]`}>{body}</Link>
}



export function StatStrip({ label, children, columns = 'sm:grid-cols-3 xl:grid-cols-6' }: { label: string; children: ReactNode; columns?: string }) {
  // One panel, cells split by hairlines: the eye reads the row as one line of figures.
  return <section aria-label={label} className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#eef1f4] ${columns}`}>{children}</section>
}



/** A section title that sits above its panel, so the panel itself carries no header chrome. */
export function SectionHeading({ title, note, action }: { title: string; note?: string; action?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-[#0f172a]">{title}</h2>
        {note && <p className="truncate text-xs text-muted">{note}</p>}
      </div>
      {action}
    </div>
  )
}



/** A search box: icon, input, and a clear button once there is something to clear. */
export function SearchField({ value, onChange, placeholder, label, className = '' }: { value: string; onChange: (value: string) => void; placeholder: string; label: string; className?: string }) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#94a3b8]" aria-hidden="true" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${inputClass} pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden`} />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Xóa tìm kiếm" className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-[#94a3b8] transition-colors hover:bg-[#f1f5f9] hover:text-[#1e293b]">
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </label>
  )
}



/** First, last, and two either side of the current page; `null` is a gap. */
function pageWindow(page: number, count: number): Array<number | null> {
  const pages: Array<number | null> = []
  for (let n = 1; n <= count; n += 1) {
    if (n === 1 || n === count || Math.abs(n - page) <= 1) pages.push(n)
    else if (pages[pages.length - 1] !== null) pages.push(null)
  }
  return pages
}



/**
 * Page through a list that is already in memory. Shows the range and the
 * total; hides itself when everything fits on one page.
 */
// Lucian UX/UI Prompt #449 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#449
export function Pagination({ page, pageCount, total, pageSize, onPage, label }: { page: number; pageCount: number; total: number; pageSize: number; onPage: (page: number) => void; label: string }) {
  // One pill slides to the page shown and each slot rolls its new figure in
  // (port of #449), so the eye follows the move instead of re-reading the row.
  const { containerRef, markerRef } = useSlidingMarker<HTMLDivElement>('pill', page, '[aria-current="page"]')
  if (pageCount <= 1) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eef1f4] px-3 py-2">
      <p className="text-xs text-[#64748b]"><span className="font-semibold text-[#1e293b] tabular-nums">{from}-{to}</span> trên <span className="tabular-nums">{total}</span></p>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} className={buttonClass('ghost', 'sm')} aria-label="Trang trước"><ChevronLeft size={16} aria-hidden="true" /></button>
        <div ref={containerRef} className="relative flex items-center gap-1">
          <span ref={markerRef} aria-hidden="true" data-page-marker className="pointer-events-none absolute top-0 left-0 rounded-[7px] bg-[#f1f8fe] opacity-0 shadow-[inset_0_0_0_1px_#d9e9f5]" />
          {pageWindow(page, pageCount).map((n, i) => n == null ? <span key={`gap-${i}`} className="grid size-7 place-items-center text-[13px] text-[#94a3b8]" aria-hidden="true">…</span> : (
            <button key={i} type="button" onClick={() => onPage(n)} aria-label={`Trang ${n}`} aria-current={n === page ? 'page' : undefined} className={`relative grid size-7 place-items-center overflow-hidden rounded-[7px] border text-xs font-medium tabular-nums transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.92] motion-reduce:transition-none motion-reduce:active:scale-100 ${n === page ? 'border-transparent bg-transparent font-semibold text-[#285c7d]' : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f1f5f9]'}`}><span key={n} className="ui-value-in">{n}</span></button>
          ))}
        </div>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pageCount} className={buttonClass('ghost', 'sm')} aria-label="Trang sau"><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </nav>
  )
}

/**
 * A load that failed, with the one way out. `title` says what could not be
 * loaded; the description defaults to the usual connection advice. Pass
 * `description={null}` when retrying cannot help (no permission, signed out).
 */
export function LoadErrorPanel({ title, description = 'Kiểm tra kết nối với máy chủ rồi thử lại.', onRetry, className = '' }: {
  title: string
  description?: string | null
  onRetry?: () => void
  className?: string
}) {
  return (
    <div className={`${panelClass} flex min-h-52 flex-col items-center justify-center gap-3 p-8 text-center ${className}`} role="alert">
      <AlertCircle className="text-[#bd473a]" size={24} aria-hidden="true" />
      <p className="max-w-md text-[15px] font-semibold text-[#1e293b]">{title}</p>
      {description && <p className="max-w-md text-sm text-[#64748b]">{description}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className={buttonClass('secondary', 'sm')}>
          <RotateCcw size={15} aria-hidden="true" />Thử lại
        </button>
      )}
    </div>
  )
}

/**
 * The one way to reload what a screen shows: a small secondary button whose
 * icon turns while the request runs. `label` names something narrower than the
 * whole screen, e.g. "Cập nhật trạng thái" for a robot list inside a form.
 */
export function RefreshButton({ onClick, refreshing, disabled = false, label = 'Làm mới', busyLabel = 'Đang làm mới…' }: {
  onClick: () => void
  refreshing: boolean
  disabled?: boolean
  label?: string
  busyLabel?: string
}) {
  return (
    <button type="button" className={buttonClass('secondary', 'sm')} disabled={disabled || refreshing} onClick={onClick}>
      <RefreshCw size={14} className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined} aria-hidden="true" />
      {refreshing ? busyLabel : label}
    </button>
  )
}

/**
 * Turns a screen's polling on and off. Only screens watched over time use it;
 * a screen read carefully (history, analysis, audit) has just `RefreshButton`.
 */
export function AutoRefreshToggle({ on, onToggle, seconds }: { on: boolean; onToggle: () => void; seconds: number }) {
  return (
    <button type="button" aria-pressed={on} className={buttonClass('secondary', 'sm')} onClick={onToggle}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${on ? dotClass.ok : dotClass.muted}`} />
      {on ? `Tự làm mới ${seconds} giây` : 'Tự làm mới: Tắt'}
    </button>
  )
}

/**
 * Two to four views of the same content, one shown at a time: Tuần / Ngày /
 * Danh sách, or the tabs of a drawer. Not a filter (that is `FilterChips`).
 * One white pill slides to the view shown, so the eye follows the change.
 */
export function Segmented<T extends string>({ options, value, onChange, label, className = '' }: {
  options: Array<{ value: T; label: ReactNode; disabled?: boolean; title?: string }>
  value: T | null | undefined
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  const { containerRef, markerRef } = useSlidingMarker<HTMLDivElement>('pill', value)
  return (
    <div ref={containerRef} role="group" aria-label={label} className={`relative inline-flex max-w-full flex-wrap gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px] ${className}`}>
      <span ref={markerRef} aria-hidden="true" data-segmented-marker className="pointer-events-none absolute top-0 left-0 rounded-lg bg-white opacity-0 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" />
      {options.map(option => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={`relative min-h-8 rounded-lg px-3 py-1 text-[13px] font-semibold whitespace-nowrap transition-[color,transform] duration-150 enabled:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:enabled:active:scale-100 ${selected ? 'text-[#285c7d]' : 'text-[#475569] enabled:hover:text-[#0f172a]'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The save row of a form longer than one screen: it stays at the bottom of the
 * viewport, so the way to save never scrolls away. Secondary actions first,
 * the one filled button last.
 */
export function ActionBar({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-[#e2e8f0] bg-white px-4 py-3 ${className}`}>
      {children}
    </div>
  )
}
