import { useEffect, useRef } from 'react'
import type { KeyboardEvent, Ref } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { isoToDisplay } from './date-time'

/**
 * The month grid `DateInput` opens. Dates are `yyyy-mm-dd` strings, the same
 * contract as the field, and weeks start on Monday as on a Vietnamese calendar.
 * Days outside `min`/`max` stay focusable for the arrow keys but cannot be picked.
 */

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const WEEKDAY_NAMES = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (date: Date) => date.toISOString().slice(0, 10)

function addDays(iso: string, days: number): string {
  const date = utc(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return toIso(date)
}

/** Same day `months` later, pulled back to the month's last day (31/01 + 1 month = 28/02). */
function addMonths(iso: string, months: number): string {
  const date = utc(iso)
  const day = date.getUTCDate()
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(day, last))
  return toIso(first)
}

const monthStart = (iso: string) => `${iso.slice(0, 8)}01`
const monthEnd = (iso: string) => addDays(addMonths(monthStart(iso), 1), -1)
/** Monday = 0 ... Sunday = 6. */
const weekdayIndex = (iso: string) => (utc(iso).getUTCDay() + 6) % 7

const outsideRange = (iso: string, min?: string, max?: string) =>
  (!!min && iso < min) || (!!max && iso > max)

/** The whole weeks that cover the month `iso` falls in. */
function monthDays(iso: string): string[] {
  const first = monthStart(iso)
  const start = addDays(first, -weekdayIndex(first))
  const cells = Math.ceil((weekdayIndex(first) + Number(monthEnd(iso).slice(8))) / 7) * 7
  return Array.from({ length: cells }, (_, index) => addDays(start, index))
}

type DateCalendarProps = {
  id: string
  /** The picked day, `''` when none. */
  value: string
  /** The day with keyboard focus; its month is the one shown. */
  active: string
  today: string
  min?: string
  max?: string
  /** Why days before `min` cannot be picked, shown as their tooltip and read with them. */
  minHint?: string
  onActive: (iso: string) => void
  onPick: (iso: string) => void
  onClose: () => void
  ref?: Ref<HTMLDivElement>
}

export function DateCalendar({ id, value, active, today, min, max, minHint, onActive, onPick, onClose, ref }: DateCalendarProps) {
  const grid = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)

  // An arrow key moved the active day: take focus along to it.
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${active}"]`)?.focus()
  }, [active])

  const prevDisabled = !!min && addDays(monthStart(active), -1) < min
  const nextDisabled = !!max && addMonths(monthStart(active), 1) > max
  const [year, month] = active.split('-')

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(active, -1),
      ArrowRight: () => addDays(active, 1),
      ArrowUp: () => addDays(active, -7),
      ArrowDown: () => addDays(active, 7),
      Home: () => addDays(active, -weekdayIndex(active)),
      End: () => addDays(active, 6 - weekdayIndex(active)),
      PageUp: () => addMonths(active, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(active, event.shiftKey ? 12 : 1),
    }
    const next = step[event.key]
    if (!next) return
    event.preventDefault()
    moveFocus.current = true
    onActive(next())
  }

  const navButton = 'grid size-9 place-items-center rounded-lg text-[#334155] transition-colors hover:bg-[#edf5fb] disabled:cursor-not-allowed disabled:text-[#cbd5e1] disabled:hover:bg-transparent'

  return (
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label="Chọn ngày"
      className="fixed z-[60] w-[19.5rem] max-w-[calc(100vw-1rem)] rounded-xl border border-[#d9e9f5] bg-white p-3 text-[#0f172a] shadow-[0_12px_32px_-12px_rgba(15,23,42,0.28)]"
      // Clicks inside keep focus where it is, so the field does not blur and close the calendar.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={navButton} aria-label="Tháng trước" disabled={prevDisabled} onClick={() => onActive(addMonths(active, -1))}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <p className="text-sm font-semibold" aria-live="polite">Tháng {Number(month)} năm {year}</p>
        <button type="button" className={navButton} aria-label="Tháng sau" disabled={nextDisabled} onClick={() => onActive(addMonths(active, 1))}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-xs font-medium text-[#64748b]" aria-hidden="true">
        {WEEKDAY_HEADERS.map(name => <span key={name} className="py-1">{name}</span>)}
      </div>
      <div ref={grid} className="grid grid-cols-7 gap-y-0.5" onKeyDown={onGridKey}>
        {monthDays(active).map(iso => {
          const blocked = outsideRange(iso, min, max)
          const hint = minHint && min && iso < min ? minHint : undefined
          const picked = iso === value
          const otherMonth = iso.slice(0, 7) !== active.slice(0, 7)
          const tone = picked ? 'bg-[#2d719e] font-semibold text-white hover:bg-[#245d83]'
            : blocked ? 'cursor-not-allowed text-[#cbd5e1]'
              : `${otherMonth ? 'text-[#94a3b8]' : 'text-[#0f172a]'} hover:bg-[#edf5fb]`
          return (
            <button
              key={iso}
              type="button"
              data-date={iso}
              tabIndex={iso === active ? 0 : -1}
              aria-label={`${WEEKDAY_NAMES[utc(iso).getUTCDay()]}, ${isoToDisplay(iso)}${hint ? `. ${hint}` : ''}`}
              title={hint}
              aria-pressed={picked}
              aria-disabled={blocked || undefined}
              aria-current={iso === today ? 'date' : undefined}
              className={`mx-auto grid size-10 place-items-center rounded-lg text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#5b9dc9] ${tone} ${iso === today && !picked ? 'ring-1 ring-inset ring-[#2d719e]' : ''}`}
              onClick={() => { if (!blocked) onPick(iso) }}
            >
              {Number(iso.slice(8))}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex justify-between border-t border-[#eef1f4] pt-2">
        <button type="button" className="rounded-lg px-2 py-1.5 text-sm font-medium text-[#2d719e] hover:bg-[#edf5fb] disabled:cursor-not-allowed disabled:text-[#cbd5e1] disabled:hover:bg-transparent"
          disabled={outsideRange(today, min, max)} onClick={() => onPick(today)}>Hôm nay</button>
        <button type="button" className="rounded-lg px-2 py-1.5 text-sm text-[#475569] hover:bg-[#f1f5f9]" onClick={onClose}>Đóng</button>
      </div>
    </div>
  )
}
