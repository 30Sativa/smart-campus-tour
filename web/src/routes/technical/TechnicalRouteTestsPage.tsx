import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowRight, Check, ChevronLeft, CircleCheck, CircleX, FilePenLine, Hourglass, LoaderCircle, MapPin, Route as RouteIcon, X, type LucideIcon } from 'lucide-react'
import { PageHeader, PanelHead, SearchField, Segmented, panelClass } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { RERUN_NEEDED, RESULT_KEPT, appliedFail, appliedRun, failedCheckNames, legCoverageText, legText, missingLegsText, resultSource, revisionLabel, revisionTone, routeChangeText, routeChanges, runOnPath, runResultTag, runRuleNote, sharedResultLine } from '../../features/administration/routes/route-messages'
import { campusShortStamp } from '../../components/ui/campus-time'
import type { RouteTestRun, VersionedRoute } from '../../features/administration/routes/versioned-api'
import { AreaSelect, type AreaOption } from '../../features/technical/AreaSelect'
import { classifyMapAreas } from '../../features/technical/map-area-visibility'
import { RouteRerunSection } from '../../features/technical/RouteRerunSection'
import { RouteRobotTestPanel } from '../../features/technical/RouteRobotTestPanel'
import { EvidencePhotoList } from '../../features/technical/EvidencePhotos'
import { SlidingSwitch, TechnicalPage } from '../../features/technical/TechnicalUi'
import { formatDateTime, formatMinutesSeconds } from '../../components/ui/date-time'
import { usePreviousRevision, useRouteLegEvidence, useRouteRevision, useRouteTestParticipants, useRouteTestQueue, useSubmittedRoutes } from '../../features/technical/technical-hooks'
import { Notice } from '../../components/ui/Notice'
import { usePageTitle } from '../../components/ui/use-page-title'
import { errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import { areaLabel } from '../../features/maps/map-labels'
import { useAllMapVersions, useDuplicateAreaNames, useMapShortLabel } from '../../features/maps/hooks'

type RouteFilter = 'pending' | 'passed' | 'failed' | 'returned'
type RouteRow = { route: VersionedRoute; filter: RouteFilter }
type ViewingRoute = { routeId: string; revisionId: string; seed?: VersionedRoute; openLatest: boolean }

const filterText: Record<RouteFilter, { title: string; empty: string }> = {
  pending: { title: 'Tuyến chờ chạy thử', empty: 'Chưa có tuyến chờ chạy thử' },
  passed: { title: 'Tuyến đã đạt', empty: 'Chưa có tuyến chạy thử đạt' },
  failed: { title: 'Tuyến không đạt', empty: 'Chưa có tuyến chạy thử không đạt' },
  returned: { title: 'Tuyến bị trả lại', empty: 'Chưa có tuyến bị trả lại cho Staff' },
}

// Bare marks, no ring around them: an hourglass, a tick, a cross and a page to correct read apart without their colour.
const routeFilters: { id: RouteFilter; label: string; icon: LucideIcon; tint: string }[] = [
  { id: 'pending', label: 'Chờ chạy thử', icon: Hourglass, tint: 'bg-amber-50 text-amber-800' },
  { id: 'passed', label: 'Đã đạt', icon: Check, tint: 'bg-emerald-50 text-emerald-800' },
  { id: 'failed', label: 'Không đạt', icon: X, tint: 'bg-rose-50 text-rose-800' },
  { id: 'returned', label: 'Bị trả lại', icon: FilePenLine, tint: 'bg-slate-100 text-slate-700' },
]

/**
 * The detail scrolls itself into view when opened. Its scroll margin clears the sticky console header (about 90 px),
 * which otherwise covers the "Danh sách tuyến" back button and the route name.
 */
const DETAIL_TOP = 'scroll-mt-28'

function RouteFilterTile({ label, value, hint, icon: Icon, tint, pressed, dot, onClick }: {
  label: string; value: string | number; hint?: string; icon: LucideIcon; tint: string
  pressed: boolean; dot?: boolean; onClick: () => void
}) {
  return (
    <button type="button" aria-label={`${label}: ${value}`} aria-pressed={pressed} onClick={onClick}
      className={`relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-1.5 gap-y-1 rounded-xl border px-1.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 sm:content-center sm:gap-x-2 sm:gap-y-0.5 sm:px-2.5 sm:py-2.5 lg:gap-x-3 lg:px-3.5 ${pressed ? 'border-[#518aab] bg-[#f2f9fd] ring-1 ring-inset ring-[#518aab]' : 'border-[#dbe5ee] bg-white hover:border-[#83b0cb] hover:bg-[#f8fbfd]'}`}>
      <span className={`grid size-6 place-items-center rounded-md sm:row-span-2 sm:size-8 sm:rounded-lg lg:size-9 lg:rounded-xl ${tint}`}><Icon className="size-4 sm:size-[18px]" strokeWidth={2.25} aria-hidden="true" /></span>
      <span className={`contents sm:flex sm:min-w-0 sm:flex-nowrap sm:items-baseline sm:gap-x-1.5 lg:gap-x-2 ${dot ? 'lg:pr-4' : ''}`}>
        <span className={`text-lg leading-none font-bold tabular-nums text-[#122a40] sm:text-[22px] ${dot ? 'max-sm:pr-2' : ''}`}>{value}</span>
        <span className="col-span-2 line-clamp-2 text-[11px] leading-tight font-semibold text-[#233c54] sm:block sm:truncate sm:text-xs lg:text-sm" title={label}>{label}</span>
      </span>
      {dot && <span data-testid="stat-dot" aria-hidden="true" className="absolute top-2 right-2 size-1.5 rounded-full bg-[#d14343] lg:top-3 lg:right-3 lg:size-2" />}
      {hint && <span className="hidden truncate text-xs text-[#516477] sm:col-start-2 sm:block" title={hint}>{hint}</span>}
    </button>
  )
}

function toRows(queue: VersionedRoute[], routes: VersionedRoute[]): RouteRow[] {
  // A save carrying the result of its path is not waiting for a first run (ADR-0023 addendum); an older server still
  // lists it in the queue, so it is left out here too and shows in the passed or failed list.
  // ADR-0102: a returned revision waits for Staff, not for a run; it is listed from the catalog under Bị trả lại.
  const waiting = queue.filter(route => !['PASS', 'FAIL', 'RETURNED'].includes(route.verificationStatus))
  const queued = new Set(waiting.map(route => route.revisionId))
  const recorded: Record<string, RouteFilter> = { PASS: 'passed', FAIL: 'failed', RETURNED: 'returned' }
  return [
    ...waiting.map(route => ({ route, filter: 'pending' as const })),
    ...routes.flatMap(route => {
      const filter: RouteFilter | undefined = recorded[route.verificationStatus]
      return !queued.has(route.revisionId) && filter ? [{ route, filter }] : []
    }),
  ]
}

/** A table cell that is a plain block of a card below md. */
const cellClass = `${tdClass} @max-[790px]:block @max-[790px]:p-0`

/** Search folds case and Vietnamese marks, so "thu vien" finds "Thư viện". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()

/** The newest run that counts for this revision's path; a run on another path says nothing about this one. */
function latestRunOnPath(route: VersionedRoute) {
  return [...(route.testRuns ?? [])].filter(run => runOnPath(route, run)).sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0]
}

