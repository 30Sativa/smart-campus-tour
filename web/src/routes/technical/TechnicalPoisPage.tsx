import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode, Ref } from 'react'
import { CircleCheck, CircleX, Clock3, Copy, FileUp, LoaderCircle } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { Modal } from '../../components/ui/Drawer'
import { copyWithNotice } from '../../components/ui/clipboard'
import { EmptyState } from '../../components/ui/EmptyState'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { ReadyRobotField } from '../../features/technical/ReadyRobotField'
import { EvidencePhotoField, EvidencePhotoList } from '../../features/technical/EvidencePhotos'
import { useEvidencePhotos } from '../../features/technical/use-evidence-photos'
import { poiReturnPath, robotForMap } from '../../features/technical/robot-readiness'
import { CheckRow, FilterStrip, ResultSwitch, SaveBlockedHint, TechPanelHead, TechTile, TechnicalPage, ToneBadge, techPanelClass } from '../../features/technical/TechnicalUi'
import { prefersReducedMotion } from '../../features/technical/technical-motion'
import { narrationStatus, poiObservationLabels, poiPoseCopyText, poiPoseText, poiVerifyText, verificationMethodLabel } from '../../features/technical/poi-labels'
import { PoiPosePicker } from '../../features/administration/pois/map/PoiPosePicker'
import { useMapRaster } from '../../features/administration/pois/map/use-map-raster'
import { headPresetLabel } from '../../features/technical/head-camera-preset'
import { errorText, poiVerifyErrors } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { useMapLabel, useMapVersions, usePhysicalRobots, usePoiHistory, usePoiProposals, usePoiVerificationQueue, useVerifyPoi } from '../../features/technical/technical-hooks'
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
      {row.recordable && <PoiVerifyForm key={`${row.proposalId}:${row.revision.revisionNumber}`} proposal={row} />}
    </section>
  )
}

