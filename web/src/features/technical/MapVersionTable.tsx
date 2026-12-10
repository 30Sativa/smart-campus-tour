import { useState } from 'react'
// Lucian UX/UI Prompt #044 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#044
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Ban, Download, Eye, Radar, Upload } from 'lucide-react'
import { Pagination, SearchField } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePagination } from '../../components/ui/use-pagination'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { DetailFact, TechPanelHead, ToneBadge, techPanelClass } from './TechnicalUi'
import type { MapAreaOption, MapRunningRobot, MapVersionItem } from './api/technical'
import { useMapLabel } from './technical-hooks'
import { mapCheckStatus, mapSourceKind, mapSourceLabel, mapText, mappingText, versionOrigin } from './technical-format'
import { useDuplicateAreaNames, useMapLabel, useUploadEditedMapPackage } from './technical-hooks'
import { canUploadEdited, mapCheckStatus, mapSourceKind, mapSourceLabel, mapText, mappingText, mapUploadFieldErrors, versionOrigin } from './technical-format'
import { MapPackageDownloadButton } from './MapPackageDownloadButton'
import { useMapPackageDownload } from './use-map-package-download'
import { MapAreaMenu } from './MapAreaMenu'
import { ReadinessBadge } from './ReadinessBadge'
import { RobotMapAssignmentModal } from './RobotMapAssignmentModal'
import { robotSetupPath } from './robot-readiness'
import { areaLabel } from './poi-labels'
import { formatDateTime, formatDayMonth } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { EmptyState } from '../../components/ui/EmptyState'

type Actions = { onRescan?: (area: MapAreaOption) => void; onUpload: (area: MapAreaOption) => void; onRetire: (item: MapVersionItem) => void }

/**
 * One area and its versions, newest first. An area holds at most
 * one robot, so `running` is the robot assigned to any of its versions, from the server's `runningRobot`.
 */
type AreaRow = { latest: MapVersionItem; versions: MapVersionItem[]; running: { robot: MapRunningRobot; versionNumber: number } | null }

const PAGE_SIZE = 10

const robotLabel = (robot: Pick<MapRunningRobot, 'displayName' | 'robotCode'>) => robot.displayName || robot.robotCode

/** The robot assigned to a version: the server's `assignedRobots` (first one), or `runningRobot` from an older server. */
const assignedRobotOf = (item: MapVersionItem) =>
  item.assignedRobots !== undefined ? item.assignedRobots[0] ?? null : item.runningRobot

function areaAssignedRobot(versions: MapVersionItem[]) {
  const inUse = [...versions].sort((a, b) => b.map.versionNumber - a.map.versionNumber).find(item => assignedRobotOf(item))
  const robot = inUse && assignedRobotOf(inUse)
  return inUse && robot ? { item: inUse, robot } : null
}

/**
 * Where the area's shown version stands, said once per row: one badge, one grey line, and the next step.
 * Invalid file → upload a new one. A robot holds it: checked by that robot (setup only while the robot is not ready)
 * or waiting for its deployment check (open the robot's setup). No robot: checked earlier (usable for POI) or never
 * checked (assign it to a robot to check).
 */
function areaStatus(versions: MapVersionItem[]): { label: string; tone: StatusTone } {
  const assigned = areaAssignedRobot(versions)
  if (!assigned) return { label: mapText.noRobotForArea, tone: 'warn' }
  const status = mapCheckStatus(assigned.item)
  const checked = status.checked && (status.robotCode === null || status.robotCode === assigned.robot.robotCode)
  return checked
    ? { label: mapText.areaAssigned(assigned.robot.robotCode, true), tone: 'ok' }
    : { label: mapText.areaAssigned(assigned.robot.robotCode, false), tone: 'warn' }
}

/** An older version on one grey line: "v1 · 23/11 · Robot quét · đã kiểm · amr_02", plus who runs it when a robot does. */
function olderVersionLine(item: MapVersionItem) {
  const status = item.map.status === 'RETIRED' ? 'ngừng dùng' : mapCheckStatus(item).label.toLocaleLowerCase('vi')
  const running = item.runningRobot ? ` · ${robotLabel(item.runningRobot)} đang dùng` : ''
  return `v${item.map.versionNumber} · ${formatDayMonth(item.map.uploadedAt)} · ${mapSourceKind(item.map)} · ${status}${running}`
}

