import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowDown, ArrowUp, ChevronLeft, CircleCheck, CircleX, Clock3, LoaderCircle, X } from 'lucide-react'
import { PageHeader, PanelHead, SearchField, Segmented, StatTile, panelClass } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, inputClass, labelClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { RERUN_NEEDED, RESULT_KEPT, appliedFail, expectedDurationText, failedCheckNames, hasScheduledToursOnPath, legCoverageText, legText, missingLegsText, resultSource, revisionLabel, revisionTone, routeChangeText, routeChanges, runOnPath, runResultTag, runRuleNote, sharedResultLine } from '../../features/administration/routes/route-messages'
import { campusShortStamp } from '../../features/administration/tours/tour-calendar'
import type { RouteTestRun, VersionedRoute } from '../../features/administration/routes/versioned-api'
import { ReadyRobotField } from '../../features/technical/ReadyRobotField'
import { robotForMap, routeReturnPath } from '../../features/technical/robot-readiness'
import { RouteRerunSection } from '../../features/technical/RouteRerunSection'
import { EvidencePhotoField, EvidencePhotoList } from '../../features/technical/EvidencePhotos'
import { useEvidencePhotos } from '../../features/technical/use-evidence-photos'
import { CheckListHead, CheckRow, ComputedResult, FilterStrip, NoneChecked, SaveBlockedHint, TechnicalPage, ToneBadge } from '../../features/technical/TechnicalUi'
import { errorText, routeTestErrors } from '../../features/technical/technical-format'
import { formatDateTime, formatMinutesSeconds } from '../../components/ui/date-time'
import { useMapShortLabel, useMapVersions, usePhysicalRobots, usePreviousRevision, useRecordRouteTest, useRouteRevision, useRouteTestParticipants, useRouteTestQueue, useSubmittedRoutes } from '../../features/technical/technical-hooks'
import { Notice } from '../../components/ui/Notice'

type RouteFilter = 'pending' | 'passed' | 'failed'
type RouteRow = { route: VersionedRoute; filter: RouteFilter }

const filterText: Record<RouteFilter, { title: string; empty: string }> = {
  pending: { title: 'Tuyến chờ chạy thử', empty: 'Chưa có tuyến chờ chạy thử' },
  passed: { title: 'Tuyến đã đạt', empty: 'Chưa có tuyến chạy thử đạt' },
  failed: { title: 'Tuyến không đạt', empty: 'Chưa có tuyến chạy thử không đạt' },
}

function toRows(queue: VersionedRoute[], routes: VersionedRoute[]): RouteRow[] {
  // A save carrying the result of its path is not waiting for a first run (ADR-0023 addendum); an older server still
  // lists it in the queue, so it is left out here too and shows in the passed or failed list.
  const waiting = queue.filter(route => !['PASS', 'FAIL'].includes(route.verificationStatus))
  const queued = new Set(waiting.map(route => route.revisionId))
  return [
    ...waiting.map(route => ({ route, filter: 'pending' as const })),
    ...routes.filter(route => !queued.has(route.revisionId) && ['PASS', 'FAIL'].includes(route.verificationStatus))
      .map(route => ({ route, filter: route.verificationStatus === 'PASS' ? 'passed' as const : 'failed' as const })),
  ]
}

/** A table cell that is a plain block of a card below md. */
const cellClass = `${tdClass} max-md:block max-md:p-0`

/** Search folds case and Vietnamese marks, so "thu vien" finds "Thư viện". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()

/** The newest run that counts for this revision's path; a run on another path says nothing about this one. */
function latestRunOnPath(route: VersionedRoute) {
  return [...(route.testRuns ?? [])].filter(run => runOnPath(route, run)).sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0]
}

/** The one line under each figure: what the routes behind it have in common. */
function tileHints(rows: RouteRow[]) {
  const of = (value: RouteFilter) => rows.filter(row => row.filter === value).map(row => row.route)
  const neverRun = of('pending').filter(route => !latestRunOnPath(route)).length
  const passed = of('passed')
  const inUse = passed.filter(route => route.isActive !== false).length
  const lastFail = of('failed').map(route => ({ route, run: latestRunOnPath(route) }))
    .sort((a, b) => (b.run?.checkedAt ?? '').localeCompare(a.run?.checkedAt ?? ''))[0]
  return {
    pending: of('pending').length ? `${neverRun} tuyến chưa chạy lần nào` : 'Không có tuyến đang chờ',
    passed: passed.length ? `${inUse} tuyến tạo Tour được` : 'Chưa có tuyến đạt',
    failed: lastFail ? `Gần nhất: ${lastFail.route.name}${lastFail.run ? `, ${campusShortStamp(lastFail.run.checkedAt)}` : ''}` : 'Không có tuyến không đạt',
  }
}

