import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Pagination, SearchField } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import type { StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { usePagination } from '../../components/ui/use-pagination'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { DetailFact, TechPanelHead, ToneBadge, ViewDetailButton, techPanelClass } from './TechnicalUi'
import { techTable } from './tech-table'
import type { MapAreaOption, MapRunningRobot, MapVersionItem } from './api/technical'
import { mapCheckLabel } from './poi-labels'
import { useMapLabel, useUploadEditedMapPackage } from './technical-hooks'
import { canUploadEdited, mapSourceLabel, mapText, mappingText, mapUploadFieldErrors } from './technical-format'
import { MapPackageDownloadButton } from './MapPackageDownloadButton'
import { ReadinessBadge } from './ReadinessBadge'
import { readinessView, robotSetupPath } from './robot-readiness'
import { formatDateTime } from '../../components/ui/date-time'
import { EmptyState } from '../../components/ui/EmptyState'

type Actions = { onUpload: (area: MapAreaOption) => void; onRetire: (item: MapVersionItem) => void }

/**
 * One area: its newest version leads the row; older versions stay reachable from the detail. An area holds at most
 * one robot, so `running` is the robot assigned to any of its versions, from the server's `runningRobot`.
 */
type AreaRow = { latest: MapVersionItem; versions: MapVersionItem[]; running: { robot: MapRunningRobot; versionNumber: number } | null }

type SortField = 'area' | 'version' | 'uploaded' | 'file' | 'run'

const PAGE_SIZE = 10
const TONE_RANK: Partial<Record<StatusTone, number>> = { danger: 0, warn: 1, ok: 2 }
const byName = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })

/** File validity, the technical check and POI eligibility read as one answer: can this version be used yet? */
function versionStatus(item: MapVersionItem): { tone: StatusTone; label: string; detail: string | null } {
  if (item.map.validationStatus !== 'VALID') return { tone: 'danger', label: 'Tệp không hợp lệ', detail: item.preparationBlockReason }
  if (item.technicalCheckStatus === 'PENDING') return { tone: 'warn', label: 'Chưa kiểm tra triển khai', detail: item.preparationBlockReason }
  if (item.technicalCheckStatus === 'FAILED') return { tone: 'danger', label: 'Kiểm tra triển khai chưa đạt', detail: item.preparationBlockReason }
  // History (ADR-0028): a robot passed here once. Whether a robot can use it now is its readiness, not this label.
  return { tone: 'ok', label: mapCheckLabel('PASSED'), detail: item.canUseForPoiPreparation ? 'Dùng được để soạn POI' : item.preparationBlockReason }
}

/** The "Tệp bản đồ" column: did the uploaded package pass the server's file checks. */
function fileStatus(item: MapVersionItem): { tone: StatusTone; label: string } {
  return item.map.validationStatus === 'VALID' ? { tone: 'ok', label: 'Hợp lệ' } : { tone: 'danger', label: 'Không hợp lệ' }
}

const robotLabel = (robot: Pick<MapRunningRobot, 'displayName' | 'robotCode'>) => robot.displayName || robot.robotCode

/** "Robot đang chạy" sorts what needs attention first: a robot that is not ready, then a ready one, then none. */
const runRank = (area: AreaRow) => area.running ? (TONE_RANK[readinessView(area.running.robot.readiness).tone] ?? 3) : 4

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

/** Ascending order of each column; status starts with what needs attention. */
const COMPARE: Record<SortField, (a: AreaRow, b: AreaRow) => number> = {
  area: (a, b) => byName.compare(a.latest.map.areaName, b.latest.map.areaName) || byName.compare(a.latest.map.areaKey, b.latest.map.areaKey),
  version: (a, b) => a.latest.map.versionNumber - b.latest.map.versionNumber,
  uploaded: (a, b) => a.latest.map.uploadedAt.localeCompare(b.latest.map.uploadedAt),
  file: (a, b) => (TONE_RANK[fileStatus(a.latest).tone] ?? 3) - (TONE_RANK[fileStatus(b.latest).tone] ?? 3),
  run: (a, b) => runRank(a) - runRank(b) || byName.compare(a.running?.robot.robotCode ?? '￿', b.running?.robot.robotCode ?? '￿'),
}

