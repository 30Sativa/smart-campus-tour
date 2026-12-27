import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { FileUp, LoaderCircle } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { CopyButton } from '../../components/ui/CopyButton'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass } from '../../components/ui/ui-classes'
import { EvidencePhotoList } from '../../features/technical/EvidencePhotos'
import { PoiCheckSteps } from '../../features/technical/PoiCheckSteps'
import { isRunActive, poiCheckProgress } from '../../features/technical/poi-check-progress'
import { PoiMapStage, type PoiMapPoint, type PoiMapRobot } from '../../features/technical/PoiMapStage'
import { AreaSelect, type AreaOption } from '../../features/technical/AreaSelect'
import { PoiRobotCheckPanel, PoiRunHistory } from '../../features/technical/PoiRobotCheckPanel'
import { CheckCircle } from '../../features/technical/TechnicalDialogParts'
import '../../features/technical/technical-dialogs.css'
import { classifyMapAreas } from '../../features/technical/map-area-visibility'
import { robotForMap } from '../../features/technical/robot-readiness'
import { SlidingSwitch, TechPanelHead, TechnicalPage, techPanelClass } from '../../features/technical/TechnicalUi'
import { prefersReducedMotion } from '../../features/technical/technical-motion'
import { headPresetLabel } from '../../features/pois/head-camera-preset'
import { formatDateTime } from '../../components/ui/date-time'
import { Notice } from '../../components/ui/Notice'
import { errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import { usePhysicalRobots } from '../../features/robots/hooks'
import { useAllMapVersions, useMapLabel } from '../../features/maps/hooks'
import type { PoiNarrationSummary, PoiProposal, PoiRevision } from '../../features/pois/api/pois'
import { narrationStatus, verificationMethodLabel } from '../../features/pois/poi-labels'
import { usePoiHistory, usePoiProposals } from '../../features/pois/hooks'
import type { PoiVerificationQueueItem } from '../../features/technical/api/poi-checks'
import { useRobotDiagnostics } from '../../features/technical/dashboard-hooks'
import { usePoiCheckRuns, usePoiVerificationQueue } from '../../features/technical/poi-check-hooks'
import { poiPoseCopyText, poiPoseText, poiVerifyText } from '../../features/technical/poi-check-text'

type PoiFilter = 'pending' | 'retry' | 'passed'
/** `recordable` follows the backend queue: it holds exactly the revisions still accepting a result. */
type PoiRow = PoiVerificationQueueItem & { filter: PoiFilter; recordable: boolean; narration?: PoiNarrationSummary | null }

const filterText: Record<PoiFilter, { title: string; empty: string; intro?: string }> = {
  pending: { title: 'POI chờ kiểm chứng', empty: 'Chưa có POI chờ kiểm chứng' },
  retry: { title: poiVerifyText.failWaitingStaffTitle, empty: poiVerifyText.failWaitingStaffEmpty, intro: poiVerifyText.failWaitingStaffIntro },
  passed: { title: 'POI đã đạt', empty: 'Chưa có POI đạt kiểm chứng' },
}
/** The filters in the order the work goes: waiting, passed, then failed and back with Staff. */
const FILTERS: { value: PoiFilter; label: string }[] = [
  { value: 'pending', label: 'Chờ kiểm chứng' },
  { value: 'passed', label: 'Đã đạt' },
  { value: 'retry', label: poiVerifyText.failWaitingStaff },
]
const PIN_STATUS_LABEL = { pending: 'Chờ kiểm chứng', passed: 'Đã đạt', retry: 'Không đạt' } as const

function toRows(queue: PoiVerificationQueueItem[], proposals: PoiProposal[]): PoiRow[] {
  const queued = new Set(queue.map(item => item.proposalId))
  const recorded = proposals.filter(item => !queued.has(item.id) && ['PASS', 'FAIL'].includes(item.revision.navigationStatus))
  // The queue carries no narration summary; the proposal list does (ADR-0060), read-only here.
  const narrationOf = new Map(proposals.map(item => [item.id, item.narration ?? null]))
  return [
    // Everything in the queue waits for Technical, also a revision Staff sent again after a FAIL; only a FAIL outside
    // the queue waits for Staff.
    ...queue.map(item => ({ ...item, narration: narrationOf.get(item.proposalId) ?? null, filter: 'pending' as PoiFilter, recordable: true })),
    ...recorded.map(({ id, currentRevision, rowVersion, revision, narration, sourcePoiId }) => ({ proposalId: id, currentRevision, rowVersion, revision, narration, sourcePoiId, filter: (revision.navigationStatus === 'PASS' ? 'passed' : 'retry') as PoiFilter, recordable: false })),
  ]
}

const submitTime = (row: PoiRow) => row.revision.submittedAt ? Date.parse(row.revision.submittedAt) : Infinity

/**
 * The POIs of one map in the order Staff sent them, first sent is 1, so the numbers follow the order the POIs were
 * chosen and a POI keeps its number when its check result changes. A revision without a submit time goes last.
 */
function numbered(rows: PoiRow[]) {
  return [...rows].sort((a, b) => submitTime(a) - submitTime(b) || 0)
}

/** The waiting POI on the same map nearest to `from`, the next one worth driving the robot to. */
function nearestPending(rows: PoiRow[], from: PoiRow) {
  const distance = (row: PoiRow) => Math.hypot(row.revision.x - from.revision.x, row.revision.y - from.revision.y)
  return rows.filter(row => row.filter === 'pending' && row.proposalId !== from.proposalId)
    .sort((a, b) => distance(a) - distance(b))[0]
}

/**
 * POI verification map first: one tab per map version, every POI of it as a numbered pin coloured by its check, the
 * list the status chips filter beside it, and the chosen POI under the map with its facts, its check steps and, while
 * it waits, the form that records its check, bound to the exact revision and row version it shows. A recorded result
 * opens read-only.
 */
export default function TechnicalPoisPage() {
  const proposals = usePoiVerificationQueue()
  const allProposals = usePoiProposals()
  // The recorded result open read-only; held as the row itself so a refetch does not close it.
  const [selected, setSelected] = useState<PoiRow | null>(null)
  // The POI shown under the map; the first one in the list while none is chosen or the chosen one left it.
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeMap, setActiveMap] = useState<string | null>(null)
  const [areaScope, setAreaScope] = useState<'active' | 'retired'>('active')
  const [hoverId, setHoverId] = useState<string | null>(null)
  // Bumped when a pin picks a POI, so its list row flashes and scrolls into view.
  const [flash, setFlash] = useState<{ id: string; at: number } | null>(null)
  const stageRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  // `?poi=<proposalId>` is where the robot page sends someone back to; `?area=<areaKey>` preselects that area's map tab.
  const [searchParams, setSearchParams] = useSearchParams()
  const [linkedPoi, setLinkedPoi] = useState(() => searchParams.get('poi'))
  const [linkedArea, setLinkedArea] = useState(() => searchParams.get('area'))
  useEffect(() => {
    if (searchParams.has('poi') || searchParams.has('area')) {
      setSearchParams(current => { const next = new URLSearchParams(current); next.delete('poi'); next.delete('area'); return next }, { replace: true })
    }
  }, [searchParams, setSearchParams])
  const maps = useAllMapVersions()
  const mapLabel = useMapLabel(maps.data)
  const visibility = useMemo(() => classifyMapAreas(maps.data), [maps.data])
  const robots = usePhysicalRobots()
  // Only once the robot list is in: while it loads nobody is told there is no robot.
  const noReadyRobot = (row: PoiRow) => row.recordable && robots.isSuccess && !robotForMap(robots.data, row.revision.mapVersionId).ready
  // People read the area and version; the map key is only a fallback while the list loads.
  const mapName = (mapKey: string) => {
    const map = visibility.byKey.get(mapKey)?.map
    return map ? mapLabel(map) : mapKey
  }
  const [filter, setFilter] = useState<PoiFilter>('pending')
  const allRows = useMemo(() => toRows(proposals.data ?? [], allProposals.data ?? []), [proposals.data, allProposals.data])
  const activeRows = useMemo(
    () => allRows.filter(row => !visibility.isRetiredAreaTarget(row.revision.mapVersionId, row.revision.mapKey)),
    [allRows, visibility],
  )
  const retiredRows = useMemo(
    () => allRows
      .filter(row => visibility.isRetiredAreaTarget(row.revision.mapVersionId, row.revision.mapKey))
      .map(row => ({ ...row, recordable: false })),
    [allRows, visibility],
  )
  const rows = areaScope === 'retired' ? retiredRows : activeRows
  // Shown once both lists are in, then held like any other selection.
  if (linkedPoi && proposals.isSuccess && !allProposals.isPending) {
    const row = allRows.find(item => item.proposalId === linkedPoi)
    setLinkedPoi(null)
    if (row) {
      const inRetired = visibility.isRetiredAreaTarget(row.revision.mapVersionId, row.revision.mapKey)
      setAreaScope(inRetired ? 'retired' : 'active')
      setActiveMap(row.revision.mapVersionId)
      setFilter(row.filter)
      setActiveId(row.proposalId)
      if (inRetired || !row.recordable) setSelected({ ...row, recordable: !inRetired && row.recordable })
    }
  }
  if (linkedArea && maps.isSuccess && proposals.isSuccess) {
    setLinkedArea(null)
    if (visibility.retiredAreaKeys.has(linkedArea)) {
      const areaMap = retiredRows.find(row => visibility.areaKeyOf(row.revision.mapVersionId, row.revision.mapKey) === linkedArea)?.revision.mapVersionId
        ?? visibility.primaryRetiredMapForArea(linkedArea)?.map.id
      setAreaScope('retired')
      if (areaMap) setActiveMap(areaMap)
    } else {
      const areaMap = activeRows.find(row => visibility.areaKeyOf(row.revision.mapVersionId, row.revision.mapKey) === linkedArea)?.revision.mapVersionId
        ?? visibility.primaryActiveMapForArea(linkedArea)?.map.id
      setAreaScope('active')
      if (areaMap) setActiveMap(areaMap)
    }
  }

  // One option per active map version holding a POI, plus one for every active area that has 0 POIs yet.
  // Retired areas live under the "Đã ngừng" switch as a read-only list.
  const activeAreas = useMemo<AreaOption[]>(() => {
    const byMap = new Map<string, AreaOption>()
    const coveredAreaKeys = new Set<string>()
    for (const row of activeRows) {
      const existing = byMap.get(row.revision.mapVersionId)
      const label = visibility.byId.get(row.revision.mapVersionId) ? mapLabel(visibility.byId.get(row.revision.mapVersionId)!.map) : row.revision.mapKey
      const option = existing ?? { id: row.revision.mapVersionId, label, pending: 0 }
      if (row.filter === 'pending') option.pending += 1
      byMap.set(option.id, option)
      const areaKey = visibility.areaKeyOf(row.revision.mapVersionId, row.revision.mapKey)
      if (areaKey) coveredAreaKeys.add(areaKey)
    }
    for (const areaKey of visibility.activeAreaKeys) {
      if (coveredAreaKeys.has(areaKey)) continue
      const primary = visibility.primaryActiveMapForArea(areaKey)
      if (!primary) continue
      byMap.set(primary.map.id, { id: primary.map.id, label: mapLabel(primary.map), pending: 0 })
    }
    return [...byMap.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [activeRows, visibility, mapLabel])

  const retiredAreas = useMemo<AreaOption[]>(() => {
    const byMap = new Map<string, AreaOption>()
    const coveredAreaKeys = new Set<string>()
    for (const row of retiredRows) {
      if (!byMap.has(row.revision.mapVersionId)) {
        const label = visibility.byId.get(row.revision.mapVersionId) ? mapLabel(visibility.byId.get(row.revision.mapVersionId)!.map) : row.revision.mapKey
        byMap.set(row.revision.mapVersionId, { id: row.revision.mapVersionId, label, pending: 0 })
      }
      const areaKey = visibility.areaKeyOf(row.revision.mapVersionId, row.revision.mapKey)
      if (areaKey) coveredAreaKeys.add(areaKey)
    }
    for (const areaKey of visibility.retiredAreaKeys) {
      if (coveredAreaKeys.has(areaKey)) continue
      const primary = visibility.primaryRetiredMapForArea(areaKey)
      if (!primary) continue
      byMap.set(primary.map.id, { id: primary.map.id, label: mapLabel(primary.map), pending: 0 })
    }
    return [...byMap.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [retiredRows, visibility, mapLabel])

  const areas = areaScope === 'retired' ? retiredAreas : activeAreas
  const mapId = areas.some(area => area.id === activeMap) ? activeMap! : (areas.find(area => area.pending > 0) ?? areas[0])?.id
  const onMap = numbered(rows.filter(row => row.revision.mapVersionId === mapId))
  const numberOf = new Map(onMap.map((row, index) => [row.proposalId, index + 1]))
  const visible = onMap.filter(row => row.filter === filter)
  const count = (value: PoiFilter) => onMap.filter(row => row.filter === value).length
  // The queue alone is enough for the waiting figure; only recorded results need the full list.
  const recordedCount = (value: PoiFilter) => value === 'pending' ? count(value) : allProposals.isPending ? '…' : allProposals.isError ? '-' : count(value)
  const active = visible.find(row => row.proposalId === activeId) ?? visible[0]
  const checkRuns = usePoiCheckRuns(areaScope === 'active' && active?.recordable ? active.revision.id : undefined)
  const runs = [...(checkRuns.data?.runs ?? [])].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const latestRun = runs[0]
  const arrival = active?.recordable && latestRun?.arrivedX != null && latestRun.arrivedY != null ? { x: latestRun.arrivedX, y: latestRun.arrivedY } : null
  const mapRobots = mapId ? robotForMap(robots.data, mapId) : { ready: undefined, assigned: undefined }
  const ready = mapRobots.ready
  const assignedNavOff = Boolean(
    active?.recordable && (
      checkRuns.data?.blockerCode === 'NAV_OFF' ||
      (mapRobots.assigned && mapRobots.assigned.navActive === false)
    ),
  )
  // The robot drawn on the map: the one driving the newest run, else the robot this map is assigned to. Its pose
  // counts only while that robot runs this very map, since a pose from another map would land on the wrong spot.
  const running = latestRun && isRunActive(latestRun) && latestRun.mapVersionId === mapId ? latestRun : null
  const watchedCode = running?.robotCode ?? mapRobots.assigned?.robotCode ?? ''
  const diagnostics = useRobotDiagnostics(watchedCode, running ? 2_000 : 10_000)
  const mapKey = onMap[0]?.revision.mapKey
  const watched = diagnostics.data
  const robotPose: PoiMapRobot | null = watched?.pose && mapKey && watched.assignedMapKey === mapKey
    ? { robotCode: watched.robotCode, ...watched.pose, fresh: watched.telemetryFresh }
    : null
  const points: PoiMapPoint[] = onMap.map(row => ({ id: row.proposalId, n: numberOf.get(row.proposalId)!, name: row.revision.name, x: row.revision.x, y: row.revision.y, yaw: row.revision.yaw, status: row.filter }))

  // Stacked below xl, the map sits under the list: bring it up after a pick so the tap shows something.
  const choose = (row: PoiRow) => {
    setActiveId(row.proposalId)
    if (window.matchMedia?.('(max-width: 1279px)').matches) stageRef.current?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }
  // A pin or a suggestion picks a POI whatever filter is on: the list follows it there and shows the row.
  const pick = (id: string) => {
    const row = onMap.find(item => item.proposalId === id)
    if (!row) return
    setFilter(row.filter)
    setActiveId(id)
    setFlash(previous => ({ id, at: (previous?.at ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!flash) return
    const button = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-poi]') ?? [])].find(item => item.dataset.poi === flash.id)
    if (!button) return
    button.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    button.classList.remove('poi-row-flash')
    void button.offsetWidth
    button.classList.add('poi-row-flash')
  }, [flash])
  const changeMap = (id: string) => { setActiveMap(id); setActiveId(null); setHoverId(null) }
  const changeScope = (next: 'active' | 'retired') => { setAreaScope(next); setActiveMap(null); setActiveId(null); setHoverId(null) }
  const retiredAreaCount = visibility.retiredAreaKeys.size
  const emptyTitle = areaScope === 'retired'
    ? (mapId && onMap.length === 0 ? 'Khu vực đã ngừng sử dụng chưa có POI' : !mapId ? 'Chưa có khu vực đã ngừng sử dụng' : filterText[filter].empty)
    : (mapId && onMap.length === 0 ? 'Chưa có POI, Staff tạo ở trang Staff' : filterText[filter].empty)

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title="POI" description="Kiểm chứng tại robot các POI Staff đã gửi, hoặc nhập POI từ tệp pose đã ghi trên robot."
        action={<Link className={buttonClass('secondary')} to="/technical/pois/import"><FileUp size={15} aria-hidden="true" />Nhập từ file</Link>} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          {mapId && <AreaSelect id="poi-map" label="Bản đồ có POI" pendingLabel="chờ kiểm chứng" areas={areas} value={mapId} onChange={changeMap} />}
          {areaScope === 'active' && mapId && robots.isSuccess && !assignedNavOff && <span className="text-[12.5px] text-[#5b6b7f]">{ready ? <>Robot sẵn sàng: <b className="font-semibold text-[#0f172a]">{ready.displayName ? `${ready.displayName} (${ready.robotCode})` : ready.robotCode}</b></> : 'Chưa có robot sẵn sàng'}</span>}
        </div>
        <SlidingSwitch label="Lọc khu vực theo tình trạng sử dụng" value={areaScope} onChange={changeScope}
          options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: retiredAreaCount > 0 ? `Đã ngừng (${retiredAreaCount})` : 'Đã ngừng' }]} />
      </div>

      {areaScope === 'retired' && (
        <Notice role="status" tone="info" className="mb-3">Khu vực đã ngừng sử dụng — chỉ đọc, không kiểm chứng POI.</Notice>
      )}

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Wide: the list and the run history stay in view beside the map and the detail under it, each scrolling
            inside when the column runs short. Stacked: they are grid items, the history last, after the detail. */}
        <div className="contents xl:sticky xl:top-4 xl:flex xl:max-h-[calc(100dvh-7rem)] xl:min-w-0 xl:flex-col xl:gap-4 xl:self-start">
          {/* The list keeps the height it asks for (`shrink-0`), so a POI tried many times cannot squeeze the queue
              down to one row: the history alone gives up the space and scrolls inside. */}
          <section className={`${techPanelClass} xl:flex xl:shrink-0 xl:flex-col`} aria-label="Danh sách kiểm chứng POI">
            <TechPanelHead title={filterText[filter].title} description={filterText[filter].intro ?? (proposals.isSuccess && mapId ? `${areas.find(area => area.id === mapId)?.label} · ${visible.length} POI, theo thứ tự gửi` : undefined)} />
            {!proposals.isPending && !proposals.error && (
              <section aria-label="Lọc POI theo trạng thái kiểm chứng" className="flex flex-wrap gap-1.5 border-b border-[#f1f5f9] px-3.5 py-2.5">
                {FILTERS.map(item => {
                  const value = recordedCount(item.value)
                  const pressed = filter === item.value
                  return <button key={item.value} type="button" aria-pressed={pressed} aria-label={`${item.label}: ${value}`} onClick={() => setFilter(item.value)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${pressed ? 'bg-[#e3f0fa] text-[#285c7d]' : 'bg-[#f4f7fa] text-[#5b6b7f] hover:bg-[#eef2f6] hover:text-[#0f172a]'}`}>
                    {item.label}<span className="tabular-nums">{value}</span>
                  </button>
                })}
              </section>
            )}
            {filter !== 'pending' && allProposals.isError && <div role="alert" className="space-y-2 border-b border-[#f1f5f9] px-[18px] py-3.5 text-[13px] text-[#b23e31]"><p>{errorText(allProposals.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void allProposals.refetch()}>Tải lại danh sách POI</button></div>}
            {proposals.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p>
              : proposals.error ? <p role="alert" className="px-[18px] py-4 text-[13px] text-[#b23e31]">{errorText(proposals.error)}</p>
              : visible.length ? (
                /* Capped against the viewport as well, so the list asking for its full height still leaves the
                   history beside it a readable column on a short screen. */
                <ul ref={listRef} className="max-h-[360px] space-y-0.5 overflow-auto p-1.5 xl:max-h-[min(300px,30dvh)] xl:min-h-[96px]">
                  {visible.map(item => {
                    const current = item.proposalId === active?.proposalId
                    return <li key={`${item.proposalId}:${item.revision.revisionNumber}`}>
                      <button type="button" data-poi={item.proposalId} aria-current={current ? 'true' : undefined} onClick={() => choose(item)}
                        onMouseEnter={() => setHoverId(item.proposalId)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(item.proposalId)} onBlur={() => setHoverId(null)}
                        className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-[11px] border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${current ? 'border-[#d9e9f5] bg-[#f1f8fe]' : 'border-transparent hover:bg-[#fafcfe]'}`}>
                        <i aria-hidden="true" className={`row-span-2 grid size-6 place-items-center rounded-full text-[11.5px] font-bold not-italic tabular-nums ${current ? 'bg-[#2d719e] text-white' : 'bg-[#eef2f6] text-[#475569]'}`}>{numberOf.get(item.proposalId)}</i>
                        <span className="truncate text-[13.5px] font-semibold text-[#0f172a]">{item.revision.name}</span>
                        <span className="text-[11.5px] whitespace-nowrap text-[#5b6b7f] tabular-nums">{submittedText(item)}</span>
                        <span className="col-span-2 col-start-2 truncate text-xs text-[#5b6b7f]">{item.revision.purpose}</span>
                      </button>
                    </li>
                  })}
                </ul>
              ) : <EmptyState variant="empty" title={emptyTitle}
                description={areaScope === 'active' && !mapId && retiredAreaCount > 0 ? 'Các khu vực đã ngừng sử dụng xem được ở bộ lọc Đã ngừng.' : undefined} />}
          </section>
          {active?.recordable && <PoiRunHistory key={active.revision.id} className="order-last xl:order-none" poiName={active.revision.name} runs={runs} loading={checkRuns.isPending} error={checkRuns.isError} />}
        </div>

        <div className="min-w-0 space-y-4">
          {mapId && (
            <section ref={stageRef} className={`${techPanelClass} scroll-mt-4`} aria-label="Bản đồ POI">
              <TechPanelHead title="Bản đồ" description={`${onMap.length} POI trên ${areas.find(area => area.id === mapId)?.label}, số khớp với danh sách`} />
              <PoiMapStage mapVersionId={mapId} points={points} selectedId={active?.proposalId} highlightId={hoverId} statusLabel={PIN_STATUS_LABEL} arrival={arrival} robot={robotPose} onSelect={pick} />
            </section>
          )}
          {active && <PoiDetail row={active} mapName={mapName(active.revision.mapKey)} noReadyRobot={noReadyRobot(active) && !assignedNavOff} onOpenResult={() => setSelected(active)}
            steps={active.recordable ? <PoiCheckSteps key={active.proposalId} progress={poiCheckProgress(checkRuns.data)} /> : null}
            next={<NextPending row={active} rows={onMap} onPick={pick} />} />}
        </div>
      </div>

      {selected && !selected.recordable && <PoiResultModal key={selected.proposalId} proposalId={selected.proposalId} revision={selected.revision} mapName={mapName(selected.revision.mapKey)} onClose={() => setSelected(null)} />}
    </TechnicalPage>
  )
}