/** Sort key for the list: the latest run on this path, else when this revision was saved. */
function newestAt(route: VersionedRoute) {
  const at = latestRunOnPath(route)?.checkedAt ?? route.revisionHistory?.find(item => item.revisionId === route.revisionId)?.createdAt
  return at ? Date.parse(at) || 0 : 0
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
    returned: of('returned').length ? 'Chờ Staff sửa' : 'Không có tuyến bị trả lại',
  }
}

/** "4/4 chặng": the legs a voting route has driven, from the server's count. */
const legCount = (route: VersionedRoute) => route.legCoverage ? `${route.legCoverage.coveredCount}/${route.legCoverage.requiredCount} chặng` : null

/**
 * "Kết quả": the route's state as one badge and at most a short line under it. The table's title already says what the
 * filter means and the badge beside the name says a route is retired, so neither is repeated here; long reasons are
 * cut to one line with the whole text on hover and in the result view.
 */
function RouteResult({ route, filter, hasRun }: { route: VersionedRoute; filter: RouteFilter; hasRun: boolean }) {
  const retired = route.isActive === false
  const tone = retired ? 'muted' : filter === 'passed' ? 'ok' : filter === 'failed' || filter === 'returned' ? 'danger' : 'warn'
  const sub = 'mt-1 max-w-[16rem] truncate text-xs text-[#64748b]'
  const lines: { text: string; title?: string; danger?: boolean }[] = []
  const legs = legCount(route)
  if (filter === 'passed') {
    const source = resultSource(route)
    if (legs) lines.push({ text: legs })
    if (source) lines.push({ text: `Giữ kết quả từ ${revisionLabel(source, true)}` })
  } else if (filter === 'returned') {
    if (route.returnReason) lines.push({ text: `Lý do: ${route.returnReason}`, danger: true })
  } else if (filter === 'failed') {
    const reason = appliedFail(route)?.failureReason
    if (reason) lines.push({ text: reason, title: `Lần gần nhất không đạt: ${reason}`, danger: true })
  } else if (legs) {
    lines.push({ text: legs, title: missingLegsText(route.legCoverage) ?? undefined })
  } else if (!hasRun) {
    lines.push({ text: 'Chưa chạy lần nào' })
  }
  return <>
    <ToneBadge tone={tone}>{revisionTone(true, route.verificationStatus).label}</ToneBadge>
    {lines.map(line => <p key={line.text} className={`${sub} ${line.danger ? 'text-[#b23e31]' : ''}`} title={line.title ?? line.text}>{line.text}</p>)}
  </>
}

/**
 * Whole-route verification: the figure strip filters one table; a route opens in the page, where the robot runs the
 * exact submitted revision and the server measures each arrival. Manual records from before stay listed read-only.
 */
