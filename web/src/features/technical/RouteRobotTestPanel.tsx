import { useState } from 'react'
import { Link } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { formatDateTime } from '../../components/ui/date-time'
import { buttonClass } from '../../components/ui/ui-classes'
import type { VersionedRoute } from '../administration/routes/versioned-api'
import type { RouteLegEvidenceRow, RouteRevisionRobotTestRunsView, RouteRobotTestRunView, RouteUnverifiedPoi } from './api/technical'
import { ReadyRobotField } from './ReadyRobotField'
import { poiReturnPath, robotSetupPath, robotsReturnPath, routeReturnPath } from './robot-readiness'
import { RouteTestMap } from './RouteTestMap'
import {
  formatMeters, isRouteTestBlockerCode, largestDeviation, legStateText, refusalMessage, refusalPoiNames, routeNodeName, routeTestBlockerText,
  runStatusBadge, runSummaryText, sortedLegs,
} from './route-robot-test'
import { ToneBadge } from './TechnicalUi'
import { apiErrorCode, cancelRunText, errorText } from './technical-format'
import {
  isOpenRouteTestRun, useCancelRouteRobotTestRun, useMapVersions, usePhysicalRobots, useRouteLegEvidence, useRouteRobotTestRun,
  useRouteRobotTestRuns, useStartRouteRobotTestRun,
} from './technical-hooks'

type PanelRoute = Pick<VersionedRoute, 'revisionId' | 'name' | 'mapVersionId' | 'mapKey' | 'startX' | 'startY' | 'stops' | 'verificationStatus'>
type Blocker = { code: string | null; message: string | null; pois: Array<Pick<RouteUnverifiedPoi, 'name'> & { proposalId?: string }> }

const subheading = 'text-[13.5px] font-semibold text-[#0f172a]'
const smallTh = 'px-3 py-2 font-medium'

/**
 * The robot route test of one revision: the robot drives the route's default order once and the server measures each
 * arrival. Start (or why not), the run in progress as a point sequence, the runs so far, and how often each leg was
 * driven within the threshold. Nothing here is ticked or typed by a person.
 * `showLegEvidence` is off where the page already draws those counts itself, as the passed route's journey does.
 * `readOnly` is on for a retired area: the runs stay readable, nothing can be started or cancelled.
 */