/**
 * Where to go after this POI. While it waits: the nearest other waiting POI on the map, to drive the robot on to.
 * From a recorded result: how many still wait here, and a way back to the nearest of them.
 */
function NextPending({ row, rows, onPick }: { row: PoiRow; rows: PoiRow[]; onPick: (id: string) => void }) {
  const next = nearestPending(rows, row)
  const waiting = rows.filter(item => item.filter === 'pending').length
  if (!next) return <p className="text-xs text-[#5b6b7f]">{row.recordable ? 'Đây là POI cuối cùng còn chờ trên bản đồ này.' : 'Bản đồ này không còn POI chờ kiểm chứng.'}</p>
  const metres = Math.hypot(next.revision.x - row.revision.x, next.revision.y - row.revision.y)
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-[#475569]">
      {row.recordable
        ? <span>POI chờ gần nhất: <b className="font-semibold text-[#0f172a]">{next.revision.name}</b>, cách {metres.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m</span>
        : <span>Còn {waiting} POI chờ trên bản đồ này.</span>}
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onPick(next.proposalId)}>{row.recordable ? `Chọn ${next.revision.name}` : `Tới ${next.revision.name}`}</button>
    </div>
  )
}

/** A revision without a submit time came from a pose file, or from before submit times were kept. */
const submittedText = (row: PoiRow) => row.revision.submittedAt ? formatDateTime(row.revision.submittedAt) : poiVerifyText.noSubmitTime(Boolean(row.sourcePoiId))

