import { CalendarDays, LifeBuoy, MonitorPlay, Plus, Route, UserRound } from 'lucide-react'
import { Link } from 'react-router'
import { LoadingPanel, PageHeader, PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePageTitle } from '../../components/ui/use-page-title'
import { campusDateKey, formatDate, formatDateTime, formatTime } from '../../components/ui/date-time'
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
import { ToneBadge } from '../../features/staff/operations/OperationParts'
import { noTourToday, operatorLabel, useMineFilter } from '../../features/staff/operations/mine'
import type { TourSummary } from '../../features/administration/tours/types'
import { usePhysicalRobots } from '../../features/technical/technical-hooks'
import { staffReadinessText } from '../../features/technical/technical-format'

const CONNECTION_TEXT = { connecting: 'Đang kết nối cập nhật trực tiếp…', connected: 'Đã kết nối cập nhật trực tiếp.', reconnecting: 'Đang kết nối lại cập nhật trực tiếp…', disconnected: 'Mất kết nối cập nhật trực tiếp, đang thử lại.' } as const

type Read = { isRefetchError: boolean; dataUpdatedAt: number }
const waitingToStart = (tour: TourSummary) => tour.state === 'READY' || tour.state === 'SCHEDULED'
const routePanel = `${panelClass} flex min-w-0 flex-col`
const routeRow = 'grid min-w-0 gap-5 px-5 py-5 sm:px-6'
const routeTop = 'flex flex-wrap items-start justify-between gap-3'
const twoColumns = 'grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] xl:gap-6'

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
  return <p role="status" className={`rounded-xl border bg-white px-4 py-3 text-[13px] ${warn ? 'border-[#f1dcb0] font-semibold text-[#7d5310]' : 'border-[#e2e8f0] text-[#475569]'}`}>{text}</p>
}

/**
 * The Staff home: one page for the whole working day, ordered by how soon a
 * person has to act. "Bây giờ" (Tours needing assistance or a reconcile, the
 * running Tours), then today's Tours beside the preparation queue
 * (registrations, Tours not READY, POIs), then the next seven days. The former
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
      <PageHeader eyebrow="Vận hành" title="Tổng quan" description="Theo dõi lịch Tour và công việc trong ngày."
        action={<>
          <time dateTime={today} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 text-[13px] text-[#334155]">
            <CalendarDays size={15} aria-hidden="true" className="text-[#2d719e]" />{formatDate(`${today}T05:00:00Z`, { weekday: 'long' })}
          </time>
          <button type="button" aria-pressed={mine} onClick={() => setMine(!mine)} className={buttonClass(mine ? 'primary' : 'secondary')}>
            <UserRound size={15} aria-hidden="true" />Chỉ Tour tôi vận hành
          </button>
          <Link to="/staff/schedule" className={buttonClass('secondary')}><CalendarDays size={15} aria-hidden="true" />Xem lịch</Link>
          <Link to="/staff/manage/tours/new" className={buttonClass('primary')}><Plus size={16} aria-hidden="true" />Tạo Tour</Link>
        </>} />

      <section aria-label="Bây giờ" className="mb-4 grid min-w-0 gap-4 xl:mb-6 xl:gap-6">
        {assistance.map(detail => {
          const reason = assistanceInfo(detail.execution?.assistanceReason)
          return <Alert key={detail.tour.id} title={`${detail.tour.name} cần hỗ trợ: ${reason.label}`} hint={withOperator(reason.hint, detail.tour)} to={`/staff/live/${detail.tour.id}`} action="Mở điều hành" />
        })}
        {ended.tours.map(tour => <Alert key={tour.id} title={`${tour.name}: ${RECONCILE_HEADLINE}`} hint={withOperator(RECONCILE_HINT, tour)} to={`/staff/live/${tour.id}`} action="Mở để đối soát" />)}
        {!urgent && <TodaySummary day={tours} keep={keep} pendingReviews={pendingReviews} />}
        <StatusLine parts={status} warn={Boolean(fresh?.stale) || connection !== 'connected'} />
        <div className={twoColumns}>
          {idle
            ? <PlannedTour tour={planned} now={now} loading={tours.isPending || upcoming.isPending} failed={tours.isError || upcoming.isError} />
            : <RunningTours running={running} shown={shownRunning} who={who} now={now} />}
          <RobotReports />
        </div>
      </section>

      <OverviewCharts today={today} day={tours} upcoming={upcoming} keep={keep} />
      <div className="mt-4 grid min-w-0 items-start gap-4 xl:mt-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
        <div className="grid min-w-0 gap-4 xl:gap-6">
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

/** The running Tours with their step and command. */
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
    <ul className="flex-1 divide-y divide-[#f1f5f9]">{shown.map(detail => {
      const command = detail.execution?.commandState
      return <li key={detail.tour.id} className={routeRow}>
        <div className={routeTop}><div className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-sky-800"><MonitorPlay size={15} aria-hidden="true" />Đang diễn ra</p>
          <h2 className="break-words text-sm font-semibold text-slate-900">{detail.tour.name}</h2>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {detail.execution?.operationalStatus === 'NEEDS_ASSISTANCE' && <ToneBadge tone="danger">Cần hỗ trợ</ToneBadge>}
            {detail.execution?.currentStep && <ToneBadge tone="info">{STEP_LABEL[detail.execution.currentStep] ?? 'Bước khác'}</ToneBadge>}
            {command && <ToneBadge tone={commandStateInfo(command).tone}>Lệnh: {commandStateInfo(command).label}</ToneBadge>}
            {detail.tour.reservation?.robotCode && <ToneBadge tone="muted">{detail.tour.reservation.robotCode}</ToneBadge>}
          </div>
          {who(detail.tour) && <p className="mt-1 text-xs text-slate-600">{who(detail.tour)}</p>}
        </div>
        <Link to={`/staff/live/${detail.tour.id}`} className={buttonClass('secondary', 'sm')}>Mở điều hành</Link></div>
        <OverviewRoute tourId={detail.tour.id} now={now} />
      </li>
    })}</ul>
    <p className="border-t border-[#f1f5f9] px-5 py-2.5 text-xs text-slate-600 sm:px-6">Sơ đồ thể hiện thứ tự điểm dừng và tiến độ Tour theo báo cáo của máy chủ.</p>
  </section>
}