/** "Để tuyến đạt": what this revision still needs, and why, from the data the server sends. */
function RouteNeed({ route, filter, hasRun }: { route: VersionedRoute; filter: RouteFilter; hasRun: boolean }) {
  const lead = 'text-[13px] font-semibold text-[#0f172a]'
  const why = 'mt-0.5 max-w-md text-[11.5px] text-[#64748b]'
  if (filter === 'passed') {
    const source = resultSource(route)
    return <>
      <p className={lead}>{route.isActive === false ? 'Đã đạt, tuyến đã ngừng sử dụng' : 'Đã đạt, tạo Tour được'}</p>
      {source && <p className={why}>Giữ kết quả từ {revisionLabel(source, true)}</p>}
      {route.legCoverage && <p className={why}>{legCoverageText(route.legCoverage)}</p>}
    </>
  }
  if (filter === 'failed') {
    const reason = appliedFail(route)?.failureReason
    return <>
      <p className={lead}>Cần một lần chạy đạt</p>
      {reason && <p className={`${why} text-[#b23e31]`}>Lần gần nhất không đạt: {reason}</p>}
    </>
  }
  const missing = missingLegsText(route.legCoverage)
  return <>
    {route.legCoverage ? <p className={lead}>{legCoverageText(route.legCoverage)}</p> : <p className={lead}>{route.viewerChoosesNextStop ? 'Cần đi đủ mọi chặng' : 'Cần một lần chạy đạt'}</p>}
    {missing && <p className={why}>{missing}</p>}
    {!route.legCoverage && !hasRun && <p className={why}>Chưa chạy lần nào trên đường đi này</p>}
    {route.isActive === false && <p className={why}>Staff đã ngừng dùng tuyến này, không cần chạy thử trừ khi Staff mở lại.</p>}
  </>
}

/**
 * Whole-route verification: the figure strip filters one table; a run is recorded
 * against the exact submitted revision, and a recorded run opens read-only.
 */
