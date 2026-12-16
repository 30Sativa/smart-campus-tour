// Lucian UX/UI Prompt #044 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#044
// Lucian UX/UI Prompt #273 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#273
import { useId, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { robotOfflineWarning } from './robot-readiness'
import { Ban, Bot, Box, ChevronDown, ChevronUp, Download, Eye, Radar, Trash2, Unlink, Upload, X } from 'lucide-react'
import { Pagination, SearchField } from '../../components/ui/ConsolePrimitives'
import { buttonClass } from '../../components/ui/ui-classes'
import { useOverlay } from '../../components/ui/use-overlay'
import { usePagination } from '../../components/ui/use-pagination'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { DetailFact, TechPanelHead, ToneBadge, techPanelClass } from './TechnicalUi'
import type { MapAreaOption, MapRunningRobot, MapVersionItem, PhysicalRobotOption } from './api/technical'
import { useDuplicateAreaNames, useMapAreas, useMapLabel } from './technical-hooks'
import { areaDeleteBlockedText, mapCheckStatus, mapSourceKind, mapSourceLabel, mapText, mappingText, versionOrigin } from './technical-format'
import { MapPackageDownloadButton } from './MapPackageDownloadButton'
import { useMapPackageDownload } from './use-map-package-download'
import { MapAreaMenu } from './MapAreaMenu'
import { ReadinessBadge } from './ReadinessBadge'
import { CopyValue } from './MiniPcSetupScript'
import './technical-dialogs.css'
import { areaLabel } from './poi-labels'
import { formatDateTime, formatDayMonth } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { EmptyState } from '../../components/ui/EmptyState'

type Actions = {
  onRescan?: (area: MapAreaOption, versionNumber: number) => void
  onUpload: (area: MapAreaOption) => void
  onRetire: (item: MapVersionItem) => void
  /** In-place popups reusing Robot page components (no navigation). */
  onAssignMap?: (mapVersionId: string) => void
  onDeployCheck?: (robotCode: string, mapVersionId: string) => void
  onViewRobot?: (robotId: string, robotCode: string) => void
  onUnassignRobot?: (robot: PhysicalRobotOption) => void
  /** ADR-0097: "Ngừng sử dụng khu vực" and "Xóa khu vực"; `title` is the area as the row prints it. */
  onRetireArea?: (area: MapAreaOption, title: string) => void
  onDeleteArea?: (area: MapAreaOption, title: string) => void
  /** The first version of an area with no map in use: scan it with a robot, or import a ROS package into it. */
  onScanArea?: (area: MapAreaOption) => void
  onImportArea?: (area: MapAreaOption) => void
  /** ADR-0100: "Mô hình 3D" of one version: upload, fit, replace or remove it. */
  onModel?: (item: MapVersionItem) => void
  /** ADR-0100: look at the saved model on its scan, without the upload/fit form. */
  onViewModel?: (item: MapVersionItem) => void
}

/** The area as the server lists it (with `canDelete`), or the name a version carries while that list loads. */
type AreaInfo = { option: MapAreaOption; loaded: boolean }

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

/** The one step a row offers beside its status; everything else waits in the row's "..." menu. */
type NextStep =
  | { kind: 'assign'; label: string; mapVersionId: string }
  | { kind: 'deployCheck'; label: string; robotCode: string; mapVersionId: string }
  | { kind: 'viewRobot'; label: string; robotId: string; robotCode: string }
  | { kind: 'checkPoi'; label: string; to: string }
  | { kind: 'upload' }
  | null

/**
 * Where the area's shown version stands, said once per row (B2/B6): one badge, one grey line, an optional offline
 * warning, and exactly one next-step action opening an in-place popup (except "Kiểm POI" which navigates to POIs).
 */
function areaStage(
  item: MapVersionItem,
  area: Pick<AreaRow, 'running'>,
  robotsByCode?: Map<string, PhysicalRobotOption>,
): { tone: StatusTone; label: string; hint: string | null; offlineWarning: string | null; next: NextStep } {
  const status = mapCheckStatus(item)
  if (item.map.validationStatus !== 'VALID') return { tone: 'danger', label: status.label, hint: item.preparationBlockReason ?? null, offlineWarning: null, next: { kind: 'upload' } }
  const robot = assignedRobotOf(item)
  if (robot) {
    const running = item.runningRobot && item.runningRobot.robotCode === robot.robotCode ? item.runningRobot : null
    const name = running ? robotLabel(running) : robot.robotCode
    const physical = robotsByCode?.get(robot.robotCode)
    const offlineWarning = physical ? robotOfflineWarning(physical) : null
    const robotId = physical?.id ?? running?.id ?? ('robotId' in robot ? robot.robotId : robot.id)
    const checked = status.checked && (status.robotCode === null || status.robotCode === robot.robotCode)
    if (offlineWarning) {
      return {
        tone: checked ? 'ok' : 'info',
        label: checked ? 'Đã kiểm · dùng được cho POI và Tour' : 'Chờ kiểm tra triển khai',
        hint: checked ? `Đang gán: ${robot.robotCode}` : `Đã gán cho ${name}`,
        offlineWarning,
        next: { kind: 'viewRobot', label: 'Xem robot', robotId, robotCode: robot.robotCode },
      }
    }
    if (!checked) {
      return {
        tone: 'info',
        label: 'Chờ kiểm tra triển khai',
        hint: `Đã gán cho ${name}`,
        offlineWarning: null,
        next: { kind: 'deployCheck', label: 'Kiểm tra triển khai', robotCode: robot.robotCode, mapVersionId: item.map.id },
      }
    }
    return {
      tone: 'ok',
      label: 'Đã kiểm · dùng được cho POI và Tour',
      hint: `Đang gán: ${robot.robotCode}`,
      offlineWarning: null,
      next: { kind: 'checkPoi', label: 'Kiểm POI', to: `/technical/pois?area=${encodeURIComponent(item.map.areaKey)}` },
    }
  }
  if (status.checked) {
    const formerHint = status.robotCode ? `Từng kiểm đạt (${status.robotCode}) · hiện chưa gán robot` : 'Từng kiểm đạt · hiện chưa gán robot'
    return item.canUseForPoiPreparation
      ? { tone: 'ok', label: 'Dùng được để soạn POI', hint: formerHint, offlineWarning: null, next: { kind: 'assign', label: 'Gán robot', mapVersionId: item.map.id } }
      : { tone: 'ok', label: status.label, hint: item.preparationBlockReason ?? formerHint, offlineWarning: null, next: { kind: 'assign', label: 'Gán robot', mapVersionId: item.map.id } }
  }
  const elsewhere = area.running && area.running.versionNumber !== item.map.versionNumber
    ? `${robotLabel(area.running.robot)} đang chạy v${area.running.versionNumber}`
    : mapText.noRobotForArea
  return {
    tone: 'muted',
    label: status.label,
    hint: elsewhere,
    offlineWarning: null,
    next: { kind: 'assign', label: 'Gán robot', mapVersionId: item.map.id },
  }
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

/** The name a held area prints for its robot: the running robot's display name when the server has it, else the code. */
function assignedRobotName(versions: MapVersionItem[]) {
  const assigned = areaAssignedRobot(versions)
  if (!assigned) return null
  if (assigned.item.runningRobot && assigned.item.runningRobot.robotCode === assigned.robot.robotCode) return robotLabel(assigned.item.runningRobot)
  return 'displayName' in assigned.robot ? robotLabel(assigned.robot) : assigned.robot.robotCode
}

const panelIconButton = 'grid size-8 shrink-0 place-items-center rounded-lg text-[#64748b] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent motion-reduce:transition-none'

/**
 * What the table leaves out, for one version of the area, in a panel centred over the list (port of Lucian #273): the list stays
 * in sight, the open row keeps an accent bar, and the arrows (or J / K) move to the area above or below without closing.
 * The checksum is here so the file on the robot can be compared with the one uploaded; the version list switches which
 * version the panel shows. Assigning or unassigning a map is done on the Robot page, so the panel only says who holds it.
 */
function MapVersionDetail({ mapVersionLabel, area, areaInfo, areaTitle, itemId, position, robotsByCode, onSelect, onStep, onClose, onUpload, onRetire, onAssignMap, onUnassignRobot, onRetireArea, onDeleteArea, onModel, onViewModel }: {
  mapVersionLabel: (map: MapVersionItem['map']) => string
  area: AreaRow
  areaInfo: AreaInfo
  areaTitle: string
  itemId: string
  /** Where the area sits in the filtered list, or null when the list does not show it. */
  position: { index: number; count: number } | null
  robotsByCode: Map<string, PhysicalRobotOption>
  onSelect: (id: string) => void
  onStep: (direction: 1 | -1) => void
  onClose: () => void
} & Actions) {
  const titleId = useId()
  const panelRef = useOverlay(true, onClose)
  const [direction, setDirection] = useState<1 | -1>(1)
  const item = area.versions.find(version => version.map.id === itemId) ?? area.latest
  const { map, preparationEvidence: evidence, runningRobot } = item
  const assignedVersionRobot = !runningRobot ? assignedRobotOf(item) : null
  const assignedRobotCode = (runningRobot ?? assignedVersionRobot)?.robotCode
  const assignedPhysicalRobot = assignedRobotCode ? robotsByCode.get(assignedRobotCode) : undefined
  const status = mapCheckStatus(item)
  const statusDetail = map.validationStatus !== 'VALID'
    ? item.preparationBlockReason
    : status.checked
      ? (item.canUseForPoiPreparation ? 'Dùng được để soạn POI' : item.preparationBlockReason)
      : mapText.uncheckedDetail
  const isLatest = item === area.latest
  const isUncheckedValid = map.validationStatus === 'VALID' && !status.checked
  // History only: the checks that once passed on this version, whichever robot holds it now.
  const passedChecks = [evidence, item.latestDeployment?.passed ? item.latestDeployment : null]
    .filter((check, index, all): check is NonNullable<typeof check> => Boolean(check) && all.findIndex(other => other?.id === check?.id) === index)
  const canPrev = position !== null && position.index > 0
  const canNext = position !== null && position.index < position.count - 1
  const step = (to: 1 | -1) => {
    if (to < 0 ? !canPrev : !canNext) return
    setDirection(to)
    onStep(to)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement).closest('input, textarea, select')) return
    const key = event.key.toLowerCase()
    if (key === 'j') step(1)
    else if (key === 'k') step(-1)
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-3 sm:p-6">
      <div className="fixed inset-0 bg-[#0f172a]/20 transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}
        className="tdlg-panel relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[640px] flex-col rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_24px_64px_rgba(31,49,77,0.28)] focus-visible:outline-none sm:max-h-[calc(100dvh-3rem)]">
        <div className="flex items-center gap-1 border-b border-[#eef1f4] px-3 py-2">
          <button type="button" className={panelIconButton} aria-label="Khu vực trước" title="Khu vực trước (K)" disabled={!canPrev} onClick={() => step(-1)}><ChevronUp size={16} aria-hidden="true" /></button>
          <button type="button" className={panelIconButton} aria-label="Khu vực sau" title="Khu vực sau (J)" disabled={!canNext} onClick={() => step(1)}><ChevronDown size={16} aria-hidden="true" /></button>
          {position && <span className="ml-1 text-xs text-[#5b6b7f] tabular-nums">{position.index + 1} / {position.count}</span>}
          <button type="button" className={`${panelIconButton} ml-auto`} aria-label="Đóng bảng chi tiết" title="Đóng (Esc)" onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </div>
        <div className="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
          <div key={area.latest.map.areaKey} className={`tdlg-panel-page px-5 pt-4 pb-5 ${direction < 0 ? 'is-up' : ''}`}>
            <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.015em] text-[#0f172a]">{mapVersionLabel(map)}</h2>
            <p className="mt-0.5 text-[13px] leading-5 text-[#64748b]">{isLatest ? 'phiên bản mới nhất' : `phiên bản cũ, mới nhất là phiên bản ${area.latest.map.versionNumber}`}</p>
            <div className="mt-3"><MapPreview mapVersionId={map.id} label={mapVersionLabel(map)} maxHeightClassName="max-h-[300px]" /></div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <MapPackageDownloadButton mapVersionId={map.id} fileName={map.packageFileName} label={mapText.downloadToEdit} className="inline-block" />
              {isUncheckedValid && onAssignMap && (
                <button type="button" className={buttonClass('primary', 'sm')} onClick={() => onAssignMap(map.id)}>
                  {mapText.assignToCheck}
                </button>
              )}
              {(runningRobot || assignedVersionRobot) && assignedPhysicalRobot && onUnassignRobot && (
                <button type="button" className={buttonClass('danger', 'sm')} onClick={() => onUnassignRobot(assignedPhysicalRobot)}>
                  Gỡ gán
                </button>
              )}
            </div>
            <dl className="mt-3 divide-y divide-[#f1f5f9]">
              <DetailFact label="Trạng thái"><ToneBadge tone={status.tone}>{status.label}</ToneBadge>{statusDetail && <span className="mt-1 block text-xs text-[#64748b]">{statusDetail}</span>}</DetailFact>
              <DetailFact label="Nguồn">{mapSourceLabel(map)}</DetailFact>
              {onModel && <DetailFact label="Mô hình 3D">
                <span className="flex flex-wrap items-center gap-2">
                  <span>{item.model ? `Có, ${item.model.fitMethod === 'LANDMARKS' ? 'khớp bằng điểm mốc' : 'dựng trùng bản quét'}` : 'Chưa có'}</span>
                  {item.model && onViewModel && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { onClose(); onViewModel(item) }}>
                    <Eye size={14} aria-hidden="true" />Xem 3D
                  </button>}
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { onClose(); onModel(item) }}>
                    <Box size={14} aria-hidden="true" />{item.model ? 'Sửa mô hình 3D' : 'Thêm mô hình 3D'}
                  </button>
                </span>
                {item.model && <span className="mt-1 block text-xs text-[#64748b]">Tải lên {formatDateTime(item.model.uploadedAt)}{item.model.maxResidualMeters !== null ? ` · sai lệch lớn nhất ${item.model.maxResidualMeters.toFixed(2)} m` : ''}</span>}
              </DetailFact>}
              <DetailFact label="Kiểm tra triển khai gần nhất">{evidence ? formatDateTime(evidence.checkedAt) : 'Chưa có'}</DetailFact>
              <DetailFact label="Robot đang dùng">
                {runningRobot || assignedVersionRobot
                  ? <>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#0f172a]">{runningRobot ? mapText.usedByRobot(runningRobot.displayName, runningRobot.robotCode) : mapText.usedByRobot(null, assignedVersionRobot!.robotCode)}</span>
                      {runningRobot && <ReadinessBadge readiness={runningRobot.readiness} />}
                    </span>
                    {runningRobot && runningRobot.readiness.state !== 'READY' && runningRobot.readiness.reason && <span className="mt-1 block text-xs text-amber-800">{runningRobot.readiness.reason}</span>}
                  </>
                  : <>
                    {area.running && <span className="block text-xs text-[#475569]">{robotLabel(area.running.robot)} đang chạy phiên bản {area.running.versionNumber}.</span>}
                    <span className="block text-xs text-[#64748b]">{mapText.noRobotUsingMap}</span>
                  </>}
              </DetailFact>
              <DetailFact label="Đã từng kiểm tra đạt">{passedChecks.length
                ? <span className="flex flex-col">{passedChecks.map(check => <span key={check.id ?? `${check.robotCode}-${check.checkedAt}`}>{check.robotCode} · {formatDateTime(check.checkedAt)}</span>)}</span>
                : 'Chưa có'}<span className="mt-1 block text-xs text-[#64748b]">Lịch sử, chỉ để tra cứu. Robot dùng được hay không xem ở Robot đang dùng.</span></DetailFact>
              <DetailFact label="Tệp"><span className="break-all">{map.packageFileName}</span></DetailFact>
            </dl>
            <details className="mt-3 rounded-xl border border-[#e2e8f0] px-3.5 py-2.5">
              <summary className="cursor-pointer text-[13px] font-semibold text-[#334155]">Kỹ thuật</summary>
              <dl className="mt-2 divide-y divide-[#f1f5f9]">
                <DetailFact label="Thông số bản đồ">{map.imageWidth}×{map.imageHeight} · {map.resolution} m/ô</DetailFact>
                <DetailFact label="Checksum tệp"><span className="block text-xs"><CopyValue label="checksum" value={map.packageSha256} /></span><span className="mt-1 block text-xs text-[#64748b]">{mapText.checksumHint}</span></DetailFact>
              </dl>
            </details>
            <section className="mt-4" aria-label="Lịch sử phiên bản">
              <h3 className="text-[13px] font-semibold text-[#334155]">Lịch sử phiên bản</h3>
              <p className="text-xs text-[#64748b]">Phiên bản cũ được giữ lại vì POI và kết quả kiểm tra gắn với đúng tệp đã dùng.</p>
              <ul className="mt-2 divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
                {area.versions.map(version => {
                  const versionState = mapCheckStatus(version)
                  const current = version.map.id === map.id
                  return (
                    <li key={version.map.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] ${current ? 'bg-[#eff6ff]' : ''}`}>
                      <span className="w-24 font-semibold text-[#0f172a]">Phiên bản {version.map.versionNumber}</span>
                      <span className="text-[#64748b]">{formatDateTime(version.map.uploadedAt)}</span>
                      <span className="text-xs text-[#475569]">{mapSourceLabel(version.map)}</span>
                      <ToneBadge tone={versionState.tone}>{versionState.label}</ToneBadge>
                      {version.runningRobot && <span className="text-xs text-[#334155]">{robotLabel(version.runningRobot)}</span>}
                      <span className="ml-auto flex flex-wrap items-center gap-2">
                        <button type="button" className={buttonClass('danger', 'sm')} onClick={() => { onClose(); onRetire(version) }}>
                          Ngừng phiên bản v{version.map.versionNumber}
                        </button>
                        {current
                          ? <span className="text-xs font-semibold text-[#2d719e]">Đang xem</span>
                          : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onSelect(version.map.id)}>Xem phiên bản {version.map.versionNumber}</button>}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
            {(onRetireArea || onDeleteArea) && <AreaActions info={areaInfo} title={areaTitle} assignedRobotLabel={assignedRobotName(area.versions)} onClose={onClose} onRetireArea={onRetireArea} onDeleteArea={onDeleteArea} />}
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[#eef1f4] bg-[#fafbfc] px-5 py-3 sm:rounded-b-2xl">
          <button type="button" className={buttonClass('secondary')} onClick={() => { onClose(); onUpload({ areaKey: map.areaKey, displayName: map.areaName }) }}>{mapText.uploadEditedZip}</button>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>Đóng</button>
        </div>
      </div>
    </div>
  )
}

/**
 * ADR-0097, at the foot of the area's detail: stop the whole area, and delete it only while the server says nothing
 * refers to it (`canDelete`). While a robot holds one of its versions neither is offered: the sentence names the robot
 * to unassign on the Robot page first. An area that has data says so instead of offering the delete.
 */
function AreaActions({ info, title, assignedRobotLabel, onClose, onRetireArea, onDeleteArea }: {
  info: AreaInfo
  title: string
  assignedRobotLabel: string | null
  onClose: () => void
} & Pick<Actions, 'onRetireArea' | 'onDeleteArea'>) {
  return (
    <section className="mt-4 rounded-xl border border-[#e2e8f0] p-3" aria-label="Thao tác với khu vực">
      <h3 className="text-[13px] font-semibold text-[#334155]">Khu vực {title}</h3>
      {assignedRobotLabel
        ? <p className="mt-1 text-xs text-[#7a2a20]">{mapText.areaHeldByRobot(assignedRobotLabel)}</p>
        : <div className="mt-2 flex flex-wrap items-center gap-2">
          {onRetireArea && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { onClose(); onRetireArea(info.option, title) }}>Ngừng sử dụng khu vực</button>}
          {onDeleteArea && info.loaded && (info.option.canDelete
            ? <button type="button" className={buttonClass('danger', 'sm')} onClick={() => { onClose(); onDeleteArea(info.option, title) }}>Xóa khu vực</button>
            : <span className="text-xs text-[#64748b]">{areaDeleteBlockedText(info.option.deleteBlockedBy)}</span>)}
        </div>}
    </section>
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
  const bar = 'absolute top-1/2 left-1/2 -mt-[0.8px] -ml-1 h-[1.6px] w-2 rounded-[2px] transition-[transform,background-color] duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none'
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
        className="group/older mt-1.5 -ml-1.5 inline-flex items-center gap-2 rounded-lg py-[3px] pr-2 pl-1.5 text-[12.5px] font-semibold text-[#5b6b7f] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#334155] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
        <span aria-hidden="true" className={`relative size-[18px] shrink-0 rounded-full transition-[transform,background-color] duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active/older:scale-90 motion-reduce:transition-none ${open ? 'bg-[#334155]' : 'bg-[#f1f5f9]'}`}>
          <span className={`${bar} ${open ? 'bg-white' : 'bg-[#334155]'}`} />
          <span className={`${bar} ${open ? 'rotate-180 bg-white' : 'rotate-90 bg-[#334155]'}`} />
        </span>
        {versions.length} phiên bản cũ
      </button>
      <div id={id} inert={!open}
        className={`grid transition-[grid-template-rows] duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="min-h-0 overflow-hidden">
          <ol aria-label={`Phiên bản cũ của ${areaName}`}
            className={`mt-1 ml-0.5 border-l-2 border-[#f1f5f9] transition-[opacity,transform] duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${open ? 'translate-y-0 opacity-100 delay-[60ms]' : '-translate-y-1.5 opacity-0'}`}>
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
 * the name. Filters describe the latest version, while older versions stay available as history.
 */
function MapAreaRow({ area, areaInfo, shown, title, label, filtered, active, robotsByCode, onOpen, onRescan, onUpload, onAssignMap, onDeployCheck, onViewRobot, onUnassignRobot, onRetireArea, onDeleteArea }: {
  area: AreaRow
  areaInfo: AreaInfo
  shown: MapVersionItem[]
  title: string
  label: (map: MapVersionItem['map']) => string
  filtered: boolean
  /** The detail panel shows this area: the row keeps an accent bar so the eye finds it again. */
  active: boolean
  robotsByCode?: Map<string, PhysicalRobotOption>
  onOpen: (item: MapVersionItem) => void
} & Actions) {
  const navigate = useNavigate()
  const primary = shown[0]
  const { map } = primary
  const stage = areaStage(primary, area, robotsByCode)
  const check = mapCheckStatus(primary)
  const assignedToShown = assignedRobotOf(primary)
  const download = useMapPackageDownload()
  const areaOption = { areaKey: map.areaKey, displayName: map.areaName }
  const assigned = areaAssignedRobot(area.versions)
  // Rule A2 / B3: "Quét lại" is disabled ONLY when the area's assigned version is already CHECKED (PASS).
  const assignedChecked = assigned ? mapCheckStatus(assigned.item).checked : false
  const rescanBlocked = assigned && assignedChecked ? 'đang gán bản đã kiểm, gỡ gán trước' : null
  const retireAreaBlocked = assigned ? mapText.areaHeldByRobot(assigned.robot.robotCode) : null
  const isLatest = primary === area.latest
  const next = stage.next
  // The robot holding this area, so it can be freed for another map without leaving the page.
  const assignedPhysical = assigned ? robotsByCode?.get(assigned.robot.robotCode) : undefined
  const robotPageUrl = assigned ? `/technical/robots?robot=${encodeURIComponent(assigned.robot.robotCode)}` : '/technical/robots'
  return (
    <li aria-label={`${map.areaName} ${map.areaKey}`} aria-current={active ? 'true' : undefined}
      className={`grid grid-cols-[minmax(0,1fr)_32px] items-start gap-x-4 gap-y-3 px-[18px] py-3.5 transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_170px_32px] ${active ? 'bg-[#f5f9fc] shadow-[inset_3px_0_0_#2d719e]' : ''}`}>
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
      <div className="col-start-1 row-start-2 flex min-w-0 flex-col items-start gap-1 xl:col-start-2 xl:row-start-1">
        <span className="text-xs text-[#5b6b7f] xl:hidden">Bản đồ</span>
        <ToneBadge tone={check.tone}>{check.checked ? 'Đã kiểm tra' : check.label}</ToneBadge>
        <span className="text-xs text-[#5b6b7f]">{primary.canUseForPoiPreparation ? 'Dùng được để soạn POI' : primary.preparationBlockReason ?? 'Chưa dùng cho POI'}</span>
      </div>
      <div className="col-start-1 row-start-3 flex min-w-0 flex-col items-start gap-1 xl:col-start-3 xl:row-start-1">
        <span className="text-xs text-[#5b6b7f] xl:hidden">Robot</span>
        <span className="text-[13px] font-semibold text-[#334155]">{assignedToShown ? `Đang gán: ${assignedToShown.robotCode}` : 'Chưa gán robot'}</span>
        {assignedToShown && <span className="text-xs text-[#5b6b7f]">{primary.runningRobot ? primary.runningRobot.readiness.state === 'READY' && !stage.offlineWarning ? 'Sẵn sàng tại khu vực' : primary.runningRobot.readiness.reason ?? 'Chưa sẵn sàng' : stage.label}</span>}
        {stage.hint && stage.hint !== `Đang gán: ${assignedToShown?.robotCode}` && <span className="text-xs text-[#5b6b7f]">{stage.hint}</span>}
        {stage.offlineWarning && <span role="status" className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{stage.offlineWarning}</span>}
        {download.error && <span role="alert" className="text-xs text-[#b23e31]">{download.error}</span>}
      </div>
      <div className="col-start-1 row-start-4 xl:col-start-4 xl:row-start-1">{next && <NextAction next={next} onUpload={() => onUpload(areaOption)} onAssignMap={onAssignMap} onDeployCheck={onDeployCheck} onViewRobot={onViewRobot} />}</div>
      <div className="col-start-2 row-start-1 xl:col-start-5">
        <MapAreaMenu label={`Thao tác khác cho ${label(map)}`} title={title}
          subtitle={`Phiên bản ${map.versionNumber}${isLatest ? ' · mới nhất' : ''}`}
          entries={[
            { label: 'Xem chi tiết', icon: Eye, onSelect: () => onOpen(primary) },
            { label: download.busy ? mapText.downloading : mapText.downloadToEdit, hint: `v${map.versionNumber}`, icon: Download, onSelect: () => void download.download(map.id, map.packageFileName) },
            'separator',
            ...(onRescan ? [{ label: mappingText.rescanTitle, hint: rescanBlocked ?? 'robot', disabled: Boolean(rescanBlocked), title: rescanBlocked ?? undefined, icon: Radar, onSelect: () => onRescan(areaOption, map.versionNumber) }] : []),
            { label: 'Tải lên phiên bản đã sửa', hint: '.zip', icon: Upload, onSelect: () => onUpload(areaOption) },
            'separator',
            ...(onUnassignRobot && assignedPhysical ? [{ label: 'Gỡ robot khỏi bản đồ', hint: assignedPhysical.robotCode, icon: Unlink, onSelect: () => onUnassignRobot(assignedPhysical) }] : []),
            ...(onRetireArea ? [{ label: 'Ngừng cả khu vực', hint: assigned ? assigned.robot.robotCode : 'mọi phiên bản', disabled: Boolean(retireAreaBlocked), title: retireAreaBlocked ?? undefined, icon: Ban, onSelect: () => onRetireArea(areaInfo.option, title) }] : []),
            // ADR-0097: offered only while nothing refers to the area; otherwise it says exactly what does.
            ...(onDeleteArea && areaInfo.loaded ? [areaInfo.option.canDelete
              ? { label: 'Xóa khu vực', icon: Trash2, onSelect: () => onDeleteArea(areaInfo.option, title) }
              : { label: 'Xóa khu vực', icon: Trash2, disabled: true, note: areaDeleteBlockedText(areaInfo.option.deleteBlockedBy), onSelect: () => undefined }] : []),
            { label: mapText.openRobotsPage, icon: Bot, onSelect: () => navigate(robotPageUrl) },
          ]} />
      </div>
    </li>
  )
}

/**
 * ADR-0097: an area with no map in use yet. One line: its name, "Chưa có bản đồ", and its first step side by side (scan
 * with a robot or import a ROS package), plus a small delete while nothing refers to it; otherwise the line naming what
 * keeps it. These rows close the one area list, so no area is listed twice on the page.
 */
function EmptyAreaRow({ area, title, onScanArea, onImportArea, onDeleteArea }: { area: MapAreaOption; title: string } & Pick<Actions, 'onScanArea' | 'onImportArea' | 'onDeleteArea'>) {
  const deleteBlocked = onDeleteArea && area.canDelete === false ? areaDeleteBlockedText(area.deleteBlockedBy) : null
  return (
    <li aria-label={`${area.displayName} ${area.areaKey}`}
      className="grid grid-cols-1 items-center gap-x-4 gap-y-2 px-[18px] py-2.5 transition-colors duration-150 hover:bg-[#fafcfe] motion-reduce:transition-none sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_170px_32px]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:contents">
        <p className="min-w-0 truncate text-sm font-bold text-[#0f172a]">{title}</p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <ToneBadge tone="muted">Chưa có bản đồ</ToneBadge>
          {deleteBlocked && <span className="text-xs text-[#64748b]">{deleteBlocked}</span>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end xl:col-span-3">
        {onScanArea && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onScanArea(area)}>{mappingText.scanWithRobot}</button>}
        {onImportArea && <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onImportArea(area)}>Nhập bản đồ</button>}
        {onDeleteArea && area.canDelete && <button type="button" title="Xóa khu vực" aria-label={`Xóa khu vực ${title}`} onClick={() => onDeleteArea(area, title)}
          className="inline-flex size-8 items-center justify-center rounded-xl text-[#64748b] transition-colors duration-150 hover:bg-[#fdf0ee] hover:text-[#c0362c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
          <Trash2 size={15} aria-hidden="true" />
        </button>}
      </div>
    </li>
  )
}

/** The row's one next step: opens an in-place popup reusing Robot page components, or navigates to POIs. */
function NextAction({ next, onUpload, onAssignMap, onDeployCheck, onViewRobot }: {
  next: Exclude<NextStep, null>
  onUpload: () => void
  onAssignMap?: (mapVersionId: string) => void
  onDeployCheck?: (robotCode: string, mapVersionId: string) => void
  onViewRobot?: (robotId: string, robotCode: string) => void
}) {
  if (next.kind === 'checkPoi') return <Link to={next.to} className={buttonClass('secondary', 'sm')}>{next.label}</Link>
  if (next.kind === 'assign') return <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onAssignMap?.(next.mapVersionId)}>{next.label}</button>
  if (next.kind === 'deployCheck') return <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onDeployCheck?.(next.robotCode, next.mapVersionId)}>{next.label}</button>
  if (next.kind === 'viewRobot') return <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onViewRobot?.(next.robotId, next.robotCode)}>{next.label}</button>
  return <button type="button" className={buttonClass('secondary', 'sm')} onClick={onUpload}>{mappingText.uploadVersionTitle}</button>
}

