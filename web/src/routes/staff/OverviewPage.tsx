import type { ReactNode } from 'react'
import { ArrowRight, Bot, CalendarDays, Clock3, LifeBuoy, Plus, Radio, Route } from 'lucide-react'
import { Link } from 'react-router'
import { FilterChips, LoadingPanel, PageHeader, PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePageTitle } from '../../components/ui/use-page-title'
import { dotClass, toneClass, type StatusTone } from '../../components/ui/status-tone'
import { campusDateKey, expectedEndAt, formatDate, formatTime } from '../../components/ui/date-time'
import { ReviewDrawer } from '../../features/administration/registrations/components/ReviewDrawer'
import { usePendingReviewCount } from '../../features/administration/registrations/hooks'
import { useReviewParam } from '../../features/administration/use-review-param'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'
import { WorkQueue } from '../../features/staff/WorkQueue'
import { useFleetConnection, useFleetTelemetry } from '../../features/staff/operations/fleet-telemetry'
import { RECONCILE_HEADLINE, RECONCILE_HINT } from '../../features/staff/operations/attention'
import { isTourStale, useDayTours, useRunningTours, useToursNeedingReconcile, useUpcomingTours } from '../../features/staff/operations/hooks'
import { useNow } from '../../features/staff/use-now'
import { TodayTours, UpcomingTours } from '../../features/staff/operations/DayTours'
import { OverviewCharts, TodaySummary } from '../../features/staff/operations/OverviewCharts'
import { OverviewRoute } from '../../features/staff/operations/OverviewRoute'
import { STEP_LABEL, assistanceInfo, commandStateInfo } from '../../features/staff/operations/operation-labels'
import { noTourToday, operatorLabel, useMineFilter } from '../../features/staff/operations/mine'
import type { TourSummary } from '../../features/administration/tours/types'
import { usePhysicalRobots } from '../../features/technical/technical-hooks'
import { staffReadinessText } from '../../features/technical/technical-format'

const CONNECTION_TEXT = { connecting: 'Đang kết nối cập nhật trực tiếp…', connected: 'Đã kết nối cập nhật trực tiếp.', reconnecting: 'Đang kết nối lại cập nhật trực tiếp…', disconnected: 'Mất kết nối cập nhật trực tiếp, đang thử lại.' } as const

type Read = { isRefetchError: boolean; dataUpdatedAt: number }
const waitingToStart = (tour: TourSummary) => tour.state === 'READY' || tour.state === 'SCHEDULED'
const routePanel = 'flex min-w-0 flex-col overflow-hidden rounded-2xl border border-sky-200 bg-linear-to-b from-sky-50 to-white to-[58%] shadow-xs'
// The route sits in the left column beside the robots: its heading and button on one line, the stops below.
const routeItem = 'grid min-w-0 gap-5 px-5 py-[18px]'
const routeHead = 'flex flex-wrap items-start justify-between gap-3'
const routeEyebrow = 'inline-flex items-center gap-2 text-xs font-bold text-sky-700'
const routeTitle = 'mt-1.5 break-words text-xl font-bold tracking-[-0.015em] text-[#0f172a]'
const routeMeta = 'mt-1 text-[13.5px] tabular-nums text-[#475569]'
const ROUTE_NOTE = 'Thứ tự điểm dừng dự kiến của Tour.'
// Every two-column row of the page shares one split, so the columns line up down the page.
const twoColumns = 'grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]'

