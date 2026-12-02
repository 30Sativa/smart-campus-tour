import { CalendarDays, ChartNoAxesColumnIncreasing, CircleCheck, ClipboardList, Radio } from 'lucide-react'
import { panelClass } from '../../../components/ui/ConsolePrimitives'
import { campusDateKey, formatDate } from '../../../components/ui/date-time'
import type { TourSummary } from '../../administration/tours/types'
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
  const axisStep = Math.max(1, Math.ceil(Math.max(...counts) / 3))
  const max = 3 * axisStep
  const states = STATES.map(state => ({ ...state, count: dayRows.filter(state.matches).length }))
  const sizes = states.map(state => dayRows.length ? state.count / dayRows.length * 100 : 0)
  // Each arc starts where the ones before it end: the running sum of the sizes before it.
  const segments = states.map((state, index) => ({
    ...state,
    size: sizes[index],
    offset: -sizes.slice(0, index).reduce((sum, size) => sum + size, 0),
  }))
  const unavailable = (pending: boolean, error: boolean) => pending ? 'Đang tải dữ liệu biểu đồ…'
    : error ? 'Không tải được dữ liệu biểu đồ.'
    : 'Dữ liệu trải trên nhiều trang. Mở Lịch Tour để xem đầy đủ.'

  return <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
    <section className={panelClass} aria-label="Lịch Tour 7 ngày">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div><h2 className="text-base font-semibold text-slate-900">Lịch Tour 7 ngày</h2><p className="mt-1 text-sm text-slate-500">{formatDate(`${today}T05:00:00Z`).slice(0, 5)} đến {formatDate(`${dates[6]}T05:00:00Z`)}</p></div>
        <span className="grid size-9 place-items-center rounded-xl bg-slate-50 text-slate-500"><ChartNoAxesColumnIncreasing size={19} aria-hidden="true" /></span>
      </header>
      {!showWeek ? <p role="status" className="flex min-h-56 items-center justify-center px-6 py-8 text-center text-sm text-slate-600">{unavailable(day.isPending || upcoming.isPending, day.isError || upcoming.isError)}</p>
        : <figure className="px-5 pb-5 pt-4 sm:px-6">
          <figcaption className="mb-7 text-sm text-slate-500">{total} Tour theo ngày bắt đầu</figcaption>
          <div className="relative pl-8">
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 grid h-36 grid-rows-3 border-b border-slate-200">
              {[3, 2, 1].map(tick => <div key={tick} className="relative ml-8 border-t border-dashed border-slate-200">
                <span className="absolute right-full top-0 -translate-y-1/2 pr-3 text-xs tabular-nums text-slate-500">{tick * axisStep}</span>
              </div>)}
              <span className="absolute bottom-0 left-0 w-5 translate-y-1/2 text-right text-xs text-slate-500">0</span>
            </div>
            <ol className="relative grid grid-cols-7 gap-1" aria-label="Số Tour mỗi ngày">
              {dates.map((date, index) => {
                const count = counts[index]
                return <li className="min-w-0 text-center" key={date}>
                  <div className="flex h-36 items-end justify-center" aria-hidden="true">
                    {count > 0 && <span style={{ height: `${count / max * 100}%` }}
                      className={`relative block w-3/5 max-w-10 rounded-t-md ${index === 0 ? 'bg-sky-700' : 'bg-sky-200'}`}>
                      <span className="absolute bottom-full left-1/2 -translate-x-1/2 pb-1 text-xs font-semibold tabular-nums text-slate-700">{count}</span>
                    </span>}
                  </div>
                  <time dateTime={date} className={`mt-3 block text-xs tabular-nums ${index === 0 ? 'font-semibold text-sky-800' : 'text-slate-500'}`}>{formatDate(`${date}T05:00:00Z`).slice(0, 5)}</time>
                  <span className="sr-only">, {count} Tour</span>
                  {index === 0 && <span className="mt-1 block text-xs font-medium text-sky-800">Hôm nay</span>}
                </li>
              })}
            </ol>
          </div>
        </figure>}
    </section>
    <section className={panelClass} aria-label="Trạng thái hôm nay">
      <header className="px-5 pt-5 sm:px-6"><h2 className="text-base font-semibold text-slate-900">Trạng thái hôm nay</h2><p className="mt-1 text-sm text-slate-500">Phân bố Tour trong ngày</p></header>
      {!showDay ? <p role="status" className="flex min-h-56 items-center justify-center px-6 py-8 text-center text-sm text-slate-600">{unavailable(day.isPending, day.isError)}</p>
        : <div className="@container px-5 pb-6 pt-5 sm:px-6">
          <div className="flex flex-col items-center gap-5 @min-[380px]:flex-row @min-[380px]:gap-6">
            <div className="relative size-36 shrink-0" aria-hidden="true">
              <svg viewBox="0 0 160 160" className="size-full -rotate-90">
                <circle cx="80" cy="80" r="66" fill="none" stroke="#f1f5f9" strokeWidth="16" />
                {segments.filter(segment => segment.count > 0).map(segment => <circle key={segment.label} cx="80" cy="80" r="66" fill="none" stroke={segment.color} strokeWidth="16" pathLength="100" strokeDasharray={`${segment.size} ${100 - segment.size}`} strokeDashoffset={segment.offset} />)}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center"><strong className="text-3xl font-semibold tracking-tight text-slate-900">{dayRows.length}</strong><span className="mt-1 text-xs text-slate-500">Tour hôm nay</span></div>
            </div>
            <dl className="w-full min-w-0 space-y-3 text-sm text-slate-600">
              {states.map(state => <div key={state.label} className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2"><span aria-hidden="true" style={{ backgroundColor: state.color }} className="size-2.5 shrink-0 rounded-full" />{state.label}</dt>
                <dd className="shrink-0 font-semibold tabular-nums text-slate-900">{state.count}<span className="sr-only"> Tour</span></dd>
              </div>)}
            </dl>
          </div>
          <p className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-500">{dayRows.length === 0 ? 'Chưa có lịch Tour trong ngày.' : 'Theo lịch bắt đầu của Tour hôm nay.'}</p>
        </div>}
    </section>
  </div>
}