function PoiStatus({ row }: { row: PoiRow }) {
  if (row.recordable && row.revision.navigationStatus === 'FAIL') return <><ToneBadge tone="warn">Chờ kiểm chứng</ToneBadge><p className="mt-0.5 text-[11.5px] text-[#64748b]">{poiVerifyText.resentAfterFail}</p></>
  if (row.filter === 'pending') return <ToneBadge tone="warn">Chờ kiểm chứng</ToneBadge>
  if (row.filter === 'passed') return <><ToneBadge tone="ok">Đã đạt</ToneBadge><MethodBadge method={row.revision.verificationMethod} /></>
  return <><ToneBadge tone="danger">Không đạt</ToneBadge><p className="mt-0.5 text-[11.5px] text-[#64748b]">Chờ Staff sửa và gửi lại</p></>
}

function MethodBadge({ method }: { method?: string | null }) {
  return method ? <span className="ml-1"><ToneBadge tone="info">{verificationMethodLabel[method] ?? method}</ToneBadge></span> : null
}

/** One fact of the chosen POI: a small label over its value. */
function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <div className={wide ? 'col-span-2' : 'min-w-0'}><dt className="text-[11.5px] text-[#5b6b7f]">{label}</dt><dd className="mt-0.5 text-[13px] text-[#0f172a]">{children}</dd></div>
}