export default function TechnicalRouteTestsPage() {
  const queue = useRouteTestQueue()
  const mapLabelOf = useMapShortLabel()
  const routes = useSubmittedRoutes()
  const [filter, setFilter] = useState<RouteFilter>('pending')
  const [search, setSearch] = useState('')
  // Both hold the route itself: saving moves it between lists, and neither view may unmount mid-save.
  const [recording, setRecording] = useState<VersionedRoute | null>(null)
  const [viewing, setViewing] = useState<VersionedRoute | null>(null)
  // `?route=<revisionId>` is where the robot page sends someone back to: it reopens that route's test or its result.
  const [searchParams, setSearchParams] = useSearchParams()
  const [linkedRoute, setLinkedRoute] = useState(() => searchParams.get('route'))
  useEffect(() => {
    if (searchParams.has('route')) setSearchParams(current => { const next = new URLSearchParams(current); next.delete('route'); return next }, { replace: true })
  }, [searchParams, setSearchParams])

  const rows = useMemo(() => toRows(queue.data ?? [], routes.data?.data ?? []), [queue.data, routes.data])
  // Opened once both lists are in, then held like any other dialog so a save does not unmount it.
  if (linkedRoute && queue.isSuccess && !routes.isPending) {
    const row = rows.find(item => item.route.revisionId === linkedRoute)
    setLinkedRoute(null)
    if (row) (row.filter === 'pending' ? setRecording : setViewing)(row.route)
  }
  const needle = fold(search.trim())
  // A route Staff stopped using stays listed with its result, below the routes still in use.
  const inFilter = rows.filter(row => row.filter === filter).sort((a, b) => Number(a.route.isActive === false) - Number(b.route.isActive === false))
  const visible = needle ? inFilter.filter(({ route }) => fold(`${route.name} ${mapLabelOf(route.mapVersionId) ?? route.mapKey}`).includes(needle)) : inFilter
  const count = (value: RouteFilter) => rows.filter(row => row.filter === value).length
  const recordedCount = (value: RouteFilter) => routes.isPending ? '…' : routes.isError ? '-' : count(value)
  const hints = tileHints(rows)

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title="Chạy thử tuyến" description="Ghi kết quả chạy thử toàn tuyến cho đúng phiên bản Staff đã gửi. Kết quả do người kiểm tra nhập, hệ thống không tự xác minh robot đã chạy. Tuyến đạt thì Staff dùng được để tạo Tour." />

      {viewing ? <RouteResultView key={viewing.revisionId} route={viewing} onBack={() => setViewing(null)} onRecord={() => setRecording(viewing)} /> : <>
      {!queue.isPending && !queue.error && (
        <div className="mb-3">
          <FilterStrip label="Lọc tuyến theo kết quả chạy thử" selected={filter} columns="sm:grid-cols-3">
            <StatTile icon={Clock3} label="Chờ chạy thử" value={count('pending')} hint={hints.pending} tone="warn" onClick={() => setFilter('pending')} pressed={filter === 'pending'} />
            <StatTile icon={CircleCheck} label="Đã đạt" value={recordedCount('passed')} hint={routes.isSuccess ? hints.passed : undefined} onClick={() => setFilter('passed')} pressed={filter === 'passed'} />
            <StatTile icon={CircleX} label="Không đạt" value={recordedCount('failed')} hint={routes.isSuccess ? hints.failed : undefined} tone="danger" onClick={() => setFilter('failed')} pressed={filter === 'failed'} />
          </FilterStrip>
          {/* Đã đạt and Không đạt count the catalog, so its failure is shown under the figures whatever the filter. */}
          {routes.isError && <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl border border-[#f5c8c2] bg-[#fff4f2] p-3 text-[13px] text-[#b23e31]"><p>Chưa tải được số tuyến đã đạt và không đạt.</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void routes.refetch()}>Tải lại</button></div>}
        </div>
      )}

      <RouteRerunSection onRecord={setRecording} />

      <section className={panelClass} aria-label="Danh sách kiểm chứng tuyến">
        <PanelHead title={filterText[filter].title} description={queue.isSuccess ? `${visible.length} tuyến${needle ? ` khớp "${search.trim()}"` : ''}` : undefined}
          action={<SearchField className="w-full sm:w-64" value={search} onChange={setSearch} label="Tìm tuyến hoặc bản đồ" placeholder="Tìm tuyến hoặc bản đồ" />} />
        {queue.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p> : queue.error ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(queue.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void queue.refetch()}>Tải lại danh sách chờ</button></div> : <>
          <div className="relative overflow-x-auto">
            {/* Below md each row becomes a card: the route and its action first, then its state, need and newest run. */}
            <table className="w-full text-left max-md:block md:min-w-[860px]">
              <thead className="border-b border-[#e2e8f0] max-md:hidden"><tr><th className={`${thClass} w-[170px]`}>Trạng thái</th><th className={thClass}>Tuyến</th><th className={thClass}>Để tuyến đạt</th><th className={`${thClass} w-[150px]`}>Lần chạy gần nhất</th><th className={`${thClass} w-[130px]`}><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody className="divide-y divide-[#eef1f4] max-md:block">
                {visible.map(({ route, filter: rowFilter }) => {
                  const shared = sharedResultLine(route)
                  const retired = route.isActive === false
                  const last = latestRunOnPath(route)
                  return <tr key={route.revisionId} className={`${rowClass} align-top max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1.5 max-md:px-3.5 max-md:py-3${retired ? ' opacity-60' : ''}`}>
                  <td className={`${cellClass} max-md:order-2 max-md:col-span-2`}><ToneBadge tone={rowFilter === 'passed' ? 'ok' : rowFilter === 'failed' ? 'danger' : 'muted'}>{revisionTone(true, route.verificationStatus).label}</ToneBadge></td>
                  <td className={`${cellClass} max-md:order-1`}>
                    <p className="flex flex-wrap items-center gap-1.5"><span className="text-[14px] font-semibold text-[#0f172a]">{route.name}</span>{retired && <> <ToneBadge tone="muted">Đã ngừng sử dụng</ToneBadge></>}</p>
                    <p className="mt-0.5 text-[11.5px] text-[#64748b]">Phiên bản {route.revisionNumber} · {mapLabelOf(route.mapVersionId) ?? route.mapKey} · {route.viewerChoosesNextStop ? 'Viewer bầu chọn' : 'cố định'} {route.stops.length} điểm · dừng {formatMinutesSeconds(route.dwellDurationSeconds)}</p>
                    {shared && <p className="mt-0.5 max-w-md text-[11.5px] text-[#8a5a06]">{shared}</p>}
                  </td>
                  <td className={`${cellClass} max-md:order-3 max-md:col-span-2`}><RouteNeed route={route} filter={rowFilter} hasRun={Boolean(last)} /></td>
                  <td className={`${cellClass} text-[13px] text-[#0f172a] max-md:order-4 max-md:col-span-2 max-md:text-[12px]`}><span className="text-[#64748b] md:hidden">Lần chạy gần nhất: </span>{last ? <>{campusShortStamp(last.checkedAt)}<small className="block text-[11.5px] text-[#64748b] max-md:ml-1 max-md:inline">{last.checkedByName ?? last.participatingStaffName ?? last.robotCode}</small></> : <span className="text-[#64748b]">Chưa có</span>}</td>
                  <td className={`${cellClass} text-right max-md:order-1 max-md:self-start`}>{rowFilter === 'pending'
                    ? <button type="button" className={buttonClass(retired ? 'secondary' : 'primary', 'sm')} aria-label={`Ghi kết quả ${route.name}`} onClick={() => setRecording(route)}>Ghi kết quả</button>
                    : <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`Xem kết quả ${route.name}`} onClick={() => setViewing(route)}>Xem kết quả</button>}</td>
                </tr>
                })}
                {!visible.length && <tr className="max-md:block"><td colSpan={5} className="max-md:block"><EmptyState variant="empty" title={needle && inFilter.length ? `Không có tuyến khớp "${search.trim()}"` : filterText[filter].empty} /></td></tr>}
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-[#eef1f4] px-3.5 py-2 text-[11.5px] text-[#64748b]"><span>Tuyến đang dùng xếp trước, tuyến đã ngừng sử dụng xếp cuối.</span><span>Kết quả do người kiểm tra nhập sau khi chạy thử.</span></p>
        </>}
      </section>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Notice role="none" tone="info"><b>{RERUN_NEEDED.lead}</b>{RERUN_NEEDED.rest}</Notice>
        <Notice role="none" tone="info"><b>{RESULT_KEPT.lead}</b>{RESULT_KEPT.rest}</Notice>
      </div>
      </>}

      {recording && <RecordRouteTestModal key={recording.revisionId} route={recording} onClose={() => setRecording(null)} />}
    </TechnicalPage>
  )
}

function RecordRouteTestModal({ route, onClose }: { route: VersionedRoute; onClose: () => void }) {
  const record = useRecordRouteTest()
  const mapLabelOf = useMapShortLabel()
  const robots = usePhysicalRobots()
  const maps = useMapVersions()
  const participants = useRouteTestParticipants()
  const [staffUserId, setStaffUserId] = useState('')
  const [allStopsReached, setAllStopsReached] = useState(false)
  const [safelyStopped, setSafelyStopped] = useState(false)
  const [localizationPassed, setLocalizationPassed] = useState(false)
  // Until a box is ticked or unticked, the result is neither Đạt nor Không đạt and no reason is asked.
  const [touched, setTouched] = useState(false)
  const [failureReason, setFailureReason] = useState('')
  const [evidence, setEvidence] = useState('')
  // ADR-0065: on a voting route the run names the order driven; the first POI is fixed, so it starts there.
  const voting = Boolean(route.viewerChoosesNextStop)
  const orderedStops = [...route.stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const stopIdsKnown = orderedStops.every(stop => Boolean(stop.id))
  const [driven, setDriven] = useState<string[]>(() => orderedStops[0]?.id ? [orderedStops[0].id] : [])
  // Stable across retries of the same input, so a lost response cannot record a second run.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  // A changed photo list is a new request: the photos are part of the retried input.
  const photos = useEvidencePhotos(() => { record.reset(); setRequestId(crypto.randomUUID()) })

  const checks = [
    { label: 'Robot đi đủ các điểm dừng', checked: allStopsReached, set: setAllStopsReached },
    { label: 'Robot dừng an toàn', checked: safelyStopped, set: setSafelyStopped },
    { label: 'Định vị đạt', checked: localizationPassed, set: setLocalizationPassed },
  ]
  // The result follows the ticks: all three ticked is Đạt, any left unticked is Không đạt and needs a reason.
  const resultCode: 'PASS' | 'FAIL' = checks.every(check => check.checked) ? 'PASS' : 'FAIL'
  const pending = !touched && checks.every(check => !check.checked)
  // Not chosen: the one robot the server calls ready on the route's map version records the run.
  const robotCode = robotForMap(robots.data, route.mapVersionId).ready?.robotCode ?? ''
  const errors = record.error ? routeTestErrors(record.error) : {}
  // ADR-0023 addendum: the result applies to every save with this path, so the Tours it decides are named before saving.
  const shared = sharedResultLine(route)
  const failStopsTours = !pending && resultCode === 'FAIL' && hasScheduledToursOnPath(route)
  const changed = () => { record.reset(); setRequestId(crypto.randomUUID()) }
  const missingToSave = [
    !robotCode && 'cần một robot sẵn sàng trên bản đồ này',
    !staffUserId && 'chọn Staff đi cùng',
    pending && 'tick các mục đã kiểm tra',
    !pending && resultCode === 'FAIL' && !failureReason.trim() && 'nhập lý do không đạt',
    !evidence.trim() && 'nhập ghi chú bằng chứng',
    photos.uploading && 'chờ tải ảnh xong',
    voting && !stopIdsKnown && 'tải lại trang để lấy mã điểm dừng',
    voting && stopIdsKnown && driven.length < orderedStops.length && 'chọn đủ thứ tự robot đã đi',
  ].filter((item): item is string => Boolean(item))
  const ready = missingToSave.length === 0

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!ready || record.isPending) return
    record.mutate({ routeName: route.name, run: {
      routeId: route.routeId, revisionId: route.revisionId, requestId, robotCode, participatingStaffUserId: staffUserId, resultCode,
      allStopsReached, safelyStopped, localizationPassed,
      failureReason: resultCode === 'FAIL' ? failureReason.trim() : null, evidenceNote: evidence.trim(),
      ...(voting ? { traversedStopIds: driven } : {}),
      ...(photos.photos.length ? { evidencePhotoUrls: photos.photos } : {}),
    } }, { onSuccess: onClose })
  }

  return (
    <Modal open size="lg" title={`Chạy thử ${route.name}`} description={`Phiên bản ${route.revisionNumber} · bản đồ ${mapLabelOf(route.mapVersionId) ?? route.mapKey} · ${route.stops.length} điểm dừng. Đạt khi cả ba kiểm tra đều đạt.`} onClose={onClose}
      footer={<div className="flex flex-wrap items-center justify-end gap-2"><SaveBlockedHint id="route-test-missing" missing={missingToSave} /><ComputedResult passed={resultCode === 'PASS'} pending={pending} failed={failedCheckNames({ allStopsReached, safelyStopped, localizationPassed })} /><button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button><button type="submit" form="route-test-form" className={buttonClass('primary')} aria-describedby={ready ? undefined : 'route-test-missing'} disabled={!ready || record.isPending}>{record.isPending ? 'Đang lưu…' : 'Lưu kết quả'}</button></div>}>
      <form id="route-test-form" className="space-y-3.5" onSubmit={submit}>
        <div>
          <ReadyRobotField robots={robots} mapVersionId={route.mapVersionId} map={maps.data?.find(item => item.map.id === route.mapVersionId)?.map} subject="tuyến" returnTo={routeReturnPath(route.revisionId)} />
          {errors.robotCode && <p role="alert" className="mt-1 text-xs text-[#b23e18]">{errors.robotCode}</p>}
        </div>
        <div>
          <label className={labelClass} htmlFor="route-test-staff">Staff đi cùng</label>
          <select title="" id="route-test-staff" className={`${inputClass} mt-1`} required value={staffUserId} disabled={participants.isPending || participants.isError || !participants.data?.length} onChange={event => { setStaffUserId(event.target.value); changed() }}><option value="">Chọn Staff</option>{participants.data?.map(person => <option key={person.userId} value={person.userId}>{person.fullName} · {person.username}</option>)}</select>
          {participants.isPending && <p role="status" className="mt-1 text-sm text-[#64748b]">Đang tải danh sách Staff…</p>}
          {participants.isError && <div role="alert" className="mt-1 text-sm text-[#b23e18]"><p>{errorText(participants.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void participants.refetch()}>Tải lại danh sách Staff</button></div>}
          {participants.data?.length === 0 && <p role="status" className="mt-1 text-sm text-[#b23e18]">Chưa có tài khoản Staff đang hoạt động. Cần một Staff đi cùng để ghi kết quả.</p>}
          {errors.staff && <p role="alert" className="mt-1 text-xs text-[#b23e18]">{errors.staff}</p>}
        </div>
        {route.expectedDurationSeconds ? <p className="text-xs text-[#64748b]">{expectedDurationText(route.expectedDurationSeconds)}</p> : null}
        <RouteChangeSummary route={route} />
        {voting && <DrivenOrderStep route={route} stops={orderedStops} known={stopIdsKnown} driven={driven} onChange={value => { setDriven(value); changed() }} />}
        {shared || route.scheduledTours?.length ? <div role="note" className="rounded-lg border border-[#f0d89f] bg-[#fff8e6] px-3 py-2 text-[13px] text-[#7d5310]">
          {route.scheduledTours?.length ? <p>Bản này có {route.scheduledTours.length} Tour đã lên lịch: {route.scheduledTours.map(tour => `${tour.name} · ${campusShortStamp(tour.scheduledStartAt)}`).join('; ')}.</p> : null}
          {shared && <p>{shared}.</p>}
          {failStopsTours && <p className="mt-1 font-semibold text-[#b23e31]">Các Tour này sẽ không chốt và không bắt đầu được cho tới khi có lần chạy đạt.</p>}
        </div> : null}
        <div className="space-y-2">
          <CheckListHead checks={checks} onChange={() => { setTouched(true); changed() }} />
          {checks.map(check => <CheckRow key={check.label} checked={check.checked} onChange={value => { check.set(value); setTouched(true); changed() }}>{check.label}</CheckRow>)}
          {pending && <NoneChecked reasonId="route-test-reason" onNone={() => { setTouched(true); changed() }} />}
        </div>
        {!pending && resultCode === 'FAIL' && <div><label className={labelClass} htmlFor="route-test-reason">Lý do không đạt</label><p className="mt-0.5 text-xs text-[#64748b]">Staff sẽ thấy lý do này khi sửa tuyến.</p><input id="route-test-reason" className={`${inputClass} mt-1`} required maxLength={1000} value={failureReason} onChange={event => { setFailureReason(event.target.value); changed() }} /></div>}
        <div><label className={labelClass} htmlFor="route-test-evidence">Ghi chú bằng chứng</label><textarea id="route-test-evidence" rows={3} className={`${inputClass} mt-1`} required maxLength={2000} value={evidence} onChange={event => { setEvidence(event.target.value); changed() }} /></div>
        <EvidencePhotoField id="route-test-photos" state={photos} />
        {errors.form && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errors.form}</p>}
        <Notice role="none">{runRuleNote(voting)}</Notice>
      </form>
    </Modal>
  )
}