export default function TechnicalRouteTestsPage() {
  const queue = useRouteTestQueue()
  const allMaps = useAllMapVersions()
  const duplicates = useDuplicateAreaNames(allMaps.data)
  const visibility = useMemo(() => classifyMapAreas(allMaps.data), [allMaps.data])
  const mapLabelOf = useMapShortLabel()
  const routes = useSubmittedRoutes()
  // The page opens on the routes that passed; routes still to run are flagged by a red dot on their figure.
  const [filter, setFilter] = useState<RouteFilter>('passed')
  const [areaScope, setAreaScope] = useState<'active' | 'retired'>('active')
  const [selectedArea, setSelectedArea] = useState<string>('all')
  const [search, setSearch] = useState('')
  // Holds the route itself: a run moves it between lists, and the open route may not unmount when it does.
  const [searchParams, setSearchParams] = useSearchParams()
  const [viewing, setViewing] = useState<ViewingRoute | null>(() => {
    const paramRouteId = searchParams.get('routeId')
    const paramRevisionId = searchParams.get('revisionId')
    return paramRouteId && paramRevisionId ? { routeId: paramRouteId, revisionId: paramRevisionId, openLatest: false } : null
  })
  // `?route=<revisionId>` is where the robot and POI pages send someone back to: it reopens that revision.
  const [linkedRoute, setLinkedRoute] = useState(() => searchParams.get('route'))
  useEffect(() => {
    if (searchParams.has('route') || searchParams.has('routeId') || searchParams.has('revisionId')) {
      setSearchParams(current => {
        const next = new URLSearchParams(current)
        next.delete('route')
        next.delete('routeId')
        next.delete('revisionId')
        return next
      }, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const allRows = useMemo(() => toRows(queue.data ?? [], routes.data?.data ?? []), [queue.data, routes.data])
  const latestByRouteId = useMemo(() => {
    const map = new Map<string, VersionedRoute>()
    for (const item of [...(routes.data?.data ?? []), ...(queue.data ?? [])]) {
      const existing = map.get(item.routeId)
      if (!existing || item.revisionNumber > existing.revisionNumber) map.set(item.routeId, item)
    }
    return map
  }, [routes.data, queue.data])
  const openFromList = (route: VersionedRoute) => {
    const latest = latestByRouteId.get(route.routeId)
    const target = latest && latest.revisionNumber > route.revisionNumber ? latest : route
    setViewing({ routeId: target.routeId, revisionId: target.revisionId, seed: target, openLatest: true })
  }
  // Opened once both lists are in, then held like any other dialog so a save does not unmount it.
  if (linkedRoute && queue.isSuccess && !routes.isPending) {
    const row = allRows.find(item => item.route.revisionId === linkedRoute)
    setLinkedRoute(null)
    if (row) {
      if (visibility.isRetiredAreaTarget(row.route.mapVersionId, row.route.mapKey)) setAreaScope('retired')
      setViewing({ routeId: row.route.routeId, revisionId: row.route.revisionId, seed: row.route, openLatest: false })
    }
  }
  const scopeRows = useMemo(
    () => allRows.filter(row => areaScope === 'retired'
      ? visibility.isRetiredAreaTarget(row.route.mapVersionId, row.route.mapKey)
      : !visibility.isRetiredAreaTarget(row.route.mapVersionId, row.route.mapKey)),
    [allRows, areaScope, visibility],
  )
  const areaKeysInScope = useMemo(
    () => areaScope === 'active' ? [...visibility.activeAreaKeys] : [...visibility.retiredAreaKeys],
    [areaScope, visibility],
  )
  const areaOptions = useMemo<AreaOption[]>(() => {
    if (!areaKeysInScope.length) return []
    const areas: AreaOption[] = areaKeysInScope.map(areaKey => {
      const meta = visibility.areaMeta(areaKey)
      const label = meta ? areaLabel(meta.areaName, areaKey, duplicates) : areaKey
      const pending = areaScope === 'active'
        ? scopeRows.filter(row => row.filter === 'pending' && row.route.isActive !== false && visibility.areaKeyOf(row.route.mapVersionId, row.route.mapKey) === areaKey).length
        : 0
      return { id: areaKey, label, pending }
    }).sort((a, b) => a.label.localeCompare(b.label, 'vi'))
    return [
      { id: 'all', label: 'Tất cả khu', pending: areaScope === 'active' ? scopeRows.filter(row => row.filter === 'pending' && row.route.isActive !== false).length : 0 },
      ...areas,
    ]
  }, [areaKeysInScope, visibility, duplicates, areaScope, scopeRows])
  const effectiveArea = areaOptions.some(area => area.id === selectedArea) ? selectedArea : 'all'
  const rows = useMemo(
    () => effectiveArea === 'all' ? scopeRows : scopeRows.filter(row => visibility.areaKeyOf(row.route.mapVersionId, row.route.mapKey) === effectiveArea),
    [effectiveArea, scopeRows, visibility],
  )
  /** The area alone, without the map version the result view prints; the map's own name until the map list is in. */
  const areaOf = (route: VersionedRoute) => {
    const areaKey = visibility.areaKeyOf(route.mapVersionId, route.mapKey)
    const meta = areaKey ? visibility.areaMeta(areaKey) : undefined
    return meta && areaKey ? areaLabel(meta.areaName, areaKey, duplicates) : mapLabelOf(route.mapVersionId) ?? route.mapKey
  }
  const needle = fold(search.trim())
  // A route Staff stopped using stays listed with its result, below the routes still in use; within each, newest first.
  const inFilter = rows.filter(row => row.filter === filter).sort((a, b) =>
    Number(a.route.isActive === false) - Number(b.route.isActive === false) || newestAt(b.route) - newestAt(a.route))
  const visible = needle ? inFilter.filter(({ route }) => fold(`${route.name} ${mapLabelOf(route.mapVersionId) ?? route.mapKey}`).includes(needle)) : inFilter
  const count = (value: RouteFilter) => rows.filter(row => row.filter === value).length
  const recordedCount = (value: RouteFilter) => routes.isPending ? '…' : routes.isError ? '-' : count(value)
  const hints = tileHints(rows)
  // A route Staff stopped using or a retired area needs no run, so it raises no dot.
  const needsRun = areaScope === 'active' && rows.some(row => row.filter === 'pending' && row.route.isActive !== false)
  const retiredAreaCount = visibility.retiredAreaKeys.size

  return (
    <TechnicalPage>
      {viewing ? (
        <RouteResultView
          key={viewing.revisionId}
          routeId={viewing.routeId}
          revisionId={viewing.revisionId}
          seed={viewing.seed}
          openLatest={viewing.openLatest}
          isRetiredArea={visibility.isRetiredAreaTarget}
          onSelectRevision={nextRevisionId => setViewing({ routeId: viewing.routeId, revisionId: nextRevisionId, openLatest: false })}
          onBack={() => setViewing(null)}
        />
      ) : <>
      <PageHeader eyebrow="Chuẩn bị" title="Chạy thử tuyến" description="Chọn một tuyến để chạy thử bằng robot hoặc xem kết quả đã ghi." />
      <div className="space-y-4">
      {!queue.isPending && !queue.error && (
        <div>
          <section aria-label="Lọc tuyến theo kết quả chạy thử" className="grid grid-cols-4 gap-2 sm:gap-3">
            {routeFilters.map(({ id, ...tile }) => <RouteFilterTile key={id} {...tile}
              value={id === 'pending' ? count(id) : recordedCount(id)}
              hint={id === 'pending' || routes.isSuccess ? hints[id] : undefined}
              dot={id === 'pending' && needsRun} pressed={filter === id} onClick={() => setFilter(id)} />)}
          </section>
          {/* Đã đạt and Không đạt count the catalog, so its failure is shown under the figures whatever the filter. */}
          {routes.isError && <Notice tone="danger" className="mt-2" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void routes.refetch()}>Tải lại</button>}>Chưa tải được số tuyến đã đạt và không đạt.</Notice>}
        </div>
      )}

      {areaScope === 'active' && <RouteRerunSection onOpen={openFromList} />}

      <section className={`${panelClass} @container`} aria-label="Danh sách kiểm chứng tuyến">
        <PanelHead title={filterText[filter].title}
          description={queue.isSuccess ? `${visible.length} tuyến${needle ? ` khớp "${search.trim()}"` : ''}` : undefined} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#e6eef4] px-4 py-3">
          {areaOptions.length > 0 && <AreaSelect id="route-area" label="Khu vực" pendingLabel="chờ chạy thử" areas={areaOptions} value={effectiveArea} onChange={setSelectedArea} />}
          <SlidingSwitch label="Lọc khu vực theo tình trạng sử dụng" value={areaScope} onChange={next => { setAreaScope(next); setSelectedArea('all') }}
            options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: retiredAreaCount > 0 ? `Đã ngừng (${retiredAreaCount})` : 'Đã ngừng' }]} />
          <SearchField className="w-full sm:ml-auto sm:w-64" value={search} onChange={setSearch} label="Tìm tuyến hoặc bản đồ" placeholder="Tìm tuyến hoặc bản đồ" />
          {areaScope === 'retired' && <Notice role="status" tone="info" className="w-full">Khu vực đã ngừng sử dụng — chỉ đọc, không chạy thử tuyến.</Notice>}
        </div>
        {queue.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#64748b]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p> : queue.error ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(queue.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void queue.refetch()}>Tải lại danh sách chờ</button></div> : <>
          <div className="relative overflow-x-auto">
            <table className="w-full text-left @max-[790px]:block">
              <thead className="border-b border-[#e2e8f0] @max-[790px]:hidden"><tr><th className={thClass}>Tuyến</th><th className={thClass}>Kết quả</th><th className={thClass}>Lần chạy gần nhất</th><th className={thClass}><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody className="divide-y divide-[#eef1f4] @max-[790px]:block">
                {visible.map(({ route, filter: rowFilter }) => {
                  const shared = sharedResultLine(route)
                  const retired = route.isActive === false
                  const last = latestRunOnPath(route)
                  const area = areaOf(route)
                  return <tr key={route.revisionId} className={`${rowClass} align-top @max-[790px]:grid @max-[790px]:grid-cols-[minmax(0,1fr)_auto] @max-[790px]:gap-x-3 @max-[790px]:gap-y-2 @max-[790px]:px-4 @max-[790px]:py-4`}>
                  <td className={`${cellClass} @max-[790px]:col-span-2`}>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[#eaf4fa] text-[#2d719e]"><RouteIcon size={17} aria-hidden="true" /></span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold break-words text-[#0f172a]">{route.name}</span>
                          {retired && <ToneBadge tone="muted">Đã ngừng sử dụng</ToneBadge>}
                        </p>
                        {/* Only what tells routes apart; revision, map version, order and dwell are in the result view. */}
                        <p className="mt-0.5 flex text-xs text-[#64748b]">
                          <span className="line-clamp-1 min-w-0 [overflow-wrap:anywhere]" title={area}>{area}</span>
                          <span className="shrink-0 whitespace-pre"> · {route.stops.length} điểm</span>
                        </p>
                        {shared && <p className="mt-0.5 max-w-md text-[11.5px] text-[#8a5a06]">{shared}</p>}
                      </div>
                    </div>
                  </td>
                  <td className={cellClass}><RouteResult route={route} filter={rowFilter} hasRun={Boolean(last)} /></td>
                  <td className={`${cellClass} text-[13px] text-[#0f172a] @max-[790px]:order-4 @max-[790px]:col-span-2 @max-[790px]:text-xs`}><span className="hidden text-[#64748b] @max-[790px]:inline">Lần chạy gần nhất: </span>{last ? <>{campusShortStamp(last.checkedAt)}<small className="block text-[11.5px] text-[#64748b] @max-[790px]:ml-1 @max-[790px]:inline">{last.checkedByName ?? last.participatingStaffName ?? last.robotCode}</small></> : <span className="text-[#64748b]">Chưa có</span>}</td>
                  <td className={`${cellClass} text-right`}>{rowFilter === 'pending' && areaScope === 'active'
                    ? <button type="button" className={buttonClass(retired ? 'secondary' : 'primary', 'sm')} aria-label={`Chạy thử ${route.name}`} onClick={() => openFromList(route)}>Chạy thử<ArrowRight size={14} aria-hidden="true" /></button>
                    : <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`Xem kết quả ${route.name}`} onClick={() => openFromList(route)}>Xem kết quả<ArrowRight size={14} aria-hidden="true" /></button>}</td>
                </tr>
                })}
                {!visible.length && <tr className="@max-[790px]:block"><td colSpan={4} className="@max-[790px]:block"><EmptyState variant="empty" title={needle && inFilter.length ? `Không có tuyến khớp "${search.trim()}"` : filterText[filter].empty} /></td></tr>}
              </tbody>
            </table>
          </div>
        </>}
      </section>

      {/* Read once, then in the way: the two rules fold under one line. */}
      <details className="rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-[13px] text-[#475569]">
        <summary className="cursor-pointer font-semibold text-[#1d4ed8]">Khi nào phải chạy thử lại?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li><b className="text-[#0f172a]">{RERUN_NEEDED.lead}</b>{RERUN_NEEDED.rest}</li>
          <li><b className="text-[#0f172a]">{RESULT_KEPT.lead}</b>{RESULT_KEPT.rest}</li>
        </ul>
      </details>
      </div>
      </>}
    </TechnicalPage>
  )
}

