import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { CircleCheck, CircleX, Clock3, Copy, FileUp, LoaderCircle } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { copyWithNotice } from '../../components/ui/clipboard'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass } from '../../components/ui/ui-classes'
import { EvidencePhotoList } from '../../features/technical/EvidencePhotos'
import { PoiRobotCheckPanel } from '../../features/technical/PoiRobotCheckPanel'
import { robotForMap } from '../../features/technical/robot-readiness'
import { FilterStrip, TechPanelHead, TechTile, TechnicalPage, ToneBadge, techPanelClass } from '../../features/technical/TechnicalUi'
import { prefersReducedMotion } from '../../features/technical/technical-motion'
import { narrationStatus, poiPoseCopyText, poiPoseText, poiVerifyText, verificationMethodLabel } from '../../features/technical/poi-labels'
import { PoiPosePicker } from '../../features/administration/pois/map/PoiPosePicker'
import { useMapRaster } from '../../features/administration/pois/map/use-map-raster'
import { headPresetLabel } from '../../features/technical/head-camera-preset'
import { errorText } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { useMapLabel, useMapVersions, usePhysicalRobots, usePoiHistory, usePoiProposals, usePoiVerificationQueue } from '../../features/technical/technical-hooks'
import type { PoiNarrationSummary, PoiProposal, PoiRevision, PoiVerificationQueueItem } from '../../features/technical/api/technical'
import { Notice } from '../../components/ui/Notice'

type PoiFilter = 'pending' | 'retry' | 'passed'
/** `recordable` follows the backend queue: it holds exactly the revisions still accepting a result. */
type PoiRow = PoiVerificationQueueItem & { filter: PoiFilter; recordable: boolean; narration?: PoiNarrationSummary | null }

const filterText: Record<PoiFilter, { title: string; empty: string; intro?: string }> = {
  pending: { title: 'POI chờ kiểm chứng', empty: 'Chưa có POI chờ kiểm chứng' },
  retry: { title: poiVerifyText.failWaitingStaffTitle, empty: poiVerifyText.failWaitingStaffEmpty, intro: poiVerifyText.failWaitingStaffIntro },
  passed: { title: 'POI đã đạt', empty: 'Chưa có POI đạt kiểm chứng' },
}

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

/**
 * POI verification in two columns: the list the figure strip filters, and the
 * chosen POI beside it with its map, its facts and, while it waits, the form that
 * records its check, bound to the exact revision and row version it shows. A
 * recorded result opens read-only.
 */
