import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Archive, FileText, Maximize2, MapPinOff, Pencil, Plus, RotateCcw, Send, Trash2, Volume2, X } from 'lucide-react'
import { FilterBar, LoadErrorPanel, PageHeader, SearchField } from '../../../components/ui/ConsolePrimitives'
import { ActiveFilters, FilterPopover } from '../../../components/ui/FilterPopover'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { cardClass, buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { formatDateTime } from '../../../components/ui/date-time'
import { headPresetLabel } from '../../../features/pois/head-camera-preset'
import { staffMapLabels } from '../../../features/maps/staff-map-labels'
import { rosToImage } from '../../../features/maps/raster/occupancy-grid'
import { fitView } from '../../../features/maps/raster/fit-view'
import { ZoomableMap, type MapPlacement } from '../../../features/maps/raster/ZoomableMap'
import { useMapRaster } from '../../../features/maps/raster/use-map-raster'
import { isTouchScreen, mapZoomHint } from '../../../features/maps/raster/touch-screen'
import { awaitingAgainText, effectiveFailRecord, poiStatus, type PoiStatus } from '../../../features/pois/poi-status'
import { QuickApproveNarration } from '../../../features/pois/QuickApproveNarration'
import { RouteScheduledToursList } from '../../../features/tours/route-usage/RouteScheduledTours'
import { useAuthStore } from '../../../stores/auth-store'
import { Notice } from '../../../components/ui/Notice'
import { EmptyState } from '../../../components/ui/EmptyState'
import { errorText } from '../../../api/error-text'
import { ToneBadge } from '../../../components/ui/ToneBadge'
import { ConsolePage } from '../../../components/ui/ConsolePage'
import { SkeletonRows } from '../../../components/ui/ConsoleTable'
import type { MapVersionItem } from '../../../features/maps/api/maps'
import { mapCheckLabel } from '../../../features/maps/map-labels'
import { useMapVersions } from '../../../features/maps/hooks'
import { type PoiProposal, poisApi } from '../../../features/pois/api/pois'
import { narrationStatus, routeUseLine, VERIFICATION } from '../../../features/pois/poi-labels'
import { useDeletePoiProposal, usePoiProposals, useReactivatePoiProposal, useRetirePoiProposal } from '../../../features/pois/hooks'
import { poiToursApi } from '../../../features/tours/route-usage/poi-tours-api'

type Status = PoiStatus
/** A retired POI (ADR-0062) has its own filter and label; the check-state filters leave it out. */
type Filter = 'all' | Status | 'RETIRED'
const POI_SORT_OPTIONS = [
  { value: 'original', label: 'Thứ tự ban đầu' },
  { value: 'name', label: 'Tên A-Z' },
  { value: 'name-desc', label: 'Tên Z-A' },
  { value: 'updated-desc', label: 'Cập nhật mới nhất' },
  { value: 'updated', label: 'Cập nhật cũ nhất' },
] as const
type PoiSort = typeof POI_SORT_OPTIONS[number]['value']

function comparePois(a: PoiProposal, b: PoiProposal, sort: PoiSort) {
  if (sort === 'name' || sort === 'name-desc') {
    const order = a.revision.name.localeCompare(b.revision.name, 'vi', { numeric: true, sensitivity: 'base' })
    return sort === 'name' ? order : -order
  }
  if (sort === 'updated' || sort === 'updated-desc') {
    const order = Date.parse(a.revision.createdAt) - Date.parse(b.revision.createdAt)
    return sort === 'updated' ? order : -order
  }
  return 0
}
const statusOf = poiStatus
const isRetired = (p: PoiProposal) => Boolean(p.retiredAt)
const RETIRED_CHIP = 'bg-[#eef0f3] text-[#5a6473]'
const matchesFilter = (p: PoiProposal, filter: Filter) =>
  filter === 'all' || (filter === 'RETIRED' ? isRetired(p) : !isRetired(p) && statusOf(p) === filter)
/**
 * On the map a point is a white disc ringed and numbered in the console accent, a failed one in red, a retired one in
 * grey; the chosen one is filled. Labels come from `VERIFICATION`.
 */
const NEUTRAL_PIN = '#2d719e'
const FAIL_PIN = '#e05a4f'
const RETIRED_PIN = '#94a3b8'
const SELECTED_PIN = '#2d719e'
const PIN: Record<Status, string> = { DRAFT: NEUTRAL_PIN, WAIT: NEUTRAL_PIN, PASS: NEUTRAL_PIN, FAIL: FAIL_PIN }
const ORDER: Status[] = ['DRAFT', 'WAIT', 'PASS', 'FAIL']
const card = `${cardClass} min-w-0`
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] focus-visible:ring-offset-2'
const tool = `grid size-9 place-items-center rounded-xl border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] disabled:opacity-40 ${focus}`
/** A long name is cut on the map; the card and the list print it whole. */
const pinLabel = (name: string) => name.length > 24 ? `${name.slice(0, 23)}…` : name