/** Groups versions by area in the order the API first lists each area. */
function groupByArea(items: MapVersionItem[]): AreaRow[] {
  const areas = new Map<string, MapVersionItem[]>()
  for (const item of items) areas.set(item.map.areaKey, [...(areas.get(item.map.areaKey) ?? []), item])
  return [...areas.values()].map(group => {
    const versions = [...group].sort((a, b) => b.map.versionNumber - a.map.versionNumber)
    const holding = versions.find(item => item.runningRobot)
    return { latest: versions[0], versions, running: holding?.runningRobot ? { robot: holding.runningRobot, versionNumber: holding.map.versionNumber } : null }
  })
}

/** The uploaded raster itself, so the technician can see which floor plan this version is before loading it on a robot. */
export function MapPreview({ mapVersionId, label, maxHeightClassName = 'max-h-[420px]' }: { mapVersionId: string; label: string; maxHeightClassName?: string }) {
  const { map, error, retry } = useMapRaster(mapVersionId)
  if (error) return <div role="alert" className="flex flex-col items-center gap-2 rounded-xl bg-[#fff6f4] px-4 py-8 text-center text-[13px] text-[#b23e18]"><p>{error}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={retry}>Tải lại bản đồ</button></div>
  if (!map) return <p role="status" className="flex h-64 items-center justify-center rounded-xl bg-[#f1f5f9] text-[13px] text-[#64748b]">Đang tải bản đồ…</p>
  return <img src={map.imageUrl} alt={`Bản đồ ${label}`} width={map.width} height={map.height} className={`mx-auto block h-auto ${maxHeightClassName} w-auto max-w-full rounded-xl border border-[#e2e8f0] bg-[#eef2f6]`} style={{ imageRendering: 'pixelated' }} />
}

/**
 * What the table leaves out, for one version of the area. The checksum is here so the file on the robot
 * can be compared with the one uploaded; the version list switches which version the dialog shows.
 */