type ResultPane = 'runs' | 'run' | 'stops'

/**
 * One recorded route on one screen: a summary strip, then the runs, the chosen run and the route's stops side by side.
 * Below xl the three columns become tabs, so a phone shows one at a time instead of one long column.
 */
function RouteResultView({ route, onRecord, onBack }: { route: VersionedRoute; onRecord: () => void; onBack: () => void }) {
  const detail = useRouteRevision(route.routeId, route.revisionId)
  const mapLabelOf = useMapShortLabel()
  const participants = useRouteTestParticipants()
  const [chosenRunId, setChosenRunId] = useState<string | null>(null)
  const [pane, setPane] = useState<ResultPane>('run')
  const top = useRef<HTMLElement>(null)
  // Opened from a row far down the list: start the view at its own top.
  useEffect(() => { top.current?.scrollIntoView?.({ block: 'start' }) }, [])

  const runs = [...(detail.data?.testRuns ?? [])].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
  const run = runs.find(item => item.id === chosenRunId) ?? runs[0]
  const viewed = detail.data ?? route
  const voting = Boolean(viewed.viewerChoosesNextStop)
  const stops = [...viewed.stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const source = resultSource(viewed)
  const shared = sharedResultLine(viewed)
  const missing = viewed.legCoverage?.missingLegs ?? []
  const status = viewed.verificationStatus
  const staffName = (id: string) => participants.data?.find(person => person.userId === id)?.fullName ?? 'Staff không còn hoạt động'
  const saveOf = (item: RouteTestRun) => detail.data?.revisionHistory.find(save => save.revisionId === item.routeRevisionId)
  const shown = (name: ResultPane) => `${pane === name ? 'flex' : 'hidden'} flex-col xl:flex`

  return (
    <section ref={top} aria-label={`Kết quả ${route.name}`} className="scroll-mt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <button type="button" className={`${buttonClass('ghost', 'sm')} -ml-2`} onClick={onBack}><ChevronLeft size={15} aria-hidden="true" />Danh sách tuyến</button>
          <h2 className="mt-1 text-[20px] font-bold text-[#0f172a]">{route.name}</h2>
          <p className="text-[13px] text-[#64748b]">Phiên bản {route.revisionNumber} · bản đồ {mapLabelOf(route.mapVersionId) ?? route.mapKey}</p>
        </div>
        <button type="button" className={buttonClass('primary')} onClick={onRecord}>Ghi lần chạy mới</button>
      </div>

      <dl className={`mt-3 grid overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-xs sm:grid-cols-2 ${voting ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
        <SummaryCell label="Kết quả">
          <ToneBadge tone={status === 'PASS' ? 'ok' : status === 'FAIL' ? 'danger' : 'warn'}>{revisionTone(true, status).label}</ToneBadge>
          {source && <small>Giữ kết quả từ {revisionLabel(source, true)}</small>}
        </SummaryCell>
        <SummaryCell label="Lần chạy gần nhất">
          {runs[0] ? <span className="flex flex-wrap items-center gap-2"><ToneBadge tone={runs[0].resultCode === 'PASS' ? 'ok' : 'danger'}>{runs[0].resultCode === 'PASS' ? 'Đạt' : 'Không đạt'}</ToneBadge>{formatDateTime(runs[0].checkedAt)}</span> : detail.isSuccess ? 'Chưa có lần chạy' : '-'}
          {runs.length > 1 && <small>{runs.length} lần chạy đã ghi</small>}
        </SummaryCell>
        <SummaryCell label="Điểm dừng">
          {stops.length} điểm · dừng {formatMinutesSeconds(viewed.dwellDurationSeconds)}
          <small>{voting ? 'Viewer chọn điểm tiếp theo' : 'Đi theo thứ tự cố định'}</small>
        </SummaryCell>
        {voting && <SummaryCell label="Chặng">
          {viewed.legCoverage ? legCoverageText(viewed.legCoverage) : '-'}
          {missing.length > 0 && <small>Còn thiếu {missing.length} chặng</small>}
        </SummaryCell>}
      </dl>

      <Segmented className="mt-3 xl:hidden" label="Phần đang xem" value={pane} onChange={setPane}
        options={[{ value: 'runs', label: `Lần chạy (${runs.length})` }, { value: 'run', label: 'Chi tiết' }, { value: 'stops', label: 'Điểm dừng' }]} />

      <div className="mt-3 grid gap-3 xl:grid-cols-[250px_minmax(0,1fr)_minmax(300px,0.8fr)]">
        <div className={`${panelClass} ${shown('runs')}`}>
          <PanelHead title="Lịch sử lần chạy" />
          {detail.isPending && <p role="status" className="px-4 py-3 text-sm text-[#64748b]">Đang tải kết quả…</p>}
          {detail.isError && <div role="alert" className="space-y-2 px-4 py-3 text-sm text-[#b23e31]"><p>{errorText(detail.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void detail.refetch()}>Tải lại kết quả</button></div>}
          {detail.isSuccess && !runs.length && <p className="px-4 py-3 text-sm text-[#64748b]">Chưa có lần chạy nào.</p>}
          {runs.length > 0 && <ol className="space-y-1 overflow-y-auto p-2 xl:max-h-[560px]">
            {runs.map(item => {
              const tag = detail.data ? runResultTag(detail.data, item) : null
              const chosen = item.id === run?.id
              return <li key={item.id}><section aria-label={`Lần chạy ${formatDateTime(item.checkedAt)}`}>
                <button type="button" aria-pressed={chosen} onClick={() => { setChosenRunId(item.id); setPane('run') }}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${chosen ? 'border-[#a8cde6] bg-[#f1f8fe]' : 'border-transparent hover:bg-[#f8fafc]'}`}>
                  <span className="flex flex-wrap items-center gap-2"><ToneBadge tone={item.resultCode === 'PASS' ? 'ok' : 'danger'}>{item.resultCode === 'PASS' ? 'Đạt' : 'Không đạt'}</ToneBadge><span className="text-xs text-[#64748b]">{formatDateTime(item.checkedAt)}</span></span>
                  <span className="mt-1 block text-[11.5px] text-[#64748b]">Robot <span className="font-mono">{item.robotCode}</span></span>
                  {tag && <span className="mt-1 block"><ToneBadge tone="info">{tag}</ToneBadge></span>}
                </button>
              </section></li>
            })}
          </ol>}
        </div>

        <div role="region" aria-label="Chi tiết lần chạy" className={`${panelClass} ${shown('run')}`}>
          <PanelHead title={run ? `Lần chạy ${formatDateTime(run.checkedAt)}` : 'Chi tiết lần chạy'} />
          {!run ? <p className="px-4 py-3 text-sm text-[#64748b]">{detail.isPending ? 'Đang tải…' : 'Chưa có lần chạy để xem.'}</p> : <div className="space-y-2.5 px-4 py-3 text-[13px] text-[#334155]">
            <p className="text-xs text-[#64748b]">Robot <span className="font-mono">{run.robotCode}</span> · Staff đi cùng: {staffName(run.participatingStaffUserId)}</p>
            <ul className="flex flex-wrap gap-1.5">{([['Đi đủ các điểm dừng', run.allStopsReached], ['Dừng an toàn', run.safelyStopped], ['Định vị', run.localizationPassed]] as const).map(([label, passed]) =>
              <li key={label} className="flex items-center gap-1.5 rounded-lg border border-[#eef1f4] px-2.5 py-1.5 text-xs">{passed ? <CircleCheck size={14} className="shrink-0 text-[#1f7a55]" aria-hidden="true" /> : <CircleX size={14} className="shrink-0 text-[#b23e31]" aria-hidden="true" />}{passed ? 'Đạt' : 'Không đạt'}: {label}</li>)}</ul>
            {run.resultCode === 'FAIL' && failedCheckNames(run).length > 0 && <p className="text-xs text-[#b23e31]">Không đạt ở: {failedCheckNames(run).join(', ')}</p>}
            {run.routeRevisionId !== route.revisionId && <OtherRevisionLine save={saveOf(run)} samePath={runOnPath(viewed, run)} />}
            {run.traversedStopIds?.length ? <RunDrivenOrder route={viewed} run={run} /> : null}
            {run.failureReason && <p><span className="font-medium">Lý do:</span> {run.failureReason}</p>}
            <p className="whitespace-pre-wrap"><span className="font-medium">Bằng chứng:</span> {run.evidenceNote}</p>
            <EvidencePhotoList urls={run.evidencePhotoUrls} />
          </div>}
        </div>

        <div role="region" aria-label="Điểm dừng của tuyến" className={`${panelClass} ${shown('stops')}`}>
          <PanelHead title="Điểm dừng" />
          <ol className="px-4 py-3">
            {['Bắt đầu', ...stops.map(stop => stop.name), 'Kết thúc'].map((name, index, all) => {
              const end = index === 0 || index === all.length - 1
              return <li key={`${index}-${name}`} className="relative flex min-h-9 items-center gap-3 text-[13px]">
                {index < all.length - 1 && <span aria-hidden="true" className="absolute top-1/2 left-[11px] h-full w-px bg-[#d9e9f5]" />}
                <span aria-hidden="true" className={`relative grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${end ? 'bg-[#eef2f6] text-[#64748b]' : 'border border-[#a8cde6] bg-white text-[#285c7d]'}`}>{end ? '' : index}</span>
                <span className={end ? 'text-[#64748b]' : 'font-medium text-[#0f172a]'}>{name}</span>
                {voting && index === 1 && <span className="text-[11.5px] text-[#64748b]">điểm cố định</span>}
              </li>
            })}
          </ol>
          {voting && missing.length > 0 && <div className="border-t border-[#f1f5f9] px-4 py-3">
            <p className="text-[13px] font-semibold text-[#0f172a]">Chặng còn thiếu</p>
            <ul className="mt-1.5 space-y-1 text-xs">{missing.map(leg => <li key={`${leg.fromStopId}-${leg.toStopId}`} className="rounded-lg bg-[#fff8e6] px-2.5 py-1.5 text-[#7d5310]">{legText(leg)}</li>)}</ul>
          </div>}
          {shared && <div className="border-t border-[#f1f5f9] px-4 py-3"><Notice role="none" tone="warn">{shared}.</Notice></div>}
        </div>
      </div>
    </section>
  )
}