/** Records the chosen POI's check under its detail, bound to the revision and row version on screen. */
function PoiVerifyForm({ proposal }: { proposal: PoiVerificationQueueItem }) {
  const verify = useVerifyPoi()
  const robots = usePhysicalRobots()
  const maps = useMapVersions()
  const [evidence, setEvidence] = useState('')
  const [reason, setReason] = useState('')
  // Nothing is ticked up front: every observation is one the checker made on purpose.
  const [reached, setReached] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [localized, setLocalized] = useState(false)
  const [cameraConfirmed, setCameraConfirmed] = useState(false)
  // Until a box is ticked or unticked, the result is neither Đạt nor Không đạt and no reason is asked.
  const [touched, setTouched] = useState(false)
  const { revision } = proposal

  const [reachedLabel, stoppedLabel, localizedLabel, cameraLabel] = poiObservationLabels(revision.cameraPreset)
  const checks = [
    { label: reachedLabel, checked: reached, set: setReached },
    { label: stoppedLabel, checked: stopped, set: setStopped },
    { label: localizedLabel, checked: localized, set: setLocalized },
    { label: cameraLabel, checked: cameraConfirmed, set: setCameraConfirmed },
  ]
  // The result follows the ticks: all four ticked is Đạt, any left unticked is Không đạt and needs a reason.
  const resultCode: 'PASS' | 'FAIL' = checks.every(check => check.checked) ? 'PASS' : 'FAIL'
  const pending = !touched && checks.every(check => !check.checked)
  // Not chosen: the one robot the server calls ready on this exact version records the result (MAP_NOT_DEPLOYED otherwise).
  const robotCode = robotForMap(robots.data, revision.mapVersionId).ready?.robotCode ?? ''
  const photos = useEvidencePhotos(() => verify.reset())
  const missingToSave = [
    !robotCode && 'cần một robot sẵn sàng trên bản đồ này',
    pending && 'chọn kết quả hoặc tick các mục đã kiểm tra',
    !pending && resultCode === 'FAIL' && !reason.trim() && 'nhập lý do không đạt',
    !evidence.trim() && 'nhập ghi chú bằng chứng',
    photos.uploading && 'chờ tải ảnh xong',
  ].filter((item): item is string => Boolean(item))
  const errors = verify.error ? poiVerifyErrors(verify.error) : {}
  const changed = () => { if (verify.error) verify.reset() }
  const touch = () => { setTouched(true); changed() }
  // Đạt ticks all four; Không đạt from all ticked clears them, otherwise keeps the boxes as they are.
  const choosePass = () => { for (const check of checks) check.set(true); touch() }
  const chooseFail = () => { if (resultCode === 'PASS') for (const check of checks) check.set(false); touch() }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (missingToSave.length) return
    verify.mutate({
      proposalId: proposal.proposalId,
      revisionNumber: revision.revisionNumber,
      expectedRowVersion: proposal.rowVersion,
      robotCode,
      resultCode,
      reached,
      stopped,
      localizationPassed: localized,
      cameraPresetConfirmed: cameraConfirmed,
      reason: resultCode === 'FAIL' ? reason : undefined,
      evidenceNote: evidence,
      evidencePhotoUrls: photos.photos,
    })
  }

  return (
    <form id="poi-verify-form" aria-label={`Kiểm chứng ${revision.name}`} className="space-y-3.5 border-t border-[#f1f5f9] px-[18px] py-4" onSubmit={submit}>
      <div>
        <ReadyRobotField robots={robots} mapVersionId={revision.mapVersionId} map={maps.data?.find(item => item.map.id === revision.mapVersionId)?.map} subject="POI" returnTo={poiReturnPath(proposal.proposalId)} />
        {errors.robotCode && <p role="alert" className="mt-1 text-xs text-[#b23e18]">{errors.robotCode}</p>}
      </div>
      <div className="space-y-2">
        <p className={labelClass}>Kết quả kiểm chứng</p>
        <ResultSwitch label="Kết quả kiểm chứng" value={pending ? null : resultCode} onPass={choosePass} onFail={chooseFail} reasonId="verify-reason" />
        <p className="text-xs text-[#5b6b7f]">Đạt khi cả bốn mục dưới đây đều đạt. Bỏ tick mục chưa đạt thì kết quả là Không đạt.</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {checks.map(check => <CheckRow key={check.label} checked={check.checked} onChange={value => { check.set(value); touch() }}>{check.label}</CheckRow>)}
        </div>
      </div>
      {!pending && resultCode === 'FAIL' && <div><label className={labelClass} htmlFor="verify-reason">Lý do không đạt</label><p className="mt-0.5 text-xs text-[#5b6b7f]">{poiVerifyText.failReasonHint}</p><input id="verify-reason" aria-invalid={Boolean(errors.reason)} className={`${inputClass} mt-1`} required maxLength={1000} placeholder="Ví dụ: robot không tới được vị trí, vướng cửa kính." value={reason} onChange={(event) => { setReason(event.target.value); changed() }} />{errors.reason && <p role="alert" className="mt-1 text-xs text-[#b23e18]">{errors.reason}</p>}</div>}
      <div><label className={labelClass} htmlFor="verify-evidence">Ghi chú bằng chứng</label><textarea id="verify-evidence" rows={3} aria-invalid={Boolean(errors.evidenceNote)} className={`${inputClass} mt-1`} required maxLength={2000} placeholder="Ví dụ: đã cho robot tới điểm, định vị lệch dưới 10 cm." value={evidence} onChange={(event) => { setEvidence(event.target.value); changed() }} />{errors.evidenceNote && <p role="alert" className="mt-1 text-xs text-[#b23e18]">{errors.evidenceNote}</p>}</div>
      <EvidencePhotoField id="verify-photos" state={photos} />
      {errors.form && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{errors.form}</p>}
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <p className="mr-auto text-xs text-[#5b6b7f]">Gắn với phiên bản POI {revision.revisionNumber}. Staff sửa POI trong lúc kiểm thì máy chủ từ chối, cần ghi lại.</p>
        <SaveBlockedHint id="poi-verify-missing" missing={missingToSave} />
        <button type="submit" className={buttonClass('primary')} aria-describedby={missingToSave.length ? 'poi-verify-missing' : undefined} disabled={verify.isPending || verify.isSuccess || missingToSave.length > 0}>{verify.isPending ? 'Đang ghi…' : verify.isSuccess ? 'Đã ghi' : 'Ghi kết quả'}</button>
      </div>
    </form>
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