/** A status pill on the shared tone scale, with the leading dot where the reading is a live state. */
function Badge({ tone, dot = false, children }: { tone: StatusTone; dot?: boolean; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-[5px] rounded-full border px-2.5 py-0.5 text-[11px] leading-normal font-bold whitespace-nowrap ${toneClass[tone]}`}>
    {dot && <span aria-hidden="true" className={`size-1.5 rounded-full ${dotClass[tone]}`} />}{children}
  </span>
}

/**
 * The Tour's one meta line: "09:00-10:30 · robot amr_01 · 2 đoàn · 12 lời mời". The end is printed only when the
 * robot hold says how long the Tour takes; no length is ever assumed. The robot code is its own element, in mono.
 */
function TourMeta({ tour, dated = false, extra }: { tour: TourSummary; dated?: boolean; extra?: string | null }) {
  const hold = tour.reservation
  const seconds = (hold?.expectedDurationSeconds ?? hold?.measuredDurationSeconds) || null
  const time = seconds ? `${formatTime(tour.scheduledStartAt)}-${formatTime(expectedEndAt(tour.scheduledStartAt, seconds))}` : formatTime(tour.scheduledStartAt)
  const parts: ReactNode[] = [dated ? `${formatDate(tour.scheduledStartAt, { weekday: 'short' })} ${time}` : time,
    hold?.robotCode && <>robot <span className="font-mono text-[12.5px]">{hold.robotCode}</span></>,
    `${tour.registrationCount} đoàn`, `${tour.invitationCount} lời mời`, extra].filter(Boolean)
  return <p className={routeMeta}>{parts.map((part, index) => <span key={index}>{index > 0 && ' · '}{part}</span>)}</p>
}

/**
 * When the Tour data on this page was last read, and whether it may be out of
 * date. Tours are polled, not pushed, so the live connection's state says nothing
 * about them. Uses the oldest of the reads the page is built from.
 */
function freshness(reads: Read[], now: number): { text: string; stale: boolean } | null {
  const done = reads.filter(read => read.dataUpdatedAt > 0)
  if (done.length === 0) return null
  const at = formatTime(Math.min(...done.map(read => read.dataUpdatedAt)))
  return reads.some(read => isTourStale(read, now))
    ? { text: `Dữ liệu Tour có thể đã cũ: lần đọc thành công cuối lúc ${at}. Đang thử lại.`, stale: true }
    : { text: `Dữ liệu Tour đọc lúc ${at}, tự cập nhật.`, stale: false }
}

/**
 * The page's one status line: what runs now (when nothing does), the next Tour of
 * the day, how fresh the Tour data is and, only when it is not connected, the live
 * connection. One sentence after another, so the page opens on a single line.
 */
function StatusLine({ parts, warn }: { parts: Array<string | null | false | undefined>; warn: boolean }) {
  const text = parts.filter(Boolean).join(' ')
  if (!text) return null
  return <p role="status" className={`mt-3.5 flex items-start gap-2 text-[13px] leading-relaxed ${warn ? 'text-amber-800' : 'text-[#475569]'}`}><Radio size={16} className={`mt-0.5 shrink-0 ${warn ? 'text-amber-700' : 'text-[#2d719e]'}`} aria-hidden="true" /><span>{text}</span></p>
}

/**
 * The Staff home: one page for the whole working day. "Bây giờ" (Tours needing
 * assistance or a reconcile, today's figures, then the route of the running or
 * next Tour beside the robots), then the seven-day chart beside today's states,
 * then today's and the next seven days' Tours beside the preparation queue
 * (registrations, Tours not READY, POIs). "Tạo Tour" is the header's filled
 * button; only the empty route map repeats it, as its way forward. The former
 * preparation overview (`/staff/manage`) redirects here. Everything is read from
 * the system; nothing is seeded.
 */
export default function OverviewPage() {
  usePageTitle('Tổng quan')
  const now = useNow(5_000)
  const today = campusDateKey(now)
  const tours = useDayTours(today)
  const upcoming = useUpcomingTours(today)
  const running = useRunningTours()
  const ended = useToursNeedingReconcile()
  const pendingReviews = usePendingReviewCount()
  const { reviewId, close } = useReviewParam()
  const { mine, setMine, keep, isMine } = useMineFilter()
  const list = (tours.data?.data ?? []).filter(keep)
  // Alerts are never filtered: whoever sees one first can call the Operator.
  const assistance = running.tours.filter(detail => detail.execution?.operationalStatus === 'NEEDS_ASSISTANCE')
  const next = list.find(waitingToStart)
  const planned = list.find(tour => waitingToStart(tour) && Date.parse(tour.scheduledStartAt) >= now)
    ?? upcoming.data?.data.find(tour => waitingToStart(tour) && keep(tour))
    // A Tour of today past its start time is still the one the status line calls next; never call the map empty then.
    ?? next
  const urgent = assistance.length > 0 || ended.tours.length > 0
  const who = (tour: TourSummary) => operatorLabel(tour, isMine(tour))
  const withOperator = (hint: string, tour: TourSummary) => [hint, who(tour)].filter(Boolean).join(' ')
  const connection = useFleetConnection(store => store.state)
  const noneToday = tours.isSuccess && list.length === 0
  const shownRunning = running.tours.filter(detail => keep(detail.tour))
  const idle = !running.isError && !running.isPending && shownRunning.length === 0
  const fresh = freshness([running.list, tours], now)
  const status = [
    idle && (mine ? 'Bạn không vận hành Tour nào đang chạy.' : 'Không có Tour nào đang chạy.'),
    idle && (noneToday ? noTourToday(mine) : next ? `Tour kế tiếp hôm nay: ${next.name} lúc ${formatTime(next.scheduledStartAt)}.` : tours.isSuccess && 'Hôm nay không còn Tour nào chờ bắt đầu.'),
    !idle && noneToday && noTourToday(mine),
    fresh?.text,
    connection !== 'connected' && CONNECTION_TEXT[connection],
  ]
  return (
    <StaffPage>
      <PageHeader eyebrow="Vận hành" title="Tổng quan" description="Lịch trình, vận hành và công việc cần bạn hôm nay."
        action={<>
          <time dateTime={today} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700">
            <CalendarDays size={16} className="text-sky-800" aria-hidden="true" />{formatDate(`${today}T05:00:00Z`, { weekday: 'long' })}
          </time>
          <FilterChips label="Lọc Tour theo người vận hành" value={mine ? 'mine' : 'all'} onChange={value => setMine(value === 'mine')}
            options={[{ value: 'all', label: 'Tất cả Tour' }, { value: 'mine', label: 'Chỉ Tour tôi vận hành' }]} />
          <Link to="/staff/schedule" className={buttonClass('secondary')}><CalendarDays size={15} aria-hidden="true" />Xem lịch</Link>
          <Link to="/staff/manage/tours/new" className={buttonClass('primary')}><Plus size={16} aria-hidden="true" />Tạo Tour</Link>
        </>} />

      <section aria-labelledby="staff-overview-now" className="mb-4 min-w-0">
        <h2 id="staff-overview-now" className="mb-2.5 text-[13px] font-semibold text-[#475569]">Bây giờ</h2>
        {urgent && <div className="mb-3 grid gap-3">
          {assistance.map(detail => {
            const reason = assistanceInfo(detail.execution?.assistanceReason)
            return <Alert key={detail.tour.id} title={`${detail.tour.name} cần hỗ trợ: ${reason.label}`} hint={withOperator(reason.hint, detail.tour)} to={`/staff/live/${detail.tour.id}`} action="Mở điều hành" />
          })}
          {ended.tours.map(tour => <Alert key={tour.id} title={`${tour.name}: ${RECONCILE_HEADLINE}`} hint={withOperator(RECONCILE_HINT, tour)} to={`/staff/live/${tour.id}`} action="Mở để đối soát" />)}
        </div>}
        {!urgent && <TodaySummary day={tours} keep={keep} pendingReviews={pendingReviews} />}
        <StatusLine parts={status} warn={Boolean(fresh?.stale) || connection !== 'connected'} />
        <div className={`mt-4 ${twoColumns}`}>
          {idle
            ? <PlannedTour tour={planned} now={now} loading={tours.isPending || upcoming.isPending} failed={tours.isError || upcoming.isError} />
            : <RunningTours running={running} shown={shownRunning} who={who} now={now} />}
          <RobotReports />
        </div>
      </section>

      <OverviewCharts today={today} day={tours} upcoming={upcoming} keep={keep} />
      <div className={`mt-4 items-start ${twoColumns}`}>
        <div className="grid min-w-0 gap-4">
          {noneToday ? <UpcomingTours upcoming={upcoming} /> : <TodayTours />}
          {!noneToday && <UpcomingTours upcoming={upcoming} />}
        </div>
        <WorkQueue urgent={urgent} />
      </div>
      {reviewId && <ReviewDrawer key={reviewId} id={reviewId} onClose={close} />}
    </StaffPage>
  )
}

function Alert({ title, hint, to, action }: { title: string; hint: string; to: string; action: string }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f5c8c2] bg-[#fff4f2] px-4 py-3 text-[13px] text-[#9d3428]">
    <span className="flex min-w-0 items-start gap-2"><LifeBuoy size={18} className="mt-0.5 shrink-0" aria-hidden="true" /><span><span className="block font-bold">{title}</span><span className="block">{hint}</span></span></span>
    <Link to={to} className={buttonClass('danger', 'sm')}>{action}</Link>
  </div>
}

/** The running Tours, each with its meta line, live badges and route progress. */
function RunningTours({ running, shown, who, now }: {
  running: ReturnType<typeof useRunningTours>
  shown: ReturnType<typeof useRunningTours>['tours']
  who: (tour: TourSummary) => string | null
  now: number
}) {
  if (running.isError) return <ErrorPanel error={running.list.error} onRetry={() => void running.list.refetch()} />
  if (running.isPending) return <LoadingPanel />
  if (shown.length === 0) return null
  return <section className={routePanel} aria-label="Tour đang chạy">
    <ul className="flex-1 divide-y divide-sky-200">{shown.map(detail => {
      const command = detail.execution?.commandState
      const operator = who(detail.tour)
      return <li key={detail.tour.id} className={routeItem}>
        <div className={routeHead}>
          <div className="min-w-0">
            <p className={routeEyebrow}>
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-green-500 opacity-60 motion-reduce:animate-none" />
                <span className="relative inline-flex size-2 rounded-full bg-green-500" />
              </span>
              Đang diễn ra
            </p>
            <h2 className={routeTitle}>{detail.tour.name}</h2>
            <TourMeta tour={detail.tour} extra={operator} />
            {(detail.execution?.operationalStatus === 'NEEDS_ASSISTANCE' || detail.execution?.currentStep || command) && <div className="mt-2 flex flex-wrap gap-1.5">
              {detail.execution?.operationalStatus === 'NEEDS_ASSISTANCE' && <Badge tone="danger" dot>Cần hỗ trợ</Badge>}
              {detail.execution?.currentStep && <Badge tone="info" dot>{STEP_LABEL[detail.execution.currentStep] ?? 'Bước khác'}</Badge>}
              {command && <Badge tone={commandStateInfo(command).tone}>Lệnh: {commandStateInfo(command).label}</Badge>}
            </div>}
          </div>
          <Link to={`/staff/live/${detail.tour.id}`} className={`${buttonClass('secondary', 'sm')} shrink-0`}><ArrowRight size={14} aria-hidden="true" />Xem chi tiết Tour</Link>
        </div>
        <OverviewRoute tourId={detail.tour.id} now={now} note={ROUTE_NOTE} />
      </li>
    })}</ul>
  </section>
}

function PlannedTour({ tour, now, loading, failed }: { tour?: TourSummary; now: number; loading: boolean; failed: boolean }) {
  return <section className={routePanel} aria-label="Tuyến Tour dự kiến">
    {tour ? <div className={`flex-1 ${routeItem}`}>
      <div className={routeHead}>
        <div className="min-w-0">
          <p className={routeEyebrow}><Clock3 size={14} aria-hidden="true" />Tour kế tiếp</p>
          <h2 className={routeTitle}>{tour.name}</h2>
          <TourMeta tour={tour} dated />
        </div>
        <Link to={`/staff/manage/tours/${tour.id}`} className={`${buttonClass('secondary', 'sm')} shrink-0`}><ArrowRight size={14} aria-hidden="true" />Xem chi tiết Tour</Link>
      </div>
      <OverviewRoute tourId={tour.id} now={now} planned note={ROUTE_NOTE} />
    </div> : <div className={`flex flex-1 flex-col ${routeItem}`}>
      <div className={routeHead}>
        <div className="min-w-0">
          <p className={routeEyebrow}><Route size={14} aria-hidden="true" />Tour kế tiếp</p>
          <h2 className={routeTitle}>Sơ đồ tuyến</h2>
          <p className={routeMeta}>{loading ? 'Đang tải lịch Tour…'
            : failed ? 'Không tải được lịch Tour để hiển thị sơ đồ.' : 'Sơ đồ sẽ hiển thị khi có Tour trong lịch sắp tới.'}</p>
        </div>
        <Link to="/staff/schedule" className={`${buttonClass('secondary', 'sm')} shrink-0`}><ArrowRight size={14} aria-hidden="true" />Xem lịch Tour</Link>
      </div>
      {!loading && !failed && <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#cfe8f7] px-6 py-5 text-center">
        <RouteMapArt />
        <p className="mt-3 text-[15px] font-semibold text-[#1e293b]">Chưa có Tour trong lịch sắp tới</p>
        <p className="mt-1 text-[13px] text-[#64748b]">Xem lịch Tour hoặc tạo Tour mới.</p>
        <Link to="/staff/manage/tours/new" className={`${buttonClass('primary', 'sm')} mt-4`}><Plus size={15} aria-hidden="true" />Tạo Tour</Link>
      </div>}
    </div>}
  </section>
}

/** A marker pin whose tip sits at (x, y). */
const pin = (x: number, y: number, r: number) =>
  `M${x} ${y}C${x - r * 0.45} ${y - r * 0.7} ${x - r} ${y - r * 1.15} ${x - r} ${y - r * 1.7}A${r} ${r} 0 1 1 ${x + r} ${y - r * 1.7}C${x + r} ${y - r * 1.15} ${x + r * 0.45} ${y - r * 0.7} ${x} ${y}Z`

/** The empty route map: a folded campus map with a dashed path between two pins, in the page's sky tones. */
function RouteMapArt() {
  return <svg viewBox="0 0 200 128" className="h-28 w-auto" aria-hidden="true">
    <ellipse cx="102" cy="118" rx="74" ry="6" fill="#e0f2fe" />
    <path d="M38 34 82 22v86l-44 12Z" fill="#e0f2fe" stroke="#bae6fd" />
    <path d="M82 22l40 12v86l-40-12Z" fill="#f0f9ff" stroke="#bae6fd" />
    <path d="M122 34l44-12v86l-44 12Z" fill="#e0f2fe" stroke="#bae6fd" />
    <path d="M40 72c16-8 30-6 42-2s26 10 40 6 30-14 44-16" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
    <path d="M60 98c14 4 26-6 36-16s24-12 34-14 16-8 22-26" fill="none" stroke="#0369a1" strokeWidth="2.5" strokeDasharray="5 6" strokeLinecap="round" />
    <path d={pin(60, 100, 8)} fill="#0369a1" />
    <circle cx="60" cy="86.4" r="3.2" fill="#fff" />
    <path d={pin(152, 44, 11)} fill="#075985" />
    <circle cx="152" cy="25.3" r="4.4" fill="#fff" />
  </svg>
}

/**
 * Each robot with the server's readiness first (2.3, `GET /api/technical/physical-robots`), and what it reported over
 * the robot channel second: a recent report alone is not readiness for a Tour. Until the list loads, the reports.
 */
function RobotReports() {
  const fleet = useFleetTelemetry()
  const physical = usePhysicalRobots()
  const rows = physical.data?.length
    ? physical.data.map(robot => ({ code: robot.robotCode, name: robot.displayName || robot.robotCode, readiness: robot.readiness, report: fleet?.robots.find(item => item.id === robot.robotCode) }))
    : (fleet?.robots ?? []).map(robot => ({ code: robot.id, name: robot.name, readiness: undefined, report: robot }))
  return <section className={`${panelClass} min-w-0`} aria-label="Robot">
    <PanelHead title="Robot" action={<Link to="/staff/robot" className={`${buttonClass('ghost', 'sm')} shrink-0`}><ArrowRight size={14} aria-hidden="true" />Robot & thiết bị</Link>} />
    {!rows.length ? <p className="px-3.5 py-3 text-sm text-[#64748b]">{!fleet ? 'Chưa nhận được báo cáo nào.' : 'Chưa có robot nào gửi báo cáo tới máy chủ.'}</p>
      : <ul className="divide-y divide-[#f1f5f9]">{rows.map(robot => <li key={robot.code} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-3">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[#f1f5f9] text-[#475569]"><Bot size={18} /></span>
        <span className="min-w-0 flex-[1_1_120px]"><span className="block text-sm font-semibold text-[#0f172a]">{robot.name}</span><span className="block font-mono text-[12.5px] text-[#64748b]">{robot.code}</span></span>
        <span className="ml-auto flex flex-wrap justify-end gap-1.5">
          {robot.readiness && <Badge tone={robot.readiness.state === 'READY' ? 'ok' : 'warn'} dot>{robot.readiness.state === 'READY' ? staffReadinessText.ready(robot.readiness.mapLabel) : staffReadinessText.notReady}</Badge>}
          {robot.report && <Badge tone={robot.report.syncFresh ? 'ok' : 'warn'} dot>{robot.report.syncFresh ? 'Đang báo cáo' : 'Báo cáo cũ'}</Badge>}
        </span>
      </li>)}</ul>}
  </section>
}
