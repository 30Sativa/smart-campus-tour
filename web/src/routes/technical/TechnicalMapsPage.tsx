import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Bot, ChevronDown, CircleCheck, Clock, LoaderCircle, Map as MapIcon, Radar, Trash2 } from 'lucide-react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass } from '../../components/ui/ui-classes'
import { DeploymentCheckModal } from '../../features/technical/DeploymentCheckForm'
import { RobotMapAssignmentModal } from '../../features/technical/RobotMapAssignmentModal'
import { RobotSetupModal } from '../../features/technical/RobotSetupModal'
import { RobotUnassignDialog } from '../../features/technical/RobotUnassignDialog'
import { ScanMapDialog } from '../../features/technical/ScanMapDialog'
import { UploadVersionDialog } from '../../features/technical/UploadVersionDialog'
import { ImportNewMapDialog } from '../../features/technical/ImportNewMapDialog'
import { CreateMapAreaDialog } from '../../features/technical/CreateMapAreaDialog'
import { MapVersionTable } from '../../features/technical/MapVersionTable'
import { SlidingSwitch, TechPanelHead, TechTile, TechnicalPage, techPanelClass } from '../../features/technical/TechnicalUi'
import { hasAssignedMapRobot, latestAreaVersions } from '../../features/technical/map-area-summary'
import { isMapVersionRetired } from '../../features/technical/map-area-visibility'
import { RetireMapDialog } from '../../features/technical/RetireMapDialog'
import { MapModelDialog } from '../../features/technical/map-model/MapModelDialog'
import { MapModelViewDialog } from '../../features/technical/map-model/MapModelViewDialog'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { DeleteMapAreaDialog, RetireMapAreaDialog, type AreaAssignedRobot } from '../../features/technical/MapAreaDialogs'
import { isRobotOnline } from '../../features/technical/robot-readiness'
import { mappingSessionPath } from '../../features/technical/technical-nav'
import { Notice } from '../../components/ui/Notice'
import { errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../../features/robots/api/robots'
import type { MapAreaOption, MapVersionItem } from '../../features/maps/api/maps'
import { areaLabel } from '../../features/maps/map-labels'
import { usePhysicalRobots } from '../../features/robots/hooks'
import { useAllMapVersions, useDuplicateAreaNames, useMapAreas, useMapLabel } from '../../features/maps/hooks'
import { useMappingSessions } from '../../features/technical/mapping-hooks'
import { formatMapAreaRestoreSummary, useReopenMap, useRestoreMapArea } from '../../features/technical/map-hooks'
import { areaDeleteBlockedText } from '../../features/technical/map-text'
import { mappingText } from '../../features/technical/mapping-text'

type MapFilter = 'all' | 'usable' | 'assign' | 'ready' | 'unchecked' | 'empty'

/** What the page has open: new-area scan, area rescan (from a row or a failed scan's "Thử lại"), or area upload. */
type OpenDialog =
  | { kind: 'createArea' }
  | { kind: 'scan'; robotId?: string; newAreaName?: string }
  | { kind: 'rescan'; area: MapAreaOption; sourceVersionNumber?: number; fixedArea?: boolean; robotId?: string }
  | { kind: 'upload'; area: MapAreaOption }
  | { kind: 'importNew'; area?: MapAreaOption; initialAreaName?: string }
  | { kind: 'assign'; mapVersionId: string }
  | { kind: 'deployCheck'; robotCode: string; mapVersionId: string }
  | { kind: 'viewRobot'; robotId: string; robotCode: string }
  | { kind: 'unassign'; robot: PhysicalRobotOption }
  | { kind: 'retireArea' | 'deleteArea'; area: MapAreaOption; title: string }
  | { kind: 'model' | 'viewModel'; mapVersionId: string }

/** Robot readiness stays separate from a map's historical deployment checks. */
const isReadyAndOnline = (item: MapVersionItem, robotsByCode: Map<string, PhysicalRobotOption>) => {
  if (item.runningRobot?.readiness.state !== 'READY') return false
  const physical = robotsByCode.get(item.runningRobot.robotCode)
  return physical ? isRobotOnline(physical) : true
}

/**
 * Map versions: the scans still running, figure chips that filter the list, and one row per area. The top action asks
 * for a new area name before offering import or scan; persisted empty areas can create their first version in place.
 * Existing version rows keep their area and version context when the user rescans or assigns a robot.
 */
export default function TechnicalMapsPage() {
  const maps = useAllMapVersions()
  const areas = useMapAreas()
  const robots = usePhysicalRobots()
  const robotsByCode = new Map((robots.data ?? []).map(robot => [robot.robotCode, robot]))
  const mapFilter: Record<MapFilter, (item: MapVersionItem) => boolean> = {
    all: () => true,
    usable: item => item.canUseForPoiPreparation,
    assign: item => item.canUseForPoiPreparation && !hasAssignedMapRobot(item),
    // A robot assigned but not ready or offline cannot run anything on the map, so the figure counts only ready + online ones.
    ready: item => isReadyAndOnline(item, robotsByCode),
    unchecked: item => item.technicalCheckStatus === 'PENDING',
    empty: () => false,
  }
  const [searchParams] = useSearchParams()
  // `?scan=1` (with `scanRobot`/`scanArea` from a failed scan's "Thử lại") opens the rescan dialog for that area.
  const [dialog, setDialog] = useState<OpenDialog | null>(() => {
    if (!searchParams.get('scan')) return null
    const scanArea = searchParams.get('scanArea') ?? undefined
    const robotId = searchParams.get('scanRobot') ?? undefined
    return scanArea
      ? { kind: 'rescan', area: { areaKey: scanArea, displayName: scanArea }, robotId }
      : { kind: 'scan', robotId }
  })
  const [retiring, setRetiring] = useState<MapVersionItem | null>(null)
  const [tab, setTab] = useState<'active' | 'retired'>('active')
  const [filter, setFilter] = useState<MapFilter>('all')
  // An area's row shows its newest version still in use, so retiring the newest one falls back to the one before (ADR-0041).
  const items = (maps.data ?? []).filter(item => !isRetired(item))
  const duplicates = useDuplicateAreaNames(items)
  const knownAreaKeys = new Set((maps.data ?? []).map(item => item.map.areaKey))
  const emptyAreas = (areas.data ?? []).filter(area =>
    area.versionCount !== undefined
      ? area.versionCount === 0
      : !knownAreaKeys.has(area.areaKey) && !area.activeVersionCount,
  )
  const retired = (maps.data ?? []).filter(isRetired)
  // ADR-0097: the "Ngừng sử dụng" tab lists areas, so its figure counts areas with a retired version.
  const retiredAreaCount = new Set(retired.map(item => item.map.areaKey)).size
  const latest = latestAreaVersions(items)
  const usable = latest.filter(mapFilter.usable)
  // A version POIs can be written on but no robot holds yet: nothing on it can be checked on site (2.8).
  const usableWithoutRobot = latest.filter(mapFilter.assign).length
  const ready = latest.filter(mapFilter.ready).length
  const unchecked = latest.filter(mapFilter.unchecked).length
  const pick = (next: MapFilter) => { setFilter(next); setTab('active') }
  const pressed = (value: MapFilter) => tab === 'active' && filter === value

  return (
    <TechnicalPage>
      <PageHeader
        eyebrow="Chuẩn bị"
        title="Bản đồ"
        description="Tạo khu vực rồi nhập gói ROS có sẵn hoặc quét bằng robot. Bản đồ mới cần gán robot và kiểm tra triển khai đạt trước khi dùng cho POI và Tour."
        action={
          <button type="button" className={buttonClass('primary')} onClick={() => setDialog({ kind: 'createArea' })}>
              <Radar size={15} aria-hidden="true" />
              Tạo khu vực mới
          </button>
        }
      />
      <ActiveScans />

      <p className="mb-4 text-[13px] text-[#5b6b7f]"><strong className="font-semibold text-[#334155]">Bản đồ đã kiểm tra</strong> dùng để soạn POI. <strong className="font-semibold text-[#334155]">Robot sẵn sàng</strong> mới có thể kiểm POI và chạy tại khu vực.</p>
      {!maps.isPending && !maps.error && <div role="group" aria-label="Tình trạng bản đồ" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={techPanelClass}><TechTile icon={Bot} label="Có robot sẵn sàng" value={ready} hint="Khu vực có thể kiểm POI" pressed={pressed('ready')} onClick={() => pick('ready')} /></div>
        <div className={techPanelClass}><TechTile icon={CircleCheck} label="Cần gán robot" value={usableWithoutRobot} hint="Bản đồ đã kiểm tra" pressed={pressed('assign')} onClick={() => pick('assign')} /></div>
        <div className={techPanelClass}><TechTile icon={Clock} label="Chưa kiểm triển khai" value={unchecked} hint="Khu vực cần kiểm tra" pressed={pressed('unchecked')} onClick={() => pick('unchecked')} /></div>
        <div className={techPanelClass}><TechTile icon={MapIcon} label="Chưa có bản đồ" value={areas.isPending ? '…' : areas.error ? '-' : emptyAreas.length} hint="Quét bằng robot để tạo phiên bản 1" pressed={pressed('empty')} onClick={() => pick('empty')} /></div>
      </div>}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {!maps.isPending && !maps.error ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <div role="group" aria-label="Lọc khu vực" className="flex flex-wrap gap-1.5">
              <FilterChip label="Có bản đồ" value={latest.length} pressed={pressed('all')} onClick={() => pick('all')} />
              <FilterChip label="Dùng được để soạn POI" value={usable.length} pressed={pressed('usable')} onClick={() => pick('usable')} />
            </div>
            {filter !== 'all' && filter !== 'empty' && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => pick('all')}>Xóa bộ lọc</button>}
          </div>
        ) : <span />}
        <SlidingSwitch label="Lọc theo tình trạng sử dụng" value={tab} onChange={setTab}
          options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: `Ngừng sử dụng${retiredAreaCount > 0 ? ` (${retiredAreaCount})` : ''}` }]} />
      </div>

      {maps.isPending ? <section className={techPanelClass}><p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p></section>
      : maps.error ? <section className={techPanelClass}><div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(maps.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void maps.refetch()}>Tải lại danh sách bản đồ</button></div></section>
      : tab === 'retired' ? <RetiredAreaList items={retired} activeAreaKeys={new Set(items.map(item => item.map.areaKey))} />
      : filter === 'empty' ? <section className={techPanelClass} aria-label="Khu vực chưa có bản đồ">
        <TechPanelHead title="Khu vực chưa có bản đồ" description="Chưa có bản đồ. Quét bằng robot để tạo phiên bản 1." />
        {areas.isPending ? <p role="status" className="p-4 text-[13px] text-[#5b6b7f]">Đang tải khu vực…</p>
          : areas.error ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(areas.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại khu vực</button></div>
          : emptyAreas.length ? <ul className="divide-y divide-[#f1f5f9]">
            {emptyAreas.map(area => {
              const title = areaLabel(area.displayName, area.areaKey, duplicates)
              return <li key={area.areaKey} className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#0f172a]">{title}</p>
                  <p className="text-xs text-[#5b6b7f]">Chưa có bản đồ</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setDialog({ kind: 'rescan', area, fixedArea: true })}>{mappingText.scanWithRobot}</button>
                  {area.canDelete
                    ? <button type="button" className={buttonClass('danger', 'sm')} aria-label={`Xóa khu vực ${title}`} onClick={() => setDialog({ kind: 'deleteArea', area, title })}><Trash2 size={14} aria-hidden="true" />Xóa</button>
                    : <span className="text-xs text-[#64748b]">{areaDeleteBlockedText(area.deleteBlockedBy)}</span>}
                </div>
              </li>
            })}
          </ul>
          : <EmptyState variant="empty" title="Không có khu vực nào chưa có bản đồ" />}
      </section>
      : items.length || emptyAreas.length ? <MapVersionTable items={items} emptyAreas={emptyAreas} robots={robots.data} initialMapVersionId={searchParams.get('map')} filter={filter === 'all' ? undefined : mapFilter[filter]} onClearFilter={() => setFilter('all')}
        onRescan={(area, sourceVersionNumber) => setDialog({ kind: 'rescan', area, sourceVersionNumber })} onScanArea={area => setDialog({ kind: 'rescan', area, fixedArea: true })} onUpload={area => setDialog({ kind: 'upload', area })} onRetire={setRetiring}
        onAssignMap={mapVersionId => setDialog({ kind: 'assign', mapVersionId })}
        onDeployCheck={(robotCode, mapVersionId) => setDialog({ kind: 'deployCheck', robotCode, mapVersionId })}
        onViewRobot={(robotId, robotCode) => setDialog({ kind: 'viewRobot', robotId, robotCode })}
        onUnassignRobot={robot => setDialog({ kind: 'unassign', robot })}
        onRetireArea={(area, title) => setDialog({ kind: 'retireArea', area, title })} onDeleteArea={(area, title) => setDialog({ kind: 'deleteArea', area, title })}
        onModel={item => setDialog({ kind: 'model', mapVersionId: item.map.id })}
        onViewModel={item => setDialog({ kind: 'viewModel', mapVersionId: item.map.id })} />
      : <section className={techPanelClass}><EmptyState variant="empty" title={retired.length ? 'Không có bản đồ đang dùng' : 'Chưa có bản đồ'} description={retired.length ? 'Mọi phiên bản đã ngừng sử dụng. Khôi phục ở tab Ngừng sử dụng hoặc tạo khu vực mới.' : 'Tạo khu vực mới rồi nhập bản đồ có sẵn hoặc quét bằng robot.'} /></section>}

      {dialog?.kind === 'createArea' && <CreateMapAreaDialog
        onImport={initialAreaName => setDialog({ kind: 'importNew', initialAreaName })}
        onScan={newAreaName => setDialog({ kind: 'scan', newAreaName })}
        onClose={() => setDialog(null)} />}

      {dialog?.kind === 'scan' && (
        <ScanMapDialog
          key={`new-${dialog.newAreaName ?? ''}-${dialog.robotId ?? ''}`}
          forceNewArea={dialog.newAreaName !== undefined}
          initialNewAreaName={dialog.newAreaName}
          initialRobotId={dialog.robotId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'rescan' && (
        <ScanMapDialog
          key={`rescan-${dialog.area.areaKey}-${dialog.sourceVersionNumber ?? ''}-${dialog.robotId ?? ''}`}
          area={{
            areaKey: dialog.area.areaKey,
            displayName: items.find(item => item.map.areaKey === dialog.area.areaKey)?.map.areaName ?? dialog.area.displayName,
          }}
          fixedAreaVersionNumber={dialog.sourceVersionNumber}
          fixedArea={dialog.fixedArea}
          initialRobotId={dialog.robotId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'upload' && <UploadVersionDialog key={dialog.area.areaKey} area={dialog.area} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'importNew' && <ImportNewMapDialog key={`${dialog.area?.areaKey ?? dialog.initialAreaName ?? 'new'}`} area={dialog.area} initialAreaName={dialog.initialAreaName} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'assign' && (
        <RobotMapAssignmentModal
          key={`assign-${dialog.mapVersionId}`}
          initialMapVersionId={dialog.mapVersionId}
          fixedMapVersionId={dialog.mapVersionId}
          otherRobots={robots.data}
          onDeployCheck={(robot, mapVersionId) => setDialog({ kind: 'deployCheck', robotCode: robot.robotCode, mapVersionId })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'deployCheck' && (
        <DeploymentCheckModal
          key={`deploy-${dialog.robotCode}-${dialog.mapVersionId}`}
          robotCode={dialog.robotCode}
          mapVersionId={dialog.mapVersionId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'viewRobot' && (
        <RobotSetupModal
          key={`robot-${dialog.robotId}`}
          robotId={dialog.robotId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'unassign' && (
        <RobotUnassignDialog
          key={`unassign-${dialog.robot.id}`}
          robot={dialog.robot}
          onDone={() => setDialog(null)}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'retireArea' && (
        <RetireMapAreaDialog
          key={dialog.area.areaKey}
          area={dialog.area}
          title={dialog.title}
          assignedRobots={assignedRobotsForArea(items, dialog.area.areaKey)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'deleteArea' && <DeleteMapAreaDialog key={dialog.area.areaKey} area={dialog.area} title={dialog.title} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'model' && (() => {
        const item = items.find(version => version.map.id === dialog.mapVersionId)
        return item && <MapModelDialog key={item.map.id} item={item} versions={items.filter(version => version.map.areaKey === item.map.areaKey)} onClose={() => setDialog(null)} />
      })()}
      {dialog?.kind === 'viewModel' && (() => {
        const item = items.find(version => version.map.id === dialog.mapVersionId)
        return item?.model && <MapModelViewDialog key={item.map.id} item={{ ...item, model: item.model }}
          onEdit={() => setDialog({ kind: 'model', mapVersionId: item.map.id })} onClose={() => setDialog(null)} />
      })()}
      {retiring && <RetireMapDialog key={retiring.map.id} map={retiring.map} onClose={() => setRetiring(null)} />}
    </TechnicalPage>
  )
}

const isRetired = isMapVersionRetired

function assignedRobotsForArea(items: MapVersionItem[], areaKey: string): AreaAssignedRobot[] {
  const byId = new Map<string, AreaAssignedRobot>()
  for (const item of items) {
    if (item.map.areaKey !== areaKey) continue
    if (item.assignedRobots !== undefined) {
      for (const robot of item.assignedRobots) {
        if (!byId.has(robot.robotId)) {
          byId.set(robot.robotId, {
            robotId: robot.robotId,
            robotCode: robot.robotCode,
            displayName: item.runningRobot?.robotCode === robot.robotCode ? item.runningRobot.displayName : null,
          })
        }
      }
    } else if (item.runningRobot && !byId.has(item.runningRobot.id)) {
      byId.set(item.runningRobot.id, {
        robotId: item.runningRobot.id,
        robotCode: item.runningRobot.robotCode,
        displayName: item.runningRobot.displayName,
      })
    }
  }
  return [...byId.values()]
}

/** One figure that filters the list: "Dùng được để soạn POI 3", pressed while it is the filter in force. */
function FilterChip({ label, value, pressed, onClick }: { label: string; value: number; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} aria-label={`${label}: ${value}`} onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-[color,background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] active:scale-[0.97] motion-reduce:transition-none ${pressed ? 'border-[#2d719e] bg-[#e6f1f9] text-[#173b59]' : 'border-[#e2e8f0] bg-white text-[#334155] hover:border-[#cbd5e1] hover:bg-[#f8fafc]'}`}>
      {label}
      <b className={`tabular-nums ${pressed ? 'text-[#2d719e]' : value === 0 ? 'text-[#8392a5]' : 'text-[#0f172a]'}`}>{value}</b>
    </button>
  )
}

/** The scans still running, each one a link back to its screen; nothing when there are none. */
function ActiveScans() {
  const sessions = useMappingSessions(true)
  if (!sessions.data?.length) return null
  return (
    <section aria-label={mappingText.activeSessions} className="mb-4 space-y-2">
      {sessions.data.map(session => <Notice key={session.id} role="none" tone="info"
        action={<Link to={mappingSessionPath(session.id)} className={buttonClass('secondary', 'sm')}>{mappingText.openSession}</Link>}>
        {mappingText.stateLabel[session.state]}: {session.areaName} bằng {session.robotCode}, từ {formatTime(session.startedAt)}
      </Notice>)}
    </section>
  )
}

/**
 * The "Ngừng sử dụng" tab, one row per area (ADR-0097): how many of its versions are retired, the newest stop with who and
 * why. Every retired version has exactly one "Khôi phục": on the area when it is the only one, otherwise on its own row,
 * so the button always says which version comes back.
 */
function RetiredAreaList({ items, activeAreaKeys }: { items: MapVersionItem[]; activeAreaKeys: Set<string> }) {
  const reopen = useReopenMap()
  const restore = useRestoreMapArea()
  const mapVersionLabel = useMapLabel()
  const duplicates = useDuplicateAreaNames()
  const listId = useId()
  // The tab already chose this list, so it opens expanded; each area's versions start folded to keep the page short.
  const [listOpen, setListOpen] = useState(true)
  const [openAreas, setOpenAreas] = useState<ReadonlySet<string>>(() => new Set())
  const toggleArea = (areaKey: string) => setOpenAreas(current => {
    const next = new Set(current)
    if (next.has(areaKey)) next.delete(areaKey)
    else next.add(areaKey)
    return next
  })
  const byArea = new Map<string, MapVersionItem[]>()
  for (const item of items) byArea.set(item.map.areaKey, [...(byArea.get(item.map.areaKey) ?? []), item])
  const newestStop = (versions: MapVersionItem[]) => versions.reduce((latest, item) => ((item.map.retiredAt ?? '') > latest ? item.map.retiredAt ?? '' : latest), '')
  const areas = [...byArea.values()]
    .map(versions => [...versions].sort((a, b) => b.map.versionNumber - a.map.versionNumber))
    .sort((a, b) => newestStop(b).localeCompare(newestStop(a)))
  const error = restore.error ?? reopen.error
  const busy = restore.isPending || reopen.isPending
  if (!areas.length) return <section className={techPanelClass}><EmptyState variant="empty" title="Không có khu vực ngừng sử dụng" description="Khu vực hoặc phiên bản bị ngừng sẽ hiện ở đây, kèm lý do và người ngừng." /></section>
  return (
    <section className={techPanelClass} aria-label="Khu vực ngừng sử dụng">
      <TechPanelHead title={`Khu vực ngừng sử dụng (${areas.length})`} description="Khu có nhiều phiên bản đã ngừng thì chọn khôi phục từng phiên bản"
        action={<CollapseButton open={listOpen} controls={listId} onToggle={() => setListOpen(open => !open)}>{`Xem ${areas.length} khu vực`}</CollapseButton>} />
      {restore.data && (restore.data.skippedVersions?.length ?? 0) > 0 && (
        <p role="status" className="m-3 rounded-lg bg-[#fff8eb] px-3 py-2 text-[13px] font-semibold text-[#8a5300]">
          Khôi phục {restore.data.displayName}: {formatMapAreaRestoreSummary(restore.data)}
        </p>
      )}
      {error && <p role="alert" className="m-3 rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(error)}</p>}
      {listOpen && <ul id={listId} className="divide-y divide-[#f1f5f9]">
        {areas.map((versions, index) => {
          const { map } = versions[0]
          const title = areaLabel(map.areaName, map.areaKey, duplicates)
          const newest = [...versions].sort((a, b) => (b.map.retiredAt ?? '').localeCompare(a.map.retiredAt ?? ''))[0].map
          const versionsOpen = openAreas.has(map.areaKey)
          const versionsId = `${listId}-area-${index}`
          return <li key={map.areaKey} aria-label={`Khu vực ${title}`} className="px-[18px] py-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0f172a]">{title}</p>
                <p className="text-[12.5px] text-[#5b6b7f]">
                  {versions.length} phiên bản đã ngừng{activeAreaKeys.has(map.areaKey) ? ' · khu vực còn phiên bản đang dùng' : ''}
                  {' · '}ngừng gần nhất {newest.retiredAt ? formatDateTime(newest.retiredAt) : ''}{newest.retiredByName ? ` · ${newest.retiredByName}` : ''}
                </p>
                {newest.retirementReason && <p className="mt-0.5 break-words text-[13px] text-[#2d3748]">Lý do: {newest.retirementReason}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <CollapseButton open={versionsOpen} controls={versionsId} onToggle={() => toggleArea(map.areaKey)}
                  label={versionsOpen ? `Thu gọn phiên bản của ${title}` : `Xem ${versions.length} phiên bản của ${title}`}>{`Xem ${versions.length} phiên bản`}</CollapseButton>
                {versions.length === 1 && <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`Khôi phục khu vực ${title}`} disabled={busy}
                  onClick={() => { reopen.reset(); restore.reset(); restore.mutate({ areaKey: map.areaKey, displayName: map.areaName }) }}>Khôi phục</button>}
              </div>
            </div>
            {versionsOpen && <ul id={versionsId} className="mt-2 ml-0.5 border-l-2 border-[#f1f5f9]" aria-label={`Phiên bản đã ngừng của ${title}`}>
              {versions.map(({ map: version }) => <li key={version.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 pl-3 text-[12.5px] text-[#5b6b7f]">
                <span className="font-semibold text-[#334155]">{mapVersionLabel(version)}</span>
                <span>Ngừng {version.retiredAt ? formatDateTime(version.retiredAt) : ''}{version.retiredByName ? ` · ${version.retiredByName}` : ''}</span>
                {version.retirementReason && <span className="break-words">Lý do: {version.retirementReason}</span>}
                {versions.length > 1 && <button type="button" className={`${buttonClass('secondary', 'sm')} ml-auto`} aria-label={`Khôi phục ${mapVersionLabel(version)}`} disabled={busy}
                  onClick={() => { restore.reset(); reopen.reset(); reopen.mutate(version) }}>Khôi phục</button>}
              </li>)}
            </ul>}
          </li>
        })}
      </ul>}
    </section>
  )
}

/** A show/hide toggle: `children` names what opens it, "Thu gọn" folds it back, and the chevron turns with it. */
function CollapseButton({ open, controls, onToggle, label, children }: { open: boolean; controls: string; onToggle: () => void; label?: string; children: string }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} aria-label={label} onClick={onToggle}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] font-semibold text-[#2d719e] hover:bg-[#f1f5f9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e]">
      <ChevronDown size={14} aria-hidden="true" className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      {open ? 'Thu gọn' : children}
    </button>
  )
}