export function RouteRobotTestPanel({ route, showLegEvidence = true, readOnly = false }: { route: PanelRoute; showLegEvidence?: boolean; readOnly?: boolean }) {
  const view = useRouteRobotTestRuns(route.revisionId)
  const evidence = useRouteLegEvidence(route.revisionId)
  const start = useStartRouteRobotTestRun(route.revisionId)
  const cancel = useCancelRouteRobotTestRun(route.revisionId)
  // Held as the run itself, so a refresh that moves it on does not close the dialog mid-cancel.
  const [cancelling, setCancelling] = useState<RouteRobotTestRunView | null>(null)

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
  const showStart = !readOnly && Boolean(data) && !running && latest?.status !== 'Passed' && (route.verificationStatus !== 'PASS' || Boolean(data?.canStart))
  const startLabel = latest ? 'Chạy lại' : 'Chạy thử tuyến'

  // A passed revision with nothing driven yet has nothing to show here.
  if (data && !showStart && !runs.length && !evidenceLegs.length) return null

  return (
    <section className={`${panelClass} mt-3`} aria-label="Chạy thử bằng robot">
      <PanelHead title="Chạy thử bằng robot" description="Robot đi hết các điểm theo thứ tự mặc định của tuyến một lần. Hệ thống đo độ lệch khi tới từng điểm; lệch quá ngưỡng là không đạt." />
      <div className="space-y-4 px-4 py-3">
        {view.isPending && <p role="status" className="text-[13px] text-[#64748b]">Đang tải lần chạy thử…</p>}
        {view.isError && <div role="alert" className="space-y-2 rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] text-[#b23e31]">
          <p>{errorText(view.error)}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void view.refetch()}>Thử lại</button>
        </div>}

        {data && showStart && <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-[13px] text-[#475569]">
              {data.readyRobotCode
                ? <>Robot sẵn sàng: <span className="font-semibold text-[#0f172a]">{data.readyRobotDisplayName ? `${data.readyRobotDisplayName} (${data.readyRobotCode})` : data.readyRobotCode}</span></>
                : mapLabelOf(data) ? <>Bản đồ: <span className="font-medium text-[#0f172a]">{mapLabelOf(data)}</span></> : null}
            </p>
            <button type="button" className={`${buttonClass('primary')} max-sm:w-full`} disabled={Boolean(blocker) || start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? 'Đang gửi lệnh…' : startLabel}
            </button>
          </div>
          {blocker && <BlockerNotice blocker={blocker} data={data} route={route} />}
          {start.isError && !refused && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(start.error)}</p>}
        </div>}

        {/* The map and the run read the same thing side by side: where the robot is, and which point it is on. */}
        {data && <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
          <section aria-label="Vị trí robot trên bản đồ" className="space-y-2.5 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
            <h3 className={subheading}>Vị trí robot trên bản đồ</h3>
            <RouteTestMap route={route} run={latest} robotCode={latest?.robotCode ?? data.readyRobotCode} running={running} />
          </section>
          <div className="space-y-3">
            {latest && <RunBlock run={latest} cancelBusy={cancel.isPending} onCancel={readOnly ? undefined : () => { cancel.reset(); setCancelling(latest) }} />}
            {!readOnly && running && cancel.isError && !cancelling && <p role="alert" className="text-xs font-semibold text-[#b23e31]">{errorText(cancel.error)}</p>}
          </div>
        </div>}

        {/* Five columns do not read in the narrow column beside the map, so the history keeps the full width. */}
        {runs.length > 0 && <RunHistory runs={runs} />}
        {showLegEvidence && evidenceLegs.length > 0 && <LegEvidence legs={evidenceLegs} />}
      </div>

      {!readOnly && cancelling && <ConfirmationDialog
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
function RunBlock({ run, cancelBusy, onCancel }: { run: RouteRobotTestRunView; cancelBusy: boolean; onCancel?: () => void }) {
  const open = isOpenRouteTestRun(run.status)
  const summaryTone = run.status === 'Passed' ? 'text-[#166534]' : run.status === 'Failed' || run.status === 'TimedOut' ? 'text-[#b23e31]' : open ? 'text-[#1d4ed8]' : 'text-[#475569]'
  return (
    <section aria-label="Lần chạy" className="space-y-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={subheading}>Lần chạy</h3>
        <span className="text-xs text-[#64748b]">
          Robot <span className="font-mono font-medium text-[#334155]">{run.robotCode}</span> · {formatDateTime(run.startedAt)}{run.startedByName ? ` · ${run.startedByName}` : ''}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className={`min-w-0 text-[13.5px] font-semibold ${summaryTone}`}>{runSummaryText(run)}</p>
        {open && onCancel && <button type="button" className={buttonClass('danger', 'sm')} disabled={cancelBusy} onClick={onCancel}>Hủy</button>}
      </div>
      <PointSequence run={run} />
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
        return <li key={leg.legIndex} className={item} aria-current={current ? 'step' : undefined}>
          {index < scored.length - 1 && rail}
          <span aria-hidden="true" className={`${marker} ${home ? 'bg-[#eef2f6] text-[#475569]' : 'border border-[#a8cde6] bg-white text-[#285c7d]'}${current ? ' ring-2 ring-[#2563eb] ring-offset-1' : ''}`}>{home ? 'S' : numbers[index]}</span>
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
  return <span className="max-sm:basis-full max-sm:pl-9">
    {leg.status === 'Failed' ? <span className="text-[12px] font-semibold text-[#b23e31]">{state.label}</span> : <ToneBadge tone={state.tone}>{state.label}</ToneBadge>}
  </span>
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
                <td className="px-3 py-2"><ToneBadge tone={badge.tone}>{badge.label}</ToneBadge></td>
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
