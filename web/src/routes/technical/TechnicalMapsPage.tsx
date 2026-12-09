import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Activity, Bot, CircleCheck, FileArchive, Layers, LoaderCircle, Radar, Upload } from 'lucide-react'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { MapVersionTable } from '../../features/technical/MapVersionTable'
import { SlidingSwitch, TechPanelHead, TechTile, TechTiles, TechnicalPage, techPanelClass } from '../../features/technical/TechnicalUi'
import { areaKeyFrom, areaLabel, duplicateAreaNames, sameAreaName } from '../../features/technical/poi-labels'
import { RetireMapDialog } from '../../features/technical/RetireMapDialog'
import { formatDateTime, formatTime } from '../../components/ui/date-time'
import { prefersReducedMotion } from '../../features/technical/technical-motion'
import { useAllMapVersions, useMapAreas, useMapLabel, useMappingSessions, useReopenMap, useUploadMap } from '../../features/technical/technical-hooks'
import { errorText, mapText, mappingText, mapUploadFieldErrors } from '../../features/technical/technical-format'
import { MappingStartDialog } from '../../features/technical/MappingStartDialog'
import { mappingSessionPath } from '../../features/technical/technical-nav'
import { Notice } from '../../components/ui/Notice'
import type { MapAreaOption, MapVersionItem } from '../../features/technical/api/technical'

type MapFilter = 'all' | 'usable' | 'ready' | 'unchecked'

/** What each figure counts, per version; the table keeps an area when any of its versions is counted. */
const MAP_FILTER: Record<MapFilter, (item: MapVersionItem) => boolean> = {
  all: () => true,
  usable: item => item.canUseForPoiPreparation,
  // A robot assigned but not ready cannot run anything on the map, so the figure counts only ready ones.
  ready: item => item.runningRobot?.readiness.state === 'READY',
  unchecked: item => item.technicalCheckStatus === 'PENDING',
}

/**
 * Map versions: figures that filter the list, the areas and their versions, and the upload form beside them, so a new
 * version is one step from the list it joins. Assigning a map to a robot and recording deployment checks belong
 * strictly to the Robot page's setup dialog.
 */
