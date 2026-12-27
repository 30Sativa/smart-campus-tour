import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Activity, Bot, CircleCheck, CircleStop, CircleX, Clock3, Map, Play, RotateCcw, Route as RouteIcon, TriangleAlert, Undo2 } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Notice } from '../../components/ui/Notice'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import type { VersionedRoute } from '../administration/routes/versioned-api'
import type { RouteLegEvidenceRow, RouteRevisionRobotTestRunsView, RouteRobotTestRunView, RouteUnverifiedPoi } from './api/technical'
import { ReadyRobotField } from './ReadyRobotField'
import { poiReturnPath, robotSetupPath, robotsReturnPath, routeReturnPath } from './robot-readiness'
import { RouteTestMap } from './RouteTestMap'
import {
  abortReasonText, failedStopReasonText, failedStopsOf, formatMeters, isRouteTestBlockerCode, largestDeviation, legStateText, refusalMessage,
  refusalPoiNames, routeNodeName, routeTestBlockerText, runResultText, runStatusBadge, runSummaryText, sortedLegs,
} from './route-robot-test'
import { cancelRunText } from './technical-format'
import { isOpenRouteTestRun, useCancelRouteRobotTestRun, useReturnRouteToStaff, useRouteLegEvidence, useRouteRobotTestRun, useRouteRobotTestRuns, useStartRouteRobotTestRun } from './technical-hooks'
import { apiErrorCode, errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import { usePhysicalRobots } from '../robots/hooks'
import { useMapVersions } from '../maps/hooks'

type PanelRoute = Pick<VersionedRoute, 'revisionId' | 'name' | 'mapVersionId' | 'mapKey' | 'startX' | 'startY' | 'stops' | 'verificationStatus'>
type Rerun = { disabled: boolean; pending: boolean; onClick: () => void }
type Blocker = { code: string | null; message: string | null; pois: Array<Pick<RouteUnverifiedPoi, 'name'> & { proposalId?: string }> }

const subheading = 'text-sm font-semibold text-[#0f172a]'
const smallTh = 'px-3 py-2 font-medium'
const surface = 'min-w-0 rounded-2xl border border-[#dce7ef] bg-white'

export type OlderRevisionNotice = {
  revisionNumber: number
  latestTo: string
  onOpenLatest?: () => void
}

/**
 * The robot route test of one revision: the robot drives the route's default order once and the server measures each
 * arrival. Start (or why not), the run in progress as a point sequence, the runs so far, and how often each leg was
 * driven within the threshold. Nothing here is ticked or typed by a person.
 * `showLegEvidence` is off where the page already draws those counts itself, as the passed route's journey does.
 * `readOnly` is on for a retired area: the runs stay readable, nothing can be started or cancelled.
 */
export function RouteRobotTestPanel({ route, showLegEvidence = true, readOnly = false, olderRevision }: {
  route: PanelRoute
  showLegEvidence?: boolean
  readOnly?: boolean
  olderRevision?: OlderRevisionNotice
}) {
  const view = useRouteRobotTestRuns(route.revisionId)
  const evidence = useRouteLegEvidence(route.revisionId)
  const start = useStartRouteRobotTestRun(route.revisionId)
  const cancel = useCancelRouteRobotTestRun(route.revisionId)
  // Held as the run itself, so a refresh that moves it on does not close the dialog mid-cancel.
  const [cancelling, setCancelling] = useState<RouteRobotTestRunView | null>(null)
  const returnToStaff = useReturnRouteToStaff(route.revisionId)
  const [returning, setReturning] = useState(false)

  const data = view.data
  const listed = data ? [...(data.runs ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : []
  const newest = listed[0] ?? null
  const live = useRouteRobotTestRun(newest)
  // While the robot is on the run its own 3 s read is newer than the list; once the list says it ended, the list is.
  const liveRun = live.data
  const latest: RouteRobotTestRunView | null = newest && isOpenRouteTestRun(newest.status) && liveRun && liveRun.id === newest.id ? liveRun : newest
  const runs = latest ? listed.map(run => (run.id === latest.id ? latest : run)) : listed
  const running = Boolean(latest && isOpenRouteTestRun(latest.status))
  const evidenceLegs = evidence.data?.legs ?? []

  const refusalCode = start.error ? apiErrorCode(start.error) : null
  const refused = isRouteTestBlockerCode(refusalCode)
  // The list is re-read after a refusal; once it is newer and says a run can start, the refusal no longer holds.
  const refusalHolds = refused && !(data?.canStart && view.dataUpdatedAt > start.submittedAt)
  const blocker: Blocker | null = refusalHolds
    ? { code: refusalCode, message: refusalMessage(start.error), pois: data?.unverifiedPois?.length ? data.unverifiedPois : refusalPoiNames(start.error).map(name => ({ name })) }
    : data && !data.canStart
      ? { code: data.blockerCode, message: data.blockerMessage, pois: data.unverifiedPois ?? [] }
      : null
  // Only a revision not yet PASS is run; a PASS kept from the old measurement may still be re-run if the server allows it.
  // A run that just passed is the PASS, even before the route lists are read again.
  // An older revision cannot be run or returned (would 409): hide both buttons upfront.
  const showStart = !readOnly && !olderRevision && Boolean(data) && !running && latest?.status !== 'Passed' && (route.verificationStatus !== 'PASS' || Boolean(data?.canStart))
  const startLabel = latest ? 'Chạy lại' : 'Chạy thử tuyến'
  // ADR-0102: a revision still waiting for its run can go back to Staff; never one that passed, is returned or is being run.
  const canReturn = showStart && route.verificationStatus !== 'RETURNED' && data?.blockerCode !== 'ROUTE_RETURNED'
  // A run that failed on some points or was stopped offers Chạy lại inside its own result block, beside the reasons.
  const rerunInBlock = showStart && Boolean(latest && (latest.status === 'Aborted' || (latest.status === 'Failed' && failedStopsOf(latest).length > 0)))
  const rerun: Rerun | undefined = rerunInBlock ? { disabled: Boolean(blocker) || start.isPending, pending: start.isPending, onClick: () => start.mutate() } : undefined

  // A passed revision with nothing driven yet has nothing to show here.
  if (data && !showStart && !olderRevision && !runs.length && !evidenceLegs.length) return null

  const preparation = data && showStart && (
    <section className={`space-y-3 p-4 ${surface}`} aria-label="Chuẩn bị chạy thử">
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#eaf4fa] text-[#2d719e]"><Bot size={18} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h3 className={subheading}>{latest ? 'Chuẩn bị chạy lại' : 'Chuẩn bị chạy thử'}</h3>
          <p className="mt-0.5 text-xs text-[#516477]">{blocker ? 'Cần xử lý điều kiện bên dưới' : 'Đủ điều kiện chạy thử'}</p>
        </div>
      </div>
      {data.readyRobotCode && <dl className="rounded-xl bg-[#f2f7fa] px-3 py-2.5">
        <dt className="text-xs text-[#516477]">{blocker ? 'Robot được chọn' : 'Robot sẵn sàng'}</dt>
        <dd className="mt-0.5 text-sm font-semibold break-words text-[#0f172a]">{data.readyRobotDisplayName ? `${data.readyRobotDisplayName} (${data.readyRobotCode})` : data.readyRobotCode}</dd>
      </dl>}
      {!latest && <p className="text-[13px] leading-relaxed text-[#516477]">Robot đi qua {route.stops.length} điểm theo thứ tự của tuyến rồi về điểm xuất phát. Hệ thống đo độ lệch khi robot tới từng điểm.</p>}
      {blocker && <BlockerNotice blocker={blocker} data={data} route={route} />}
      {start.isError && !refused && <Notice tone="danger">{errorText(start.error)}</Notice>}
      {!rerunInBlock && <button type="button" className={`${buttonClass('primary')} w-full`} disabled={Boolean(blocker) || start.isPending} onClick={() => start.mutate()}>
        {latest ? <RotateCcw size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        {start.isPending ? 'Đang gửi lệnh…' : startLabel}
      </button>}
      {canReturn && <button type="button" className={`${buttonClass('secondary')} w-full`} onClick={() => { returnToStaff.reset(); setReturning(true) }}>
        <Undo2 size={15} aria-hidden="true" />Trả lại Staff
      </button>}
    </section>
  )

  return (
    <section className="mt-4 space-y-3" aria-label="Chạy thử bằng robot">
      {olderRevision && (
        <Notice tone="warn" role="status">
          Đang xem phiên bản {olderRevision.revisionNumber} (cũ) ·{' '}
          <Link
            to={olderRevision.latestTo}
            onClick={event => {
              if (!olderRevision.onOpenLatest) return
              event.preventDefault()
              olderRevision.onOpenLatest()
            }}
            className="font-semibold text-[#1d4ed8] underline underline-offset-2 hover:text-[#1e40af]"
          >
            Mở phiên bản mới nhất
          </Link>
        </Notice>
      )}
      {view.isPending && <p role="status" className={`p-4 text-[13px] text-[#64748b] ${surface}`}>Đang tải lần chạy thử…</p>}
      {view.isError && <Notice tone="danger" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void view.refetch()}>Thử lại</button>}>
          {errorText(view.error)}
      </Notice>}

      {data && <div className={`grid items-start gap-3 ${latest || showStart ? 'lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.62fr)]' : ''}`}>
        {(latest || showStart) && <div className="min-w-0 space-y-3">
          {latest
            ? <RunBlock run={latest} action={preparation} rerun={rerun} cancelBusy={cancel.isPending} onCancel={readOnly || olderRevision ? undefined : () => { cancel.reset(); setCancelling(latest) }} />
            : preparation}
          {!readOnly && !olderRevision && running && cancel.isError && !cancelling && <p role="alert" className="text-xs font-semibold text-[#b23e31]">{errorText(cancel.error)}</p>}
        </div>}
        <section aria-label="Vị trí robot trên bản đồ" className={`overflow-hidden lg:order-first ${surface}`}>
          <div className="flex items-center gap-2.5 border-b border-[#e6eef4] px-4 py-3.5">
            <Map size={17} className="shrink-0 text-[#2d719e]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className={subheading}>Bản đồ tuyến</h2>
              {mapLabelOf(data) && <p className="mt-0.5 text-xs text-[#516477]">{mapLabelOf(data)}</p>}
            </div>
          </div>
          <div className="p-3 sm:p-4"><RouteTestMap route={route} run={latest} robotCode={latest?.robotCode ?? data.readyRobotCode} running={running} /></div>
        </section>
      </div>}

      {runs.length > 0 && <RunHistory runs={runs} />}
      {showLegEvidence && evidenceLegs.length > 0 && <LegEvidence legs={evidenceLegs} />}

      {returning && <ConfirmationDialog
        open
        tone="warn"
        requireReason
        minReasonLength={10}
        reasonLabel="Lý do trả lại"
        reasonPlaceholder="Ví dụ: Điểm dừng thứ hai đặt sai phòng, robot không vào được"
        title={`Trả lại ${route.name} cho Staff?`}
        description="Tuyến chuyển sang Bị trả lại · chờ Staff và không chạy thử được. Staff sửa tuyến rồi gửi phiên bản mới; phiên bản này giữ lại làm lịch sử."
        confirmLabel="Trả lại Staff"
        busy={returnToStaff.isPending}
        busyLabel="Đang trả lại…"
        error={returnToStaff.isError ? errorText(returnToStaff.error) : undefined}
        onConfirm={reason => returnToStaff.mutate(reason, { onSuccess: () => setReturning(false) })}
        onCancel={() => { setReturning(false); returnToStaff.reset() }}
      />}

      {!readOnly && !olderRevision && cancelling && <ConfirmationDialog
        open
        tone="danger"
        withReason={false}
        title={cancelRunText.title(route.name)}
        description={cancelRunText.description(cancelling.robotCode)}
        confirmLabel={cancelRunText.confirm}
        busy={cancel.isPending}
        busyLabel={cancelRunText.busy}
        error={cancel.isError ? errorText(cancel.error) : undefined}
        onConfirm={() => cancel.mutate(cancelling.id, { onSuccess: () => setCancelling(null) })}
        onCancel={() => { setCancelling(null); cancel.reset() }}
      />}
    </section>
  )
}

function mapLabelOf(data: Pick<RouteRevisionRobotTestRunsView, 'mapAreaName' | 'mapVersionNumber'>) {
  if (!data.mapAreaName) return null
  return data.mapVersionNumber != null ? `${data.mapAreaName} · v${data.mapVersionNumber}` : data.mapAreaName
}

/** Why the button is off, with the way to fix it: the robot page for the robot, each POI's own page for an unverified POI. */
function BlockerNotice({ blocker, data, route }: { blocker: Blocker; data: RouteRevisionRobotTestRunsView; route: PanelRoute }) {
  const returnTo = routeReturnPath(route.revisionId)
  const mapLabel = mapLabelOf(data)
  const text = routeTestBlockerText(blocker.code, blocker.message, mapLabel)
  return (
    <div className="space-y-2">
      <div role="status" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
        <p>{text}{blocker.code === 'NO_READY_ROBOT' && mapLabel && !text.includes(mapLabel) ? ` (${mapLabel})` : ''}</p>
        {blocker.code === 'POI_NOT_VERIFIED' && blocker.pois.length > 0 && <ul aria-label="POI chưa kiểm chứng" className="list-disc space-y-0.5 pl-5">
          {blocker.pois.map((poi, index) => <li key={poi.proposalId ?? `${index}-${poi.name}`}>
            {poi.proposalId ? <Link className="font-medium text-[#1d4ed8] underline underline-offset-2 hover:text-[#1e40af]" to={poiReturnPath(poi.proposalId)}>{poi.name}</Link> : poi.name}
          </li>)}
        </ul>}
        {blocker.code === 'NAV_OFF' && <Link className={buttonClass('secondary', 'sm')} to={data.readyRobotId ? robotSetupPath(data.readyRobotId, undefined, returnTo) : robotsReturnPath(returnTo)}>Mở trang Robot để bật dẫn đường</Link>}
      </div>
      {blocker.code === 'NO_READY_ROBOT' && <NoReadyRobotHelp mapVersionId={route.mapVersionId} returnTo={returnTo} />}
    </div>
  )
}

/** The same guidance the robot field gives elsewhere: what this map still needs, with every link coming back here. */
function NoReadyRobotHelp({ mapVersionId, returnTo }: { mapVersionId: string; returnTo: string }) {
  const robots = usePhysicalRobots()
  const maps = useMapVersions()
  return <ReadyRobotField robots={robots} mapVersionId={mapVersionId} map={maps.data?.find(item => item.map.id === mapVersionId)?.map} subject="tuyến" returnTo={returnTo} />
}

/** The newest run: one summary line, the point sequence with each leg's state, and Hủy while the robot is on it. */
function RunBlock({ run, action, rerun, cancelBusy, onCancel }: { run: RouteRobotTestRunView; action?: ReactNode; rerun?: Rerun; cancelBusy: boolean; onCancel?: () => void }) {
  const open = isOpenRouteTestRun(run.status)
  const passed = run.status === 'Passed'
  const failed = run.status === 'Failed' || run.status === 'TimedOut'
  const aborted = run.status === 'Aborted'
  const Icon = open ? Activity : passed ? CircleCheck : failed ? CircleX : aborted ? CircleStop : Clock3
  const theme = open ? 'bg-[#eaf4fd] text-[#20577d]' : passed ? 'bg-[#eaf7ef] text-[#14603c]' : failed ? 'bg-[#fff0ee] text-[#a53228]' : aborted ? 'bg-[#fff7e6] text-[#8a4b0f]' : 'bg-[#eef2f6] text-[#475569]'
  const failedStops = run.status === 'Failed' ? failedStopsOf(run) : []
  const badge = runStatusBadge(run.status)
  const scored = run.legs.filter(leg => !leg.isApproach)
  const arrived = scored.filter(leg => leg.status === 'Arrived').length
  const largest = open ? null : largestDeviation(run)
  return (
    <section aria-label="Lần chạy" className={`overflow-hidden ${surface}`}>
      <div className={`space-y-2.5 px-4 py-4 ${theme}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-bold"><Icon size={19} aria-hidden="true" />{open ? 'Tiến độ chạy thử' : 'Kết quả lần chạy'}</h2>
          <ToneBadge tone={badge.tone}>{badge.label}</ToneBadge>
        </div>
        <p role="status" className="text-[13.5px] font-semibold">{runSummaryText(run)}</p>
        <p className="text-xs">Robot <span className="font-mono font-semibold">{run.robotCode}</span> · {formatDateTime(run.startedAt)}{run.startedByName ? ` · ${run.startedByName}` : ''}</p>
        {open && scored.length > 0 && <div className="space-y-1.5 pt-1">
          <p className="text-xs font-semibold">{arrived}/{scored.length} chặng đạt</p>
          <div role="progressbar" aria-label="Số chặng đạt" aria-valuenow={arrived} aria-valuemax={scored.length} aria-valuemin={0}
            className="h-2 overflow-hidden rounded-full bg-[#cfdfed]">
            <div className="h-full rounded-full bg-[#2d719e] transition-[width] motion-reduce:transition-none" style={{ width: `${arrived / scored.length * 100}%` }} />
          </div>
        </div>}
        {open && onCancel && <div className="flex justify-end"><button type="button" className={buttonClass('danger', 'sm')} disabled={cancelBusy} onClick={onCancel}>Hủy</button></div>}
      </div>
      {!open && <dl className="grid grid-cols-2 divide-x divide-[#e6eef4] border-b border-[#e6eef4]">
        <div className="min-w-0 px-4 py-3"><dt className="text-xs text-[#516477]">Chặng đạt</dt><dd className="mt-0.5 font-bold tabular-nums text-[#122a40]">{arrived}/{scored.length}</dd></div>
        <div className="min-w-0 px-4 py-3"><dt className="text-xs text-[#516477]">Lệch lớn nhất</dt><dd className="mt-0.5 font-bold tabular-nums text-[#122a40]">{largest == null ? 'Chưa đo' : `${formatMeters(largest)} m`}</dd></div>
      </dl>}
      <div className="space-y-2 px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[#0f172a]"><RouteIcon size={15} className="text-[#2d719e]" aria-hidden="true" />Các điểm theo thứ tự chạy</h3>
        <PointSequence run={run} />
      </div>
      {failedStops.length > 0 && <FailedStops stops={failedStops} rerun={rerun} />}
      {aborted && <AbortedRun run={run} rerun={rerun} />}
      {action && <div className="border-t border-[#e6eef4] bg-[#f8fbfd] p-3">{action}</div>}
    </section>
  )
}

/**
 * S → p1 → … → S. Each point carries the state of the leg that arrives at it; the approach leg from wherever the robot
 * stood to S is dimmed, since it is not scored.
 */
function PointSequence({ run }: { run: RouteRobotTestRunView }) {
  const legs = sortedLegs(run)
  const approach = legs.find(leg => leg.isApproach)
  const scored = legs.filter(leg => !leg.isApproach)
  // POIs are numbered in the order driven; the return to S carries the S marker, not a number.
  const numbers = scored.map((_leg, index) => scored.slice(0, index + 1).filter(driven => driven.toNode !== 'S').length)
  const marker = 'relative grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums'
  const item = 'relative flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-1 text-[13px]'
  const rail = <span aria-hidden="true" className="absolute top-1/2 left-[11px] h-full w-px bg-[#d9e9f5]" />
  return (
    <ol aria-label="Các điểm của lần chạy" className="pl-0.5">
      {approach ? <li className={`${item} opacity-60`}>
        {rail}
        <span aria-hidden="true" className={`${marker} border border-dashed border-[#94a3b8] bg-white text-[#475569]`}>S</span>
        <span className="min-w-0 flex-1"><span className="font-medium text-[#334155]">{routeNodeName(approach.fromNode, approach.fromName)}</span> <span className="text-[11.5px] text-[#475569]">về điểm xuất phát</span></span>
        <LegBadge leg={approach} run={run} />
      </li> : <li className={item}>
        {rail}
        <span aria-hidden="true" className={`${marker} bg-[#eef2f6] text-[#475569]`}>S</span>
        <span className="min-w-0 flex-1 text-[#475569]">{scored[0] ? routeNodeName(scored[0].fromNode, scored[0].fromName) : 'Điểm xuất phát'}</span>
      </li>}
      {scored.map((leg, index) => {
        const home = leg.toNode === 'S'
        const current = leg.status === 'Running'
        const missed = leg.status === 'Deviated' || leg.status === 'Failed'
        return <li key={leg.legIndex} className={`${item}${current ? ' rounded-lg bg-[#eff7fd]' : ''}`} aria-current={current ? 'step' : undefined}>
          {index < scored.length - 1 && rail}
          <span aria-hidden="true" className={`${marker} ${current ? 'bg-[#2563eb] text-white' : missed ? 'bg-[#fde2df] text-[#a53228]' : leg.status === 'Arrived' ? 'bg-[#ddf3e7] text-[#14603c]' : home ? 'bg-[#eef2f6] text-[#475569]' : 'border border-[#c5d8e7] bg-white text-[#285c7d]'}`}>{home ? 'S' : numbers[index]}</span>
          <span className={`min-w-0 flex-1 ${home ? 'text-[#475569]' : 'font-medium text-[#0f172a]'}`}>{routeNodeName(leg.toNode, leg.toName)}</span>
          <LegBadge leg={leg} run={run} />
        </li>
      })}
    </ol>
  )
}

/** A leg's state; a failure carries the server's reason, which may be long, so it wraps instead of sitting in a chip. */
function LegBadge({ leg, run }: { leg: RouteRobotTestRunView['legs'][number]; run: RouteRobotTestRunView }) {
  const state = legStateText(leg, run)
  // A pre-v1.41 failure carries the server's sentence, which may be long; the short ✕ states stay a chip.
  const sentence = leg.status === 'Failed' && state.label.startsWith('Thất bại')
  return <span className={sentence ? 'max-sm:basis-full max-sm:pl-9' : 'shrink-0'}>
    {sentence ? <span className="text-[12px] font-semibold text-[#b23e31]">{state.label}</span> : <ToneBadge tone={state.tone}>{state.label}</ToneBadge>}
  </span>
}

/** The button of a failed or stopped run's block, the same start as the preparation's. */
function RerunButton({ rerun }: { rerun: Rerun }) {
  return <button type="button" className={buttonClass('primary', 'sm')} disabled={rerun.disabled} onClick={rerun.onClick}>
    <RotateCcw size={14} aria-hidden="true" />{rerun.pending ? 'Đang gửi lệnh…' : 'Chạy lại'}
  </button>
}

/**
 * The points a run that drove to the end did not reach within the threshold (light errors). Each names where the
 * robot came from, since a point is checked again in that direction; the route passes only in one run with none.
 */
function FailedStops({ stops, rerun }: { stops: RouteRobotTestRunView['failedStops']; rerun?: Rerun }) {
  return (
    <section aria-label="Điểm lỗi của lần chạy" className="space-y-2.5 border-t border-[#f3d3cf] bg-[#fff8f7] px-4 py-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[#a53228]"><TriangleAlert size={15} aria-hidden="true" />Tuyến chưa đạt · {stops.length} điểm lỗi</h3>
      <ul className="space-y-2">
        {stops.map(stop => <li key={stop.legIndex} className="rounded-lg border border-[#f3d3cf] bg-white px-3 py-2 text-[13px] text-[#334155]">
          <p className="flex flex-wrap items-baseline gap-x-2">
            {stop.proposalId
              ? <Link className="font-semibold text-[#1d4ed8] underline underline-offset-2 hover:text-[#1e40af]" to={poiReturnPath(stop.proposalId)}>{stop.poiName}</Link>
              : <span className="font-semibold text-[#0f172a]">{stop.poiName}</span>}
            <span className="font-semibold text-[#b23e31]">✕ {failedStopReasonText(stop)}</span>
            <span className="text-xs text-[#516477]">từ {stop.fromPoiName}</span>
          </p>
          <p className="mt-1 text-xs text-[#516477]">Kiểm lại POI {stop.poiName} theo hướng {stop.fromPoiName} → {stop.poiName}</p>
        </li>)}
      </ul>
      {rerun && <div className="flex justify-end"><RerunButton rerun={rerun} /></div>}
    </section>
  )
}

/** A run a heavy error stopped: why (quá giờ, mất kết nối, đã hủy, e-stop), the server's sentence, and Chạy lại. */
function AbortedRun({ run, rerun }: { run: RouteRobotTestRunView; rerun?: Rerun }) {
  return (
    <section aria-label="Lý do dừng" className="space-y-2 border-t border-[#f3e1c4] bg-[#fffaf0] px-4 py-3 text-[13px] text-[#5b3a12]">
      <p className="font-semibold">Đã dừng: {abortReasonText(run.abortReason)}</p>
      {run.failureMessage?.trim() && <p className="text-xs">{run.failureMessage.trim()}</p>}
      {rerun && <div className="flex justify-end"><RerunButton rerun={rerun} /></div>}
    </section>
  )
}

/** Every robot run of this revision, newest first, with the largest deviation of its scored legs. */
function RunHistory({ runs }: { runs: RouteRobotTestRunView[] }) {
  return (
    <section aria-label="Các lần chạy thử" className="space-y-2">
      <h3 className={subheading}>Các lần chạy thử</h3>
      <div className="overflow-x-auto rounded-xl border border-[#e2e8f0]">
        <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
          <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#475569]">
            <tr><th className={smallTh}>Giờ</th><th className={smallTh}>Robot</th><th className={smallTh}>Người chạy</th><th className={smallTh}>Kết quả</th><th className={smallTh}>Lệch lớn nhất</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {runs.map(run => {
              const badge = runStatusBadge(run.status)
              const largest = largestDeviation(run)
              return <tr key={run.id} className="bg-white text-[#334155]">
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDateTime(run.startedAt)}</td>
                <td className="px-3 py-2 font-mono">{run.robotCode}</td>
                <td className="px-3 py-2">{run.startedByName ?? '-'}</td>
                <td className="px-3 py-2"><ToneBadge tone={badge.tone}>{runResultText(run)}</ToneBadge></td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{largest == null ? '-' : `${formatMeters(largest)} m`}</td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** Each leg of the route on this map: how often a robot drove it (route tests and Tours) and how often it arrived within the threshold. */
function LegEvidence({ legs }: { legs: RouteLegEvidenceRow[] }) {
  return (
    <section aria-label="Các chặng đã đi" className="space-y-2">
      <div>
        <h3 className={subheading}>Các chặng đã đi</h3>
        <p className="text-xs text-[#64748b]">Tính cả lần chạy thử và Tour trên cùng bản đồ.</p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[#e2e8f0]">
        <table className="w-full border-collapse text-left text-[12.5px]">
          <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#475569]">
            <tr><th className={smallTh}>Chặng</th><th className={`${smallTh} text-right`}>Số lần đi / đúng</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {legs.map(leg => <tr key={`${leg.fromNode}-${leg.toNode}`} className="bg-white text-[#334155]">
              <td className="px-3 py-2">{routeNodeName(leg.fromNode, leg.fromName)} → {routeNodeName(leg.toNode, leg.toName)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{leg.timesRun} / {leg.timesWithin}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  )
}