/** The chosen POI under the map: where the robot must stop, which way the camera looks, its check steps and the form that records it. */
function PoiDetail({ ref, row, mapName, noReadyRobot, onOpenResult, steps, next }: { ref?: Ref<HTMLElement>; row: PoiRow; mapName: string; noReadyRobot: boolean; onOpenResult: () => void; steps: ReactNode; next: ReactNode }) {
  const { revision } = row
  const narration = narrationStatus(row.narration)
  return (
    <section ref={ref} className={techPanelClass} aria-label="Chi tiết POI">
      <TechPanelHead title={revision.name} description={`${mapName} · Phiên bản POI ${revision.revisionNumber}`}
        action={row.recordable ? undefined : <button type="button" className={buttonClass('secondary', 'sm')} onClick={onOpenResult}>Xem kết quả</button>} />
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3 px-[18px] py-4">
          <Fact label="Trạng thái" wide><PoiStatus row={row} />{noReadyRobot && <p className="mt-0.5 text-[11.5px] text-[#5b6b7f]">{poiVerifyText.noReadyRobot}</p>}</Fact>
          <Fact label="Tọa độ" wide><PoiPose revision={revision} /></Fact>
          <Fact label="Đầu camera VR">{headPresetLabel(revision.cameraPreset)}</Fact>
          <Fact label="Mục đích">{revision.purpose}</Fact>
          {revision.description && <Fact label="Mô tả" wide><span className="text-[#2d3748]">{revision.description}</span></Fact>}
          <Fact label="Thuyết minh" wide><ToneBadge tone={narration.tone}>{narration.label}</ToneBadge><p className="mt-0.5 text-[11.5px] text-[#5b6b7f]">Staff viết và duyệt; không ảnh hưởng kết quả kiểm chứng.</p></Fact>
        </dl>
        <div className="flex min-w-0 flex-col gap-4 border-t border-[#f1f5f9] px-[18px] py-4 md:border-t-0 md:border-l">
          {steps}
          <div className={steps ? 'mt-auto border-t border-[#f1f5f9] pt-3' : ''}>{next}</div>
        </div>
      </div>
      {row.recordable && <PoiRobotCheckPanel key={`${row.proposalId}:${row.revision.revisionNumber}`} proposal={row} />}
    </section>
  )
}