export default function TechnicalMapsPage() {
  const maps = useAllMapVersions()
  const [searchParams, setSearchParams] = useSearchParams()
  // `?scan=1` (with `scanRobot`/`scanArea` from a failed scan's "Thử lại") opens "Quét bằng robot" on that choice.
  const [scanDialog, setScanDialog] = useState<{ robotId?: string; areaKey?: string } | null>(() => searchParams.get('scan')
    ? { robotId: searchParams.get('scanRobot') ?? undefined, areaKey: searchParams.get('scanArea') ?? undefined } : null)
  const closeScanDialog = () => {
    setScanDialog(null)
    if (searchParams.has('scan')) setSearchParams(current => { const next = new URLSearchParams(current); for (const key of ['scan', 'scanRobot', 'scanArea']) next.delete(key); return next }, { replace: true })
  }
  // "Tải phiên bản mới" in a version's detail: the upload form opens on that area. `request` restarts it each time.
  const [uploadTarget, setUploadTarget] = useState<{ area: MapAreaOption | null; request: number }>({ area: null, request: 0 })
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
        description="Tải lên hoặc quét bằng robot, và quản lý phiên bản bản đồ. Gán bản đồ cho robot và kiểm tra triển khai làm trong trang Robot."
        action={<button type="button" className={buttonClass('secondary')} onClick={() => setScanDialog({})}><Radar size={15} aria-hidden="true" />{mappingText.scanWithRobot}</button>}
      />
      <ActiveScans />

      {!maps.isPending && !maps.error && (
        <div className="mb-4">
          <TechTiles label="Tình trạng bản đồ" selected={tab === 'active' ? filter : undefined}>
            <TechTile icon={Layers} label="Phiên bản đã tải lên" value={items.length} hint={areaCount ? `${areaCount} khu vực` : undefined} pressed={pressed('all')} onClick={() => pick('all')} />
            <TechTile icon={CircleCheck} label="Dùng được để soạn POI" value={usable.length} hint={usableWithoutRobot ? mapText.noRobotYet(usableWithoutRobot) : undefined} pressed={pressed('usable')} onClick={() => pick('usable')} />
            <TechTile icon={Bot} label="Có robot sẵn sàng" value={ready} pressed={pressed('ready')} onClick={() => pick('ready')} />
            <TechTile icon={Activity} label="Chưa từng kiểm tra triển khai" value={unchecked} hint={unchecked ? 'Cần gán cho robot rồi kiểm tra' : undefined} pressed={pressed('unchecked')} onClick={() => pick('unchecked')} />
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
            onUpload={area => setUploadTarget(current => ({ area, request: current.request + 1 }))} onRetire={setRetiring} />
          : <section className={techPanelClass}><EmptyState variant="empty" title={retired.length ? 'Không có bản đồ đang dùng' : 'Chưa có bản đồ'} description={retired.length ? 'Mọi phiên bản đã ngừng sử dụng. Mở lại ở tab Ngừng sử dụng hoặc tải phiên bản mới.' : 'Tải tệp bản đồ đầu tiên lên ở khung Tải lên bản đồ mới.'} /></section>}

        <UploadPanel key={`${uploadTarget.area?.areaKey ?? 'new-area'}-${uploadTarget.request}`} initialArea={uploadTarget.area} focusOnMount={uploadTarget.request > 0}
          onDone={() => setUploadTarget(current => ({ area: null, request: current.request }))} />
      </div>
      {retiring && <RetireMapDialog key={retiring.map.id} map={retiring.map} onClose={() => setRetiring(null)} />}
      {scanDialog && <MappingStartDialog initialRobotId={scanDialog.robotId} initialAreaKey={scanDialog.areaKey} onClose={closeScanDialog} />}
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

const formatSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** The upload form, always beside the list. Opened from a version's detail it starts on that area and takes the focus. */
function UploadPanel({ initialArea, focusOnMount, onDone }: { initialArea: MapAreaOption | null; focusOnMount: boolean; onDone: () => void }) {
  const upload = useUploadMap()
  const areas = useMapAreas()
  const panelRef = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<'new' | 'existing'>(initialArea ? 'existing' : 'new')
  const [areaKey, setAreaKey] = useState(initialArea?.areaKey ?? '')
  const [areaName, setAreaName] = useState(initialArea?.displayName ?? '')
  const [keyEdited, setKeyEdited] = useState(false)
  const [packageFile, setPackageFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  useEffect(() => {
    if (!focusOnMount || !panelRef.current) return
    panelRef.current.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    panelRef.current.querySelector<HTMLElement>('select, input:not([type=radio])')?.focus({ preventScroll: true })
  }, [focusOnMount])
  const uploadErrors = upload.error ? mapUploadFieldErrors(upload.error) : {}
  const matchingArea = areas.data?.find(area => area.areaKey === areaKey)
  const duplicateNewKey = mode === 'new' && Boolean(matchingArea)
  // The server refuses a new area whose name, trimmed and ignoring case, another area has (MAP_AREA_NAME_TAKEN); say so while typing.
  const takenNameArea = mode === 'new' && areaName.trim() ? areas.data?.find(area => sameAreaName(area.displayName, areaName)) : undefined
  const areaReady = !areas.isPending && !areas.isError && (mode === 'new' ? !duplicateNewKey && !takenNameArea && Boolean(areaKey && areaName.trim()) : Boolean(matchingArea))
  const missing = !packageFile ? 'Chọn tệp bản đồ (.zip) để tải lên.' : !areaReady && !duplicateNewKey && !takenNameArea ? (mode === 'new' ? 'Nhập tên khu vực.' : 'Chọn khu vực.') : null
  const fieldChanged = () => { upload.reset(); setRequestId(crypto.randomUUID()) }
  const switchMode = (next: 'new' | 'existing') => { setMode(next); setAreaKey(''); setAreaName(''); setKeyEdited(false); fieldChanged() }
  const pickFile = (file: File | null | undefined) => { setPackageFile(file ?? null); fieldChanged() }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!packageFile || !areaReady) return
    upload.mutate({ areaKey, areaName: areaName.trim(), requestId, package: packageFile }, { onSuccess: () => {
      setPackageFile(null); setAreaKey(''); setAreaName(''); setMode('new'); setKeyEdited(false); setRequestId(crypto.randomUUID()); upload.reset(); onDone()
    } })
  }
  const segment = (active: boolean) => `flex-1 cursor-pointer rounded-lg px-3 py-[5px] text-center text-[13px] font-semibold transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${active ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-[#5b6b7f] hover:text-[#0f172a]'}`
  const targetName = initialArea ? areaLabel(initialArea.displayName, initialArea.areaKey, duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName })))) : null
  const dropTone = uploadErrors.package ? 'border-[#f5c8c2] bg-[#fff4f2]' : dragging ? 'border-[#2d719e] bg-[#e3f0fa]' : 'border-[#b9cde0] bg-[#f1f8fe] hover:border-[#9cc3de]'
  return (
    <section ref={panelRef} className={`${techPanelClass} scroll-mt-4`} aria-label="Tải lên bản đồ mới">
      <TechPanelHead title="Tải lên bản đồ mới" description={targetName ? `Phiên bản mới cho ${targetName}` : 'Bản đồ sẽ được lưu thành phiên bản mới của khu vực'} />
      <form id="map-upload-form" className="grid gap-4 px-[18px] py-4" onSubmit={submit}>
        <fieldset>
          <legend className={labelClass}>Khu vực</legend>
          <div className="mt-1 flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px]">
            <label className={segment(mode === 'new')}><input className="sr-only" type="radio" name="map-area-mode" checked={mode === 'new'} onChange={() => switchMode('new')} />Khu vực mới</label>
            <label className={segment(mode === 'existing')}><input className="sr-only" type="radio" name="map-area-mode" checked={mode === 'existing'} onChange={() => switchMode('existing')} />Khu vực đã có</label>
          </div>
        </fieldset>
        {areas.isPending && <p role="status" className="text-[13px] text-[#5b6b7f]">Đang tải danh sách khu vực…</p>}
        {areas.isError && <div role="alert" className="space-y-2 text-[13px] text-[#b23e31]"><p>{errorText(areas.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void areas.refetch()}>Tải lại danh sách khu vực</button></div>}
        {!areas.isPending && !areas.isError && mode === 'existing' && areas.data?.length === 0 && <p role="status" className="text-[13px] text-[#5b6b7f]">Chưa có khu vực nào. Chọn “Khu vực mới” để tạo khu vực đầu tiên.</p>}
        {mode === 'existing' ? <div>
          <label className={labelClass} htmlFor="map-existing-area">Chọn khu vực</label>
          <select title="" id="map-existing-area" className={`${inputClass} mt-1`} required value={areaKey} disabled={areas.isPending || areas.isError || !areas.data?.length} onChange={event => { const selected = areas.data?.find(area => area.areaKey === event.target.value); setAreaKey(selected?.areaKey ?? ''); setAreaName(selected?.displayName ?? ''); fieldChanged() }}>
            <option value="">Chọn khu vực</option>{areas.data?.map(area => <option key={area.areaKey} value={area.areaKey}>{area.displayName} · {area.areaKey}</option>)}
          </select>{areaKey && <p className="mt-1 text-xs text-[#5b6b7f]">Bản đồ sẽ được lưu thành phiên bản mới của khu vực này.</p>}
        </div> : <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
          <div><label className={labelClass} htmlFor="map-area-name">Tên khu vực</label><input id="map-area-name" aria-invalid={Boolean(uploadErrors.areaName) || Boolean(takenNameArea)} className={`${inputClass} mt-1`} required maxLength={150} value={areaName} onChange={event => { const value = event.target.value; setAreaName(value); if (!keyEdited) setAreaKey(areaKeyFrom(value)); fieldChanged() }} placeholder="Thư viện tầng 1" />{takenNameArea ? <p role="alert" className="mt-1 text-xs text-[#b23e31]">Đã có khu vực tên {takenNameArea.displayName} ({takenNameArea.areaKey}). Chọn Khu vực đã có hoặc đặt tên khác.</p> : uploadErrors.areaName && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{uploadErrors.areaName}</p>}</div>
          <div><label className={labelClass} htmlFor="map-area-key">Mã khu vực</label><input id="map-area-key" aria-describedby="map-area-key-help" aria-invalid={Boolean(uploadErrors.areaKey) || duplicateNewKey} className={`${inputClass} mt-1 font-mono`} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={areaKey} onChange={event => { setAreaKey(event.target.value); setKeyEdited(true); fieldChanged() }} placeholder="thu-vien-tang-1" /><p id="map-area-key-help" className="mt-1 text-xs text-[#5b6b7f]">Tự tạo từ tên, có thể sửa.</p></div>
          {uploadErrors.areaKey && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">{uploadErrors.areaKey}</p>}
          {duplicateNewKey && matchingArea !== takenNameArea && <p role="alert" className="text-xs text-[#b23e31] sm:col-span-2">Mã khu vực đã tồn tại. Chuyển sang “Khu vực đã có” và chọn {matchingArea?.displayName} · {matchingArea?.areaKey}.</p>}
        </div>}
        <div>
          <span className={labelClass} id="map-package-label">Tệp bản đồ (.zip)</span>
          <label htmlFor="map-package" onDragOver={event => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); pickFile(event.dataTransfer.files?.[0]) }}
            className={`mt-1 grid cursor-pointer justify-items-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed px-4 py-[22px] text-center transition-colors duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#5b9dc9] motion-reduce:transition-none ${dropTone}`}>
            <span className="grid size-10 place-items-center rounded-xl bg-white text-[#2d719e] ring-1 ring-[#d9e9f5]">{packageFile ? <FileArchive size={19} aria-hidden="true" /> : <Upload size={19} aria-hidden="true" />}</span>
            {packageFile
              ? <><span className="block max-w-full truncate text-[13.5px] font-semibold text-[#0f172a]">{packageFile.name}</span><span className="text-xs text-[#5b6b7f]">{formatSize(packageFile.size)} · bấm để chọn tệp khác</span></>
              : <><span className="text-[13.5px] font-semibold text-[#0f172a]">Kéo thả tệp .zip vào đây</span><span className="text-xs text-[#5b6b7f]">hoặc</span><span aria-hidden="true" className={buttonClass('secondary', 'sm')}>Chọn tệp bản đồ</span></>}
            <input id="map-package" aria-labelledby="map-package-label" aria-describedby="map-package-help" aria-invalid={Boolean(uploadErrors.package)} className="sr-only" required type="file" accept=".zip,application/zip" onChange={event => pickFile(event.target.files?.[0])} />
          </label>
          {uploadErrors.package && <p role="alert" className="mt-1 text-xs text-[#b23e31]">{uploadErrors.package}</p>}
          <p id="map-package-help" className="mt-1 text-xs text-[#5b6b7f]">Gồm 1 tệp .yaml và 1 tệp .pgm đặt ngay trong ZIP (không để trong thư mục con). Sau khi tải lên, sang trang Robot → Thiết lập → Bản đồ của robot để gán cho robot.</p>
        </div>
        {uploadErrors.form && <p role="alert" className="rounded-lg bg-[#fff4f2] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{uploadErrors.form}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#f1f5f9] pt-3.5">
          {missing && <p className="mr-auto text-xs text-[#5b6b7f]">{missing}</p>}
          <button type="submit" className={buttonClass('primary')} disabled={!packageFile || !areaReady || upload.isPending}>{upload.isPending ? 'Đang tải…' : 'Tải lên bản đồ'}</button>
        </div>
      </form>
    </section>
  )
}