/**
 * The areas, one row each. Filters and figures refer to the latest version; history remains accessible.
 */
export function MapVersionTable({ items, emptyAreas: areasWithoutMap = [], robots, initialMapVersionId, filter, onClearFilter, onScanArea, onImportArea, onRescan, onUpload, onRetire, onAssignMap, onDeployCheck, onViewRobot, onUnassignRobot, onRetireArea, onDeleteArea, onModel, onViewModel }: {
  items: MapVersionItem[]
  /** Areas with no map in use, listed as one group after the areas that have one; the page decides which. */
  emptyAreas?: MapAreaOption[]
  robots?: PhysicalRobotOption[]
  /** `?map=<version>` (the dashboard's "bản đồ chưa có robot" link): that version's detail opens first. */
  initialMapVersionId?: string | null
  /** Filters the newest active version of each area. */
  filter?: (item: MapVersionItem) => boolean
  onClearFilter?: () => void
} & Actions) {
  const robotsByCode = new Map((robots ?? []).map(robot => [robot.robotCode, robot]))
  const [search, setSearch] = useState('')
  const mapVersionLabel = useMapLabel(items)
  const duplicates = useDuplicateAreaNames(items)
  const [viewing, setViewing] = useState<{ areaKey: string; itemId: string } | null>(() => {
    const linked = initialMapVersionId ? items.find(item => item.map.id === initialMapVersionId) : undefined
    return linked ? { areaKey: linked.map.areaKey, itemId: linked.map.id } : null
  })
  const term = search.trim().toLowerCase()
  const areas = groupByArea(items)
  const rows = areas.filter(({ latest }) => (latest.map.areaName.toLowerCase().includes(term) || latest.map.areaKey.toLowerCase().includes(term)) && (!filter || filter(latest)))
  const paged = usePagination(rows, PAGE_SIZE, `${term}|${filter ? rows.length : 'all'}`)
  const viewedArea = viewing && areas.find(area => area.latest.map.areaKey === viewing.areaKey)
  const areaOptions = useMapAreas()
  const areaInfo = ({ map }: MapVersionItem): AreaInfo => {
    const option = areaOptions.data?.find(area => area.areaKey === map.areaKey)
    return { option: option ?? { areaKey: map.areaKey, displayName: map.areaName }, loaded: Boolean(option) }
  }
  // ADR-0097: an area with no map in use has no row of versions; it is listed after them, in its own group.
  const listedAreas = new Set(areas.map(area => area.latest.map.areaKey))
  const emptyAreas = areasWithoutMap.filter(area => !listedAreas.has(area.areaKey) &&
    (area.displayName.toLowerCase().includes(term) || area.areaKey.toLowerCase().includes(term)))
  const viewedIndex = viewedArea ? rows.findIndex(area => area === viewedArea) : -1
  // J / K in the panel: the area above or below in the filtered list, its newest version the filter counts. The page
  // follows so the accent bar stays on screen.
  const stepArea = (direction: 1 | -1) => {
    const target = rows[viewedIndex + direction]
    if (viewedIndex < 0 || !target) return
    setViewing({ areaKey: target.latest.map.areaKey, itemId: target.latest.map.id })
    paged.setPage(Math.floor((viewedIndex + direction) / PAGE_SIZE) + 1)
  }

  return (
    <section className={techPanelClass} aria-label="Danh sách bản đồ theo khu vực">
      <TechPanelHead title="Danh sách khu vực" description={`${rows.length + emptyAreas.length} khu vực · mỗi dòng là phiên bản mới nhất`}
        action={<SearchField value={search} onChange={setSearch} label="Tìm khu vực" placeholder="Tìm theo khu vực" className="w-full sm:w-56" />} />
      {rows.length + emptyAreas.length === 0 ? <EmptyState variant="noMatch" title="Không có khu vực nào phù hợp" onClear={() => { setSearch(''); onClearFilter?.() }} /> : <>
        {rows.length > 0 && <>
        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_170px_32px] gap-x-4 border-b border-[#f1f5f9] bg-[#fafcfe] px-[18px] py-2 text-[11.5px] font-semibold tracking-wide text-[#5b6b7f] uppercase xl:grid">
          <span>Khu vực / phiên bản</span><span>Bản đồ</span><span>Robot</span><span>Việc tiếp theo</span><span />
        </div>
        <ul className="divide-y divide-[#f1f5f9]" aria-label="Các khu vực">
          {paged.rows.map(area => {
            const { map } = area.latest
            return (
              <MapAreaRow key={map.areaKey} area={area} areaInfo={areaInfo(area.latest)} shown={area.versions}
                title={areaLabel(map.areaName, map.areaKey, duplicates)} label={mapVersionLabel} filtered={Boolean(filter)} active={viewing?.areaKey === map.areaKey}
                robotsByCode={robotsByCode}
                onOpen={item => setViewing({ areaKey: map.areaKey, itemId: item.map.id })}
                onRescan={onRescan} onUpload={onUpload} onRetire={onRetire} onAssignMap={onAssignMap} onDeployCheck={onDeployCheck} onViewRobot={onViewRobot} onUnassignRobot={onUnassignRobot} onRetireArea={onRetireArea} onDeleteArea={onDeleteArea} />
            )
          })}
        </ul>
        </>}
        {emptyAreas.length > 0 && (paged.page === paged.pageCount || rows.length === 0) && <>
          <p className="border-y border-[#f1f5f9] bg-[#fafcfe] px-[18px] py-2 text-xs font-semibold text-[#5b6b7f]">Chưa có bản đồ · {emptyAreas.length}</p>
          <ul className="divide-y divide-[#f1f5f9]" aria-label="Các khu vực chưa có bản đồ">
            {emptyAreas.map(area =>
              <EmptyAreaRow key={area.areaKey} area={area} title={areaLabel(area.displayName, area.areaKey, duplicates)} onScanArea={onScanArea} onImportArea={onImportArea} onDeleteArea={onDeleteArea} />)}
          </ul>
        </>}
        <Pagination page={paged.page} pageCount={paged.pageCount} total={paged.total} pageSize={paged.pageSize} onPage={paged.setPage} label="Phân trang danh sách bản đồ" />
      </>}
      {viewedArea && viewing && (
        <MapVersionDetail
          mapVersionLabel={mapVersionLabel}
          area={viewedArea}
          areaInfo={areaInfo(viewedArea.latest)}
          areaTitle={areaLabel(viewedArea.latest.map.areaName, viewedArea.latest.map.areaKey, duplicates)}
          itemId={viewing.itemId}
          position={viewedIndex >= 0 ? { index: viewedIndex, count: rows.length } : null}
          robotsByCode={robotsByCode}
          onSelect={itemId => setViewing({ ...viewing, itemId })}
          onStep={stepArea}
          onClose={() => setViewing(null)}
          onUpload={onUpload}
          onRetire={onRetire}
          onAssignMap={onAssignMap}
          onUnassignRobot={onUnassignRobot}
          onRetireArea={onRetireArea}
          onDeleteArea={onDeleteArea}
          onModel={onModel}
          onViewModel={onViewModel}
        />
      )}
    </section>
  )
}
