import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Pagination, SearchField } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePagination } from '../../components/ui/use-pagination'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { DetailFact, TechPanelHead, ToneBadge, ViewDetailButton, techPanelClass } from './TechnicalUi'
import type { MapAreaOption, MapRunningRobot, MapVersionItem } from './api/technical'
import { useMapLabel, useUploadEditedMapPackage } from './technical-hooks'
import { canUploadEdited, mapCheckStatus, mapSourceKind, mapSourceLabel, mapText, mappingText, mapUploadFieldErrors, versionOrigin } from './technical-format'
import { MapPackageDownloadButton } from './MapPackageDownloadButton'
import { ReadinessBadge } from './ReadinessBadge'
import { RobotMapAssignmentModal } from './RobotMapAssignmentModal'
import { robotSetupPath } from './robot-readiness'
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
/** Versions an area shows before "Hiện thêm"; the rest stay one press away and in the detail's history. */
const FOLDED = 3

const robotLabel = (robot: Pick<MapRunningRobot, 'displayName' | 'robotCode'>) => robot.displayName || robot.robotCode

/** The robot assigned to a version: the server's `assignedRobots` (first one), or `runningRobot` from an older server. */
const assignedRobotOf = (item: MapVersionItem) =>
  item.assignedRobots !== undefined ? item.assignedRobots[0] ?? null : item.runningRobot

/**
 * The area's header badge, from the robot assigned to one of its versions (the newest such version if there were ever
 * more than one): "Chưa có robot", or "Đã gán · <robot> · chưa kiểm / đã kiểm". Checked means the version's latest
 * passed deployment check (`latestPassedDeployment`, or the older fields on an older server) is that robot's.
 */
