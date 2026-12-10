import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Info, Lock, Plus, SlidersHorizontal, Zap } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { LoadingPanel, PageHeader, SearchField, Segmented } from '../../components/ui/ConsolePrimitives'
import { Drawer } from '../../components/ui/Drawer'
import { buttonClass, inputClass } from '../../components/ui/ui-classes'
import { CountUp } from '../../components/ui/CountUp'
import { useSwapIn } from '../../components/ui/console-motion'
import { useTour, useTourCalendar, useTourShifts } from '../../features/administration/tours/hooks'
import { TourListPanel } from '../../features/administration/tours/TourListPanel'
import { campusDateKey, expectedEndAt, formatDate, formatExpectedDuration, formatTime } from '../../components/ui/date-time'
import { REGISTRATION_CLOSED_LABEL, TOUR_STATE_FILTER_LABEL, TOUR_STATE_LABEL, isRegistrationClosed, openSeatsLabel, tourError, tourStateLabel } from '../../features/administration/tours/tour-messages'
import { overdueStartLabel } from '../../features/administration/tours/overdue-start'
import { TOUR_LEAD_TIME_MS } from '../../features/administration/tours/lead-time'
import type { TourReservation, TourShift, TourState, TourSummary } from '../../features/administration/tours/types'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'
import { usePageTitle } from '../../components/ui/use-page-title'

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

function addDays(day: string, delta: number) {
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + delta)
  return dayKey(date)
}

/** Monday of the week holding `day`. */
function weekStart(day: string) {
  const date = new Date(`${day}T12:00:00`)
  return addDays(day, -((date.getDay() + 6) % 7))
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const STATES: TourState[] = ['SCHEDULED', 'READY', 'RUNNING', 'COMPLETED', 'CANCELLED']
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] focus-visible:ring-offset-2'
const card = 'ct-panel min-w-0 rounded-[15px] bg-white shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)]'
const navSquare = `grid size-9 shrink-0 place-items-center rounded-xl border border-[#e2e8f0] bg-white text-[#475569] transition-[background-color,transform] duration-150 hover:bg-[#f8fafc] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 sm:size-10 ${focus}`
const control = `${inputClass} w-full sm:w-auto sm:min-w-36`

/** Soft fills, one per state; the legend under the calendar names them with the same swatch. */
const CHIP: Record<TourState, string> = {
  SCHEDULED: 'border-[#f3e2b8] bg-[#fff8e8]',
  READY: 'border-[#cfe0fb] bg-[#eef4ff]',
  RUNNING: 'border-[#bcd4fb] bg-[#e3eeff]',
  COMPLETED: 'border-[#e2e8f0] bg-[#f1f5f9]',
  CANCELLED: 'border-[#e2e8f0] bg-white',
}
/** The status dot beside the printed label: the label carries the meaning, the dot only repeats it. */
const DOT: Record<TourState, string> = {
  SCHEDULED: 'bg-[#d69412]', READY: 'bg-[#5b91ed]', RUNNING: 'bg-[#2563eb]', COMPLETED: 'bg-[#a8b6c9]', CANCELLED: 'bg-[#cbd5e1]',
}
/** A SCHEDULED Tour past the close of registration: a deeper shade of the same colour, named in the legend. */
const CLOSED_CHIP = 'border-[#e8cf94] bg-[#fdf0d2]'
const CLOSED_DOT = 'bg-[#9a6b16]'
/** A shift closed by Admin. */
const LOCKED = 'border-[#e2e8f0] bg-[#e8ecf1]'
const chipOf = (tour: TourSummary, now: number) => isRegistrationClosed(tour, now) ? CLOSED_CHIP : CHIP[tour.state]
const dotOf = (tour: TourSummary, now: number) => isRegistrationClosed(tour, now) ? CLOSED_DOT : DOT[tour.state]
const LEGEND: Array<[string, string]> = [[CHIP.SCHEDULED, TOUR_STATE_LABEL.SCHEDULED], [CLOSED_CHIP, REGISTRATION_CLOSED_LABEL],
  ...STATES.filter(state => state !== 'SCHEDULED').map((state): [string, string] => [CHIP[state], TOUR_STATE_LABEL[state]]), [LOCKED, 'Ca đã khoá']]
const struck = (tour: TourSummary) => tour.state === 'CANCELLED' ? 'line-through text-[#64748b]' : ''