function PlannedTour({ tour, now, loading, failed }: { tour?: TourSummary; now: number; loading: boolean; failed: boolean }) {
  return <section className={routePanel} aria-label="Tuyến Tour dự kiến">
    {tour ? <>
      <div className={`${routeRow} flex-1 content-start`}>
        <div className={routeTop}>
          <div className="min-w-0">
            <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-sky-800"><Route size={15} aria-hidden="true" />Tour kế tiếp</p>
            <h2 className="break-words text-base font-semibold text-slate-900">{tour.name}</h2>
            <p className="mt-1 text-xs text-slate-600">{formatDateTime(tour.scheduledStartAt)}</p>
          </div>
          <Link to={`/staff/manage/tours/${tour.id}`} className={buttonClass('secondary', 'sm')}>Xem chi tiết Tour</Link>
        </div>
        <OverviewRoute tourId={tour.id} now={now} planned />
      </div>
      <p className="border-t border-[#f1f5f9] px-5 py-2.5 text-xs text-slate-600 sm:px-6">Thứ tự điểm dừng dự kiến của Tour.</p>
    </> : <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-6">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Route size={15} aria-hidden="true" />Sơ đồ tuyến</h2>
        <p className="mt-1 text-xs text-slate-600">{loading ? 'Đang tải lịch Tour…'
          : failed ? 'Không tải được lịch Tour để hiển thị sơ đồ.' : 'Sơ đồ sẽ hiển thị khi có Tour trong lịch sắp tới.'}</p>
      </div>
      <Link to="/staff/schedule" className={buttonClass('secondary', 'sm')}>Xem lịch Tour</Link>
    </div>}
  </section>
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
    <PanelHead title="Robot" action={<Link to="/staff/robot" className={buttonClass('ghost', 'sm')}>Robot & thiết bị</Link>} />
    <div className="space-y-2 px-5 py-3">
      {!rows.length ? <p className="text-sm text-[#64748b]">{!fleet ? 'Chưa nhận được báo cáo nào.' : 'Chưa có robot nào gửi báo cáo tới máy chủ.'}</p>
        : <ul className="divide-y divide-[#f1f5f9]">{rows.map(robot => <li key={robot.code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 text-[13px]">
          <span className="min-w-0 flex-[1_1_150px]"><span className="block font-semibold text-[#0f172a]">{robot.name}</span><span className="block font-mono text-[11px] text-[#64748b]">{robot.code}</span></span>
          <span className="flex flex-wrap gap-1.5">
            {robot.readiness && <ToneBadge tone={robot.readiness.state === 'READY' ? 'ok' : 'warn'}>{robot.readiness.state === 'READY' ? staffReadinessText.ready(robot.readiness.mapLabel) : staffReadinessText.notReady}</ToneBadge>}
            {robot.report && <ToneBadge tone={robot.report.syncFresh ? 'ok' : 'warn'}>{robot.report.syncFresh ? 'Đang báo cáo' : 'Báo cáo cũ'}</ToneBadge>}
          </span>
        </li>)}</ul>}
    </div>
  </section>
}