function areaStatus(versions: MapVersionItem[]): { label: string; tone: StatusTone } {
  const inUse = [...versions].sort((a, b) => b.map.versionNumber - a.map.versionNumber).find(item => assignedRobotOf(item))
  const robot = inUse && assignedRobotOf(inUse)
  if (!inUse || !robot) return { label: mapText.noRobotForArea, tone: 'warn' }
  const status = mapCheckStatus(inUse)
  const checked = status.checked && (status.robotCode === null || status.robotCode === robot.robotCode)
  return checked
    ? { label: mapText.areaAssigned(robot.robotCode, true), tone: 'ok' }
    : { label: mapText.areaAssigned(robot.robotCode, false), tone: 'warn' }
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

/**
 * "Tải bản chỉnh" (ADR-0092): a hand-edited package of a scanned (or already edited) version, saved as the next version
 * of the same area. Only offered where the server accepts it; an uploaded version is edited off the web and uploaded.
 */
function EditedPackageUpload({ map, onSaved, className = 'inline-block' }: { map: MapVersionItem['map']; onSaved: (mapVersionId: string) => void; className?: string }) {
  const upload = useUploadEditedMapPackage()
  const input = useRef<HTMLInputElement>(null)
  const errors = upload.error ? mapUploadFieldErrors(upload.error) : null
  const pick = (file: File | undefined) => {
    if (!file || upload.isPending) return
    upload.mutate({ mapVersionId: map.id, requestId: crypto.randomUUID(), package: file }, { onSuccess: saved => onSaved(saved.id) })
  }
  return <span className={className}>
    <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label={`Chọn bản chỉnh của ${map.areaName} v${map.versionNumber}`}
      onChange={event => { pick(event.target.files?.[0]); event.target.value = '' }} />
    <button type="button" className={buttonClass('secondary', 'sm')} disabled={upload.isPending} onClick={() => { upload.reset(); input.current?.click() }}>{upload.isPending ? mappingText.edited.uploading : mappingText.edited.upload}</button>
    {errors && <span role="alert" className="mt-1 block text-xs text-[#b23e31]">{errors.package ?? errors.form ?? errors.areaKey ?? errors.areaName}</span>}
  </span>
}

/** The uploaded raster itself, so the technician can see which floor plan this version is before loading it on a robot. */
function MapPreview({ mapVersionId, label }: { mapVersionId: string; label: string }) {
  const { map, error, retry } = useMapRaster(mapVersionId)
  if (error) return <div role="alert" className="flex flex-col items-center gap-2 rounded-xl bg-[#fff6f4] px-4 py-8 text-center text-[13px] text-[#b23e18]"><p>{error}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={retry}>Tải lại bản đồ</button></div>
  if (!map) return <p role="status" className="flex h-64 items-center justify-center rounded-xl bg-[#f1f5f9] text-[13px] text-[#64748b]">Đang tải bản đồ…</p>
  return <img src={map.imageUrl} alt={`Bản đồ ${label}`} width={map.width} height={map.height} className="mx-auto block h-auto max-h-[420px] w-auto max-w-full rounded-xl border border-[#e2e8f0] bg-[#eef2f6]" style={{ imageRendering: 'pixelated' }} />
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
  const editable = canUploadEdited(map)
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
        <MapPackageDownloadButton mapVersionId={map.id} fileName={map.packageFileName} label={mappingText.edited.download} className="inline-block" />
        {editable && <EditedPackageUpload map={map} onSaved={onSelect} />}
      </div>
      {editable && <p className="mt-1.5 text-xs text-[#64748b]">{mappingText.edited.hint(map.areaName)}</p>}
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
 * Areas stacked one under another. Each card's title carries the name, the code and the badge of the version in use
 * (`areaStatus`). The newest version shows in full (source, check status, the robot running it, the eye); older ones
 * fold to one grey line each that opens the detail. A filter keeps the versions it counts.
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
  const [viewing, setViewing] = useState<{ areaKey: string; itemId: string } | null>(() => {
    const linked = initialMapVersionId ? items.find(item => item.map.id === initialMapVersionId) : undefined
    return linked ? { areaKey: linked.map.areaKey, itemId: linked.map.id } : null
  })
  const [assigning, setAssigning] = useState<{ mapVersionId: string; initialRobotId?: string } | null>(null)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set())
  const term = search.trim().toLowerCase()
  const areas = groupByArea(items)
  const rows = areas.filter(({ latest: { map }, versions }) => (map.areaName.toLowerCase().includes(term) || map.areaKey.toLowerCase().includes(term)) && (!filter || versions.some(filter)))
  const paged = usePagination(rows, PAGE_SIZE, `${term}|${filter ? rows.length : 'all'}`)
  const viewedArea = viewing && areas.find(area => area.latest.map.areaKey === viewing.areaKey)
  const unfold = (areaKey: string) => setUnfolded(current => new Set(current).add(areaKey))
  // Every version, whatever its source: the stored package under the name the server sends with it.
  const download = (item: MapVersionItem) => (
    <MapPackageDownloadButton mapVersionId={item.map.id} fileName={item.map.packageFileName} label={mappingText.downloadZip}
      ariaLabel={`${mappingText.downloadZip} ${mapVersionLabel(item.map)}`} className="inline-block" />
  )

  return (
    <section className={techPanelClass} aria-label="Danh sách bản đồ theo khu vực">
      <TechPanelHead title="Khu vực và phiên bản" description={`${rows.length} khu vực, phiên bản mới nhất ở trên cùng`}
        action={<SearchField value={search} onChange={setSearch} label="Tìm khu vực" placeholder="Tìm theo khu vực" className="w-full sm:w-56" />} />
      {rows.length === 0 ? <EmptyState variant="noMatch" title="Không có khu vực nào phù hợp" onClear={() => { setSearch(''); onClearFilter?.() }} /> : <>
        <ul className="divide-y divide-[#f1f5f9]" aria-label="Các khu vực">
          {paged.rows.map(area => {
            const { map } = area.latest
            const shown = filter ? area.versions.filter(filter) : area.versions
            const open = unfolded.has(map.areaKey) || shown.length <= FOLDED + 1
            const visible = open ? shown : shown.slice(0, FOLDED)
            const header = areaStatus(area.versions)
            return (
              <li key={map.areaKey} className="px-[18px] py-3.5" aria-label={`${map.areaName} ${map.areaKey}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-bold text-[#0f172a]">{map.areaName}</span>
                  <ToneBadge tone={header.tone}>{header.label}</ToneBadge>
                  <span className="ml-auto text-xs text-[#5b6b7f]">{area.versions.length} phiên bản</span>
                  {onRescan && (
                    <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`${mappingText.rescanTitle} cho ${map.areaName} ${map.areaKey}`}
                      onClick={() => onRescan({ areaKey: map.areaKey, displayName: map.areaName })}>{mappingText.rescanTitle}</button>
                  )}
                  <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`${mappingText.uploadVersionTitle} cho ${map.areaName} ${map.areaKey}`}
                    onClick={() => onUpload({ areaKey: map.areaKey, displayName: map.areaName })}>{mappingText.uploadVersionTitle}</button>
                </div>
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
          onAssign={item => {
            setViewing(null)
            setAssigning({ mapVersionId: item.map.id, initialRobotId: item.runningRobot?.id ?? item.map.scannedByRobotId ?? undefined })
          }}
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