/**
 * POI proposals on one map version: one toolbar, the map, and a numbered list beside it. Every point carries its
 * number and name, and choosing one on the map or in the list opens a card beside its pin with its notes and next
 * step. Same numbers on map and list. Staff proposes; only Technical Staff records a check.
 */
export default function StaffManagePoisPage() {
  const [params, setParams] = useSearchParams()
  const sort = POI_SORT_OPTIONS.find(option => option.value === params.get('sort'))?.value ?? 'original'
  const proposals = usePoiProposals()
  const mapVersions = useMapVersions()
  const [filter, setFilter] = useState<Filter>('all')
  const [deployedOnly, setDeployedOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedMap, setSelectedMap] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const everyProposal = useMemo(() => proposals.data ?? [], [proposals.data])
  // A map a robot is ready on now (ADR-0066), not one whose last passing check happened to be there.
  const deployedMaps = new Set(mapVersions.data?.filter(item => item.runningRobot?.readiness.state === 'READY').map(item => item.map.id))
  const all = deployedOnly ? everyProposal.filter(p => deployedMaps.has(p.revision.mapVersionId)) : everyProposal
  const maps = [...new Map(all.map(p => [p.revision.mapVersionId, { id: p.revision.mapVersionId, key: p.revision.mapKey }])).values()]
  const mapVersionId = maps.some(map => map.id === selectedMap) ? selectedMap : maps[0]?.id ?? ''
  const scoped = all.filter(p => p.revision.mapVersionId === mapVersionId)
  const number = new Map(scoped.map((p, index) => [p.id, index + 1]))
  const count = (f: Filter) => scoped.filter((p) => matchesFilter(p, f)).length
  const rows = scoped.filter((p) => matchesFilter(p, filter) && `${p.revision.name} ${p.revision.purpose}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => comparePois(a, b, sort))
  // Nothing is open until someone picks a point, so the whole map is in view on arrival.
  const selected = rows.find(p => p.id === chosen)
  const chooseSort = (next: PoiSort) => {
    setParams(previous => {
      const copy = new URLSearchParams(previous)
      if (next === 'original') copy.delete('sort')
      else copy.set('sort', next)
      return copy
    }, { replace: true })
  }
  const listRef = useRef<HTMLUListElement>(null)
  // A point chosen on the map may sit below the fold of the list, so bring its row into view.
  useEffect(() => { listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [selected?.id, sort])
  const mapItems = mapVersions.data ?? []
  const blocked = !mapVersions.isPending && !mapVersions.error && !mapItems.some(item => item.canUseForPoiPreparation)
  const mapName = (id: string, fallback: string) => {
    const found = mapItems.find(item => item.map.id === id)?.map
    return found ? staffMapLabels(mapItems)(found) : fallback
  }

  return <ConsolePage>
    <PageHeader eyebrow="Nội dung tham quan" title="Quản lý POI"
      description="Bấm một điểm trên bản đồ hoặc trong danh sách để xem ghi chú và việc cần làm. Chỉ điểm đã đạt và có thuyết minh đã duyệt mới dùng được khi tạo tuyến."
      action={<>
        <Link to="/staff/manage/pois/thu-thuyet-minh" className={buttonClass('secondary')}><Volume2 size={16} aria-hidden="true" />Chạy thử thuyết minh</Link>
        {blocked
          // The reason is printed, not a hover tooltip, so it reaches touch screens and screen readers too.
          ? <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1"><span id="poi-create-blocked" className="text-xs text-[#b7791f]">Chưa có bản đồ nào đạt kiểm tra kỹ thuật</span><button type="button" disabled aria-describedby="poi-create-blocked" className={buttonClass('primary')}><Plus size={16} aria-hidden="true" />Tạo điểm tham quan</button></span>
          : <Link to="/staff/manage/pois/new" className={buttonClass('primary')}><Plus size={16} aria-hidden="true" />Tạo điểm tham quan</Link>}
      </>} />

    {/* Search and status stay visible; the popover holds the robot condition. */}
    <div className={`${card} mb-4 px-1 py-1`}>
      <FilterBar divider={false}
        search={<SearchField value={search} onChange={setSearch} label="Tìm POI" placeholder="Tìm tên, mục đích POI…" className="w-full" />}
        primary={<div role="group" aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-1">
          {([['all', 'Tất cả', scoped.length], ...ORDER.map(key => [key, VERIFICATION[key].label, count(key)] as const), ['RETIRED', 'Ngưng dùng', count('RETIRED')]] as const).map(([key, label, n]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key as Filter)}
              className={`inline-flex h-[30px] items-center gap-1.5 rounded-full px-[11px] text-[12.5px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 ${focus} ${filter === key ? 'bg-[#edf3fb] text-[#4a6fa5]' : 'text-[#475569] hover:bg-[#f1f5f9]'}`}>
              {label}<span className={`text-[11.5px] tabular-nums ${filter === key ? 'text-[#4a6fa5]' : 'text-[#94a3b8]'}`}>{n}</span>
            </button>
          ))}
        </div>}
        trailing={<FilterPopover title="Lọc điểm" description="Điều kiện robot" activeCount={deployedOnly ? 1 : 0}
          resultCount={proposals.isSuccess ? rows.length : undefined} resultNoun="điểm" onReset={() => setDeployedOnly(false)}>
          <label className="flex cursor-pointer items-start gap-2 text-[13px] text-[#334155]">
            <input type="checkbox" checked={deployedOnly} onChange={e => setDeployedOnly(e.target.checked)} className="mt-0.5 size-4 rounded border-[#cbd5e1] accent-[#2d719e]" />
            Chỉ bản đồ đang chạy trên robot
          </label>
        </FilterPopover>}
        conditions={<ActiveFilters conditions={deployedOnly ? [{ id: 'deployed', label: 'Chỉ bản đồ đang chạy trên robot', onRemove: () => setDeployedOnly(false) }] : []} />}
      />
    </div>
    {deployedOnly && mapVersions.isError && <div className="mb-3"><Notice tone="danger">Không tải được thông tin triển khai bản đồ.</Notice></div>}

    {/* The map leads because POIs are places; the list stays beside it, and a chosen point opens its card on the map. */}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      {proposals.isSuccess && <div className="min-w-0 xl:sticky xl:top-4">
        <PoiMap mapVersionId={mapVersionId} mapSelector={maps.length > 0 ? <div className="min-w-0 flex-1 sm:ml-auto sm:max-w-[70%]">
            <select title="" aria-label="Bản đồ" value={mapVersionId} onChange={e => { setSelectedMap(e.target.value); setChosen(null) }} className={inputClass}>
              {maps.map(map => <option key={map.id} value={map.id}>{mapName(map.id, map.key)}</option>)}
            </select>
          </div> : null} proposals={rows} framed={scoped} number={number} selected={selected} onSelect={setChosen} onClose={() => setChosen(null)} />
      </div>}

      {/* Beside the map the list is as tall as the map card and scrolls inside, so many POIs never stretch the page. */}
      <section className={`${card} flex min-w-0 flex-col xl:max-h-[calc(min(70vh,620px)+8.75rem)]`} aria-label="Danh sách đề xuất POI">
        <div className="flex min-h-[50px] flex-wrap items-center justify-between gap-3 border-b border-[#eef1f4] px-3.5 py-2.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.005em] text-[#1e293b]">Danh sách điểm</h2>
            {proposals.isSuccess && <p className="mt-px text-[12.5px] text-[#64748b]">{scoped.length} điểm{rows.length !== scoped.length ? `, đang hiện ${rows.length}` : ''}</p>}
          </div>
          {/* Each option reads "Sắp xếp: ...", as in the demo, so the control needs no separate caption. */}
          <select aria-label="Sắp xếp điểm" value={sort} onChange={event => chooseSort(event.target.value as PoiSort)} disabled={!proposals.isSuccess} className={`${inputClass} text-[13px] sm:h-[34px] sm:min-h-0 sm:w-auto sm:py-0`}>
            {POI_SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>Sắp xếp: {option.label}</option>)}
          </select>
        </div>
        {proposals.isPending ? <SkeletonRows rows={4} /> : proposals.error ? <LoadErrorPanel title="Không tải được đề xuất POI." onRetry={() => void proposals.refetch()} /> : !rows.length ?
          (blocked && !everyProposal.length ? <NoEligibleMap maps={mapItems} /> : <EmptyState variant="empty" title={all.length || deployedOnly ? 'Không có POI khớp bộ lọc' : 'Chưa có đề xuất POI'} description={all.length || deployedOnly ? 'Đổi trạng thái hoặc từ khóa để tìm điểm tham quan.' : 'Tạo đề xuất từ một bản đồ đã tải lên.'} />) :
          <ul ref={listRef} aria-label="Điểm tham quan" className="min-h-0 divide-y divide-[#f1f5f9] overflow-y-auto">{rows.map((p) => {
            const verification = VERIFICATION[statusOf(p)]
            const narration = narrationStatus(p.narration)
            const use = routeUseLine(p)
            const active = p.id === selected?.id
            return <li key={p.id} data-active={active} className={active ? 'bg-[#f5f9fd]' : ''}>
              <button type="button" onClick={() => setChosen(active ? null : p.id)} aria-pressed={active} aria-label={`Chọn ${p.revision.name}`}
                className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors duration-150 motion-reduce:transition-none ${focus} ${active ? '' : 'hover:bg-[#f8fafc]'}`}>
                <span aria-hidden="true" className={`grid size-[26px] shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums transition-colors duration-200 motion-reduce:transition-none ${active ? 'bg-[#2d719e] text-white' : 'bg-[#eef4fa] text-[#2d719e]'}`}>{number.get(p.id)}</span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm font-semibold text-[#1e293b]">{p.revision.name}</b>
                  <span className="block truncate text-[12.5px] text-[#64748b]">{p.revision.purpose}</span>
                  {/* Both axes, each named, in one style; a retired POI takes no work on either, so it shows one chip. */}
                  <span className="mt-1.5 flex flex-wrap gap-1.5">{isRetired(p)
                    ? <ToneBadge tone="muted">Ngưng dùng</ToneBadge>
                    : <><ToneBadge tone={verification.tone}>Kiểm chứng: {verification.label}</ToneBadge><ToneBadge tone={narration.tone}>Thuyết minh: {narration.label}</ToneBadge></>}</span>
                  <span className={`mt-1.5 block text-xs font-semibold ${use.usable ? 'text-[#15803d]' : 'text-[#64748b]'}`}>Dùng được cho tuyến: {use.text}</span>
                </span>
              </button>
            </li>
          })}</ul>}
      </section>
    </div>
  </ConsolePage>
}

