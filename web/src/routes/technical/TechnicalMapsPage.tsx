import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Activity, Bot, CircleCheck, Layers, LoaderCircle, Radar } from 'lucide-react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass } from '../../components/ui/ui-classes'
import { AddMapPanel, type AddMapSource } from '../../features/technical/AddMapPanel'
import { MapVersionTable } from '../../features/technical/MapVersionTable'
import { SlidingSwitch, TechPanelHead, TechTile, TechTiles, TechnicalPage, techPanelClass } from '../../features/technical/TechnicalUi'
import { RetireMapDialog } from '../../features/technical/RetireMapDialog'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { useAllMapVersions, useMapLabel, useMappingSessions, useReopenMap } from '../../features/technical/technical-hooks'
import { errorText, mapText, mappingText } from '../../features/technical/technical-format'
import { mappingSessionPath } from '../../features/technical/technical-nav'
import { Notice } from '../../components/ui/Notice'
import type { MapVersionItem } from '../../features/technical/api/technical'

type MapFilter = 'all' | 'usable' | 'ready' | 'unchecked'

type AddMapTarget = {
  source: AddMapSource
  areaKey?: string
  robotId?: string
  request: number
  focus: boolean
}

/** What each figure counts, per version; the table keeps an area when any of its versions is counted. */
const MAP_FILTER: Record<MapFilter, (item: MapVersionItem) => boolean> = {
  all: () => true,
  usable: item => item.canUseForPoiPreparation,
  // A robot assigned but not ready cannot run anything on the map, so the figure counts only ready ones.
  ready: item => item.runningRobot?.readiness.state === 'READY',
  unchecked: item => item.technicalCheckStatus === 'PENDING',
}

/**
 * Map versions: figures that filter the list, the areas and their versions, and the unified "Thêm bản đồ" panel
 * beside them (upload .zip or scan with a robot).
 */
export default function TechnicalMapsPage() {
  const maps = useAllMapVersions()
  const [searchParams] = useSearchParams()
  // `?scan=1` (with `scanRobot`/`scanArea` from a failed scan's "Thử lại") opens "Thêm bản đồ" on "Quét bằng robot".
  const [addMapTarget, setAddMapTarget] = useState<AddMapTarget>(() => searchParams.get('scan')
    ? {
        source: 'scan',
        robotId: searchParams.get('scanRobot') ?? undefined,
        areaKey: searchParams.get('scanArea') ?? undefined,
        request: 1,
        focus: true,
      }
    : { source: 'upload', request: 0, focus: false })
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
  const areaCount = new Set(items.map(item => item.map.areaKey)).size
  const pick = (next: MapFilter) => { setFilter(next); setTab('active') }
  const pressed = (value: MapFilter) => tab === 'active' && filter === value

  return (
    <TechnicalPage>
      <PageHeader
        eyebrow="Chuẩn bị"
        title="Bản đồ"
        description="Thêm bản đồ bằng tệp .zip hoặc quét bằng robot, gán cho robot và kiểm tra triển khai trước khi dùng cho POI và Tour."
        action={
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => setAddMapTarget(current => ({ source: 'scan', request: current.request + 1, focus: true }))}
          >
            <Radar size={15} aria-hidden="true" />
            {mappingText.scanWithRobot}
          </button>
        }
      />
      <ActiveScans />

      {!maps.isPending && !maps.error && (
        <div className="mb-4">
          <TechTiles label="Tình trạng bản đồ" selected={tab === 'active' ? filter : undefined}>
            <TechTile icon={Layers} label="Phiên bản" value={items.length} hint={areaCount ? `${areaCount} khu vực` : undefined} pressed={pressed('all')} onClick={() => pick('all')} />
            <TechTile icon={CircleCheck} label="Dùng được để soạn POI" value={usable.length} hint={usableWithoutRobot ? mapText.noRobotYet(usableWithoutRobot) : undefined} pressed={pressed('usable')} onClick={() => pick('usable')} />
            <TechTile icon={Bot} label="Có robot sẵn sàng" value={ready} pressed={pressed('ready')} onClick={() => pick('ready')} />
            <TechTile icon={Activity} label="Chưa từng kiểm tra triển khai" value={unchecked} hint={unchecked ? 'Gán cho robot rồi kiểm' : undefined} pressed={pressed('unchecked')} onClick={() => pick('unchecked')} />
          </TechTiles>
        </div>
      )}

      <SlidingSwitch className="mb-3" label="Lọc theo tình trạng sử dụng" value={tab} onChange={setTab}
        options={[{ value: 'active', label: 'Đang dùng' }, { value: 'retired', label: `Ngừng sử dụng${retired.length > 0 ? ` (${retired.length})` : ''}` }]} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {maps.isPending ? <section className={techPanelClass}><p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p></section>
          : maps.error ? <section className={techPanelClass}><div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(maps.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void maps.refetch()}>Tải lại danh sách bản đồ</button></div></section>
          : tab === 'retired' ? <RetiredMapList items={retired} />
          : items.length ? <MapVersionTable items={items} initialMapVersionId={searchParams.get('map')} filter={filter === 'all' ? undefined : MAP_FILTER[filter]} onClearFilter={() => setFilter('all')}
            onUpload={area => setAddMapTarget(current => ({ source: 'upload', areaKey: area.areaKey, request: current.request + 1, focus: true }))} onRetire={setRetiring} />
          : <section className={techPanelClass}><EmptyState variant="empty" title={retired.length ? 'Không có bản đồ đang dùng' : 'Chưa có bản đồ'} description={retired.length ? 'Mọi phiên bản đã ngừng sử dụng. Mở lại ở tab Ngừng sử dụng hoặc thêm bản đồ mới.' : 'Tải tệp .zip hoặc quét bằng robot ở khung Thêm bản đồ.'} /></section>}

        <AddMapPanel
          key={`${addMapTarget.source}-${addMapTarget.areaKey ?? 'new'}-${addMapTarget.robotId ?? ''}-${addMapTarget.request}`}
          activeVersions={items}
          initialSource={addMapTarget.source}
          initialAreaKey={addMapTarget.areaKey}
          initialRobotId={addMapTarget.robotId}
          focusOnMount={addMapTarget.focus}
          onDone={() => setAddMapTarget(current => ({ source: 'upload', request: current.request, focus: false }))}
        />
      </div>
      {retiring && <RetireMapDialog key={retiring.map.id} map={retiring.map} onClose={() => setRetiring(null)} />}
    </TechnicalPage>
  )
}

const isRetired = (item: MapVersionItem) => item.map.status === 'RETIRED'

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