function PoiResultModal({ proposalId, revision, mapName, onClose }: { proposalId: string; revision: PoiRevision; mapName: string; onClose: () => void }) {
  const history = usePoiHistory(proposalId)
  const records = [...(history.data?.verificationRecords ?? [])].sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
  const observations = (record: (typeof records)[number]) => [
    { label: 'Robot tới đúng POI', passed: record.reached },
    { label: 'Robot dừng đúng vị trí', passed: record.stopped },
    { label: 'Định vị đạt', passed: record.localizationPassed },
    // An older record may belong to a revision with another head action, so the history names no action.
    { label: 'Đầu camera làm đúng', passed: record.cameraPresetConfirmed },
  ]
  return (
    <Modal open size="lg" title={`Kết quả ${revision.name}`} description={`${mapName}, phiên bản POI ${revision.revisionNumber}, đầu camera ${headPresetLabel(revision.cameraPreset)}.`} onClose={onClose}
      footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button></div>}>
      <div className="space-y-3">
        {/* Read before the records: none of them can be edited or withdrawn. */}
        <Notice role="none">{poiVerifyText.recordedResultFinal}</Notice>
        {history.isPending && <p role="status" className="text-sm text-[#64748b]">Đang tải kết quả…</p>}
        {history.isError && <div role="alert" className="space-y-2 text-sm text-[#b23e31]"><p>{errorText(history.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void history.refetch()}>Tải lại kết quả</button></div>}
        {records.map(record => {
          const effective = record.proposalRevisionId === revision.verificationSourceRevisionId
          return (
            <section key={record.id} aria-label={`Kết quả phiên bản ${record.revisionNumber}`} className="rounded-lg border border-[#e2e8f0] p-3 text-[13px] text-[#334155]">
              <div className="flex flex-wrap items-center gap-2"><ToneBadge tone={record.resultCode === 'PASS' ? 'ok' : 'danger'}>{record.resultCode === 'PASS' ? 'Đạt' : 'Không đạt'}</ToneBadge><span className="font-semibold text-[#0f172a]">Phiên bản {record.revisionNumber}</span><ToneBadge tone="muted">{verificationMethodLabel[record.verificationMethod] ?? record.verificationMethod}</ToneBadge>{effective && <ToneBadge tone="info">{poiVerifyText.currentResult}</ToneBadge>}</div>
              <p className="mt-1.5 text-xs text-[#64748b]">Robot <span className="font-mono">{record.robotCode}</span> · {formatDateTime(record.checkedAt)}</p>
              {record.verificationMethod === 'POSE_CAPTURE'
                ? <p className="mt-2 text-xs">Pose được ghi từ robot khi đang ở đúng điểm. Không có quan sát tới nơi, dừng, localization hay camera.{record.sourceFileSha256 && <span className="mt-0.5 block break-all font-mono text-[11px] text-[#64748b]">SHA-256 {record.sourceFileSha256}</span>}</p>
                : record.verificationMethod === 'ROBOT_RUN'
                  ? <p className="mt-2 text-xs">Kiểm chứng bằng robot tự chạy tới điểm.</p>
                  : <ul className="mt-2 grid gap-x-3 gap-y-1.5 text-xs sm:grid-cols-2">{observations(record).map(item => <li key={item.label} className="flex items-center gap-2"><CheckCircle size="sm" state={item.passed ? 'done' : 'fail'} /><span><span className="sr-only">{item.passed ? 'Đạt' : 'Chưa đạt'}: </span>{item.label}</span></li>)}</ul>}
              {record.reason && <p className="mt-2"><span className="font-medium">Lý do:</span> {record.reason}</p>}
              <p className="mt-2 whitespace-pre-wrap"><span className="font-medium">Bằng chứng:</span> {record.evidenceNote}</p>
              <EvidencePhotoList urls={record.evidencePhotoUrls} />
            </section>
          )
        })}
        {revision.verificationSourceRevisionId && revision.verificationSourceRevisionId !== revision.id && <Notice role="none">Phiên bản {revision.revisionNumber} chỉ đổi nội dung nên giữ kết quả của phiên bản đã kiểm chứng.</Notice>}
      </div>
    </Modal>
  )
}

/** Where the robot must stop, heading in degrees as Staff set it; the radians the robot uses sit in the title. */
function PoiPose({ revision }: { revision: Pick<PoiRevision, 'x' | 'y' | 'yaw'> }) {
  return <span className="flex flex-wrap items-center gap-2">
    <span className="font-mono" title={poiVerifyText.yawRadians(revision.yaw)}>{poiPoseText(revision)}</span>
    {/* What the copied numbers are for does not fit on the button, so that one line still comes as a notice. */}
    <CopyButton text={() => poiPoseCopyText(revision)} label={poiVerifyText.copyPose} copiedLabel={poiVerifyText.copiedPose}
      successNotice={{ title: poiVerifyText.copiedPose, detail: `${poiPoseCopyText(revision)}: ${poiVerifyText.copyPoseDetail}` }} />
  </span>
}
