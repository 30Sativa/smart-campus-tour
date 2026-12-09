import { ArrowRight, CalendarDays, ClipboardCheck, MonitorPlay, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { panelClass } from '../../../components/ui/ConsolePrimitives'
import { CountUp } from '../../../components/ui/CountUp'
import { useGrowIn } from '../../../components/ui/console-motion'
import { campusDateKey, expectedEndAt, formatDate, formatTime } from '../../../components/ui/date-time'
import { buttonClass } from '../../../components/ui/ui-classes'
import type { TourSummary } from '../../administration/tours/types'
import { StatCard, statRowClass } from '../StatCard'
import { addCampusDays, type useDayTours, type useUpcomingTours } from './hooks'

const STATES = [
  { label: 'Đang diễn ra', matches: (tour: TourSummary) => tour.state === 'RUNNING', color: '#0369a1' },
  { label: 'Đã chốt', matches: (tour: TourSummary) => tour.state === 'READY', color: '#38bdf8' },
  { label: 'Chưa chốt', matches: (tour: TourSummary) => tour.state === 'SCHEDULED', color: '#94a3b8' },
  { label: 'Đã xong / hủy', matches: (tour: TourSummary) => tour.state === 'COMPLETED' || tour.state === 'CANCELLED', color: '#e2e8f0' },
]

function complete(query: ReturnType<typeof useDayTours>) {
  return query.isSuccess && query.data.pagination.totalItems <= query.data.data.length
}

type ChartsProps = {
  today: string
  day: ReturnType<typeof useDayTours>
  upcoming: ReturnType<typeof useUpcomingTours>
  keep: (tour: TourSummary) => boolean
}

/** A chart panel's header: title, an optional subtitle and one text link on the right. */
function ChartHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <header className="flex min-h-[50px] items-center justify-between gap-3 border-b border-[#eef1f4] px-3.5 py-2.5">
    <div className="min-w-0"><h2 className="text-[15px] font-semibold tracking-[-0.005em] text-[#1e293b]">{title}</h2>{subtitle && <p className="mt-px text-[12.5px] text-[#64748b]">{subtitle}</p>}</div>
    {action}
  </header>
}