type Missing = { key: string; text: string; reason?: string; action?: { label: string; tab: 'vi-tri' | 'thuyet-minh' | null; icon: typeof Send }; approve?: boolean }

/** One line of the FAIL reason in effect, from the same history the POI page reads (shared query cache). */
function useFailReason(proposal: PoiProposal, enabled: boolean): string {
  const history = useQuery({ queryKey: ['technical', 'poi-history', proposal.id], queryFn: () => poisApi.getPoiHistory(proposal.id), enabled })
  if (!enabled) return ''
  if (history.isPending) return 'Đang tải lý do…'
  if (history.isError) return 'Không tải được lý do.'
  const record = effectiveFailRecord(proposal.revision, history.data.revisions, history.data.verificationRecords)
  return record?.reason?.trim() || 'Không ghi lý do.'
}

/** Who wrote or approved the narration and when, so the card answers "who do I ask" without opening the POI. */
function narrationNote(summary: PoiProposal['narration']): string {
  if (summary?.approved) {
    const approved = `Đã duyệt bởi ${summary.approved.approvedByName}, ${formatDateTime(summary.approved.approvedAt)}`
    return summary.draft ? `${approved}. Có bản nháp mới của ${summary.draft.lastEditedByName}.` : approved
  }
  if (summary?.draft) return `Bản nháp của ${summary.draft.lastEditedByName}, sửa lúc ${formatDateTime(summary.draft.lastEditedAt)}`
  return 'Chưa viết.'
}