function MapVersionDetail({ mapVersionLabel, area, itemId, onSelect, onAssign, onClose, onUpload, onRetire }: {
  mapVersionLabel: (map: MapVersionItem['map']) => string
  area: AreaRow
  itemId: string
  onSelect: (id: string) => void
  onAssign: (item: MapVersionItem) => void
  onClose: () => void
} & Actions) {
  const item = area.versions.find(version => version.map.id === itemId) ?? area.latest
  const { map, preparationEvidence: evidence, runningRobot } = item
  const status = mapCheckStatus(item)
  const statusDetail = map.validationStatus !== 'VALID'
    ? item.preparationBlockReason
    : status.checked
      ? (item.canUseForPoiPreparation ? 'Dùng được để soạn POI' : item.preparationBlockReason)
      : item.preparationBlockReason
  const isLatest = item === area.latest
  const canAssignToCheck = !status.checked && map.validationStatus === 'VALID'
  // History only: the checks that once passed on this version, whichever robot holds it now.
  const passedChecks = [evidence, item.latestDeployment?.passed ? item.latestDeployment : null]
    .filter((check, index, all): check is NonNullable<typeof check> => Boolean(check) && all.findIndex(other => other?.id === check?.id) === index)
  return (
    <Modal open size="lg" title={mapVersionLabel(map)} description={isLatest ? 'phiên bản mới nhất' : `phiên bản cũ, mới nhất là phiên bản ${area.latest.map.versionNumber}`} onClose={onClose}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${buttonClass('danger')} sm:mr-auto`} onClick={() => { onClose(); onRetire(item) }}>Ngừng sử dụng phiên bản này</button>
        <button type="button" className={buttonClass('secondary')} onClick={() => { onClose(); onUpload({ areaKey: map.areaKey, displayName: map.areaName }) }}>Tải phiên bản mới</button>
      </div>}>
      <MapPreview mapVersionId={map.id} label={mapVersionLabel(map)} />
      <div className="mt-3 flex flex-wrap items-start gap-2">
        {canAssignToCheck && (
          <button type="button" className={buttonClass('primary', 'sm')} onClick={() => onAssign(item)}>
            {mappingText.assignToCheck}
          </button>
        )}
        <MapPackageDownloadButton mapVersionId={map.id} fileName={map.packageFileName} label={mappingText.downloadZip} className="inline-block" />
      </div>
      <dl className="mt-3 divide-y divide-[#f1f5f9]">
        <DetailFact label="Trạng thái"><ToneBadge tone={status.tone}>{status.label}</ToneBadge>{statusDetail && <span className="mt-1 block text-xs text-[#64748b]">{statusDetail}</span>}</DetailFact>
        <DetailFact label="Nguồn">{mapSourceLabel(map)}</DetailFact>
        <DetailFact label="Kiểm tra triển khai gần nhất">{evidence ? formatDateTime(evidence.checkedAt) : 'Chưa có'}</DetailFact>
        <DetailFact label="Robot đang chạy">
          {runningRobot
            ? <>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#0f172a]">{mapText.usedByRobot(runningRobot.displayName, runningRobot.robotCode)}</span>
                <ReadinessBadge readiness={runningRobot.readiness} />
                <Link to={robotSetupPath(runningRobot.id)} className="font-semibold text-[#285c7d] underline-offset-2 hover:underline">{mapText.openRobotSetup}</Link>
              </span>
              {runningRobot.readiness.state !== 'READY' && runningRobot.readiness.reason && <span className="mt-1 block text-xs text-amber-800">{runningRobot.readiness.reason}</span>}
            </>
            : <>
              {area.running && <span className="block text-xs text-[#475569]">{robotLabel(area.running.robot)} đang chạy phiên bản {area.running.versionNumber}.</span>}
              <span className="block text-xs text-[#64748b]">
                {mapText.noRobotUsingMap}{' '}
                <Link to="/technical/robots" className="font-semibold text-[#285c7d] underline-offset-2 hover:underline">{mapText.openRobotsPage}</Link>
              </span>
            </>}
        </DetailFact>
        <DetailFact label="Đã từng kiểm tra đạt">{passedChecks.length
          ? <span className="flex flex-col">{passedChecks.map(check => <span key={check.id ?? `${check.robotCode}-${check.checkedAt}`}>{check.robotCode} · {formatDateTime(check.checkedAt)}</span>)}</span>
          : 'Chưa có'}<span className="mt-1 block text-xs text-[#64748b]">Lịch sử, chỉ để tra cứu. Robot dùng được hay không xem ở Robot đang chạy.</span></DetailFact>
        <DetailFact label="Tệp"><span className="break-all">{map.packageFileName}</span></DetailFact>
        <DetailFact label="Thông số bản đồ">{map.imageWidth}×{map.imageHeight} · {map.resolution} m/ô</DetailFact>
        <DetailFact label="Checksum tệp"><span className="font-mono text-xs break-all">{map.packageSha256}</span><span className="mt-1 block text-xs text-[#64748b]">{mapText.checksumHint}</span></DetailFact>
      </dl>
      {area.versions.length > 1 && <section className="mt-4" aria-label="Lịch sử phiên bản">
        <h3 className="text-[13px] font-semibold text-[#334155]">Lịch sử phiên bản</h3>
        <p className="text-xs text-[#64748b]">Phiên bản cũ được giữ lại vì POI và kết quả kiểm tra gắn với đúng tệp đã dùng.</p>
        <ul className="mt-2 divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
          {area.versions.map(version => {
            const versionState = mapCheckStatus(version)
            const current = version.map.id === map.id
            return (
              <li key={version.map.id} className={`flex items-center gap-3 px-3 py-2 text-[13px] ${current ? 'bg-[#eff6ff]' : ''}`}>
                <span className="w-24 font-semibold text-[#0f172a]">Phiên bản {version.map.versionNumber}</span>
                <span className="text-[#64748b]">{formatDateTime(version.map.uploadedAt)}</span>
                <span className="text-xs text-[#475569]">{mapSourceLabel(version.map)}</span>
                <ToneBadge tone={versionState.tone}>{versionState.label}</ToneBadge>
                {version.runningRobot && <span className="text-xs text-[#334155]">{robotLabel(version.runningRobot)}</span>}
                <span className="ml-auto">{current
                  ? <span className="text-xs font-semibold text-[#2d719e]">Đang xem</span>
                  : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onSelect(version.map.id)}>Xem phiên bản {version.map.versionNumber}</button>}</span>
              </li>
            )
          })}
        </ul>
      </section>}
    </Modal>
  )
}

/**
 * "N phiên bản cũ" under an area's name (port of Lucian #044, the FAQ accordion): the plus turns to a minus and the
 * versions slide open (grid rows 0fr → 1fr, 0.26s). Each version is one grey line that opens its detail, with its
 * package one icon away. Closed, the body stays in the page but out of reach (`inert`).
 */
function OlderVersions({ areaName, versions, label, onOpen }: { areaName: string; versions: MapVersionItem[]; label: (map: MapVersionItem['map']) => string; onOpen: (item: MapVersionItem) => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const bar = 'absolute top-1/2 left-1/2 -mt-[0.8px] -ml-1 h-[1.6px] w-2 rounded-[2px] transition-[transform,background-color] duration-[260ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none'
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
        className="group/older mt-1.5 -ml-1.5 inline-flex items-center gap-2 rounded-lg py-[3px] pr-2 pl-1.5 text-[12.5px] font-semibold text-[#5b6b7f] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#334155] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
        <span aria-hidden="true" className={`relative size-[18px] shrink-0 rounded-full transition-[transform,background-color] duration-[260ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] group-active/older:scale-90 motion-reduce:transition-none ${open ? 'bg-[#334155]' : 'bg-[#f1f5f9]'}`}>
          <span className={`${bar} ${open ? 'bg-white' : 'bg-[#334155]'}`} />
          <span className={`${bar} ${open ? 'rotate-180 bg-white' : 'rotate-90 bg-[#334155]'}`} />
        </span>
        {versions.length} phiên bản cũ
      </button>
      <div id={id} inert={!open}
        className={`grid transition-[grid-template-rows] duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <ol aria-label={`Phiên bản cũ của ${areaName}`}
            className={`mt-1 ml-0.5 border-l-2 border-[#f1f5f9] transition-[opacity,transform] duration-[260ms] ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${open ? 'translate-y-0 opacity-100 delay-[60ms]' : '-translate-y-1.5 opacity-0'}`}>
            {versions.map(item => (
              <li key={item.map.id} className="flex items-center gap-1.5 py-px pl-3">
                <button type="button" aria-label={`Xem chi tiết ${label(item.map)}`} onClick={() => onOpen(item)}
                  className="-ml-1 rounded-md px-1 py-[3px] text-left text-[12.5px] text-[#5b6b7f] tabular-nums underline-offset-2 transition-colors duration-150 hover:text-[#0f172a] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
                  {olderVersionLine(item)}
                </button>
                <MapPackageDownloadButton iconOnly mapVersionId={item.map.id} fileName={item.map.packageFileName} label={mappingText.downloadZip}
                  ariaLabel={`${mappingText.downloadZip} ${label(item.map)}`} className="inline-flex flex-col" />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  )
}

/**
 * One area on one row: who it is and which version (left), where that version stands (`areaStage`, said once), the one
 * next step, and "..." for everything else (detail, download, rescan, upload, stop using). Older versions fold under
 * the name. With a filter on, the row shows the newest version the filter counts.
 */
function MapAreaRow({ area, shown, title, label, filtered, onOpen, onAssign, onRescan, onUpload, onRetire }: {
  area: AreaRow
  shown: MapVersionItem[]
  title: string
  label: (map: MapVersionItem['map']) => string
  filtered: boolean
  onOpen: (item: MapVersionItem) => void
  onAssign: (item: MapVersionItem) => void
} & Actions) {
  const primary = shown[0]
  const { map } = primary
  const stage = areaStage(primary, area)
  const download = useMapPackageDownload()
  const areaOption = { areaKey: map.areaKey, displayName: map.areaName }
  const isLatest = primary === area.latest
  const next = stage.next
  return (
    <li aria-label={`${map.areaName} ${map.areaKey}`}
      className="grid grid-cols-[minmax(0,1fr)_32px] items-start gap-x-5 gap-y-2 px-[18px] py-3.5 transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none md:grid-cols-[minmax(0,1fr)_200px_32px] lg:grid-cols-[minmax(0,1fr)_230px_190px_32px]">
      <div className="min-w-0">
        <button type="button" aria-label={`Xem chi tiết ${label(map)}`} onClick={() => onOpen(primary)}
          className="-ml-1 max-w-full truncate rounded-md px-1 text-left text-sm font-bold text-[#0f172a] underline-offset-2 transition-colors duration-150 hover:text-[#285c7d] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
          {title}
        </button>
        <p className="mt-0.5 text-xs text-[#5b6b7f]">
          Phiên bản {map.versionNumber} · <span className="tabular-nums">{versionOrigin(map)}</span>
          {filtered && !isLatest ? ` · mới nhất là v${area.latest.map.versionNumber}` : null}
        </p>
        {shown.length > 1 && <OlderVersions areaName={map.areaName} versions={shown.slice(1)} label={label} onOpen={onOpen} />}
      </div>
      <div className="col-start-1 row-start-2 flex min-w-0 flex-col items-start gap-1 md:col-start-2 md:row-start-1">
        <ToneBadge tone={stage.tone}>{stage.label}</ToneBadge>
        {stage.hint && <span className="text-xs text-[#5b6b7f]">{stage.hint}</span>}
        <span className="lg:hidden">{next && <NextAction next={next} item={primary} label={label} onAssign={onAssign} onUpload={() => onUpload(areaOption)} />}</span>
        {download.error && <span role="alert" className="text-xs text-[#b23e31]">{download.error}</span>}
      </div>
      <div className="hidden lg:block">{next && <NextAction next={next} item={primary} label={label} onAssign={onAssign} onUpload={() => onUpload(areaOption)} />}</div>
      <div className="col-start-2 row-start-1 md:col-start-3 lg:col-start-4">
        <MapAreaMenu label={`Thao tác khác cho ${label(map)}`} title={title}
          subtitle={`Phiên bản ${map.versionNumber}${isLatest ? ' · mới nhất' : ''}`}
          entries={[
            { label: 'Xem chi tiết', icon: Eye, onSelect: () => onOpen(primary) },
            { label: download.busy ? mapText.downloading : mappingText.downloadZip, hint: `v${map.versionNumber}`, icon: Download, onSelect: () => void download.download(map.id, map.packageFileName) },
            'separator',
            ...(onRescan ? [{ label: mappingText.rescanTitle, hint: 'robot', icon: Radar, onSelect: () => onRescan(areaOption) }] : []),
            { label: mappingText.uploadVersionTitle, hint: '.zip', icon: Upload, onSelect: () => onUpload(areaOption) },
            'separator',
            { label: 'Ngừng sử dụng', hint: `v${map.versionNumber}`, icon: Ban, onSelect: () => onRetire(primary) },
          ]} />
      </div>
    </li>
  )
}

/** The row's one next step as a small secondary button (or a link, when it opens another page). */
function NextAction({ next, item, label, onAssign, onUpload }: { next: Exclude<NextStep, null>; item: MapVersionItem; label: (map: MapVersionItem['map']) => string; onAssign: (item: MapVersionItem) => void; onUpload: () => void }) {
  if (next.kind === 'setup') return <Link to={robotSetupPath(next.robotId)} className={buttonClass('secondary', 'sm')}>{mapText.openRobotSetup}</Link>
  if (next.kind === 'upload') return <button type="button" className={buttonClass('secondary', 'sm')} onClick={onUpload}>{mappingText.uploadVersionTitle}</button>
  return <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`${mappingText.assignToCheck}: ${label(item.map)}`} onClick={() => onAssign(item)}>{mappingText.assignToCheck}</button>
}

/**
 * The areas, one row each under a column header (Khu vực, Trạng thái, Việc tiếp theo). A filter keeps an area when any
 * of its versions passes and shows those versions.
 */
export function MapVersionTable({ items, initialMapVersionId, filter, onClearFilter, onRescan, onUpload, onRetire }: {
  items: MapVersionItem[]
  /** `?map=<version>` (the dashboard's "bản đồ chưa có robot" link): that version's detail opens first. */
  initialMapVersionId?: string | null
  /** The figure in force on the page: an area stays when any of its versions passes, showing those versions. */
  filter?: (item: MapVersionItem) => boolean
  onClearFilter?: () => void
} & Actions) {
  const [search, setSearch] = useState('')
  const mapVersionLabel = useMapLabel(items)
  const duplicates = useDuplicateAreaNames(items)
  const [viewing, setViewing] = useState<{ areaKey: string; itemId: string } | null>(() => {
    const linked = initialMapVersionId ? items.find(item => item.map.id === initialMapVersionId) : undefined
    return linked ? { areaKey: linked.map.areaKey, itemId: linked.map.id } : null
  })
  const [assigning, setAssigning] = useState<{ mapVersionId: string; initialRobotId?: string } | null>(null)
  const term = search.trim().toLowerCase()
  const areas = groupByArea(items)
  const rows = areas.filter(({ latest: { map }, versions }) => (map.areaName.toLowerCase().includes(term) || map.areaKey.toLowerCase().includes(term)) && (!filter || versions.some(filter)))
  const paged = usePagination(rows, PAGE_SIZE, `${term}|${filter ? rows.length : 'all'}`)
  const viewedArea = viewing && areas.find(area => area.latest.map.areaKey === viewing.areaKey)
  const assign = (item: MapVersionItem) => setAssigning({ mapVersionId: item.map.id, initialRobotId: item.runningRobot?.id ?? item.map.scannedByRobotId ?? undefined })

  return (
    <section className={techPanelClass} aria-label="Danh sách bản đồ theo khu vực">
      <TechPanelHead title="Khu vực và phiên bản" description={`${rows.length} khu vực · ${filter ? 'mỗi dòng là phiên bản mới nhất khớp bộ lọc' : 'mỗi dòng là phiên bản mới nhất'}`}
        action={<SearchField value={search} onChange={setSearch} label="Tìm khu vực" placeholder="Tìm theo khu vực" className="w-full sm:w-56" />} />
      {rows.length === 0 ? <EmptyState variant="noMatch" title="Không có khu vực nào phù hợp" onClear={() => { setSearch(''); onClearFilter?.() }} /> : <>
        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_230px_190px_32px] gap-x-5 border-b border-[#f1f5f9] bg-[#fafcfe] px-[18px] py-2 text-[11.5px] font-semibold tracking-wide text-[#5b6b7f] uppercase lg:grid">
          <span>Khu vực</span><span>Trạng thái</span><span>Việc tiếp theo</span><span />
        </div>
        <ul className="divide-y divide-[#f1f5f9]" aria-label="Các khu vực">
          {paged.rows.map(area => {
            const { map } = area.latest
            const shown = filter ? area.versions.filter(filter) : area.versions
            const open = unfolded.has(map.areaKey) || shown.length <= FOLDED + 1
            const visible = open ? shown : shown.slice(0, FOLDED)
            const header = areaStatus(area.versions)
            const assigned = areaAssignedRobot(area.versions)
            const rescanBlocked = assigned ? mappingText.rescanBlockedByRobot(assigned.robot.robotCode) : null
            const rescanHintId = `rescan-blocked-${map.areaKey}`
            return (
              <li key={map.areaKey} className="px-[18px] py-3.5" aria-label={`${map.areaName} ${map.areaKey}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-bold text-[#0f172a]">{map.areaName}</span>
                  <ToneBadge tone={header.tone}>{header.label}</ToneBadge>
                  <span className="ml-auto text-xs text-[#5b6b7f]">{area.versions.length} phiên bản</span>
                  {onRescan && (
                    <span title={rescanBlocked ?? undefined}>
                      <button
                        type="button"
                        disabled={Boolean(rescanBlocked)}
                        title={rescanBlocked ?? undefined}
                        aria-describedby={rescanBlocked ? rescanHintId : undefined}
                        aria-label={`${mappingText.rescanTitle} cho ${map.areaName} ${map.areaKey}`}
                        className="rounded-md px-1 py-0.5 text-xs font-medium text-[#5b6b7f] underline-offset-2 transition-colors duration-150 hover:text-[#285c7d] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] disabled:cursor-not-allowed disabled:text-[#94a3b8] disabled:no-underline disabled:hover:text-[#94a3b8] motion-reduce:transition-none"
                        onClick={() => onRescan({ areaKey: map.areaKey, displayName: map.areaName })}
                      >
                        {mappingText.rescanTitle}
                      </button>
                    </span>
                  )}
                  <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`${mappingText.uploadVersionTitle} cho ${map.areaName} ${map.areaKey}`}
                    onClick={() => onUpload({ areaKey: map.areaKey, displayName: map.areaName })}>{mappingText.uploadVersionTitle}</button>
                </div>
                {onRescan && rescanBlocked && (
                  <p id={rescanHintId} className="mt-0.5 text-right text-[11.5px] text-[#64748b]">{rescanBlocked}</p>
                )}
                <ol className="mt-2" aria-label={`Phiên bản của ${map.areaName}`}>
                  {visible.map(item => {
                    const detailLabel = `Xem chi tiết ${mapVersionLabel(item.map)}`
                    const openDetail = () => setViewing({ areaKey: map.areaKey, itemId: item.map.id })
                    if (item !== area.latest) {
                      return (
                        <li key={item.map.id} className="flex flex-wrap items-center gap-x-2 py-0.5 pl-7">
                          <button type="button" aria-label={detailLabel} onClick={openDetail}
                            className="rounded-md text-left text-xs text-[#64748b] tabular-nums underline-offset-2 transition-colors duration-150 hover:text-[#334155] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
                            {olderVersionLine(item)}
                          </button>
                          {download(item)}
                        </li>
                      )
                    }
                    const badge = mapCheckStatus(item)
                    return (
                      <li key={item.map.id} className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-x-2.5 py-[7px]">
                        <span aria-hidden="true" className="mt-0.5 size-[18px] rounded-full border-2 border-[#2d719e] bg-[#f1f8fe]" />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-[#0f172a]">Phiên bản {item.map.versionNumber}<span className="text-xs font-medium text-[#5b6b7f]"> · mới nhất</span></p>
                          <p className="text-xs text-[#5b6b7f]">
                            <span className="tabular-nums">{versionOrigin(item.map)}</span>
                            {!item.runningRobot && item.canUseForPoiPreparation ? ' · Dùng được để soạn POI' : null}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {item.runningRobot && <span className="text-xs font-semibold text-[#334155]">{robotLabel(item.runningRobot)} đang dùng</span>}
                          <ToneBadge tone={badge.tone}>{badge.label}</ToneBadge>
                          {download(item)}
                          <ViewDetailButton label={detailLabel} onClick={openDetail} />
                        </div>
                      </li>
                    )
                  })}
                </ol>
                {!open && <button type="button" className="mt-1 ml-7 rounded-md text-[12.5px] font-semibold text-[#285c7d] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]" onClick={() => unfold(map.areaKey)}>Hiện thêm {shown.length - FOLDED} phiên bản cũ</button>}
              </li>
            )
          })}
        </ul>
        <Pagination page={paged.page} pageCount={paged.pageCount} total={paged.total} pageSize={paged.pageSize} onPage={paged.setPage} label="Phân trang danh sách bản đồ" />
      </>}
      {viewedArea && viewing && (
        <MapVersionDetail
          mapVersionLabel={mapVersionLabel}
          area={viewedArea}
          itemId={viewing.itemId}
          onSelect={itemId => setViewing({ ...viewing, itemId })}
          onAssign={item => { setViewing(null); assign(item) }}
          onClose={() => setViewing(null)}
          onUpload={onUpload}
          onRetire={onRetire}
        />
      )}
      {assigning && (
        <RobotMapAssignmentModal
          initialMapVersionId={assigning.mapVersionId}
          initialRobotId={assigning.initialRobotId}
          onClose={() => setAssigning(null)}
        />
      )}
    </section>
  )
}