/** One figure of the result strip: a label, a value, and an optional quieter line under it. */
function SummaryCell({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex flex-col gap-1 border-b border-[#f1f5f9] px-4 py-3 sm:border-r">
    <dt className="text-xs font-medium text-[#64748b]">{label}</dt>
    <dd className="flex flex-col items-start gap-1 text-[14px] font-semibold text-[#0f172a] [&>small]:text-[11.5px] [&>small]:font-normal [&>small]:text-[#64748b]">{children}</dd>
  </div>
}

/** "Bắt đầu → A → C → B → Kết thúc" for a recorded or chosen order of revision stop ids. */
function drivenText(route: Pick<VersionedRoute, 'stops'>, ids: string[]) {
  const name = (id: string) => route.stops.find(stop => stop.id === id)?.name ?? 'POI'
  return ['Bắt đầu', ...ids.map(name), 'Kết thúc'].join(' → ')
}

/**
 * A run names the stops of the revision it was recorded on (4.2): the server's traversedStops when sent, else that
 * revision's stops; until it loads, or if it cannot, the viewed revision's names are used where ids match.
 */
function RunDrivenOrder({ route, run }: { route: VersionedRoute; run: RouteTestRun }) {
  const own = run.routeRevisionId === route.revisionId
  // The server names the steps itself (traversedStops); an older server needs the run's revision read.
  const named = run.traversedStops?.length ? run.traversedStops : null
  const recordedOn = usePreviousRevision(route.routeId, own || named ? undefined : run.routeRevisionId)
  if (named) return <p className="mt-1 text-xs text-[#334155]">Thứ tự đã đi: {['Bắt đầu', ...named.map(step => step.name), 'Kết thúc'].join(' → ')}</p>
  return <p className="mt-1 text-xs text-[#334155]">Thứ tự đã đi: {drivenText(own ? route : recordedOn.data ?? route, run.traversedStopIds ?? [])}</p>
}

/** A run recorded on another revision: which one, and whether its path is this one's (the read lists every run). */
function OtherRevisionLine({ save, samePath }: { save?: { revisionNumber: number; createdAt: string }; samePath: boolean }) {
  const where = save ? `Ghi trên ${revisionLabel(save, true)}` : 'Ghi trên một phiên bản khác'
  return <p className="mt-1 text-xs text-[#64748b]">{samePath ? `${where}, cùng đường đi nên tính cho bản này.` : `${where}, đường đi khác nên không tính cho bản này.`}</p>
}

/**
 * ADR-0065: the order the robot drove on a route where Viewers choose the next stop, as a numbered list from Bắt đầu to
 * Kết thúc. The first POI is fixed; each button adds the POI the robot went to next, and a POI picked in the wrong
 * place moves up or down. Nothing is filled in ahead: the order is what was driven, so it is picked, not assumed.
 * The legs still to cover come from the server.
 */
function DrivenOrderStep({ route, stops, known, driven, onChange }: {
  route: VersionedRoute; stops: VersionedRoute['stops']; known: boolean; driven: string[]; onChange: (value: string[]) => void
}) {
  const missing = missingLegsText(route.legCoverage)
  const remaining = stops.filter(stop => stop.id && !driven.includes(stop.id))
  const nameOf = (id: string) => stops.find(stop => stop.id === id)?.name ?? 'POI'
  const move = (index: number, by: -1 | 1) => {
    const next = [...driven]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    onChange(next)
  }
  const marker = 'grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold tabular-nums'
  const iconButton = `${buttonClass('ghost', 'sm')} !min-h-7 !px-1.5 disabled:opacity-35`
  const end = 'flex items-center gap-2.5 bg-[#f8fafc] px-3 py-2 text-[12.5px] text-[#64748b]'
  return <fieldset className="space-y-2.5 rounded-lg border border-[#e2e8f0] p-3">
    <legend className="px-1 text-[13px] font-semibold text-[#0f172a]">Thứ tự robot đã đi</legend>
    <p className="text-xs text-[#64748b]">Tuyến này cho Viewer chọn điểm tiếp theo. POI đầu là điểm cố định; bấm các POI theo đúng thứ tự robot đã tới trong lần chạy này, bấm nhầm thì đổi chỗ bằng nút lên, xuống.</p>
    {route.legCoverage && <p className="text-xs text-[#334155]">{legCoverageText(route.legCoverage)}{missing ? '. ' + missing : '.'}</p>}
    {!known ? <p role="alert" className="text-xs text-[#b23e18]">Máy chủ chưa trả mã điểm dừng nên chưa ghi được thứ tự. Tải lại trang rồi thử lại.</p> : <>
      <ol aria-label="Thứ tự đã chọn" className="divide-y divide-[#eef1f4] overflow-hidden rounded-lg border border-[#e2e8f0]">
        <li className={end}><span className={`${marker} border border-[#e2e8f0] bg-white`} aria-hidden="true" />Bắt đầu</li>
        {driven.map((id, index) => <li key={id} className="flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-[#0f172a]">
          <span className={`${marker} bg-[#f1f8fe] text-[#285c7d]`}>{index + 1}</span>
          <span className="min-w-0 flex-1 font-medium">{nameOf(id)}</span>
          {index === 0 ? <small className="text-[11.5px] text-[#64748b]">Điểm đầu, cố định</small> : <span className="flex items-center gap-0.5">
            <button type="button" className={iconButton} aria-label={`Đưa ${nameOf(id)} lên`} disabled={index === 1} onClick={() => move(index, -1)}><ArrowUp size={14} aria-hidden="true" /></button>
            <button type="button" className={iconButton} aria-label={`Đưa ${nameOf(id)} xuống`} disabled={index === driven.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} aria-hidden="true" /></button>
            <button type="button" className={iconButton} aria-label={`Bỏ ${nameOf(id)}`} onClick={() => onChange(driven.filter(item => item !== id))}><X size={14} aria-hidden="true" /></button>
          </span>}
        </li>)}
        {remaining.length
          ? <li className={end}><span className={`${marker} border border-dashed border-[#cbd5e1]`} aria-hidden="true" />Còn {remaining.length} điểm chưa chọn</li>
          : <li className={end}><span className={`${marker} border border-[#e2e8f0] bg-white`} aria-hidden="true" />Kết thúc</li>}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {remaining.map(stop => <button key={stop.id} type="button" className={buttonClass('secondary', 'sm')} onClick={() => onChange([...driven, stop.id!])}>Tiếp theo: {stop.name}</button>)}
        {driven.length > 1 && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => onChange(driven.slice(0, 1))}>Chọn lại</button>}
      </div>
    </>}
  </fieldset>
}

/**
 * B4: how this save differs from the save before it, so Technical sees whether the path changed. The server decides
 * the applied result; this only says what to look at on the robot.
 */
function RouteChangeSummary({ route }: { route: VersionedRoute }) {
  const detail = useRouteRevision(route.routeId, route.revisionId)
  const before = [...(detail.data?.revisionHistory ?? [])].filter(item => item.revisionNumber < route.revisionNumber)
    .sort((a, b) => b.revisionNumber - a.revisionNumber)[0]
  const previous = usePreviousRevision(route.routeId, before?.revisionId)
  if (!before) return null
  if (!previous.data) return previous.isError ? <p className="text-xs text-[#64748b]">Không tải được phiên bản trước để so sánh.</p> : null
  const current = detail.data ?? route
  const { changes, pathChanged } = routeChanges(previous.data, current)
  return <p className="text-xs text-[#334155]"><span className="font-medium">So với {revisionLabel(before, true)}:</span>{' '}
    {routeChangeText(changes, pathChanged, current.verificationStatus === 'PASS')}</p>
}