/** Beside the pin while there is room for it on both the map and the screen; docked to the map's foot otherwise. */
function cardPlacement(spot: MapPlacement): CSSProperties {
  // The map shares its row with the list, so a narrower card keeps it beside the pin on a laptop screen.
  const width = spot.width >= 760 ? 340 : 300
  const gap = 26
  if (spot.width < 540 || !spot.visible) return { left: 8, right: 8, bottom: 8, maxHeight: '62%' }
  const fitsRight = spot.x + gap + width <= spot.width - 8
  const fitsLeft = spot.x - gap - width >= 8
  // A pin near the middle fits on neither side; the card takes the roomier side and stays inside the map.
  const left = fitsRight ? spot.x + gap
    : fitsLeft ? spot.x - gap - width
      : spot.x > spot.width / 2 ? 8 : spot.width - 8 - width
  // A pin in the upper half hangs the card down from it, one in the lower half stands it up, so it never runs off.
  return spot.y < spot.height / 2
    ? { left, width, top: Math.max(8, spot.y - 36), maxHeight: spot.height - Math.max(8, spot.y - 36) - 8 }
    : { left, width, bottom: Math.max(8, spot.height - spot.y - 36), maxHeight: spot.height - Math.max(8, spot.height - spot.y - 36) - 8 }
}

