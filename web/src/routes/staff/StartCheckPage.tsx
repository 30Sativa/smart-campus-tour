import { Check, ChevronDown, CircleCheck, Play, TriangleAlert, WifiOff } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { LoadingPanel, PageHeader, PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { notify } from '../../components/ui/toast-store'
import { buttonClass } from '../../components/ui/ui-classes'
import { useGrowIn } from '../../components/ui/console-motion'
import { formatDate, formatTime } from '../../components/ui/date-time'
import { useRequestId } from '../../features/administration/tours/hooks'
import type { TourStartChecks } from '../../features/administration/tours/types'
import { DEV_QUEST_SOURCE, toQuestSource } from '../../features/quest-stream/stream-access'
import { cameraLeaseHint, useCameraLease } from '../../features/quest-stream/camera-lease'
import { ErrorPanel, StaffPage } from '../../features/staff/StaffUi'
import { isTourStale, useOpenTour, useOperationTour, useStartChecks } from '../../features/staff/operations/hooks'
import { useNow } from '../../features/staff/use-now'
import { blockerOwner, checkCountText, checkCounts, checkVerdict, opensAtText } from '../../features/staff/operations/operation-labels'
import { operationRefusal } from '../../features/staff/operations/operation-errors'
import { CameraRobotCard, RouteStopList, TourStateBadge } from '../../features/staff/operations/OperationParts'
import { BlockerList, CheckGroups } from '../../features/staff/operations/StartCheckList'
import { TourStepper } from '../../features/staff/operations/TourStepper'
import { HeadHomeButton } from '../../features/staff/operations/live/HeadHomeButton'

const slotText = (value: string) => `${formatDate(value, { weekday: 'short' })} ${formatTime(value)}`

type Verdict = { tone: 'ok' | 'warn'; title: string; note: string }
function verdictOf(result: TourStartChecks, opensAt: string, now: number): Verdict {
  const causes = result.checks.filter(check => checkVerdict(check, result.blockedBy) === 'failed')
  const system = causes.filter(check => blockerOwner(check.id) === 'system').length
  const early = result.blockedBy.includes('withinStartWindow') && new Date(opensAt).getTime() > now
  const work = causes.length - system - (early ? 1 : 0)
  const rest = [work && `${work} việc cần xử lý`, system && `${system} giới hạn hệ thống chưa mở`].filter(Boolean).join(' và ')
  // Too early is the usual reason a Tour opened days ahead cannot start; say when, not just "not yet".
  if (!result.canStart && early)
    return { tone: 'warn', title: 'Chưa tới giờ mở Tour', note: `Mở lúc ${opensAtText(opensAt, now)}. ${rest ? `Ngoài giờ, còn ${rest}.` : 'Các điều kiện khác đều đạt.'}` }
  if (!result.canStart) return { tone: 'warn', title: 'Chưa mở được Tour', note: rest ? `Còn ${rest}, xem bên dưới.` : 'Hệ thống chưa kiểm tra xong, chờ cập nhật.' }
  return { tone: 'ok', title: 'Mở được Tour', note: 'Robot chưa di chuyển khi mở Tour: bạn kiểm tra camera và robot rồi bấm Khởi hành.' }
}

const VERDICT_STYLE = {
  ok: { tag: 'border-[#b8dec9] bg-[#edf8f1] text-[#236344]', ring: '#3f9a6c', icon: CircleCheck },
  warn: { tag: 'border-[#f1dcb0] bg-[#fffaf0] text-[#7d5310]', ring: '#d4a24a', icon: TriangleAlert },
}

/** The short label above the verdict: how many checks still stand in the way, or that none do. */
function verdictTag(tone: Verdict['tone'], counts: { failed: number; notRun: number }): string {
  if (tone === 'ok') return 'Đủ điều kiện'
  if (counts.failed) return `${counts.failed} mục chưa đạt`
  if (counts.notRun) return `${counts.notRun} mục chưa kiểm tra`
  return 'Chưa đủ điều kiện'
}

/** Passed checks out of the counted ones, drawn as a ring. The ring is decoration; screen readers get the count as text. */
function CountRing({ passed, counted, color }: { passed: number; counted: number; color: string }) {
  const radius = 26
  const length = 2 * Math.PI * radius
  const share = counted ? passed / counted : 0
  // The ring draws round when it first appears.
  const ringRef = useGrowIn<HTMLDivElement>(true)
  return (
    <div ref={ringRef} className="relative size-[68px] shrink-0">
      <svg viewBox="0 0 64 64" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="32" cy="32" r={radius} fill="none" stroke="#eef2f7" strokeWidth="7" />
        {share > 0 && <circle data-arc cx="32" cy="32" r={radius} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${length * share} ${length}`} />}
      </svg>
      <span className="sr-only">{passed}/{counted} đạt</span>
      <span className="absolute inset-0 grid place-items-center text-center leading-tight" aria-hidden="true">
        <span>
          <span className="block text-base font-bold text-[#0f172a] tabular-nums">{passed}/{counted}</span>
          <span className="block text-[10.5px] font-semibold text-muted">đạt</span>
        </span>
      </span>
    </div>
  )
}

/**
 * Opening one READY Tour (ADR-0042, opened without its first leg). It answers one question first, "can this Tour open,
 * and if not, why", with the root causes only; the full list stays one click away. Opening moves nothing: viewers, the
 * camera and the head go live, and the robot leaves only when the Operator presses Khởi hành on the operations console,
 * where the on-site confirmations and the movement checks are asked. The server re-runs every check inside Start.
 */
export default function StartCheckPage() {
  const { tourId = '' } = useParams()
  const tour = useOperationTour(tourId)
  const ready = tour.data?.tour.state === 'READY'
  const checks = useStartChecks(tourId, ready)
  // ADR-0052: while this page is open the robot's camera stays on, so the picture can be looked at before opening.
  // ADR-0055: each renewal also brings the relay URL and this Staff user's token.
  const cameraLease = useCameraLease(ready ? tour.data?.reservation?.robotCode : null)
  const cameraSource = (cameraLease.isError ? null : toQuestSource(cameraLease.data?.stream)) ?? DEV_QUEST_SOURCE
  const open = useOpenTour()
  const navigate = useNavigate()
  const requestId = useRequestId(`open:${tourId}:${tour.data?.tour.rowVersion ?? ''}`)
  const now = useNow(1000)

  if (tour.isPending) return <StaffPage><LoadingPanel /></StaffPage>
  // A failed poll keeps the last answer on screen (marked old below); only a failed first load has nothing to show.
  if (!tour.data) return <StaffPage><ErrorPanel error={tour.error} onRetry={() => void tour.refetch()} /></StaffPage>
  const detail = tour.data
  const { tour: summary, reservation, operator } = detail
  const header = <>
    <TourStepper detail={detail} page="start" />
    <PageHeader eyebrow={summary.name} title="Kiểm tra trước khi mở Tour"
      description={`${slotText(summary.scheduledStartAt)} · ${detail.routeRevision?.name ?? summary.routeName} · robot ${reservation?.robotCode ?? 'chưa giữ'} · người vận hành ${operator?.fullName ?? 'chưa giao'}`}
      badge={<TourStateBadge tour={summary} />} />
  </>

  if (!ready) {
    const running = summary.state === 'RUNNING' || Boolean(detail.startedAt)
    return <StaffPage>{header}
      <div className={`${panelClass} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <p className="text-sm text-[#334155]">{summary.state === 'SCHEDULED' ? 'Tour chưa được chốt. Chỉ Tour đã chốt mới mở được.' : running ? 'Tour đã mở. Theo dõi ở màn hình điều hành.' : 'Tour không còn mở được.'}</p>
        <Link to={running ? `/staff/live/${summary.id}` : `/staff/manage/tours/${summary.id}`} className={buttonClass('primary', 'sm')}>{running ? 'Mở điều hành' : 'Mở trang chuẩn bị Tour'}</Link>
      </div>
    </StaffPage>
  }

  const result = checks.data
  const blockedBy = result?.blockedBy ?? []
  const counts = checkCounts(result?.checks ?? [], blockedBy)
  // Opening is decided on what the screen shows, so it waits while the checks or the Tour are out of date.
  const stale = Boolean(result) && (isTourStale(checks, now) || isTourStale(tour, now))
  const canOpen = Boolean(result?.canStart) && !stale
  const notOperator = blockedBy.includes('callerIsOperator')
  // The server opens Start a few minutes before the published time (ADR-0050); an older server omits it.
  const opensAt = result?.opensAt ?? summary.scheduledStartAt
  const verdict = result ? verdictOf(result, opensAt, now) : null
  const refusal = open.isError ? operationRefusal(open.error, { operator: true }) : null
  const reason = !result ? null
    : stale ? 'Điều kiện chưa cập nhật được từ máy chủ. Chờ cập nhật lại rồi mở Tour.'
    : notOperator ? `Chỉ ${operator?.fullName ?? 'người vận hành được giao'} mới mở được Tour này.`
    : !result.canStart ? 'Xử lý các mục ở phần Cần xử lý trước.'
    : null
  const openTour = () => {
    open.reset()
    open.mutateAsync({ id: summary.id, requestId, rowVersion: summary.rowVersion }).then(() => {
      notify({ title: `Đã mở Tour “${summary.name}”`, detail: 'Robot chưa di chuyển. Kiểm tra camera và robot rồi bấm Khởi hành.' })
      navigate(`/staff/live/${summary.id}`)
    }, () => undefined)
  }

  return (
    <StaffPage wide>
      {header}
      {/* Phương án J: the camera with the robot's status drawn on it leads the left column, the reasons it cannot open
          follow; Mở Tour, the full list and the route stay in the right column. */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className={panelClass} aria-label="Camera và robot">
            <CameraRobotCard robotCode={reservation?.robotCode} cameraSource={cameraSource}
              offlineHint={cameraLeaseHint(cameraLease.data, cameraLease.isError)}
              noCameraText={cameraLease.isPending ? 'Đang xin quyền xem camera…' : 'Máy chủ chưa cấp luồng camera cho robot này.'}
              actions={<HeadHomeButton tourId={summary.id} isOperator={!notOperator} operatorName={operator?.fullName} />} />
          </section>
          {!result ? <section className={`${panelClass} p-4`}>{checks.isError ? <ErrorPanel error={checks.error} onRetry={() => void checks.refetch()} /> : <LoadingPanel label="Đang tải điều kiện mở Tour…" />}</section>
            : <>
              {stale && <p role="alert" className="flex items-start gap-2 rounded-xl border border-[#f1dcb0] bg-[#fffaf0] px-4 py-3 text-[13px] leading-5 font-semibold text-[#7d5310]">
                <WifiOff size={16} className="mt-0.5 shrink-0" aria-hidden="true" />Không cập nhật được điều kiện từ máy chủ. Kết quả dưới đây có thể đã cũ, nên Mở Tour tạm khóa.</p>}
              <section className={panelClass} aria-label="Kết luận">
                <PanelHead title="Kết luận" />
                {verdict && (() => {
                  const style = VERDICT_STYLE[verdict.tone]
                  return <div className="flex items-center gap-4 p-4" role="status">
                    <CountRing passed={counts.passed} counted={counts.counted} color={style.ring} />
                    <div className="min-w-0 flex-1">
                      <span className={`inline-flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-2 text-[11.5px] font-bold ${style.tag}`}>
                        <style.icon size={14} className="shrink-0" aria-hidden="true" />{verdictTag(verdict.tone, counts)}
                      </span>
                      <p className="mt-1.5 text-[17px] font-bold text-[#0f172a]">{verdict.title}</p>
                      <p className="mt-0.5 text-[13px] leading-5 text-muted">{verdict.note}</p>
                    </div>
                  </div>
                })()}
              </section>
              <section className={panelClass} aria-label="Cần xử lý">
                <PanelHead title="Cần xử lý" />
                {result.canStart
                  ? <p className="flex items-center justify-center gap-2 px-4 py-6 text-[13.5px] font-semibold text-[#236344]"><Check size={16} strokeWidth={2.6} aria-hidden="true" />Không còn mục nào cần xử lý.</p>
                  : <div className="px-4 pt-3 pb-2"><BlockerList checks={result.checks} blockedBy={blockedBy} opensAt={opensAt} now={now} /></div>}
              </section>
            </>}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-4">
          <section className={panelClass} aria-label="Mở Tour">
            <PanelHead title="Mở Tour" />
            <div className="p-4">
              <p className="mb-3 text-[12.5px] leading-5 text-muted">Khách vào xem, camera và đầu quay hoạt động. Robot chỉ chạy khi bạn bấm Khởi hành.</p>
              <button type="button" disabled={!canOpen || notOperator || open.isPending} onClick={openTour} className={`${buttonClass('primary', 'lg')} w-full`} aria-describedby={reason ? 'open-reason' : undefined}>
                <Play size={18} aria-hidden="true" />{open.isPending ? 'Đang mở…' : 'Mở Tour'}
              </button>
              {reason && <p className="mt-2.5 flex items-start gap-1.5 text-[13px] leading-5 text-[#7d5310]"><TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span id="open-reason">{reason}</span></p>}
              {refusal && <p role="alert" className="mt-2 text-[13px] leading-5 font-semibold text-[#9d3428]">{refusal.message}</p>}
            </div>
          </section>
          {/* Folded by default: the verdict and "Cần xử lý" answer the question; the full list is for looking closer. */}
          {result && <details className={`${panelClass} group/all`} aria-label="Toàn bộ điều kiện">
            <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3.5 transition-colors duration-150 hover:bg-[#f8fafc] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563eb] [&::-webkit-details-marker]:hidden">
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 -rotate-90 text-muted transition-transform duration-200 group-open/all:rotate-0 motion-reduce:transition-none" />
              <span className="text-sm font-semibold text-[#1e293b]">Toàn bộ điều kiện</span>
              <span className="ml-auto text-xs font-semibold tabular-nums text-muted">{checkCountText(counts)}</span>
            </summary>
            <CheckGroups checks={result.checks} blockedBy={blockedBy} now={now} />
          </details>}
          <section className={panelClass} aria-label="Tuyến của Tour">
            <PanelHead title="Tuyến" description={`${summary.registrationCount} đoàn đăng ký · ${summary.invitationCount} lời mời`} />
            <div className="px-4 py-2"><RouteStopList detail={detail} /></div>
          </section>
        </aside>
      </div>
    </StaffPage>
  )
}