/** Dot and label, as every Tour card prints its state. */
function StateLine({ tour, now, robot, className = '' }: { tour: TourSummary; now: number; robot?: string; className?: string }) {
  // The dot sits inline so a label that wraps in a narrow day column keeps it on its first line.
  return <span className={`block font-semibold text-[#475569] ${className}`}>
    <span aria-hidden="true" className={`mr-[5px] inline-block size-1.5 rounded-full align-middle ${dotOf(tour, now)}`} />
    <span>{tourStateLabel(tour, now)}{robot && <>{' · '}<span className="font-mono whitespace-nowrap">{robot}</span></>}</span>
  </span>
}

/** Only a robot hold knows a Tour's length. The list drops the hold of a cancelled or finished Tour, and no length is ever assumed. */
const durationOf = (hold: TourReservation | null | undefined) => (hold?.expectedDurationSeconds ?? hold?.measuredDurationSeconds) || null
/** Start and end when the length is known, otherwise the start alone. */
const span = (tour: TourSummary, hold = tour.reservation) => {
  const seconds = durationOf(hold)
  return seconds ? `${formatTime(tour.scheduledStartAt)} - ${formatTime(expectedEndAt(tour.scheduledStartAt, seconds))}` : formatTime(tour.scheduledStartAt)
}

const instant = (value: string) => new Date(value).getTime()
/** A shift still takes a new Tour: not closed by Admin, no live Tour holds it and its Tour start is at least 72 hours away (docs/lich-tour-theo-ca.md §3, §5). */
const openShift = (shift: TourShift, tours: TourSummary[], now: number) =>
  !shift.block && instant(shift.tourStartsAt) - now >= TOUR_LEAD_TIME_MS && !tours.some(tour => tour.state !== 'CANCELLED' && (tour.reservation
    ? instant(tour.reservation.startsAt) < instant(shift.endsAt) && instant(tour.reservation.endsAt) > instant(shift.startsAt)
    // No hold means no known length, so the Tour takes only the shift it starts in.
    : startsIn(tour, shift)))
const createHref = (day: string, shift: TourShift) => `/staff/manage/tours/new?kind=normal&date=${day}&shift=${encodeURIComponent(shift.code)}`
const shiftSpan = (shift: TourShift) => `${formatTime(shift.startsAt)}-${formatTime(shift.endsAt)}`
/** `2099-01-05` as people read it: 05/01/2099. */
const readableDay = (day: string) => day.split('-').reverse().join('/')
const createLabel = (day: string, shift: TourShift) => `Tạo Tour ${shift.name} ngày ${readableDay(day)}`
const lockLabel = (shift: TourShift) => `${shift.name} ${shiftSpan(shift)}, đã khoá: ${shift.block!.reason}`

/** A Tour belongs to the shift its start falls in, so an older Tour typed at 09:00 stays with the morning shift it holds. */
const startsIn = (tour: TourSummary, shift: TourShift) =>
  instant(shift.startsAt) <= instant(tour.scheduledStartAt) && instant(tour.scheduledStartAt) < instant(shift.endsAt)
const byRobot = (a: TourSummary, b: TourSummary) => (a.reservation?.robotCode ?? '').localeCompare(b.reservation?.robotCode ?? '')
const toursOfShift = (tours: TourSummary[], shift: TourShift) => tours.filter(tour => startsIn(tour, shift)).sort(byRobot)
const toursOutside = (tours: TourSummary[], shifts: TourShift[]) => tours.filter(tour => !shifts.some(shift => startsIn(tour, shift)))