export function TodaySummary({ day, keep, pendingReviews }: Pick<ChartsProps, 'day' | 'keep'> & { pendingReviews: number | null }) {
  const rows = complete(day) ? day.data?.data.filter(keep) : undefined
  const figures = [
    { label: 'Tour hôm nay', amount: rows?.length, unit: 'Tour', icon: CalendarDays, iconClass: 'bg-sky-50 text-sky-700', hint: 'Theo lịch trong ngày' },
    { label: 'Đang diễn ra hôm nay', amount: rows?.filter(STATES[0].matches).length, unit: 'Tour', icon: Radio, iconClass: 'bg-emerald-50 text-emerald-700', hint: 'Đang được vận hành' },
    { label: 'Đã chốt hôm nay', amount: rows?.filter(STATES[1].matches).length, unit: 'Tour', icon: CircleCheck, iconClass: 'bg-indigo-50 text-indigo-700', hint: 'Đã chốt để chuẩn bị mở' },
    { label: 'Đăng ký chờ duyệt', amount: pendingReviews, unit: 'đoàn', icon: ClipboardList, iconClass: 'bg-amber-50 text-amber-700', hint: 'Hàng chờ của tất cả Tour' },
  ]
  return <dl aria-label="Tóm tắt hôm nay" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
    {figures.map(({ label, amount, unit, icon: Icon, iconClass, hint }) => <div key={label} className={`${panelClass} relative min-w-0 p-4 sm:p-5`}>
      <dt className="flex flex-col-reverse items-start justify-between gap-3 text-sm font-medium text-slate-600 sm:flex-row sm:items-center">
        <span>{label}</span><span className={`grid size-9 shrink-0 place-items-center rounded-xl ${iconClass}`}><Icon size={18} aria-hidden="true" /></span>
      </dt>
      <dd className="mt-3 flex min-h-10 flex-wrap items-baseline gap-2 text-sm text-slate-500">
        {amount == null ? <span>Chưa có số liệu</span>
          : <><strong className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900">{amount}</strong>{unit}</>}
      </dd>
      <dd className="mt-2 text-xs leading-relaxed text-slate-500">{hint}</dd>
    </div>)}
  </dl>
}