export default function TechnicalPoisPage() {
  const proposals = usePoiVerificationQueue()
  const allProposals = usePoiProposals()
  // The recorded result open read-only; held as the row itself so a refetch does not close it.
  const [selected, setSelected] = useState<PoiRow | null>(null)
  // The POI shown beside the list; the first one in the list while none is chosen or the chosen one left it.
  const [activeId, setActiveId] = useState<string | null>(null)
  const detailRef = useRef<HTMLElement>(null)
  // `?poi=<proposalId>` is where the robot page sends someone back to: it shows that POI's check, or opens its result.
  const [searchParams, setSearchParams] = useSearchParams()
  const [linkedPoi, setLinkedPoi] = useState(() => searchParams.get('poi'))
  useEffect(() => {
    if (searchParams.has('poi')) setSearchParams(current => { const next = new URLSearchParams(current); next.delete('poi'); return next }, { replace: true })
  }, [searchParams, setSearchParams])
  const mapLabel = useMapLabel()
  const maps = useMapVersions()
  const robots = usePhysicalRobots()
  // Only once the robot list is in: while it loads nobody is told there is no robot.
  const noReadyRobot = (row: PoiRow) => row.recordable && robots.isSuccess && !robotForMap(robots.data, row.revision.mapVersionId).ready
  // People read the area and version; the map key is only a fallback while the list loads.
  const mapName = (mapKey: string) => {
    const map = maps.data?.find(item => item.map.mapKey === mapKey)?.map
    return map ? mapLabel(map) : mapKey
  }
  const [filter, setFilter] = useState<PoiFilter>('pending')
  const rows = useMemo(() => toRows(proposals.data ?? [], allProposals.data ?? []), [proposals.data, allProposals.data])
  // Shown once both lists are in, then held like any other selection.
  if (linkedPoi && proposals.isSuccess && !allProposals.isPending) {
    const row = rows.find(item => item.proposalId === linkedPoi)
    setLinkedPoi(null)
    if (row) { setFilter(row.filter); setActiveId(row.proposalId); if (!row.recordable) setSelected(row) }
  }
  // Newest submission first; a revision without a submit time goes last.
  const visible = rows.filter(row => row.filter === filter)
    .sort((a, b) => (b.revision.submittedAt ? Date.parse(b.revision.submittedAt) : -Infinity) - (a.revision.submittedAt ? Date.parse(a.revision.submittedAt) : -Infinity) || 0)
  const count = (value: PoiFilter) => rows.filter(row => row.filter === value).length
  // The queue alone is enough for the first two figures; only recorded results need the full list.
  const recordedCount = (value: PoiFilter) => allProposals.isPending ? '…' : allProposals.isError ? '-' : count(value)
  const active = visible.find(row => row.proposalId === activeId) ?? visible[0]
  // Stacked below xl, the detail sits under the list: bring it up after a pick so the tap shows something.
  const choose = (row: PoiRow) => {
    setActiveId(row.proposalId)
    if (window.matchMedia?.('(max-width: 1279px)').matches) detailRef.current?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title="POI" description="Kiểm chứng tại robot các POI Staff đã gửi, hoặc nhập POI từ tệp pose đã ghi trên robot."
        action={<Link className={buttonClass('secondary')} to="/technical/pois/import"><FileUp size={15} aria-hidden="true" />Nhập từ file</Link>} />

      {!proposals.isPending && !proposals.error && (
        <div className="mb-4">
          <FilterStrip label="Lọc POI theo trạng thái kiểm chứng" selected={filter} columns="sm:grid-cols-3">
            <TechTile icon={Clock3} label="Chờ kiểm chứng" value={count('pending')} hint="Staff đã gửi, cần kiểm tại robot" onClick={() => setFilter('pending')} pressed={filter === 'pending'} />
            <TechTile icon={CircleCheck} label="Đã đạt" value={recordedCount('passed')} hint="Staff dùng được trong tuyến" onClick={() => setFilter('passed')} pressed={filter === 'passed'} />
            <TechTile icon={CircleX} label={poiVerifyText.failWaitingStaff} value={recordedCount('retry')} hint="Staff sửa rồi gửi lại" onClick={() => setFilter('retry')} pressed={filter === 'retry'} />
          </FilterStrip>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <section className={techPanelClass} aria-label="Danh sách kiểm chứng POI">
          <TechPanelHead title={filterText[filter].title} description={filterText[filter].intro ?? (proposals.isSuccess ? `${visible.length} POI, gửi mới nhất đứng đầu` : undefined)} />
          {filter !== 'pending' && allProposals.isError && <div role="alert" className="space-y-2 border-b border-[#f1f5f9] px-[18px] py-3.5 text-[13px] text-[#b23e31]"><p>{errorText(allProposals.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void allProposals.refetch()}>Tải lại danh sách POI</button></div>}
          {proposals.isPending ? <p className="flex items-center justify-center gap-2 px-4 py-10 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true"><LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />Đang tải…</p>
            : proposals.error ? <p role="alert" className="px-[18px] py-4 text-[13px] text-[#b23e31]">{errorText(proposals.error)}</p>
            : visible.length ? (
              <ul className="space-y-0.5 p-1.5">
                {visible.map(item => {
                  const current = item.proposalId === active?.proposalId
                  return <li key={`${item.proposalId}:${item.revision.revisionNumber}`}>
                    <button type="button" aria-current={current ? 'true' : undefined} onClick={() => choose(item)}
                      className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 rounded-[11px] border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${current ? 'border-[#d9e9f5] bg-[#f1f8fe]' : 'border-transparent hover:bg-[#fafcfe]'}`}>
                      <span className="truncate text-[13.5px] font-semibold text-[#0f172a]">{item.revision.name}</span>
                      <span className="text-[11.5px] whitespace-nowrap text-[#5b6b7f] tabular-nums">{submittedText(item)}</span>
                      <span className="col-span-2 truncate text-xs text-[#5b6b7f]">{mapName(item.revision.mapKey)} · {item.revision.purpose}</span>
                    </button>
                  </li>
                })}
              </ul>
            ) : <EmptyState variant="empty" title={filterText[filter].empty} />}
        </section>

        {active && <PoiDetail ref={detailRef} row={active} mapName={mapName(active.revision.mapKey)} noReadyRobot={noReadyRobot(active)} onOpenResult={() => setSelected(active)} />}
      </div>

      {selected && !selected.recordable && <PoiResultModal key={selected.proposalId} proposalId={selected.proposalId} revision={selected.revision} mapName={mapName(selected.revision.mapKey)} onClose={() => setSelected(null)} />}
    </TechnicalPage>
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

/** The chosen POI beside the list: where the robot must stop, which way the camera looks, and the form that records it. */
function PoiDetail({ ref, row, mapName, noReadyRobot, onOpenResult }: { ref: Ref<HTMLElement>; row: PoiRow; mapName: string; noReadyRobot: boolean; onOpenResult: () => void }) {
  const { revision } = row
  const narration = narrationStatus(row.narration)
  return (
    <section ref={ref} className={`${techPanelClass} scroll-mt-4`} aria-label="Chi tiết POI">
      <TechPanelHead title={revision.name} description={`${mapName} · Phiên bản POI ${revision.revisionNumber}`}
        action={row.recordable ? undefined : <button type="button" className={buttonClass('secondary', 'sm')} onClick={onOpenResult}>Xem kết quả</button>} />
      <div className="grid md:grid-cols-[minmax(0,1.35fr)_minmax(210px,1fr)]">
        <div className="min-w-0 px-[18px] pb-4 md:pr-0"><PoiPoseMap revision={revision} caption="Hướng nhìn của đầu camera VR" /></div>
        <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3 px-[18px] py-4">
          <Fact label="Trạng thái" wide><PoiStatus row={row} />{noReadyRobot && <p className="mt-0.5 text-[11.5px] text-[#5b6b7f]">{poiVerifyText.noReadyRobot}</p>}</Fact>
          <Fact label="Tọa độ" wide><PoiPose revision={revision} /></Fact>
          <Fact label="Đầu camera VR">{headPresetLabel(revision.cameraPreset)}</Fact>
          <Fact label="Mục đích">{revision.purpose}</Fact>
          {revision.description && <Fact label="Mô tả" wide><span className="text-[#2d3748]">{revision.description}</span></Fact>}
          <Fact label="Thuyết minh" wide><ToneBadge tone={narration.tone}>{narration.label}</ToneBadge><p className="mt-0.5 text-[11.5px] text-[#5b6b7f]">Staff viết và duyệt; không ảnh hưởng kết quả kiểm chứng.</p></Fact>
        </dl>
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
                  : <ul className="mt-2 grid gap-x-3 gap-y-0.5 text-xs sm:grid-cols-2">{observations(record).map(item => <li key={item.label}>{item.passed ? 'Đạt' : 'Chưa đạt'}: {item.label}</li>)}</ul>}
              {record.reason && <p className="mt-2"><span className="font-medium">Lý do:</span> {record.reason}</p>}
              <p className="mt-2 whitespace-pre-wrap"><span className="font-medium">Bằng chứng:</span> {record.evidenceNote}</p>
              <EvidencePhotoList urls={record.evidencePhotoUrls} />
            </section>
          )
        })}
        {revision.verificationSourceRevisionId && revision.verificationSourceRevisionId !== revision.id && <Notice role="none">Phiên bản {revision.revisionNumber} chỉ đổi nội dung nên giữ kết quả của phiên bản đã kiểm chứng.</Notice>}
        <Notice role="none">{poiVerifyText.recordedResultFinal}</Notice>
      </div>
    </Modal>
  )
}

/** Where the robot must stop, heading in degrees as Staff set it; the radians the robot uses sit in the title. */
function PoiPose({ revision }: { revision: Pick<PoiRevision, 'x' | 'y' | 'yaw'> }) {
  const copy = () => copyWithNotice(poiPoseCopyText(revision), { title: poiVerifyText.copiedPose, detail: `${poiPoseCopyText(revision)}: ${poiVerifyText.copyPoseDetail}` })
  return <span className="flex flex-wrap items-center gap-2">
    <span className="font-mono" title={poiVerifyText.yawRadians(revision.yaw)}>{poiPoseText(revision)}</span>
    <button type="button" className={buttonClass('secondary', 'sm')} title={poiVerifyText.copyPoseDetail} onClick={() => void copy()}><Copy size={13} aria-hidden="true" />{poiVerifyText.copyPose}</button>
  </span>
}

/** A read-only map marking the POI and its heading, so the robot can be driven there without reading numbers. */
function PoiPoseMap({ revision, caption = poiVerifyText.mapCaption }: { revision: Pick<PoiRevision, 'mapVersionId' | 'x' | 'y' | 'yaw'>; caption?: string }) {
  const { map } = useMapRaster(revision.mapVersionId)
  if (!map) return null
  return <figure className="mt-3">
    <PoiPosePicker map={map} pose={{ x: revision.x, y: revision.y, yaw: revision.yaw }} viewOnly editable={false} mode="pan" onModeChange={() => {}} onPoseChange={() => {}} />
    <figcaption className="mt-1 text-xs text-[#5b6b7f]">{caption}</figcaption>
  </figure>
}
