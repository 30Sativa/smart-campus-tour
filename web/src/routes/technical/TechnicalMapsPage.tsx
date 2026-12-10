import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { LoaderCircle, Radar } from 'lucide-react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass } from '../../components/ui/ui-classes'
import { ScanMapDialog } from '../../features/technical/ScanMapDialog'
import { UploadVersionDialog } from '../../features/technical/UploadVersionDialog'
import { MapVersionTable } from '../../features/technical/MapVersionTable'
import { SlidingSwitch, TechPanelHead, TechnicalPage, techPanelClass } from '../../features/technical/TechnicalUi'
import { RetireMapDialog } from '../../features/technical/RetireMapDialog'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { useAllMapVersions, useMapLabel, useMappingSessions, useReopenMap } from '../../features/technical/technical-hooks'
import { errorText, mappingText } from '../../features/technical/technical-format'
import { mappingSessionPath } from '../../features/technical/technical-nav'
import { Notice } from '../../components/ui/Notice'
import type { MapAreaOption, MapVersionItem } from '../../features/technical/api/technical'

type MapFilter = 'all' | 'usable' | 'ready' | 'unchecked'

/** What the page has open: new-area scan, area rescan (from a row or a failed scan's "Thử lại"), or area upload. */
type OpenDialog =
  | { kind: 'scan'; robotId?: string }
  | { kind: 'rescan'; area: MapAreaOption; robotId?: string }
  | { kind: 'upload'; area: MapAreaOption }

/** What each figure counts, per version; the table keeps an area when any of its versions is counted. */
const MAP_FILTER: Record<MapFilter, (item: MapVersionItem) => boolean> = {
  all: () => true,
  usable: item => item.canUseForPoiPreparation,
  // A robot assigned but not ready cannot run anything on the map, so the figure counts only ready ones.
  ready: item => item.runningRobot?.readiness.state === 'READY',
  unchecked: item => item.technicalCheckStatus === 'PENDING',
}

/**
 * Map versions: the scans still running, figure chips that filter the list, and one row per area. "Quét bằng robot" at
 * the top creates a new area by scanning; each area row shows its one next step and keeps "Quét lại" (robot only) and
 * "Tải phiên bản mới" (.zip only), both creating the next version of that area, in its "..." menu.
 */