/**
 * The chosen point, opened beside its pin: its statuses, everything it still lacks before a route can use it (one
 * line and one action each), and the notes a reader needs to understand it, so Staff never has to open the POI just
 * to find out what it is. Every action opens the POI page.
 */
function PoiCard({ proposal, n, style, onClose }: { proposal: PoiProposal; n: number; style: CSSProperties; onClose: () => void }) {
  const status = statusOf(proposal)
  const retired = isRetired(proposal)
  const userId = useAuthStore(state => state.user?.userId)
  const failReason = useFailReason(proposal, status === 'FAIL' && !retired)
  const summary = proposal.narration
  const verification = VERIFICATION[status]
  const narration = narrationStatus(summary)
  const use = routeUseLine(proposal)
  // The server refuses a self-approval, so the last editor is told a second Staff has to approve it.
  const selfLastEditor = Boolean(summary?.draft && userId && summary.draft.lastEditedByUserId === userId)
  const missing = ([
    status === 'DRAFT' && { key: 'submit', text: 'Chưa gửi kiểm chứng.', action: { label: 'Gửi kiểm chứng', tab: null, icon: Send } },
    status === 'WAIT' && { key: 'wait', text: awaitingAgainText(proposal.revision) ?? 'Đang chờ kỹ thuật viên kiểm tra trên robot.' },
    status === 'FAIL' && { key: 'fail', text: 'Kiểm chứng không đạt.', reason: failReason, action: { label: 'Xem lý do và sửa', tab: 'vi-tri', icon: Pencil } },
    !summary?.approved && !summary?.draft && { key: 'write', text: 'Chưa có thuyết minh.', action: { label: 'Viết thuyết minh', tab: 'thuyet-minh', icon: Pencil } },
    !summary?.approved && summary?.draft && { key: 'approve', text: selfLastEditor ? 'Thuyết minh chờ duyệt, chờ một Staff khác duyệt.' : 'Thuyết minh chờ duyệt.', action: { label: 'Mở thuyết minh', tab: 'thuyet-minh', icon: FileText }, approve: !selfLastEditor },
  ] as Array<Missing | false | null | undefined>).filter((item): item is Missing => Boolean(item))
  // A plain way into the POI only when no line already offers one.
  const plainLink = retired || !missing.some(item => item.action)
  const href = (tab: string | null) => `/staff/manage/pois/${proposal.id}${tab ? `?tab=${tab}` : ''}`
  const note = proposal.revision.description?.trim()
  return (
    <section aria-label="Điểm đang chọn" style={style}
      className="absolute z-10 flex flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white text-left shadow-md">
      <div className="flex items-start gap-3 border-b border-[#f1f5f9] px-4 py-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-[#2d719e] text-sm font-bold text-white tabular-nums">{n}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] leading-snug font-semibold text-[#0f172a]">{proposal.revision.name}</h3>
          {proposal.revision.purpose && <p className="text-xs text-[#64748b]">{proposal.revision.purpose}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Đóng thẻ điểm" className={`grid size-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f1f5f9] ${focus}`}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-3">
        <div>
          <div className="flex flex-wrap gap-1.5">{retired
            ? <ToneBadge tone="muted">Ngưng dùng</ToneBadge>
            : <><ToneBadge tone={verification.tone}>Kiểm chứng: {verification.label}</ToneBadge><ToneBadge tone={narration.tone}>Thuyết minh: {narration.label}</ToneBadge></>}</div>
          <p className={`mt-1.5 text-xs ${use.usable ? 'text-[#166534]' : 'text-[#718096]'}`}>Dùng được cho tuyến: {use.text}</p>
        </div>
        {retired
          ? <p className={`rounded-xl px-3.5 py-2.5 text-[13px] ${RETIRED_CHIP}`}>Đã ngưng dùng. Tuyến và Tour đã lưu vẫn giữ điểm này, nhưng tuyến mới không chọn được và điểm không sửa hay gửi kiểm được.</p>
          : missing.length
            ? <ul aria-label="Việc còn thiếu" className="divide-y divide-[#eef2f6] rounded-xl bg-[#f8fafc] text-[13px] text-[#475569]">{missing.map((item, index) =>
              <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5">
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block">{item.text}</span>
                  {item.reason && <span title={item.reason} className="block truncate text-[#a4473d]">Lý do: {item.reason}</span>}
                </span>
                {/* A second Staff approves the draft here; the last editor still gets the way into the POI page. */}
                {item.approve ? <QuickApproveNarration proposal={proposal} primary={index === 0} />
                  : item.action && <Link to={href(item.action.tab)} className={buttonClass(index === 0 ? 'primary' : 'secondary', 'sm')}><item.action.icon size={14} aria-hidden="true" />{item.action.label}</Link>}
              </li>)}</ul>
            : <p className="rounded-xl bg-[#edf3fc] px-3.5 py-2.5 text-[13px] text-[#3f62a0]">Dùng được khi tạo tuyến.</p>}
        {/* The notes: what the place is and who to ask, the same facts the POI page holds, in reading order. */}
        <dl aria-label="Ghi chú điểm" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-[#64748b]">Ghi chú</dt>
          <dd className={`whitespace-pre-line ${note ? 'text-[#334155]' : 'text-muted'}`}>{note || 'Chưa có ghi chú.'}</dd>
          <dt className="text-[#64748b]">Thuyết minh</dt>
          <dd className="text-[#334155]">{narrationNote(summary)}
            {/* A newer draft beside an approved version is not a missing step, so it is approved from this line. */}
            {!retired && summary?.approved && summary.draft && !selfLastEditor && <span className="mt-1.5 block"><QuickApproveNarration proposal={proposal} /></span>}</dd>
          <dt className="text-[#64748b]">Đầu camera VR</dt>
          <dd className="font-semibold text-[#334155]">{headPresetLabel(proposal.revision.cameraPreset)}</dd>
          <dt className="text-[#64748b]">Cập nhật</dt>
          <dd className="text-[#334155]">{formatDateTime(proposal.revision.createdAt)}</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#f1f5f9] pt-3 empty:hidden">
          {plainLink && <Link to={href(null)} className={buttonClass('secondary', 'sm')}><FileText size={14} aria-hidden="true" />Xem đề xuất</Link>}
          {/* The server decides (ADR-0102): delete while no route, retired ones included, stops at it; else only retire. */}
          {proposal.canRetire && <RetirePoi proposal={proposal} />}
          {proposal.canReactivate && <ReactivatePoi proposal={proposal} />}
          {/* Removing the point for good is the riskiest action here, so it comes last. */}
          {proposal.canDelete && <DeletePoi proposal={proposal} />}
        </div>
        {!proposal.canDelete && Boolean(proposal.deleteBlockedBy?.length) && <p className="text-xs text-[#64748b]">Đã dùng trong tuyến {proposal.deleteBlockedBy!.join(', ')}, chỉ ngừng sử dụng được.</p>}
      </div>
    </section>
  )
}

/** ADR-0102: deletes a POI no route uses, for good, after one confirmation; a refusal stays in the dialog. */
function DeletePoi({ proposal }: { proposal: PoiProposal }) {
  const [open, setOpen] = useState(false)
  const remove = useDeletePoiProposal()
  const close = () => { setOpen(false); remove.reset() }
  return <>
    <button type="button" onClick={() => setOpen(true)} className={buttonClass('danger', 'sm')}><Trash2 size={14} aria-hidden="true" />Xóa POI</button>
    {open && <ConfirmationDialog open tone="danger" withReason={false} busyLabel="Đang xóa…" title={`Xóa ${proposal.revision.name}?`} confirmLabel="Xóa POI"
      busy={remove.isPending} error={remove.error ? errorText(remove.error) : null} onCancel={close}
      onConfirm={() => remove.mutate(proposal, { onSuccess: () => setOpen(false) })}
      description="Bạn chắc chắn muốn xóa? Chưa có tuyến nào dùng điểm này, kể cả tuyến đã ngừng sử dụng. POI, các lần kiểm tra bằng robot, kết quả kiểm chứng và thuyết minh của nó sẽ bị xóa hẳn, không khôi phục được." />}
  </>
}

/** "Ngưng dùng" for a POI a route uses (ADR-0062): saved routes and Tours keep it, new routes cannot pick it. */
function RetirePoi({ proposal }: { proposal: PoiProposal }) {
  const [open, setOpen] = useState(false)
  const retire = useRetirePoiProposal()
  // Loaded only while the dialog is open, like "Ngừng sử dụng tuyến" (DeactivateRouteDialog).
  const tours = useQuery({ queryKey: ['technical', 'poi-scheduled-tours', proposal.id], queryFn: () => poiToursApi.poiScheduledTours(proposal.id), enabled: open })
  const close = () => { setOpen(false); retire.reset() }
  return <>
    <button type="button" onClick={() => setOpen(true)} className={buttonClass('secondary', 'sm')}><Archive size={14} aria-hidden="true" />Ngưng dùng</button>
    <ConfirmationDialog open={open} tone="danger" withReason={false} title={`Ngưng dùng ${proposal.revision.name}?`} confirmLabel="Ngưng dùng" busyLabel="Đang lưu…"
      busy={retire.isPending} error={retire.error ? errorText(retire.error) : null} onCancel={close}
      onConfirm={() => retire.mutate(proposal, { onSuccess: () => setOpen(false) })}
      description="Điểm này đã nằm trong tuyến nên không xóa được. Tuyến và Tour đã lưu không đổi gì và vẫn chạy điểm này. Sau khi ngưng dùng, tuyến mới không chọn được điểm này, và điểm không sửa, gửi kiểm hay đổi thuyết minh được cho tới khi dùng lại.">
      {tours.isPending ? <p aria-busy="true" className="text-xs text-[#64748b]">Đang tải Tour đã lên lịch…</p>
        : tours.isError ? <p role="alert" className="text-xs text-[#b23e31]">Không tải được danh sách Tour đã lên lịch. Đóng hộp thoại rồi thử lại.</p>
        : !tours.data.length ? <p className="text-xs text-[#64748b]">Không có Tour nào đã lên lịch đi qua điểm này.</p>
        : <div className="text-sm">
          <p className="font-medium text-[#334155]">{tours.data.length} Tour đã lên lịch đi qua điểm này, vẫn chạy như cũ:</p>
          <RouteScheduledToursList tours={tours.data} />
        </div>}
    </ConfirmationDialog>
  </>
}

function ReactivatePoi({ proposal }: { proposal: PoiProposal }) {
  const reactivate = useReactivatePoiProposal()
  return <span className="inline-flex flex-wrap items-center gap-2">
    <button type="button" disabled={reactivate.isPending} onClick={() => reactivate.mutate(proposal)} className={buttonClass('secondary', 'sm')}><RotateCcw size={14} aria-hidden="true" />{reactivate.isPending ? 'Đang lưu…' : 'Dùng lại'}</button>
    {reactivate.error && <span role="alert" className="text-xs text-[#a4473d]">{errorText(reactivate.error)}</span>}
  </span>
}

/** No map has passed its technical check yet, so there is nowhere to place a POI. */
function NoEligibleMap({ maps }: { maps: MapVersionItem[] }) {
  const mapLabel = staffMapLabels(maps)
  return <div className="px-6 py-10 text-center">
    <MapPinOff size={28} className="mx-auto text-[#b7791f]" aria-hidden="true" />
    <h2 className="mt-3 text-[15px] font-semibold text-[#0f172a]">Chưa thể tạo điểm tham quan</h2>
    <p className="mx-auto mt-1 max-w-md text-sm text-[#64748b]">Cần ít nhất một bản đồ đã được kỹ thuật viên kiểm tra đạt.</p>
    {maps.length > 0
      ? <ul className="mx-auto mt-4 max-w-md divide-y divide-[#eef1f4] rounded-xl border border-[#e2e8f0] text-left text-sm">
        {maps.map(item => <li key={item.map.id} className="flex items-center justify-between gap-3 px-3 py-2"><span className="text-[#334155]">{mapLabel(item.map)}</span><ToneBadge tone={item.technicalCheckStatus === 'FAILED' ? 'danger' : 'warn'}>{mapCheckLabel(item.technicalCheckStatus)}</ToneBadge></li>)}
      </ul>
      : <p className="mt-3 text-sm text-[#64748b]">Hệ thống chưa có bản đồ nào được tải lên.</p>}
  </div>
}

/**
 * The listed POIs on their map, numbered like the list, named, and coloured by check state. A point opens its card
 * beside it; the card follows the pin through zoom and drag. Escape or the card's close button puts it away.
 */
function PoiMap({ proposals, framed, mapVersionId, mapSelector, number, selected, onSelect, onClose }: { proposals: PoiProposal[]; framed: PoiProposal[]; mapVersionId: string; mapSelector: ReactNode; number: Map<string, number>; selected?: PoiProposal; onSelect: (id: string) => void; onClose: () => void }) {
  const { map, error, retry } = useMapRaster(mapVersionId)
  const frame = useRef<HTMLElement>(null)
  const [touch] = useState(isTouchScreen)
  const header = <div className="flex min-h-[50px] flex-wrap items-center gap-3 border-b border-[#eef1f4] px-3.5 py-2">
    <h2 className="shrink-0 text-[15px] font-semibold tracking-[-0.005em] text-[#1e293b]">Bản đồ</h2>
    {mapSelector}
    <button type="button" className={`${tool} shrink-0`} aria-label="Toàn màn hình" onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.()) }}><Maximize2 size={16} aria-hidden="true" /></button>
  </div>
  if (!mapVersionId) return <section className={`${card} p-6 text-center text-[13px] text-[#718096]`} aria-label="Bản đồ POI">Chưa có bản đồ cho các POI đang lọc.</section>
  if (error) return <section ref={frame} className={card} aria-label="Bản đồ POI">{header}<LoadErrorPanel title="Không tải được bản đồ." description={error} onRetry={retry} /></section>
  if (!map) return <section ref={frame} className={`${card} overflow-hidden`} aria-label="Bản đồ POI">{header}<SkeletonRows rows={6} label="Đang tải bản đồ" /></section>
  const selectedId = selected?.id
  const points = proposals.map((p) => ({ p, at: rosToImage(map, { x: p.revision.x, y: p.revision.y }) }))
  const selectedAt = points.find(({ p }) => p.id === selectedId)?.at
  // The frame fits every POI on this version, not just the filtered ones, so changing tab or search never re-zooms the map.
  const fitted = fitView(map, framed.map((p) => rosToImage(map, { x: p.revision.x, y: p.revision.y })))
  // Escape inside a confirmation dialog belongs to the dialog, which closes itself.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && selected && !(event.target as Element).closest('[role="dialog"]')) onClose()
  }
  return (
    <section ref={frame} className={`${card} overflow-hidden`} aria-label="Bản đồ POI" onKeyDown={onKeyDown}>
      {header}
      <div className="m-3.5 overflow-hidden rounded-xl border border-[#f1f5f9] bg-[#f8fafc]">
      <ZoomableMap key={map.imageUrl} map={map} fitted={fitted} className="h-[min(70vh,620px)]" role="img" label={`Bản đồ ${map.mapKey} với ${points.length} POI`} reveal={selectedAt}
        overlay={place => selected && selectedAt && <PoiCard key={selected.id} proposal={selected} n={number.get(selected.id) ?? 0} style={cardPlacement(place(selectedAt))} onClose={onClose} />}>
        {/* The chosen pin is drawn last so a point at the same spot never covers it. */}
        {({ unit }) => [...points].sort((a, b) => Number(a.p.id === selectedId) - Number(b.p.id === selectedId)).map(({ p, at }) => {
          const active = p.id === selectedId
          const n = number.get(p.id) ?? 0
          const r = (active ? 15 : 12) * unit
          const ring = isRetired(p) ? RETIRED_PIN : PIN[statusOf(p)]
          return (
            <g key={p.id} role="button" tabIndex={0} aria-pressed={active} aria-label={`${n}. ${p.revision.name}, ${isRetired(p) ? 'Ngưng dùng' : `Kiểm chứng: ${VERIFICATION[statusOf(p)].label}, Thuyết minh: ${narrationStatus(p.narration).label}`}`} onClick={() => active ? onClose() : onSelect(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (active) onClose(); else onSelect(p.id) } }} className="cursor-pointer focus:outline-none" data-retired={isRetired(p) || undefined}>
              <circle cx={at.u} cy={at.v} r={r} fill={active ? SELECTED_PIN : isRetired(p) ? '#f1f5f9' : '#fff'} stroke={active ? '#fff' : ring} strokeWidth={(active ? 2.5 : 2.25) * unit} />
              {active && <circle cx={at.u} cy={at.v} r={r + 6 * unit} fill="none" stroke={SELECTED_PIN} strokeOpacity={0.35} strokeWidth={5 * unit} />}
              <text x={at.u} y={at.v + 5 * unit} textAnchor="middle" fontSize={14 * unit} fontWeight={700} fill={active ? '#fff' : ring}>{n}</text>
              {/* Every point is named, so the map reads without the list; the white halo keeps it legible on walls. */}
              <text aria-hidden="true" x={at.u + r + 5 * unit} y={at.v + 4.5 * unit} fontSize={12.5 * unit} fontWeight={active ? 700 : 600} fill={active ? '#1d4ed8' : isRetired(p) ? '#94a3b8' : '#334155'}
                stroke="#fff" strokeWidth={3.5 * unit} strokeLinejoin="round" paintOrder="stroke">{pinLabel(p.revision.name)}</text>
            </g>
          )
        })}
      </ZoomableMap>
      </div>
      <div className="mx-3.5 mb-3 -mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#64748b]">
        {([[NEUTRAL_PIN, '#fff', 'Điểm tham quan'], [FAIL_PIN, '#fff', VERIFICATION.FAIL.label], [RETIRED_PIN, '#f1f5f9', 'Ngưng dùng'], [SELECTED_PIN, SELECTED_PIN, 'Đang chọn']] as const).map(([ring, fill, label]) => <span key={label} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full border-2" style={{ borderColor: ring, background: fill }} />{label}</span>)}
        <span className="ml-auto">{selected ? 'Esc hoặc bấm lại điểm để đóng thẻ.' : mapZoomHint(touch)}</span>
      </div>
    </section>
  )
}