/** Counts the same rows as the Staff lists, including all states scheduled in the date window. */
export function OverviewCharts({ today, day, upcoming, keep }: ChartsProps) {
  const dayRows = (day.data?.data ?? []).filter(keep)
  const showDay = complete(day)
  const showWeek = showDay && complete(upcoming)
  const rows = [...dayRows, ...(upcoming.data?.data ?? []).filter(keep)]
  const countsByDay = new Map<string, number>()
  for (const tour of rows) {
    const date = campusDateKey(tour.scheduledStartAt)
    countsByDay.set(date, (countsByDay.get(date) ?? 0) + 1)
  }
  const dates = Array.from({ length: 7 }, (_, offset) => addCampusDays(today, offset))
  const counts = dates.map(date => countsByDay.get(date) ?? 0)
  const total = counts.reduce((sum, count) => sum + count, 0)
  const max = Math.max(1, ...counts)
  const states = STATES.map(state => ({ ...state, count: dayRows.filter(state.matches).length }))
  const sizes = states.map(state => dayRows.length ? state.count / dayRows.length * 100 : 0)
  // Each arc starts where the ones before it end: the running sum of the sizes before it. A share smaller than the
  // whole ring leaves a hairline gap before the next one, so neighbouring tones stay apart.
  const segments = states.map((state, index) => ({
    ...state,
    size: state.count < dayRows.length ? Math.max(sizes[index] - 0.8, 0) : sizes[index],
    offset: -sizes.slice(0, index).reduce((sum, size) => sum + size, 0),
  }))
  const weekRef = useGrowIn<HTMLOListElement>(showWeek)
  const ringRef = useGrowIn<HTMLDivElement>(showDay)
  const unavailable = (pending: boolean, error: boolean) => pending ? 'Đang tải dữ liệu biểu đồ…'
    : error ? 'Không tải được dữ liệu biểu đồ.'
    : 'Dữ liệu trải trên nhiều trang. Mở Lịch Tour để xem đầy đủ.'

  return <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
    <section className={panelClass} aria-label="Lịch Tour 7 ngày">
      <ChartHead title="Lịch Tour 7 ngày" subtitle={`${formatDate(`${today}T05:00:00Z`).slice(0, 5)} đến ${formatDate(`${dates[6]}T05:00:00Z`)}`}
        action={<Link to="/staff/schedule" className={`${buttonClass('ghost', 'sm')} shrink-0`}><ArrowRight size={14} aria-hidden="true" />Xem lịch</Link>} />
      {!showWeek ? <p role="status" className="flex min-h-56 items-center justify-center px-6 py-8 text-center text-sm text-slate-600">{unavailable(day.isPending || upcoming.isPending, day.isError || upcoming.isError)}</p>
        : <figure className="p-3.5">
          <figcaption className="mb-1 text-[12.5px] text-[#64748b]">{total} Tour theo ngày bắt đầu</figcaption>
          <div className="relative">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 grid h-[180px] grid-rows-4">
              {[0, 1, 2, 3].map(line => <div key={line} className="border-t border-[#e8edf3]" />)}
            </div>
            <ol ref={weekRef} className="relative grid grid-cols-7 gap-3 px-1" aria-label="Số Tour mỗi ngày">
              {dates.map((date, index) => {
                const count = counts[index]
                const isToday = index === 0
                return <li className="min-w-0 text-center" key={date}>
                  <div className="flex h-[180px] flex-col items-center justify-end gap-1.5 pt-2" aria-hidden="true">
                    <span className="text-xs font-bold tabular-nums text-[#334155]">{count}</span>
                    <span data-bar style={{ height: `${Math.max(count / max * 82, 2)}%` }}
                      className={`block min-h-[3px] w-full max-w-[34px] rounded-t-md rounded-b-[2px] ${isToday ? 'bg-sky-700' : 'bg-sky-200'}`} />
                  </div>
                  <time dateTime={date} className={`mt-2 block text-xs ${isToday ? 'font-bold text-sky-700' : 'text-[#64748b]'}`}>
                    {isToday ? 'Hôm nay' : formatDate(`${date}T05:00:00Z`, { weekday: 'short' }).split(' ')[0]}
                    <span className="block text-[11px] font-normal tabular-nums text-[#64748b]">{formatDate(`${date}T05:00:00Z`).slice(0, 5)}</span>
                  </time>
                  <span className="sr-only">, {count} Tour</span>
                </li>
              })}
            </ol>
          </div>
        </figure>}
    </section>
    <section className={panelClass} aria-label="Trạng thái hôm nay">
      <ChartHead title="Trạng thái hôm nay" />
      {!showDay ? <p role="status" className="flex min-h-56 items-center justify-center px-6 py-8 text-center text-sm text-slate-600">{unavailable(day.isPending, day.isError)}</p>
        : <div className="flex flex-wrap items-center gap-[22px] p-3.5">
          <div ref={ringRef} className="relative size-[150px] shrink-0" aria-hidden="true">
            <svg viewBox="0 0 100 100" className="size-full -rotate-90">
              <circle cx="50" cy="50" r="42" fill="none" stroke="#f1f5f9" strokeWidth="12" />
              {segments.filter(segment => segment.count > 0).map(segment => <circle key={segment.label} data-arc cx="50" cy="50" r="42" fill="none" stroke={segment.color} strokeWidth="12" pathLength="100" strokeDasharray={`${segment.size} ${100 - segment.size}`} strokeDashoffset={segment.offset} />)}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center"><strong className="text-[28px] leading-none font-bold tabular-nums text-[#0f172a]"><CountUp value={dayRows.length} /></strong><span className="mt-1 text-xs text-[#64748b]">Tour hôm nay</span></div>
          </div>
          <dl className="grid min-w-[170px] flex-1 gap-2.5 text-[13.5px] text-[#334155]">
            {states.map(state => <div key={state.label} className="flex items-center gap-2.5">
              <dt className="flex items-center gap-2.5"><span aria-hidden="true" style={{ backgroundColor: state.color }} className="size-2.5 shrink-0 rounded-[3px]" />{state.label}</dt>
              <dd className="ml-auto shrink-0 font-bold tabular-nums text-[#1e293b]"><CountUp value={state.count} /><span className="sr-only"> Tour</span></dd>
            </div>)}
          </dl>
        </div>}
    </section>
  </div>
}

/** "Từ 07:30 đến 16:45": the first start of the day to the last known end. A Tour's length is known only from its robot hold. */
function daySpan(rows: TourSummary[]): string | null {
  if (!rows.length) return null
  const starts = rows.map(tour => Date.parse(tour.scheduledStartAt))
  const ends = rows.map((tour, index) => {
    const seconds = tour.reservation?.expectedDurationSeconds || tour.reservation?.measuredDurationSeconds
    return (seconds && expectedEndAt(tour.scheduledStartAt, seconds)?.getTime()) || starts[index]
  })
  const first = Math.min(...starts)
  const last = Math.max(...ends)
  return last > first ? `Từ ${formatTime(first)} đến ${formatTime(last)}` : `Lúc ${formatTime(first)}`
}

export function TodaySummary({ day, keep, pendingReviews }: Pick<ChartsProps, 'day' | 'keep'> & { pendingReviews: number | null }) {
  const rows = complete(day) ? day.data?.data.filter(keep) : undefined
  const runningRows = rows?.filter(STATES[0].matches)
  const runningRobots = [...new Set((runningRows ?? []).flatMap(tour => tour.reservation?.robotCode ?? []))]
  const figures = [
    { label: 'Tour hôm nay', amount: rows?.length, unit: 'Tour', note: (rows && daySpan(rows)) || 'Theo lịch trong ngày', icon: CalendarDays, tone: 'sky' },
    { label: 'Đang diễn ra hôm nay', amount: runningRows?.length, unit: 'Tour', note: runningRobots.length ? `Robot ${runningRobots.join(', ')}` : 'Đang được vận hành', icon: MonitorPlay, tone: 'emerald' },
    { label: 'Đã chốt hôm nay', amount: rows?.filter(STATES[1].matches).length, unit: 'Tour', note: 'Đã chốt, chờ mở Tour', icon: ClipboardCheck, tone: 'indigo' },
    { label: 'Đăng ký chờ duyệt', amount: pendingReviews, unit: 'đoàn', note: 'Hàng chờ của tất cả Tour', icon: Users, tone: 'amber' },
  ] as const
  return <dl aria-label="Tóm tắt hôm nay" className={statRowClass}>
    {figures.map(({ label, amount, unit, note, icon, tone }) => amount == null
      ? <StatCard key={label} label={label} value="-" note="Chưa có số liệu" icon={icon} tone={tone} />
      : <StatCard key={label} label={label} value={amount} unit={unit} note={note} icon={icon} tone={tone} />)}
  </dl>
}