export default function TechnicalMapsPage() {
  const maps = useAllMapVersions()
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
  const retired = (maps.data ?? []).filter(isRetired)
  const usable = items.filter(MAP_FILTER.usable)
  // A version POIs can be written on but no robot holds yet: nothing on it can be checked on site (2.8).
  const usableWithoutRobot = usable.filter(item => !item.runningRobot).length
  const ready = items.filter(MAP_FILTER.ready).length
  const unchecked = items.filter(MAP_FILTER.unchecked).length
  const pick = (next: MapFilter) => { setFilter(next); setTab('active') }
  const pressed = (value: MapFilter) => tab === 'active' && filter === value

  return (
    <TechnicalPage>
      <PageHeader
        eyebrow="Chuẩn bị"
        title="Bản đồ"
        description="Quét bản đồ bằng robot, gán cho robot và kiểm tra triển khai trước khi dùng cho POI và Tour."
        action={
          <button type="button" className={buttonClass('primary')} onClick={() => setDialog({ kind: 'scan' })}>
            <Radar size={15} aria-hidden="true" />
            {mappingText.scanWithRobot}
          </button>
        }
      />
      <ActiveScans />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {!maps.isPending && !maps.error ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <div role="group" aria-label="Tình trạng bản đồ" className="flex flex-wrap gap-1.5">
              <FilterChip label="Tất cả phiên bản" value={items.length} pressed={pressed('all')} onClick={() => pick('all')} />
              <FilterChip label="Dùng được để soạn POI" value={usable.length} pressed={pressed('usable')} onClick={() => pick('usable')} />
              <FilterChip label="Có robot sẵn sàng" value={ready} pressed={pressed('ready')} onClick={() => pick('ready')} />
              <FilterChip label="Chưa kiểm" value={unchecked} pressed={pressed('unchecked')} onClick={() => pick('unchecked')} />
            </div>
            {usableWithoutRobot > 0 && <span className="text-xs text-[#5b6b7f]">{usableWithoutRobot} bản đồ dùng được nhưng chưa có robot</span>}
          </div>
        ) : <span />}
        <SlidingSwitch label="Lọc theo tình trạng sử dụng" value={tab} onChange={setTab}
          options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: `Ngừng sử dụng${retired.length > 0 ? ` (${retired.length})` : ''}` }]} />
      </div>

      {maps.isPending ? <section className={techPanelClass}><p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p></section>
      : maps.error ? <section className={techPanelClass}><div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(maps.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void maps.refetch()}>Tải lại danh sách bản đồ</button></div></section>
      : tab === 'retired' ? <RetiredMapList items={retired} />
      : items.length ? <MapVersionTable items={items} initialMapVersionId={searchParams.get('map')} filter={filter === 'all' ? undefined : MAP_FILTER[filter]} onClearFilter={() => setFilter('all')}
        onRescan={area => setDialog({ kind: 'rescan', area })} onUpload={area => setDialog({ kind: 'upload', area })} onRetire={setRetiring} />
      : <section className={techPanelClass}><EmptyState variant="empty" title={retired.length ? 'Không có bản đồ đang dùng' : 'Chưa có bản đồ'} description={retired.length ? 'Mọi phiên bản đã ngừng sử dụng. Mở lại ở tab Ngừng sử dụng hoặc thêm bản đồ mới.' : 'Bấm Quét bằng robot để dựng bản đồ cho một khu vực.'} /></section>}

      {dialog?.kind === 'scan' && (
        <ScanMapDialog
          key={`new-${dialog.robotId ?? ''}`}
          initialRobotId={dialog.robotId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'rescan' && (
        <ScanMapDialog
          key={`rescan-${dialog.area.areaKey}-${dialog.robotId ?? ''}`}
          area={{
            areaKey: dialog.area.areaKey,
            displayName: items.find(item => item.map.areaKey === dialog.area.areaKey)?.map.areaName ?? dialog.area.displayName,
          }}
          initialRobotId={dialog.robotId}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'upload' && <UploadVersionDialog key={dialog.area.areaKey} area={dialog.area} onClose={() => setDialog(null)} />}
      {retiring && <RetireMapDialog key={retiring.map.id} map={retiring.map} onClose={() => setRetiring(null)} />}
    </TechnicalPage>
  )
}

const isRetired = (item: MapVersionItem) => item.map.status === 'RETIRED'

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

/** One row per retired version, newest retirement first; history stays readable and "Mở lại" lifts only the stop. */
function RetiredMapList({ items }: { items: MapVersionItem[] }) {
  const reopen = useReopenMap()
  const mapVersionLabel = useMapLabel()
  const sorted = [...items].sort((a, b) => (b.map.retiredAt ?? '').localeCompare(a.map.retiredAt ?? ''))
  if (!sorted.length) return <section className={techPanelClass}><EmptyState variant="empty" title="Không có phiên bản ngừng sử dụng" description="Phiên bản bị ngừng sẽ hiện ở đây, kèm lý do và người ngừng." /></section>
  return (
    <section className={techPanelClass} aria-label="Phiên bản bản đồ ngừng sử dụng">
      <TechPanelHead title="Phiên bản ngừng sử dụng" description="Mở lại để dùng tiếp phiên bản đó" />
      {reopen.error && <p role="alert" className="m-3 rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errorText(reopen.error)}</p>}
      <ul className="divide-y divide-[#f1f5f9]">
        {sorted.map(({ map }) => <li key={map.id} className="flex flex-col gap-2 px-[18px] py-3.5 transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#0f172a]">{mapVersionLabel(map)}</p>
            <p className="text-[12.5px] text-[#5b6b7f]">Ngừng {map.retiredAt ? formatDateTime(map.retiredAt) : ''}{map.retiredByName ? ` · ${map.retiredByName}` : ''}</p>
            {map.retirementReason && <p className="mt-0.5 break-words text-[13px] text-[#2d3748]">Lý do: {map.retirementReason}</p>}
          </div>
          <button type="button" className={`${buttonClass('secondary', 'sm')} self-start sm:self-auto`} aria-label={`Mở lại ${mapVersionLabel(map)}`} disabled={reopen.isPending} onClick={() => { reopen.reset(); reopen.mutate(map) }}>Mở lại</button>
        </li>)}
      </ul>
    </section>
  )
}