const NARROW_SCREEN = '(max-width: 767px)'
function useNarrowScreen() {
  return useSyncExternalStore(onChange => {
    const query = window.matchMedia(NARROW_SCREEN)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, () => window.matchMedia(NARROW_SCREEN).matches)
}

/**
 * Tour schedule from the live Tour list and the fixed shifts: the week as a shift-by-day table
 * (a list of days on a narrow screen), the chosen day as one card per shift, or a list. The
 * chosen Tour (`?tour=`) opens in a dialog in the middle of the screen.
 */
export default function SchedulePage() {
  usePageTitle('Lịch Tour')
  const [params, setParams] = useSearchParams()
  const today = campusDateKey(new Date())
  const day = params.get('date') ?? today
  const view = params.get('view') === 'day' || params.get('view') === 'list' ? params.get('view')! : 'week'
  const robotFilter = params.get('robot') ?? ''
  const stateFilter = (STATES as string[]).includes(params.get('state') ?? '') ? params.get('state') as TourState : ''
  const query = params.get('q') ?? ''
  // Cancelled Tours stay out of the week and day unless asked for (`?huy=1`) or picked by the state filter.
  const showCancelled = params.get('huy') === '1'
  const monday = weekStart(day)
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const tours = useTourCalendar(week[0], week[6], view !== 'list')
  const shifts = useTourShifts(week[0], week[6], view !== 'list')
  const narrow = useNarrowScreen()
  // On a narrow screen the three filters fold behind one button, so the week starts higher up.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const activeFilters = [robotFilter, stateFilter, query.trim(), showCancelled].filter(Boolean).length
  const shiftsOf = (key: string) => [...(shifts.data?.days.find(item => item.date === key)?.shifts ?? [])].sort((a, b) => a.time.localeCompare(b.time))
  // Read once per mount: whether a shift is past the 72-hour mark does not need to tick.
  const [now] = useState(() => Date.now())

  const all = useMemo(() => tours.data?.data ?? [], [tours.data])
  const robots = useMemo(() => [...new Set(all.map(tour => tour.reservation?.robotCode).filter(Boolean) as string[])].sort(), [all])
  const filtered = all.filter(tour =>
    (!robotFilter || tour.reservation?.robotCode === robotFilter) &&
    (!stateFilter || tour.state === stateFilter) &&
    (showCancelled || stateFilter === 'CANCELLED' || tour.state !== 'CANCELLED') &&
    (!query.trim() || `${tour.name} ${tour.routeName}`.toLowerCase().includes(query.trim().toLowerCase())))
  const inDay = (key: string) => filtered.filter(tour => campusDateKey(tour.scheduledStartAt) === key)
  // Whether a shift is free does not depend on the filters, so it reads every Tour of the day.
  const isOpen = (key: string, item: TourShift) => openShift(item, all.filter(tour => campusDateKey(tour.scheduledStartAt) === key), now)
  const shown = inDay(day)
  const selected = all.find(tour => tour.id === params.get('tour'))

  const set = (changes: Record<string, string | null>, replace = true) => setParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace })
  const setDay = (next: string) => set({ date: next === today ? null : next, tour: null }, false)
  const openDay = (key: string) => set({ date: key === today ? null : key, view: 'day', tour: null }, false)
  const selectTour = (id: string) => set({ tour: id })

  const heading = view === 'week'
    ? `Tuần ${dayMonth(week[0])} - ${dayMonth(week[6])}/${week[6].slice(0, 4)}`
    : formatDate(`${day}T05:00:00Z`, { weekday: 'long' })
  const step = view === 'week' ? 7 : 1
  const robotCount = new Set(filtered.map(tour => tour.reservation?.robotCode).filter(Boolean)).size
  const failed = tours.isError ? tours.error : shifts.isError ? shifts.error : null

  const header = <PageHeader eyebrow="Tour & đăng ký" title="Lịch Tour" description="Xem Tour theo tuần, theo ngày hoặc cả danh sách, lọc theo robot và trạng thái."
    action={<Link to="/staff/manage/tours/new" className={buttonClass('primary')}><Plus size={16} aria-hidden="true" />Tạo Tour</Link>} />
  const viewToggle = <Segmented label="Chế độ xem lịch" className="ml-auto" value={view}
    options={[{ value: 'week', label: 'Tuần' }, { value: 'day', label: 'Ngày' }, { value: 'list', label: 'Danh sách' }]}
    onChange={value => set({ view: value === 'week' ? null : value, tour: null })} />

  // Paging slides the new week or day in from the side it lies on; a view or filter change crossfades. Typing a search does not.
  const bodyRef = useSwapIn<HTMLDivElement>(`${view}|${view === 'week' ? monday : day}|${robotFilter}|${stateFilter}|${showCancelled}`, view === 'week' ? monday : day)

  // All three views share this frame, so switching between them moves neither the toggle nor the top of the table.
  // The list is every Tour across time, not this week: it has no week to step through and keeps its own filters and paging.
  if (view === 'list') return (
    <StaffPage>
      {header}

      <section className={`${card} p-4 sm:p-5`} aria-label="Lịch">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex min-h-10 items-center px-1 text-base font-bold text-[#2d3748]">Tất cả Tour</h2>
          {viewToggle}
        </div>
        <div className="mt-3"><TourListPanel /></div>
      </section>
    </StaffPage>
  )

  return (
    <StaffPage>
      {header}

      <section className={`${card} p-4 sm:p-5`} aria-label="Lịch">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none sm:gap-2">
            <button type="button" onClick={() => setDay(addDays(day, -step))} className={navSquare} aria-label={view === 'week' ? 'Tuần trước' : 'Ngày trước'}><ChevronLeft size={18} aria-hidden="true" /></button>
            <h2 className="min-w-0 flex-1 px-1 text-center text-sm font-bold tracking-[-0.01em] whitespace-nowrap text-[#0f172a] tabular-nums first-letter:uppercase sm:min-w-[200px] sm:flex-none sm:text-left sm:text-base">
              {view === 'week' ? <><span className="max-sm:sr-only">Tuần</span>{' '}{heading.slice('Tuần '.length)}</> : heading}
            </h2>
            <button type="button" onClick={() => setDay(addDays(day, step))} className={navSquare} aria-label={view === 'week' ? 'Tuần sau' : 'Ngày sau'}><ChevronRight size={18} aria-hidden="true" /></button>
            {/* Already on today it stays readable and does nothing, so the row does not dim under the title. */}
            <button type="button" onClick={() => { if (day !== today) setDay(today) }} aria-disabled={day === today}
              className={`${buttonClass('secondary', narrow ? 'sm' : 'md')} ${narrow ? 'min-h-9' : ''} sm:ml-0.5 aria-disabled:cursor-default`}>Hôm nay</button>
          </div>
          {narrow ? <div className="flex w-full items-center gap-2"><button type="button" aria-expanded={filtersOpen} aria-controls="schedule-filters" onClick={() => setFiltersOpen(open => !open)}
          className={`${buttonClass('secondary', 'sm')} min-h-10`}>
          <SlidersHorizontal size={15} aria-hidden="true" />Lọc
          {activeFilters > 0 && <span aria-label={`${activeFilters} bộ lọc đang bật`} className="grid min-w-5 place-items-center rounded-full bg-[#2d719e] px-1.5 text-[11px] font-bold text-white tabular-nums">{activeFilters}</span>}
        </button>{viewToggle}</div> : viewToggle}
        </div>

        {(!narrow || filtersOpen) && <div id="schedule-filters" className="mt-3.5 flex flex-wrap items-center gap-2.5">
          <select aria-label="Lọc theo robot" value={robotFilter} onChange={event => set({ robot: event.target.value || null })} className={control}>
            <option value="">Robot: Tất cả</option>
            {robots.map(code => <option key={code} value={code}>Robot: {code}</option>)}
          </select>
          <select aria-label="Lọc theo trạng thái" value={stateFilter} onChange={event => set({ state: event.target.value || null })} className={`${control} sm:min-w-48`}>
            <option value="">Trạng thái: Tất cả</option>
            {STATES.map(state => <option key={state} value={state}>Trạng thái: {TOUR_STATE_FILTER_LABEL[state]}</option>)}
          </select>
          <SearchField label="Tìm Tour" placeholder="Tìm Tour…" value={query} onChange={value => set({ q: value || null })} className="min-w-[200px] flex-1 sm:max-w-80" />
          <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-[13.5px] whitespace-nowrap text-[#334155]">
            <input type="checkbox" checked={showCancelled} onChange={event => set({ huy: event.target.checked ? '1' : null })} className="size-4 cursor-pointer accent-[#2d719e]" />
            Hiện cả đã hủy
          </label>
        </div>}

        {failed && <div className="mt-4"><ErrorPanel error={new Error(tourError(failed))} onRetry={() => { if (tours.isError) void tours.refetch(); if (shifts.isError) void shifts.refetch() }} /></div>}

        {!failed && <div ref={bodyRef} className="mt-3.5">
          {tours.isPending || shifts.isPending ? <LoadingPanel />
            : view === 'day' ? <section aria-label={`Lịch tour ${heading}`}><DayShifts day={day} shifts={shiftsOf(day)} tours={shown} isOpen={item => isOpen(day, item)} onSelect={selectTour} /></section>
            : narrow ? <WeekList week={week} today={today} inDay={inDay} shiftsOf={shiftsOf} isOpen={isOpen} onSelect={selectTour} onDay={openDay} />
            : <WeekTable week={week} today={today} inDay={inDay} shiftsOf={shiftsOf} isOpen={isOpen} showRobot={robots.length >= 2} onSelect={selectTour} onDay={openDay} />}
        </div>}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-[#64748b]">
          <ul aria-label="Chú thích trạng thái" className="flex flex-wrap gap-x-3 gap-y-1.5">
            {LEGEND.map(([swatch, label]) => <li key={label} className="flex items-center gap-1.5"><span aria-hidden="true" className={`size-3 rounded-[4px] border ${swatch}`} />{label}</li>)}
          </ul>
          <span>Giờ Việt Nam (UTC+7)</span>
        </div>
      </section>

      <footer className={`${card} mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-[18px] py-3.5 text-[13px] text-[#475569]`}>
        <p>{tours.isSuccess ? <><b className="font-bold text-[#1e293b] tabular-nums"><CountUp value={view === 'week' ? filtered.length : shown.length} /></b>
          {` Tour trong ${view === 'week' ? 'tuần' : 'ngày'} · `}<b className="font-bold text-[#1e293b] tabular-nums">{robotCount}</b> robot</> : '-'}</p>
        <p className="text-[12.5px] text-[#64748b]">Bấm vào một Tour để xem thông tin và khung giữ robot.</p>
      </footer>

      {selected && <TourDrawer tour={selected} onClose={() => set({ tour: null })} />}
    </StaffPage>
  )
}

type WeekProps = {
  week: string[]; today: string; inDay: (key: string) => TourSummary[]; shiftsOf: (key: string) => TourShift[]
  isOpen: (key: string, shift: TourShift) => boolean; onSelect: (id: string) => void; onDay: (key: string) => void
}

const weekdayOf = (key: string) => WEEKDAY[new Date(`${key}T12:00:00`).getDay()]
const dayMonth = (key: string) => readableDay(key).slice(0, 5)

/** The week as one row per shift and one column per day, each shift named once at the head of its row. */
function WeekTable({ week, today, inDay, shiftsOf, isOpen, showRobot, onSelect, onDay }: WeekProps & { showRobot: boolean }) {
  // Every day carries the same configured shifts; a row is one of them, the days supply its cells.
  const rows = [...new Map(week.flatMap(shiftsOf).map(item => [item.code, item])).values()].sort((a, b) => a.time.localeCompare(b.time))
  const outside = week.map(key => toursOutside(inDay(key), shiftsOf(key)))
  const rowHead = 'w-36 border-t border-[#f1f5f9] bg-[#fcfdfe] px-2.5 py-3 text-left align-top font-normal'
  const cellEdge = 'border-t border-l border-[#f1f5f9]'
  return (
    <section aria-label="Lịch tuần" className="overflow-x-auto rounded-xl border border-[#e2e8f0]">
      <table className="w-full min-w-[720px] table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className="w-36 bg-[#f8fafc]"><span className="sr-only">Ca</span></th>
            {week.map(key => <th key={key} scope="col" className="border-l border-[#f1f5f9] p-0 font-normal">
              <button type="button" onClick={() => onDay(key)} aria-label={`${weekdayOf(key)} ${dayMonth(key)}: ${inDay(key).length} buổi. Xem theo ca`}
                className={`flex w-full flex-col items-center p-2.5 text-xs text-[#64748b] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5b9dc9] ${key === today ? 'bg-[#edf3fb] hover:bg-[#e3edf9]' : 'bg-[#f8fafc] hover:bg-[#f1f5f9]'}`}>
                <b className={`text-[13px] ${key === today ? 'text-[#2d719e]' : 'text-[#1e293b]'}`}>{weekdayOf(key)}</b>
                <span className="tabular-nums">{dayMonth(key)}</span>
                {key === today && <span className="mt-0.5 text-[10.5px] font-bold text-[#2d719e]">Hôm nay</span>}
              </button>
            </th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => <tr key={row.code}>
            <th scope="row" className={rowHead}>
              <span className="block text-[13px] leading-snug font-bold text-[#1e293b]"><span>{row.name}</span> · <span className="tabular-nums">{shiftSpan(row)}</span></span>
              <span className="mt-0.5 block text-xs text-[#64748b] tabular-nums">Tour bắt đầu {row.time}</span>
            </th>
            {week.map(key => {
              const item = shiftsOf(key).find(other => other.code === row.code)
              return <ShiftCell key={key} day={key} today={key === today} shift={item} tours={item ? toursOfShift(inDay(key), item) : []} open={item ? isOpen(key, item) : false} showRobot={showRobot} onSelect={onSelect} className={cellEdge} />
            })}
          </tr>)}
          {outside.some(list => list.length > 0) && <tr>
            <th scope="row" className={`${rowHead} text-[13px] font-bold text-[#9a6b16]`}>Ngoài ca</th>
            {week.map((key, index) => <td key={key} aria-label={`Ngoài ca ngày ${readableDay(key)}`} className={`${cellEdge} ${key === today ? 'bg-[#f7faff]' : ''} space-y-1.5 p-1.5 align-top`}>
              {outside[index].map(tour => <TourCard key={tour.id} tour={tour} outside showRobot={showRobot} onSelect={onSelect} />)}
            </td>)}
          </tr>}
        </tbody>
      </table>
    </section>
  )
}

/**
 * One shift of one day. Tours print first; then the shift is closed, free to create in, or plain empty.
 * The create box shows on hover or focus (always, faintly, on a touch screen), so a free week does not read as a wall of buttons.
 */
function ShiftCell({ day, today, shift, tours, open, showRobot, onSelect, className }: { day: string; today: boolean; shift?: TourShift; tours: TourSummary[]; open: boolean; showRobot: boolean; onSelect: (id: string) => void; className: string }) {
  const tone = shift?.block ? 'bg-[#e8ecf1]' : today ? 'bg-[#f7faff]' : 'bg-white'
  return <td className={`${className} ${tone} group h-[118px] space-y-1.5 p-1.5 align-top`}>
    {tours.map(tour => <TourCard key={tour.id} tour={tour} showRobot={showRobot} onSelect={onSelect} />)}
    {shift?.block && (tours.length > 0
      ? <div role="group" aria-label={lockLabel(shift)} title={shift.block.reason} className="flex items-center gap-1 text-[11px] font-medium text-[#475569]">
        <Lock size={12} aria-hidden="true" className="shrink-0" /><span className="min-w-0 truncate">{shift.block.reason}</span>
      </div>
      : <div role="group" aria-label={lockLabel(shift)} title={shift.block.reason} className="flex min-h-[104px] flex-col items-center justify-center gap-2 px-1 text-center text-xs text-[#475569]">
        <Lock size={16} aria-hidden="true" className="shrink-0" /><span className="line-clamp-2 break-words">{shift.block.reason}</span>
      </div>)}
    {shift && open && <Link to={createHref(day, shift)} aria-label={createLabel(day, shift)} title={createLabel(day, shift)}
      className={`grid w-full place-items-center rounded-[10px] border border-dashed border-[#cbd5e1] text-[#7c8ba1] opacity-0 transition-[opacity,border-color,color,background-color] duration-150 group-hover:opacity-100 hover:border-[#2d719e] hover:bg-[#f5faff] hover:text-[#2d719e] focus-visible:border-[#2d719e] focus-visible:bg-[#f5faff] focus-visible:text-[#2d719e] focus-visible:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-70 ${tours.length ? 'min-h-11' : 'min-h-[104px]'} ${focus}`}><Plus size={16} aria-hidden="true" /></Link>}
  </td>
}

function TourCard({ tour, outside = false, showRobot, onSelect }: { tour: TourSummary; outside?: boolean; showRobot: boolean; onSelect: (id: string) => void }) {
  const robot = showRobot ? tour.reservation?.robotCode : undefined
  const [now] = useState(() => Date.now())
  const overdue = overdueStartLabel(tour, tour.reservation, now)
  return <button type="button" onClick={() => onSelect(tour.id)} aria-haspopup="dialog" title={tour.name}
    aria-label={`${tour.isShortNotice ? 'Tour nhanh: ' : outside ? 'Ngoài ca: ' : ''}${span(tour)} ${tour.name}, ${tourStateLabel(tour, now)}${robot ? `, robot ${robot}` : ''}`}
    className={`flex w-full flex-col gap-0.5 rounded-[10px] border px-[9px] py-[7px] text-left text-[#1e293b] transition-[box-shadow,transform] duration-150 hover:shadow-[0_4px_12px_rgba(15,23,42,0.08)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 ${chipOf(tour, now)} ${focus}`}>
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs font-bold tabular-nums">{tour.isShortNotice && <QuickMark />}{formatTime(tour.scheduledStartAt)}</span>
    <span className={`text-[12.5px] leading-[1.3] font-semibold break-words ${struck(tour)}`}>{tour.name}</span>
    <StateLine tour={tour} now={now} robot={robot} className="text-[11px]" />
    {overdue && <span className="text-[11px] font-semibold text-[#9d3428]">{overdue}</span>}
  </button>
}

/** The week on a narrow screen: a list of days, so nothing scrolls sideways. */
function WeekList({ week, today, inDay, shiftsOf, isOpen, onSelect, onDay }: WeekProps) {
  return <section aria-label="Lịch tuần">
    <ol className="space-y-5">{week.map(key => <li key={key}>
      <button type="button" onClick={() => onDay(key)} className={`mb-2 flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-[13px] text-[#64748b] ${key === today ? 'bg-[#edf3fb]' : 'bg-[#f8fafc]'} ${focus}`}>
        <b className={key === today ? 'text-[#2d719e]' : 'text-[#1e293b]'}>{weekdayOf(key)}</b><span className="tabular-nums">{dayMonth(key)}</span>
        {key === today && <span className="ml-auto text-[11px] font-bold text-[#2d719e]">Hôm nay</span>}
      </button>
      <DayShifts day={key} shifts={shiftsOf(key)} tours={inDay(key)} isOpen={item => isOpen(key, item)} onSelect={onSelect} />
    </li>)}</ol>
  </section>
}

/** One day: a card per shift, then any Tour outside every shift. */
function DayShifts({ day, shifts, tours, isOpen, onSelect }: { day: string; shifts: TourShift[]; tours: TourSummary[]; isOpen: (shift: TourShift) => boolean; onSelect: (id: string) => void }) {
  const outside = toursOutside(tours, shifts)
  return <div className="space-y-2.5">
    {shifts.map(item => <ShiftCard key={item.code} day={day} shift={item} tours={toursOfShift(tours, item)} open={isOpen(item)} onSelect={onSelect} />)}
    {outside.length > 0 && <section aria-label={`Ngoài ca ngày ${readableDay(day)}`} className="rounded-xl border border-[#e2e8f0] p-3.5 sm:p-4">
      <h3 className="text-[13px] font-bold text-[#9a6b16]">Ngoài ca</h3>
      <TourRows tours={outside} outside onSelect={onSelect} />
    </section>}
  </div>
}

function ShiftCard({ day, shift, tours, open, onSelect }: { day: string; shift: TourShift; tours: TourSummary[]; open: boolean; onSelect: (id: string) => void }) {
  return <article aria-label={`${shift.name} ${shiftSpan(shift)}`} className={`rounded-xl border p-3.5 sm:p-4 ${shift.block ? LOCKED : 'border-[#e2e8f0] bg-white'}`}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h3 className="text-[13px] font-bold text-[#1e293b]"><span>{shift.name}</span> · <span className="tabular-nums">{shiftSpan(shift)}</span></h3>
      <span className="text-xs text-[#64748b] tabular-nums">Tour bắt đầu {shift.time}</span>
    </div>
    {tours.length > 0 && <TourRows tours={tours} onSelect={onSelect} />}
    {shift.block && <p role="group" aria-label={lockLabel(shift)} className="mt-2 flex items-start gap-1.5 text-[13px] font-medium text-[#475569]"><Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0" /><span className="min-w-0 break-words">Đã khoá: {shift.block.reason}</span></p>}
    {open && <Link to={createHref(day, shift)} aria-label={createLabel(day, shift)} className={`${buttonClass('secondary', 'sm')} mt-2.5`}><Plus size={14} aria-hidden="true" />Tạo Tour</Link>}
    {!tours.length && !shift.block && !open && <p className="mt-2 text-[13px] text-[#64748b]">Chưa có Tour.</p>}
  </article>
}

/**
 * Tours of one shift, by robot, one row each: the time in its own column, then the card with the name,
 * route and robot hold, and the state as a dot and label. Nothing is cut short.
 */
function TourRows({ tours, outside = false, onSelect }: { tours: TourSummary[]; outside?: boolean; onSelect: (id: string) => void }) {
  const [now] = useState(() => Date.now())
  return <ul aria-label="Tour trong ca" className="mt-2.5 space-y-2">{tours.map(tour => <li key={tour.id} className="grid items-stretch gap-3 sm:grid-cols-[6.5rem_1fr]">
    <span aria-hidden="true" className="hidden pt-2.5 text-[13px] font-bold text-[#334155] tabular-nums sm:block">{span(tour)}</span>
    <button type="button" onClick={() => onSelect(tour.id)} aria-haspopup="dialog" aria-label={`${tour.isShortNotice ? 'Tour nhanh: ' : outside ? 'Ngoài ca: ' : ''}${span(tour)} ${tour.name}, ${tourStateLabel(tour, now)}`}
      className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-[10px] border px-3 py-2.5 text-left text-[#1e293b] transition-[box-shadow,transform] duration-150 hover:shadow-[0_4px_12px_rgba(15,23,42,0.08)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${chipOf(tour, now)} ${focus}`}>
      <span className="min-w-0 flex-1 basis-48">
        <span className="mb-0.5 block text-[13px] font-bold tabular-nums sm:hidden">{span(tour)}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-semibold break-words">{tour.isShortNotice && <QuickMark />}<span className={struck(tour)}>{tour.name}</span></span>
        <span className="mt-0.5 block text-[12.5px] break-words text-[#64748b]">{tour.routeName} · {tour.reservation ? `robot ${tour.reservation.robotCode} · giữ ${formatTime(tour.reservation.startsAt)} - ${formatTime(tour.reservation.endsAt)}` : 'không giữ robot'}</span>
      </span>
      <StateLine tour={tour} now={now} className="text-xs whitespace-nowrap" />
    </button>
  </li>)}</ul>
}

/** A quick Tour (ADR-0053) in the shift calendar: its time is its latest Start and it holds the robot from creation. */
function QuickMark() {
  return <span title="Tour nhanh" className="inline-flex items-center gap-0.5 rounded bg-[#fffaf0] px-1 text-[10px] font-bold text-[#7d5310]"><Zap size={10} aria-hidden="true" />Nhanh</span>
}

/** The chosen Tour: its time, robot hold and where to go next. An ended Tour reads its detail, the only place its released hold and end reason are. */
function TourDrawer({ tour, onClose }: { tour: TourSummary; onClose: () => void }) {
  const ended = tour.state === 'CANCELLED' || tour.state === 'COMPLETED'
  const detail = useTour(ended ? tour.id : undefined)
  const hold = ended ? detail.data?.reservation ?? tour.reservation : tour.reservation
  const [now] = useState(() => Date.now())
  const overdue = overdueStartLabel(tour, hold, now)
  const seconds = durationOf(hold)
  const loading = ended && detail.isPending
  const endReason = ended ? detail.data?.endReason : null
  const rows: Array<[string, ReactNode]> = [
    ['Ngày tổ chức', formatDate(tour.scheduledStartAt, { weekday: 'long' })],
    ...(tour.isShortNotice ? [['Loại Tour', 'Tour nhanh, hạn Start là giờ ghi trên lịch'] as [string, ReactNode]] : []),
    ['Thời gian Tour', span(tour, hold)],
    ['Robot', hold?.robotCode ?? (loading ? 'Đang tải…' : '-')],
    [hold?.releasedAt ? 'Khung giữ đã trả' : 'Giữ chỗ robot', hold ? `${formatTime(hold.startsAt)} - ${formatTime(hold.endsAt)}` : loading ? 'Đang tải…' : 'Không giữ robot'],
    ...(seconds ? [['Thời lượng dự kiến', formatExpectedDuration(seconds)] as [string, ReactNode]] : []),
    ['Tuyến', tour.routeName],
    ['Đăng ký', `${tour.registrationCount} đoàn`],
    ...(openSeatsLabel(tour) ? [['Chỗ', openSeatsLabel(tour)] as [string, ReactNode]] : []),
    ...(endReason ? [['Lý do kết thúc', endReason] as [string, ReactNode]] : []),
  ]
  return (
    <Drawer open title="Buổi đang chọn" onClose={onClose} footer={<div className="flex items-center justify-between gap-2.5">
      <Link to={`/staff/manage/registrations?tourId=${encodeURIComponent(tour.id)}`} className={buttonClass('ghost')}>Xem đăng ký</Link>
      <Link to={`/staff/manage/tours/${tour.id}`} className={buttonClass('primary')}>Xem chi tiết Tour<ArrowRight size={16} aria-hidden="true" /></Link>
    </div>}>
      <p className={`text-lg leading-snug font-bold tracking-[-0.01em] break-words text-[#0f172a] ${struck(tour)}`}>{tour.name}</p>
      <span className={`mt-1.5 inline-flex items-center gap-[5px] rounded-full border px-2.5 py-0.5 text-[11px] leading-normal font-bold whitespace-nowrap text-[#1e293b] ${chipOf(tour, now)}`}>
        <span aria-hidden="true" className={`size-1.5 rounded-full ${dotOf(tour, now)}`} />{tourStateLabel(tour, now)}</span>
      {overdue && <p role="status" className="mt-2 rounded-lg border border-[#f5c8c2] bg-[#fff4f2] px-2.5 py-1 text-xs font-semibold text-[#9d3428]">{overdue}</p>}
      {detail.isError && <p role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#f5c8c2] bg-[#fff4f2] px-2.5 py-1.5 text-xs font-semibold text-[#9d3428]">
        Không tải được chi tiết kết thúc của Tour.<button type="button" onClick={() => void detail.refetch()} className={buttonClass('secondary', 'sm')}>Thử lại</button></p>}
      <dl className="mt-3.5 grid grid-cols-[8.75rem_1fr] gap-x-3.5 gap-y-2.5 text-[13.5px]">
        {rows.map(([label, value]) => (
          <div key={label} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-[#64748b]">{label}</dt>
            <dd className={`min-w-0 font-medium break-words text-[#1e293b] tabular-nums ${label === 'Ngày tổ chức' ? 'first-letter:uppercase' : label === 'Robot' ? 'font-mono' : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 flex items-start gap-2 rounded-xl bg-[#f1f8fe] px-3 py-2.5 text-[12.5px] text-[#285c7d]"><Info size={15} aria-hidden="true" className="mt-px shrink-0" />Giữ chỗ robot gồm cả thời gian chuẩn bị và kết thúc.</p>
    </Drawer>
  )
}