function SortHeading({ field, label, sort, onSort, className = '' }: { field: SortField; label: string; sort: { field: SortField; descending: boolean } | null; onSort: (field: SortField) => void; className?: string }) {
  const direction = sort?.field !== field ? 'none' : sort.descending ? 'descending' : 'ascending'
  return (
    <th scope="col" aria-sort={direction} className={`${techTable.th} ${className}`}>
      <button type="button" aria-label={`Sắp xếp theo ${label}`} onClick={() => onSort(field)} className="inline-flex items-center gap-1.5 rounded-md text-left transition-colors duration-150 hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
        {label}<span className="text-[#94a3b8]" aria-hidden="true">{direction === 'ascending' ? '↑' : direction === 'descending' ? '↓' : '↕'}</span>
      </button>
    </th>
  )
}

/**
 * "Tải bản chỉnh" (ADR-0092): a hand-edited package of a scanned (or already edited) version, saved as the next version
 * of the same area. Only offered where the server accepts it; an uploaded version is edited off the web and uploaded.
 */
function EditedPackageUpload({ map, onSaved }: { map: MapVersionItem['map']; onSaved: (mapVersionId: string) => void }) {
  const upload = useUploadEditedMapPackage()
  const input = useRef<HTMLInputElement>(null)
  const errors = upload.error ? mapUploadFieldErrors(upload.error) : null
  const pick = (file: File | undefined) => {
    if (!file || upload.isPending) return
    upload.mutate({ mapVersionId: map.id, requestId: crypto.randomUUID(), package: file }, { onSuccess: saved => onSaved(saved.id) })
  }
  return <span className="mt-1.5 block">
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
function MapVersionDetail({ mapVersionLabel, area, itemId, onSelect, onClose, onUpload, onRetire }: { mapVersionLabel: (map: MapVersionItem['map']) => string; area: AreaRow; itemId: string; onSelect: (id: string) => void; onClose: () => void } & Actions) {
  const item = area.versions.find(version => version.map.id === itemId) ?? area.latest
  const { map, preparationEvidence: evidence, runningRobot } = item
  const status = versionStatus(item)
  const isLatest = item === area.latest
  // History only: the checks that once passed on this version, whichever robot holds it now.
  const passedChecks = [evidence, item.latestDeployment?.passed ? item.latestDeployment : null]
    .filter((check, index, all): check is NonNullable<typeof check> => Boolean(check) && all.findIndex(other => other?.id === check?.id) === index)
  return (
    <Modal open size="lg" title={mapVersionLabel(map)} description={isLatest ? `${map.areaKey} · phiên bản mới nhất` : `${map.areaKey} · phiên bản cũ, mới nhất là phiên bản ${area.latest.map.versionNumber}`} onClose={onClose}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${buttonClass('danger')} sm:mr-auto`} onClick={() => { onClose(); onRetire(item) }}>Ngừng sử dụng phiên bản này</button>
        <button type="button" className={buttonClass('secondary')} onClick={() => { onClose(); onUpload({ areaKey: map.areaKey, displayName: map.areaName }) }}>Tải phiên bản mới</button>
      </div>}>
      <MapPreview mapVersionId={map.id} label={mapVersionLabel(map)} />
      <dl className="mt-3 divide-y divide-[#f1f5f9]">
        <DetailFact label="Trạng thái"><ToneBadge tone={status.tone}>{status.label}</ToneBadge>{status.detail && <span className="mt-1 block text-xs text-[#64748b]">{status.detail}</span>}</DetailFact>
        <DetailFact label="Nguồn">{mapSourceLabel(map)}
          {canUploadEdited(map) && <>
            <span className="mt-1 block text-xs text-[#64748b]">{mappingText.edited.hint}</span>
            <span className="flex flex-wrap items-start gap-2">
              <MapPackageDownloadButton mapVersionId={map.id} fileName={map.packageFileName} label={mappingText.edited.download} />
              <EditedPackageUpload map={map} onSaved={onSelect} />
            </span>
          </>}
        </DetailFact>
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
          ? <span className="flex flex-col">{passedChecks.map(check => <span key={check.id}>{check.robotCode} · {formatDateTime(check.checkedAt)}</span>)}</span>
          : 'Chưa có'}<span className="mt-1 block text-xs text-[#64748b]">Lịch sử, chỉ để tra cứu. Robot dùng được hay không xem ở Robot đang chạy.</span></DetailFact>
        <DetailFact label="Tệp"><span className="break-all">{map.packageFileName}</span><MapPackageDownloadButton mapVersionId={map.id} fileName={map.packageFileName} /></DetailFact>
        <DetailFact label="Thông số bản đồ">{map.imageWidth}×{map.imageHeight} · {map.resolution} m/ô</DetailFact>
        <DetailFact label="Checksum tệp"><span className="font-mono text-xs break-all">{map.packageSha256}</span><span className="mt-1 block text-xs text-[#64748b]">{mapText.checksumHint}</span></DetailFact>
      </dl>
      {area.versions.length > 1 && <section className="mt-4" aria-label="Lịch sử phiên bản">
        <h3 className="text-[13px] font-semibold text-[#334155]">Lịch sử phiên bản</h3>
        <p className="text-xs text-[#64748b]">Phiên bản cũ được giữ lại vì POI và kết quả kiểm tra gắn với đúng tệp đã dùng.</p>
        <ul className="mt-2 divide-y divide-[#f1f5f9] rounded-xl border border-[#e2e8f0]">
          {area.versions.map(version => {
            const versionState = versionStatus(version)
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

/** One line per area, led by its newest version: only what decides the next step. The rest opens from the eye. */
export function MapVersionTable({ items, initialMapVersionId, filter, onClearFilter, onUpload, onRetire }: {
  items: MapVersionItem[]
  /** `?map=<version>` (the dashboard's "bản đồ chưa có robot" link): that version's detail opens first. */
  initialMapVersionId?: string | null
  /** The figure in force on the page: an area stays when any of its versions passes. */
  filter?: (item: MapVersionItem) => boolean
  onClearFilter?: () => void
} & Actions) {
  const [search, setSearch] = useState('')
  const mapVersionLabel = useMapLabel(items)
  const [viewing, setViewing] = useState<{ areaKey: string; itemId: string } | null>(() => {
    const linked = initialMapVersionId ? items.find(item => item.map.id === initialMapVersionId) : undefined
    return linked ? { areaKey: linked.map.areaKey, itemId: linked.map.id } : null
  })
  const [sort, setSort] = useState<{ field: SortField; descending: boolean } | null>(null)
  const term = search.trim().toLowerCase()
  const areas = groupByArea(items)
  const rows = areas.filter(({ latest: { map }, versions }) => (map.areaName.toLowerCase().includes(term) || map.areaKey.toLowerCase().includes(term)) && (!filter || versions.some(filter)))
  const sorted = sort ? [...rows].sort((a, b) => (sort.descending ? -1 : 1) * COMPARE[sort.field](a, b)) : rows
  const paged = usePagination(sorted, PAGE_SIZE, `${term}|${sort?.field}|${sort?.descending}|${filter ? rows.length : 'all'}`)
  const toggleSort = (field: SortField) => setSort(sort?.field === field ? { field, descending: !sort.descending } : { field, descending: false })
  const viewedArea = viewing && areas.find(area => area.latest.map.areaKey === viewing.areaKey)

  return (
    <section className={techPanelClass} aria-label="Danh sách bản đồ theo khu vực">
      <TechPanelHead title="Khu vực và phiên bản" description={`${rows.length} khu vực, phiên bản mới nhất đứng đầu mỗi dòng`}
        action={<SearchField value={search} onChange={setSearch} label="Tìm khu vực" placeholder="Tìm theo khu vực" className="w-full sm:w-56" />} />
      {rows.length === 0 ? <EmptyState variant="noMatch" title="Không có khu vực nào phù hợp" onClear={() => { setSearch(''); onClearFilter?.() }} /> : <>
        <div className="overflow-x-auto">
          {/* The table shares the row with the upload form, so the version and upload time fold under the area name until 2xl. */}
          <table className={techTable.table}>
            <thead className={`${techTable.head} max-md:hidden`}><tr><SortHeading field="area" label="Khu vực" sort={sort} onSort={toggleSort} /><SortHeading field="version" label="Phiên bản" sort={sort} onSort={toggleSort} className="hidden 2xl:table-cell" /><SortHeading field="uploaded" label="Tải lên lúc" sort={sort} onSort={toggleSort} className="hidden 2xl:table-cell" /><th scope="col" className={techTable.th}>Nguồn</th><SortHeading field="file" label="Tệp bản đồ" sort={sort} onSort={toggleSort} /><SortHeading field="run" label="Robot đang chạy" sort={sort} onSort={toggleSort} /><th scope="col" className={`${techTable.th} text-right`}>Thao tác</th></tr></thead>
            <tbody className={techTable.body}>
              {paged.rows.map(area => {
                const { latest, versions } = area
                const { map } = latest
                const file = fileStatus(latest)
                const { running } = area
                return (
                  <tr key={map.areaKey} className={techTable.row}>
                    <td className={techTable.td}><span className={techTable.name}>{map.areaName}</span> <span className={`font-mono ${techTable.sub}`}>{map.areaKey}</span>
                      <p className={`${techTable.sub} 2xl:hidden`}>Phiên bản {map.versionNumber}{versions.length > 1 ? ` (${versions.length - 1} bản cũ)` : ''} · {formatDateTime(map.uploadedAt)}</p></td>
                    <td className={`${techTable.td} hidden 2xl:table-cell`}><span className="font-semibold tabular-nums">{map.versionNumber}</span>{versions.length > 1 && <p className={techTable.sub}>{versions.length - 1} bản cũ</p>}</td>
                    <td className={`${techTable.td} hidden whitespace-nowrap text-[#5b6b7f] tabular-nums 2xl:table-cell`}>{formatDateTime(map.uploadedAt)}</td>
                    <td className={`${techTable.td} text-[13px] text-[#334155]`}><span className="md:hidden text-[#64748b]">Nguồn: </span>{mapSourceLabel(map)}</td>
                    <td className={techTable.td}><ToneBadge tone={file.tone}>{file.label}</ToneBadge></td>
                    <td className={techTable.td}>{running
                      ? <><span className="font-semibold text-[#0f172a]">{robotLabel(running.robot)}</span>{running.versionNumber !== map.versionNumber && <span className={techTable.sub}> · phiên bản {running.versionNumber}</span>}<p className="mt-0.5"><ReadinessBadge readiness={running.robot.readiness} /></p></>
                      : <span className="text-[13px] text-[#5b6b7f]">Chưa có robot</span>}</td>
                    <td className={techTable.td}><div className="flex items-center gap-2 md:justify-end">
                      <ViewDetailButton label={`Xem chi tiết ${mapVersionLabel(map)}`} onClick={() => setViewing({ areaKey: map.areaKey, itemId: map.id })} />
                    </div></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={paged.page} pageCount={paged.pageCount} total={paged.total} pageSize={paged.pageSize} onPage={paged.setPage} label="Phân trang danh sách bản đồ" />
      </>}
      {viewedArea && viewing && <MapVersionDetail mapVersionLabel={mapVersionLabel} area={viewedArea} itemId={viewing.itemId} onSelect={itemId => setViewing({ ...viewing, itemId })} onClose={() => setViewing(null)} onUpload={onUpload} onRetire={onRetire} />}
    </section>
  )
}