type ResultPane = 'runs' | 'run' | 'stops'

/**
 * One recorded route on one screen. A route that passed reads as a result sheet: the conclusion in words, the figures
 * behind it, the journey the robot drove, then the runs and the chosen run's evidence. A route still waiting or failed
 * keeps the three columns of runs, the chosen run and the route's stops.
 * Below xl the columns become tabs, so a phone shows one at a time instead of one long column.
 */
function RouteResultView({ routeId, revisionId, seed, openLatest, isRetiredArea, onSelectRevision, onBack }: {
  routeId: string
  revisionId: string
  seed?: VersionedRoute
  openLatest: boolean
  isRetiredArea: (mapVersionId: string, mapKey: string) => boolean
  onSelectRevision: (revisionId: string) => void
  onBack: () => void
}) {
  usePageTitle('Chạy thử tuyến')
  const detail = useRouteRevision(routeId, revisionId)
  const mapLabelOf = useMapShortLabel()
  const participants = useRouteTestParticipants()
  const [chosenRunId, setChosenRunId] = useState<string | null>(null)
  const [pane, setPane] = useState<ResultPane>('run')
  const top = useRef<HTMLElement>(null)
  const resolvedLatest = useRef(false)
  // Opened from a row far down the list: start the view at its own top, below the sticky console header (DETAIL_TOP).
  useEffect(() => { top.current?.scrollIntoView?.({ block: 'start' }) }, [])

  useEffect(() => {
    if (!openLatest || resolvedLatest.current || !detail.data) return
    resolvedLatest.current = true
    const latest = detail.data.revisionHistory.reduce<VersionedRoute['revisionHistory'][number] | null>(
      (best, item) => (!best || item.revisionNumber > best.revisionNumber ? item : best),
      null,
    )
    if (latest && latest.revisionId !== detail.data.revisionId && latest.revisionNumber > detail.data.revisionNumber) {
      onSelectRevision(latest.revisionId)
    }
  }, [openLatest, detail.data, onSelectRevision])

  if (!detail.data && !seed) {
    return (
      <section ref={top} className={DETAIL_TOP}>
        <button type="button" className={`${buttonClass('ghost', 'sm')} -ml-2`} onClick={onBack}><ChevronLeft size={15} aria-hidden="true" />Danh sách tuyến</button>
        {detail.isError
          ? <Notice tone="danger" className="mt-3" action={<button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void detail.refetch()}>Thử lại</button>}>{errorText(detail.error)}</Notice>
          : <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-[#dce7ef] bg-white px-4 py-10 text-[13px] font-semibold text-[#64748b]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p>}
      </section>
    )
  }

  const viewed = detail.data ?? seed!
  const readOnly = isRetiredArea(viewed.mapVersionId, viewed.mapKey)
  const latestRevision = viewed.revisionHistory.reduce<VersionedRoute['revisionHistory'][number] | null>(
    (best, item) => (!best || item.revisionNumber > best.revisionNumber ? item : best),
    null,
  )
  const isOlderRevision = Boolean(
    latestRevision &&
    latestRevision.revisionId !== viewed.revisionId &&
    latestRevision.revisionNumber > viewed.revisionNumber,
  )
  const runs = [...(detail.data?.testRuns ?? [])].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
  const run = runs.find(item => item.id === chosenRunId) ?? runs[0]
  const voting = Boolean(viewed.viewerChoosesNextStop)
  const stops = [...viewed.stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const source = resultSource(viewed)
  const shared = sharedResultLine(viewed)
  const missing = viewed.legCoverage?.missingLegs ?? []
  const status = viewed.verificationStatus
  const staffName = (id: string) => participants.data?.find(person => person.userId === id)?.fullName ?? 'Staff không còn hoạt động'
  const saveOf = (item: RouteTestRun) => detail.data?.revisionHistory.find(save => save.revisionId === item.routeRevisionId)
  const shown = (name: ResultPane) => `${pane === name ? 'flex' : 'hidden'} flex-col xl:flex`
  // A passed route is read as a result sheet; the conclusion band says what the "Kết quả" figure used to.
  const passed = status === 'PASS'
  const decisive = appliedRun(viewed)
  const coverage = viewed.legCoverage
  const stopsCell = <SummaryCell label="Điểm dừng">
    {stops.length} điểm · dừng {formatMinutesSeconds(viewed.dwellDurationSeconds)}
    <small>{voting ? 'Viewer chọn điểm tiếp theo' : 'Đi theo thứ tự cố định'}</small>
  </SummaryCell>

  return (
    <section ref={top} aria-label={`Kết quả ${viewed.name}`} className={DETAIL_TOP}>
      <header className="min-w-0">
        <button type="button" className={`${buttonClass('ghost', 'sm')} -ml-2`} onClick={onBack}><ChevronLeft size={15} aria-hidden="true" />Danh sách tuyến</button>
        <div className="mt-1 flex items-start gap-3">
          <span className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-xl bg-[#e5f1f9] text-[#2d719e]"><RouteIcon size={22} aria-hidden="true" /></span>
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-bold tracking-tight break-words text-[#0f172a] sm:text-[28px]">{viewed.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#516477]">
              <span>Phiên bản {viewed.revisionNumber}</span>
              <span className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden="true" />{mapLabelOf(viewed.mapVersionId) ?? viewed.mapKey}</span>
            </p>
            <RouteChangeSummary route={viewed} />
          </div>
        </div>
      </header>

      {passed && <PassedVerdict route={viewed} source={source} />}
      {status === 'RETURNED' && <Notice tone="warn" className="mt-3">
        <p className="font-semibold">Bị trả lại · chờ Staff</p>
        <p className="mt-1">Lý do: {viewed.returnReason ?? 'không ghi'}{viewed.returnedBy ? ` (${viewed.returnedBy.name}, ${campusShortStamp(viewed.returnedBy.at)})` : ''}.</p>
      </Notice>}

      {readOnly && <Notice role="status" tone="info" className="mt-3">Khu vực đã ngừng sử dụng, chỉ có thể xem kết quả.</Notice>}
      {/* A fixed route's legs are exactly the journey below, so its table would say the same thing twice. */}
      <RouteRobotTestPanel
        route={viewed}
        showLegEvidence={!passed || voting}
        readOnly={readOnly}
        olderRevision={isOlderRevision && latestRevision && !(openLatest && !detail.data) ? {
          revisionNumber: viewed.revisionNumber,
          latestTo: `/technical/route-tests?routeId=${encodeURIComponent(viewed.routeId)}&revisionId=${encodeURIComponent(latestRevision.revisionId)}`,
          onOpenLatest: () => onSelectRevision(latestRevision.revisionId),
        } : undefined}
      />

      <dl className={`mt-3 grid overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-xs sm:grid-cols-2 ${(passed ? Boolean(coverage) : voting) ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
        {passed ? <>
          <SummaryCell label="Lần chạy quyết định">
            {decisive ? formatDateTime(decisive.checkedAt) : detail.isSuccess ? 'Chưa có lần chạy' : '-'}
            {decisive && <small>Robot {decisive.robotCode} · Staff đi cùng: {staffName(decisive.participatingStaffUserId)}</small>}
          </SummaryCell>
          {coverage && <SummaryCell label="Chặng đã đi">
            {legCoverageText(coverage)}
            <small>{missing.length > 0 ? `Còn thiếu ${missing.length} chặng` : 'Đã đi đủ mọi chặng'}</small>
          </SummaryCell>}
          {stopsCell}
          <SummaryCell label="Lần chạy đã ghi">
            {detail.isSuccess || runs.length ? `${runs.length} lần` : '-'}
            {runs.length > 1 && <small>Gần nhất {formatDateTime(runs[0].checkedAt)}</small>}
          </SummaryCell>
        </> : <>
          <SummaryCell label="Kết quả">
            <ToneBadge tone={status === 'FAIL' ? 'danger' : 'warn'}>{revisionTone(true, status).label}</ToneBadge>
            {source && <small>Giữ kết quả từ {revisionLabel(source, true)}</small>}
          </SummaryCell>
          <SummaryCell label="Lần chạy gần nhất">
            {runs[0] ? <span className="flex flex-wrap items-center gap-2"><ToneBadge tone={runs[0].resultCode === 'PASS' ? 'ok' : 'danger'}>{runs[0].resultCode === 'PASS' ? 'Đạt' : 'Không đạt'}</ToneBadge>{formatDateTime(runs[0].checkedAt)}</span> : detail.isSuccess ? 'Chưa có lần chạy' : '-'}
            {runs.length > 1 && <small>{runs.length} lần chạy đã ghi</small>}
          </SummaryCell>
          {stopsCell}
          {voting && <SummaryCell label="Chặng">
            {coverage ? legCoverageText(coverage) : '-'}
            {missing.length > 0 && <small>Còn thiếu {missing.length} chặng</small>}
          </SummaryCell>}
        </>}
      </dl>

      {passed && <PassedJourney route={viewed} />}

      <Segmented className="mt-3 xl:hidden" label="Phần đang xem" value={pane} onChange={setPane}
        options={[{ value: 'runs', label: `Lần chạy (${runs.length})` }, { value: 'run', label: passed ? 'Bằng chứng' : 'Chi tiết' }, ...(passed ? [] : [{ value: 'stops' as const, label: 'Điểm dừng' }])]} />

      <div className={`mt-3 grid gap-3 ${passed ? 'xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]' : 'xl:grid-cols-[250px_minmax(0,1fr)_minmax(300px,0.8fr)]'}`}>
        <div className={`${panelClass} ${shown('runs')}`}>
          <PanelHead title={passed ? 'Lần chạy đã ghi' : 'Lịch sử lần chạy'} description={passed ? 'Chọn một lần chạy để xem bằng chứng của nó.' : undefined} />
          {detail.isPending && <p role="status" className="px-4 py-3 text-sm text-[#64748b]">Đang tải kết quả…</p>}
          {detail.isError && <div role="alert" className="space-y-2 px-4 py-3 text-sm text-[#b23e31]"><p>{errorText(detail.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void detail.refetch()}>Tải lại kết quả</button></div>}
          {detail.isSuccess && !runs.length && <p className="px-4 py-3 text-sm text-[#64748b]">Chưa có lần chạy nào.</p>}
          {runs.length > 0 && passed && <PassedRunTable route={viewed} runs={runs} chosenId={run?.id} onChoose={id => { setChosenRunId(id); setPane('run') }} />}
          {runs.length > 0 && !passed && <ol className="space-y-1 overflow-y-auto p-2 xl:max-h-[560px]">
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
          <PanelHead title={run ? `Lần chạy ${formatDateTime(run.checkedAt)}` : 'Chi tiết lần chạy'}
            description={passed && run && decisive && run.id === decisive.id ? 'Lần chạy quyết định kết quả của phiên bản này.' : undefined} />
          {!run ? <p className="px-4 py-3 text-sm text-[#64748b]">{detail.isPending ? 'Đang tải…' : 'Chưa có lần chạy để xem.'}</p> : <div className="space-y-2.5 px-4 py-3 text-[13px] text-[#334155]">
            <p className="text-xs text-[#64748b]">Robot <span className="font-mono">{run.robotCode}</span> · Staff đi cùng: {staffName(run.participatingStaffUserId)}</p>
            <ul className="flex flex-wrap gap-1.5">{([['Đi đủ các điểm dừng', run.allStopsReached], ['Dừng an toàn', run.safelyStopped], ['Định vị', run.localizationPassed]] as const).map(([label, passed]) =>
              <li key={label} className="flex items-center gap-1.5 rounded-lg border border-[#eef1f4] px-2.5 py-1.5 text-xs">{passed ? <CircleCheck size={14} className="shrink-0 text-[#1f7a55]" aria-hidden="true" /> : <CircleX size={14} className="shrink-0 text-[#b23e31]" aria-hidden="true" />}{passed ? 'Đạt' : 'Không đạt'}: {label}</li>)}</ul>
            {run.resultCode === 'FAIL' && failedCheckNames(run).length > 0 && <p className="text-xs text-[#b23e31]">Không đạt ở: {failedCheckNames(run).join(', ')}</p>}
            {run.routeRevisionId !== viewed.revisionId && <OtherRevisionLine save={saveOf(run)} samePath={runOnPath(viewed, run)} />}
            {run.traversedStopIds?.length ? <RunDrivenOrder route={viewed} run={run} /> : null}
            {run.failureReason && <p><span className="font-medium">Lý do:</span> {run.failureReason}</p>}
            <p className="whitespace-pre-wrap"><span className="font-medium">Bằng chứng:</span> {run.evidenceNote}</p>
            <EvidencePhotoList urls={run.evidencePhotoUrls} />
          </div>}
        </div>

        {!passed && <div role="region" aria-label="Điểm dừng của tuyến" className={`${panelClass} ${shown('stops')}`}>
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
          <p className="border-t border-[#f1f5f9] px-4 py-3 text-xs text-[#64748b]">{runRuleNote(voting)}</p>
        </div>}
      </div>
    </section>
  )
}

/**
 * A passed route's conclusion, in words, above the figures: what Technical came here to find out, without reading it
 * off a badge. The rerun button and the map stay in the robot test panel, so this band carries no action of its own.
 */
function PassedVerdict({ route, source }: { route: VersionedRoute; source?: { revisionNumber: number; createdAt: string } }) {
  const retired = route.isActive === false
  return (
    <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[#b9dfca] bg-[#eef9f2] p-4 sm:p-5">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d6efdf]"><CircleCheck size={21} className="text-[#17613e]" /></span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-base font-bold text-[#145538]">Tuyến đã chạy thử đạt</span>
          {retired && <ToneBadge tone="muted">Đã ngừng sử dụng</ToneBadge>}
        </p>
        <p className="mt-1 text-[13px] text-[#475569]">{retired ? 'Staff đã ngừng dùng tuyến này. ' : 'Staff tạo Tour được từ phiên bản này. '}Sửa đường đi thì phải chạy thử lại.</p>
        {source && <p className="mt-0.5 text-xs text-[#64748b]">Giữ kết quả từ {revisionLabel(source, true)}</p>}
      </div>
    </div>
  )
}

/**
 * The journey the robot drives on this route, across the panel: the default order, and under each leg how often a robot
 * drove it and how often it arrived within the threshold (ADR-0098 leg evidence, counting route tests and Tours on the
 * same map). The route test panel hides its own table of those counts where this is shown.
 */
function PassedJourney({ route }: { route: VersionedRoute }) {
  const evidence = useRouteLegEvidence(route.revisionId)
  const voting = Boolean(route.viewerChoosesNextStop)
  const stops = [...route.stops].sort((a, b) => a.stopOrder - b.stopOrder)
  const missing = route.legCoverage?.missingLegs ?? []
  const shared = sharedResultLine(route)
  // ADR-0098 node encoding: "S" is the revision's start pose, a stop is its POI revision id.
  const nodes = ['S', ...stops.map(stop => stop.poiRevisionId), 'S']
  const names = ['Bắt đầu', ...stops.map(stop => stop.name), 'Kết thúc']
  const legOf = (from: string, to: string) => evidence.data?.legs
    .find(leg => leg.fromNode.toLowerCase() === from.toLowerCase() && leg.toNode.toLowerCase() === to.toLowerCase())

  return (
    <section className={`${panelClass} mt-3`} aria-label="Hành trình robot đã chạy">
      <PanelHead title="Hành trình robot đã chạy" description="Thứ tự mặc định robot đi khi chạy thử. Số dưới mỗi chặng là số lần robot đã đi / số lần tới đúng ngưỡng, tính cả lần chạy thử và Tour trên cùng bản đồ." />
      <ol className="flex items-start overflow-x-auto px-4 py-3.5">
        {names.map((name, index) => {
          const end = index === 0 || index === names.length - 1
          const leg = index > 0 ? legOf(nodes[index - 1], nodes[index]) : undefined
          return <li key={`${index}-${name}`} className="flex shrink-0 items-start">
            {index > 0 && <span className="flex w-14 flex-col items-center gap-1 pt-2.5 sm:w-20">
              <span aria-hidden="true" className="mt-px h-px w-full bg-[#cbd5e1]" />
              {leg && <span className="text-[11.5px] tabular-nums text-[#475569]">
                <span aria-hidden="true">{leg.timesRun}/{leg.timesWithin}</span>
                <span className="sr-only">Đã đi {leg.timesRun} lần, tới đúng ngưỡng {leg.timesWithin} lần</span>
              </span>}
            </span>}
            <span className="flex w-24 flex-col items-center gap-1.5 text-center">
              <span aria-hidden="true" className={`grid size-7 place-items-center rounded-full text-[11px] font-semibold ${end ? 'bg-[#eef2f6] text-[#64748b]' : 'border border-[#a8cde6] bg-white text-[#285c7d]'}`}>{end ? '' : index}</span>
              <span className={`text-[12.5px] ${end ? 'text-[#64748b]' : 'font-medium text-[#0f172a]'}`}>{name}</span>
              {voting && index === 1 && <span className="text-[11px] text-[#64748b]">điểm cố định</span>}
            </span>
          </li>
        })}
      </ol>
      {/* The figure "Chặng đã đi" above already counts them, so only what is still missing is named here. */}
      <div className="space-y-2 border-t border-[#f1f5f9] px-4 py-3">
        {voting && missing.length > 0 && <ul aria-label="Chặng còn thiếu" className="space-y-1 text-xs">
          {missing.map(leg => <li key={`${leg.fromStopId}-${leg.toStopId}`} className="rounded-lg bg-[#fff8e6] px-2.5 py-1.5 text-[#7d5310]">Còn thiếu: {legText(leg)}</li>)}
        </ul>}
        {shared && <Notice role="none" tone="warn">{shared}.</Notice>}
        <p className="text-xs text-[#64748b]">{runRuleNote(voting)}</p>
      </div>
    </section>
  )
}

/** The runs of a passed route as one table, newest first; the time cell opens that run's evidence beside it. */
function PassedRunTable({ route, runs, chosenId, onChoose }: { route: VersionedRoute; runs: RouteTestRun[]; chosenId?: string; onChoose: (id: string) => void }) {
  const th = 'px-3 py-2 font-medium'
  return (
    <div className="overflow-x-auto">
      <table aria-label="Lần chạy đã ghi" className="w-full min-w-[460px] border-collapse text-left text-[12.5px]">
        <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[#475569]">
          <tr><th className={th}>Thời gian</th><th className={th}>Kết quả</th><th className={th}>Robot</th><th className={th}>Tính vào</th></tr>
        </thead>
        <tbody className="divide-y divide-[#f1f5f9]">
          {runs.map(item => {
            const chosen = item.id === chosenId
            const tag = runResultTag(route, item)
            return <tr key={item.id} className={chosen ? 'bg-[#f1f8fe]' : 'bg-white'}>
              <td className="px-1.5 py-1.5">
                <button type="button" aria-pressed={chosen} onClick={() => onChoose(item.id)}
                  className={`rounded-lg px-2 py-1 font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${chosen ? 'text-[#0f172a]' : 'text-[#334155] hover:bg-[#eff6ff]'}`}>
                  {formatDateTime(item.checkedAt)}
                </button>
              </td>
              <td className="px-3 py-1.5"><ToneBadge tone={item.resultCode === 'PASS' ? 'ok' : 'danger'}>{item.resultCode === 'PASS' ? 'Đạt' : 'Không đạt'}</ToneBadge></td>
              <td className="px-3 py-1.5 font-mono text-[#334155]">{item.robotCode}</td>
              <td className="px-3 py-1.5 text-[#64748b]">{tag ?? '-'}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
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
 * B4: how this save differs from the save before it, so Technical sees whether the path changed before running it.
 * The server decides the applied result; this only says what to look at on the robot.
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
  return <p className="mt-0.5 text-xs text-[#334155]"><span className="font-medium">So với {revisionLabel(before, true)}:</span>{' '}
    {routeChangeText(changes, pathChanged, current.verificationStatus === 'PASS')}</p>
}
