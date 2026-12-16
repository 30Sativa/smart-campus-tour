import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { Check, Clock, Crosshair, LoaderCircle, X } from 'lucide-react'
import { formatTime } from '../../components/ui/date-time'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { fitView } from '../administration/pois/map/fit-view'
import { rosToImage, screenToImage } from '../administration/pois/map/occupancy-grid'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import { computeInitialPoseFromImageDrag, headingTip, type InitialPoseDraft } from './initial-pose'
import { CheckRow, SaveBlockedHint } from './TechnicalUi'
import type { MapVersion, PhysicalRobotOption } from './api/technical'
import { useAllMapVersions, useAllPhysicalRobots, useDuplicateAreaNames, useRecordDeployment, useRefreshPhysicalRobots, useRobotDiagnostics, useSetRobotInitialPose } from './technical-hooks'
import { deploymentErrorText, deploymentFormText, errorText, mapLoadErrorLabel } from './technical-format'
import { EvidencePhotoField } from './EvidencePhotos'
import { useEvidencePhotos } from './use-evidence-photos'
import { mapShortLabel } from './poi-labels'
import { robotOfflineWarning } from './robot-readiness'
import { POSE_WAIT_REFRESH_MS, SETUP_REFRESH_MS } from './robot-setup-helpers'
import { useRobotNav } from './use-robot-nav'

const shortSha = (sha: string) => (sha.length > 16 ? `${sha.slice(0, 8)}…${sha.slice(-4)}` : sha)

type MachineCheckState = 'ok' | 'loading' | 'idle' | 'failed'
type MachineCheck = { id: string; label: string; state: MachineCheckState; reason: string }

function buildMachineChecks(robot: PhysicalRobotOption, map: MapVersion): MachineCheck[] {
  const connectionOk = Boolean(robot.firstAcceptedSyncAt)
  const load = robot.mapLoad
  const hasOpenLoadMap = Boolean(load && (load.state === 'LOADING' || load.openCommandId))
  const mapLoadedOk = !hasOpenLoadMap && (load ? load.state === 'LOADED' && load.matchesAssignedMap : robot.readiness?.reportingOnAssignedMap === true)
  let mapLoadState: MachineCheckState
  let mapLoadReason: string
  if (mapLoadedOk) {
    mapLoadState = 'ok'
    mapLoadReason = !load ? 'Robot đã báo về trên bản đồ này.' : `Đã nạp đúng gói (checksum ${shortSha(map.packageSha256)}).`
  } else if (hasOpenLoadMap) {
    mapLoadState = 'loading'
    mapLoadReason = 'Đang tải và nạp…'
  } else if (load?.state === 'FAILED') {
    mapLoadState = 'failed'
    mapLoadReason = `Nạp thất bại: ${mapLoadErrorLabel(load.lastErrorCode)}.`
  } else {
    mapLoadState = 'idle'
    mapLoadReason = !load ? 'Robot chưa nạp bản đồ này.' : 'Robot chưa nạp đúng gói bản đồ sau lần gán gần nhất.'
  }

  const telemetryOk = load ? load.reportingAfterLoad : robot.readiness?.reportingOnAssignedMap === true
  const telemetryReason = telemetryOk
    ? 'Đã nhận vị trí từ MiniPC theo bản đồ này sau lúc nạp.'
    : 'Chưa nhận vị trí từ MiniPC sau khi nạp. Kiểm robot online, dẫn đường đã bật, rồi bấm Cập nhật trạng thái.'

  const navOk = Boolean(robot.navActive)

  return [
    {
      id: 'connection',
      label: 'Khóa MiniPC đã xác thực',
      state: connectionOk ? 'ok' : 'failed',
      reason: connectionOk
        ? 'MiniPC đã đăng ký khóa. Robot online hay không xem ở mục Kết nối.'
        : 'Robot chưa xác nhận kết nối lần nào.',
    },
    {
      id: 'map-loaded',
      label: 'Robot đã tự nạp đúng gói bản đồ',
      state: mapLoadState,
      reason: mapLoadReason,
    },
    {
      id: 'nav-active',
      label: 'Dẫn đường đang chạy',
      state: navOk ? 'ok' : 'failed',
      reason: navOk ? 'Dẫn đường đang chạy trên bản đồ này.' : '',
    },
    {
      id: 'telemetry',
      label: 'Robot đã báo vị trí trên bản đồ này',
      state: telemetryOk ? 'ok' : 'failed',
      reason: telemetryReason,
    },
  ]
}

const machineCheckIcon = (state: MachineCheckState) => {
  if (state === 'ok') return <Check size={15} className="mt-0.5 shrink-0 text-[#166534]" aria-label="Đạt" />
  if (state === 'loading') return <LoaderCircle size={15} className="mt-0.5 shrink-0 animate-spin text-[#2d719e] motion-reduce:animate-none" aria-label="Đang tải và nạp" />
  if (state === 'idle') return <Clock size={15} className="mt-0.5 shrink-0 text-[#64748b]" aria-label="Chưa nạp" />
  return <X size={15} className="mt-0.5 shrink-0 text-[#b23e31]" aria-label="Chưa đạt" />
}

const machineCheckTitleClass: Record<MachineCheckState, string> = {
  ok: 'text-[#0f172a]',
  loading: 'text-[#0f172a]',
  idle: 'text-[#334155]',
  failed: 'text-[#b23e31]',
}

/** Small map showing the robot's latest reported pose from `/api/technical/robots/{code}/diagnostics` (same source as Giám sát), plus initial pose placement (ADR-0100): press where the robot stands, drag or press again towards its nose, then confirm. */
function DeploymentRobotMiniMap({
  robot,
  map,
  pickingPose,
  sendingPose,
  waitingForPose,
  draft,
  onDraft,
  onPoseChosen,
  poseError,
}: {
  robot: PhysicalRobotOption
  map: MapVersion
  pickingPose: boolean
  sendingPose: boolean
  waitingForPose: boolean
  draft: InitialPoseDraft | null
  onDraft: (draft: InitialPoseDraft | null) => void
  onPoseChosen: (pose: { x: number; y: number; yawDeg: number }) => void
  poseError: string | null
}) {
  const raster = useMapRaster(map.id)
  const diagnostics = useRobotDiagnostics(robot.robotCode, SETUP_REFRESH_MS)
  const detail = diagnostics.data
  const sameMap = !detail?.assignedMapKey || detail.assignedMapKey === map.mapKey
  const pose = detail?.pose && sameMap ? detail.pose : null
  const pointerIdRef = useRef<number | null>(null)
  const matrixRef = useRef<DOMMatrix | null>(null)

  const readPoint = (svg: SVGSVGElement | null, clientX: number, clientY: number) => {
    const matrix = matrixRef.current ?? svg?.getScreenCTM() ?? null
    return screenToImage(matrix, clientX, clientY)
  }

  // Image pixels per screen pixel, from the matrix of this gesture.
  const gestureUnit = () => (matrixRef.current ? 1 / Math.hypot(matrixRef.current.a, matrixRef.current.b) : 1)

  // The first press puts the robot down; every later press or drag only turns it ("Chọn lại" starts over).
  const handlePosePointerDown = (event: PointerEvent<SVGRectElement>) => {
    if (!pickingPose || sendingPose || event.button !== 0) return
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    matrixRef.current = svg.getScreenCTM()
    const point = readPoint(svg, event.clientX, event.clientY)
    if (!point) return
    pointerIdRef.current = event.pointerId
    event.currentTarget.setPointerCapture?.(event.pointerId)
    onDraft(draft ? { start: draft.start, tip: headingTip(draft.start, point, gestureUnit()) ?? draft.tip } : { start: point, tip: null })
  }

  const handlePosePointerMove = (event: PointerEvent<SVGRectElement>) => {
    if (!draft || pointerIdRef.current !== event.pointerId) return
    const point = readPoint(event.currentTarget.ownerSVGElement, event.clientX, event.clientY)
    const tip = point && headingTip(draft.start, point, gestureUnit())
    if (tip) onDraft({ start: draft.start, tip })
  }

  const endPosePointer = (event: PointerEvent<SVGRectElement>) => {
    if (pointerIdRef.current !== event.pointerId) return
    pointerIdRef.current = null
    matrixRef.current = null
  }

  const confirmPose = () => {
    if (!raster.map || !draft?.tip) return
    const computed = computeInitialPoseFromImageDrag(raster.map, draft.start, draft.tip)
    onPoseChosen({ x: computed.x, y: computed.y, yawDeg: computed.yawDeg })
  }

  return (
    <div aria-label="Vị trí robot trên bản đồ" className="overflow-hidden rounded-lg border border-[#e2e8f0] bg-[#f8fafc]">
      {raster.error ? (
        <p className="px-3 py-4 text-center text-xs text-[#b23e31]">Không tải được ảnh bản đồ: {raster.error}</p>
      ) : !raster.map ? (
        <p className="flex h-36 items-center justify-center gap-2 text-xs text-[#64748b]">
          <LoaderCircle size={14} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />
          Đang tải bản đồ…
        </p>
      ) : (() => {
        const grid = raster.map
        const robotAt = pose ? rosToImage(grid, pose) : null
        const fitted = fitView(grid, robotAt ? [robotAt] : [])
        const heading = pose ? grid.origin[2] - pose.yaw : 0

        return (
          <ZoomableMap
            key={grid.imageUrl}
            map={grid}
            fitted={fitted}
            reveal={robotAt ?? undefined}
            disablePan={pickingPose}
            className="h-48"
            role="img"
            label={`Bản đồ ${map.areaName} v${map.versionNumber} với vị trí robot ${robot.robotCode}`}
          >
            {view => {
              const r = 7 * view.unit
              return (
                <>
                  {robotAt && (
                    <g
                      data-testid="deployment-robot-dot"
                      transform={`translate(${robotAt.u} ${robotAt.v})`}
                      opacity={detail?.telemetryFresh ? 1 : 0.45}
                    >
                      <circle r={r * 1.9} fill="#dc2626" fillOpacity={0.18} />
                      <g transform={`rotate(${(heading * 180) / Math.PI})`}>
                        <path
                          data-testid="deployment-robot-heading"
                          d={`M ${r * 0.5} ${-r * 1.05} L ${r * 2.7} 0 L ${r * 0.5} ${r * 1.05} Z`}
                          fill="#dc2626"
                          stroke="#fff"
                          strokeWidth={1.2 * view.unit}
                          strokeLinejoin="round"
                        />
                      </g>
                      <circle r={r} fill="#dc2626" stroke="#fff" strokeWidth={1.8 * view.unit} />
                    </g>
                  )}
                  {draft && <InitialPoseMarker draft={draft} unit={view.unit} />}
                  {pickingPose && (
                    <rect
                      data-testid="initial-pose-hit-layer"
                      x={0}
                      y={0}
                      width={grid.width}
                      height={grid.height}
                      fill="transparent"
                      style={{ cursor: 'crosshair' }}
                      onPointerDown={handlePosePointerDown}
                      onPointerMove={handlePosePointerMove}
                      onPointerUp={endPosePointer}
                      onPointerCancel={endPosePointer}
                    />
                  )}
                </>
              )
            }}
          </ZoomableMap>
        )
      })()}
      <p className="border-t border-[#e2e8f0] bg-white px-3 py-1.5 text-xs text-[#64748b]">
        {poseError ? (
          <span role="alert" className="font-medium text-[#b23e31]">{poseError}</span>
        ) : pickingPose ? (
          <span className="font-medium text-[#1d4ed8]">{poseStepText(draft)}</span>
        ) : waitingForPose ? (
          <span role="status" className="font-medium text-[#1d4ed8]">Đã gửi vị trí, chờ robot báo về…</span>
        ) : diagnostics.isError ? (
          'Không lấy được vị trí robot lúc này.'
        ) : !pose ? (
          'Chưa có vị trí — bấm Đặt vị trí ban đầu'
        ) : detail?.telemetryFresh ? (
          `Vị trí robot trên bản đồ lúc ${formatTime(pose.capturedAt)}.`
        ) : (
          `Vị trí robot đã cũ (lúc ${formatTime(pose.capturedAt)}).`
        )}
      </p>
      {pickingPose && draft && (
        <div className="flex flex-wrap justify-end gap-2 bg-white px-3 pb-2">
          <button type="button" className={buttonClass('secondary', 'sm')} disabled={sendingPose} onClick={() => onDraft(null)}>Chọn lại</button>
          <button type="button" className={buttonClass('primary', 'sm')} disabled={!draft.tip || sendingPose} onClick={confirmPose}>
            {sendingPose ? 'Đang gửi…' : 'Xác nhận vị trí'}
          </button>
        </div>
      )}
    </div>
  )
}

const poseStepText = (draft: InitialPoseDraft | null) => !draft
  ? 'Bước 1: bấm vào chỗ robot đang đứng.'
  : !draft.tip
    ? 'Bước 2: kéo hoặc bấm về phía mũi robot để chọn hướng.'
    : 'Mũi tên là hướng mũi robot. Bấm chỗ khác để xoay lại, hoặc xác nhận.'

/** The chosen place and, once picked, the heading. It stays on the map until the robot reports the pose back. */
function InitialPoseMarker({ draft: { start, tip }, unit }: { draft: InitialPoseDraft; unit: number }) {
  const r = 7 * unit
  const angleDeg = tip ? (Math.atan2(tip.v - start.v, tip.u - start.u) * 180) / Math.PI : 0
  // Never shorter than 5 dots: a tip picked close by still shows its direction.
  const length = tip ? Math.max(Math.hypot(tip.u - start.u, tip.v - start.v), r * 5) : 0
  return (
    <g data-testid="initial-pose-marker" pointerEvents="none" transform={`translate(${start.u} ${start.v})`}>
      {tip && (
        <g data-testid="initial-pose-arrow" transform={`rotate(${angleDeg})`}>
          <line x1={0} y1={0} x2={length - r} y2={0} stroke="#fff" strokeWidth={6 * unit} strokeLinecap="round" />
          <line x1={0} y1={0} x2={length - r} y2={0} stroke="#2563eb" strokeWidth={3.5 * unit} strokeLinecap="round" />
          <path d={`M ${length - r * 1.8} ${-r * 1.1} L ${length} 0 L ${length - r * 1.8} ${r * 1.1} Z`} fill="#2563eb" stroke="#fff" strokeWidth={1.2 * unit} strokeLinejoin="round" />
        </g>
      )}
      <circle r={r} fill="#2563eb" stroke="#fff" strokeWidth={1.8 * unit} />
    </g>
  )
}

/**
 * ADR-0090: On-robot deployment check. Machine checks (connection, map self-load + checksum, telemetry after load)
 * are evaluated automatically; Technical Staff tick only the single on-site localization check. "Ghi PASS" needs every
 * machine check and the tick; "Ghi FAIL" first opens a reason, then records it (the tick does not apply to a FAIL).
 */
export function DeploymentCheckForm({ robot, map, onDone, onCancel }: { robot: PhysicalRobotOption; map: MapVersion; onDone: () => void; onCancel: () => void }) {
  const deployment = useRecordDeployment()
  const initialPose = useSetRobotInitialPose()
  const duplicates = useDuplicateAreaNames()
  const nav = useRobotNav(robot)
  const refreshRobots = useRefreshPhysicalRobots()
  const [poseRequestBaselineAt, setPoseRequestBaselineAt] = useState<string | null>(null)
  // After a pose was sent the person compares the dot with the real robot, so it is read faster from then on.
  const diagnostics = useRobotDiagnostics(robot.robotCode, poseRequestBaselineAt === null ? SETUP_REFRESH_MS : POSE_WAIT_REFRESH_MS)
  const offlineText = robotOfflineWarning(robot)
  const [note, setNote] = useState('')
  const [failing, setFailing] = useState(false)
  const [failReason, setFailReason] = useState('')
  const [localizationPassed, setLocalizationPassed] = useState(false)
  const [pickingPose, setPickingPose] = useState(false)
  const [poseDraft, setPoseDraft] = useState<InitialPoseDraft | null>(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const photos = useEvidencePhotos(() => { deployment.reset(); setRequestId(crypto.randomUUID()) })

  const machineChecks = buildMachineChecks(robot, map)
  const allMachineChecksPassed = machineChecks.every(item => item.state === 'ok')
  const reportedPoseAt = diagnostics.data?.pose?.capturedAt
  const reportedPoseMs = reportedPoseAt ? Date.parse(reportedPoseAt) : Number.NaN
  const baselinePoseMs = poseRequestBaselineAt ? Date.parse(poseRequestBaselineAt) : Number.NaN
  const waitingForPose = poseRequestBaselineAt !== null
    && (!Number.isFinite(reportedPoseMs) || (Number.isFinite(baselinePoseMs) && reportedPoseMs <= baselinePoseMs))

  const handlePoseChosen = (pose: { x: number; y: number; yawDeg: number }) => {
    initialPose.reset()
    const baselinePoseAt = diagnostics.data?.pose?.capturedAt ?? ''
    initialPose.mutate(
      { id: robot.id, robotCode: robot.robotCode, ...pose },
      { onSuccess: () => { setPickingPose(false); setPoseRequestBaselineAt(baselinePoseAt) } },
    )
  }

  // The position item comes from the robot list: read it again as soon as the pose is back, not at its next refresh.
  const poseReported = poseRequestBaselineAt !== null && !waitingForPose
  useEffect(() => { if (poseReported) void refreshRobots() }, [poseReported, refreshRobots])

  const missingToSave = failing
    ? [!failReason.trim() && 'ghi lý do FAIL', photos.uploading && 'chờ tải ảnh xong']
    : [offlineText && 'chờ robot kết nối lại', !allMachineChecksPassed && 'chờ mọi mục máy đạt', !localizationPassed && 'tick ô đối chiếu vị trí tại chỗ',
      photos.uploading && 'chờ tải ảnh xong']
  const missing = missingToSave.filter((value): value is string => Boolean(value))

  const changed = () => { deployment.reset(); setRequestId(crypto.randomUUID()) }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (missing.length || deployment.isPending) return
    const evidenceNote = failing
      ? [failReason.trim(), note.trim()].filter(Boolean).join('\n')
      : note.trim() || deploymentFormText.passNote
    deployment.mutate({
      mapVersionId: map.id,
      requestId,
      robotCode: robot.robotCode,
      packageSha256: map.packageSha256,
      localizationPassed: !failing,
      evidenceNote,
      evidencePhotoUrls: photos.photos,
    }, { onSuccess: onDone })
  }

  return (
    <form aria-label="Kiểm tra triển khai" className="space-y-3" onSubmit={submit}>
      {offlineText && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">
          {offlineText} — không kiểm được
        </p>
      )}
      <p className="text-[13px] font-medium text-[#173b59]">{deploymentFormText.subtitle}</p>
      <p className="text-[13px] text-[#334155]">Robot <span className="font-semibold">{robot.robotCode}</span> · bản đồ <span className="font-semibold">{mapShortLabel(map, duplicates)}</span> (checksum {shortSha(map.packageSha256)}).</p>
      <ul aria-label="Kiểm tra tự động từ robot" className="space-y-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5 text-[13px]">
        {machineChecks.map(item => (
          <li key={item.id} className="flex items-start gap-2">
            {machineCheckIcon(item.state)}
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${machineCheckTitleClass[item.state]}`}>{item.label}</p>
              {item.id === 'nav-active' && item.state !== 'ok' ? (
                <div className="mt-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={buttonClass('secondary', 'sm')}
                      disabled={Boolean(offlineText) || nav.busy || Boolean(nav.disabledReason)}
                      onClick={nav.startNav}
                    >
                      {nav.starting ? 'Đang bật…' : 'Bật dẫn đường'}
                    </button>
                  </div>
                  {!offlineText && nav.disabledReason && <p className="text-xs text-[#64748b]">{nav.disabledReason}</p>}
                  {nav.error && <p role="alert" className="text-xs text-[#b23e31]">{nav.error}</p>}
                </div>
              ) : item.id === 'telemetry' ? (
                <div className="mt-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={buttonClass(pickingPose ? 'primary' : 'secondary', 'sm')}
                      disabled={Boolean(offlineText) || !robot.navActive || initialPose.isPending}
                      onClick={() => { initialPose.reset(); setPoseDraft(null); setPickingPose(value => !value) }}
                    >
                      <Crosshair size={13} aria-hidden="true" />
                      {initialPose.isPending ? 'Đang gửi…' : pickingPose ? 'Hủy đặt vị trí' : 'Đặt vị trí ban đầu'}
                    </button>
                    {!robot.navActive && !offlineText && (
                      <span className="text-xs text-[#64748b]">Bật dẫn đường trước</span>
                    )}
                    {waitingForPose && (
                      <span role="status" className="text-xs font-medium text-[#1d4ed8]">Đã gửi vị trí, chờ robot báo về…</span>
                    )}
                  </div>
                  {item.state === 'ok' && !waitingForPose && (
                    <p className="text-xs text-[#64748b]">{item.reason}</p>
                  )}
                  {initialPose.isError && (
                    <p role="alert" className="text-xs text-[#b23e31]">{errorText(initialPose.error)}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#64748b]">{item.reason}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-[#334155]">{deploymentFormText.guide}</p>
      {!failing && (
        <DeploymentRobotMiniMap
          robot={robot}
          map={map}
          pickingPose={pickingPose}
          sendingPose={initialPose.isPending}
          waitingForPose={waitingForPose}
          draft={pickingPose || waitingForPose ? poseDraft : null}
          onDraft={setPoseDraft}
          onPoseChosen={handlePoseChosen}
          poseError={initialPose.isError ? errorText(initialPose.error) : null}
        />
      )}
      {!failing && <CheckRow checked={localizationPassed} onChange={value => { setLocalizationPassed(value); changed() }}>{deploymentFormText.tick}</CheckRow>}
      {failing && <div>
        <label className={labelClass} htmlFor="deploy-check-fail-reason">{deploymentFormText.failReason}</label>
        <textarea id="deploy-check-fail-reason" rows={2} className={`${inputClass} mt-1`} required autoFocus maxLength={1000} value={failReason}
          onChange={event => { setFailReason(event.target.value); changed() }} placeholder="Ví dụ: Robot dừng lệch khoảng 30 cm so với chấm" />
      </div>}
      <div>
        <label className={labelClass} htmlFor="deploy-check-note">{deploymentFormText.note}</label>
        <textarea id="deploy-check-note" rows={2} className={`${inputClass} mt-1`} maxLength={900} value={note} onChange={event => { setNote(event.target.value); changed() }} placeholder="Không bắt buộc: quan sát thêm, ảnh chụp kèm theo cho thấy gì…" />
      </div>
      <EvidencePhotoField id="deploy-check-photos" state={photos} />
      {deployment.error && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{deploymentErrorText(deployment.error)}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SaveBlockedHint id="deploy-check-missing" missing={missing} tone="neutral" />
        <button type="button" className={buttonClass('secondary', 'sm')} onClick={failing ? () => { setFailing(false); changed() } : onCancel}>Hủy</button>
        {failing
          ? <button type="submit" className={buttonClass('danger', 'sm')} aria-describedby={missing.length ? 'deploy-check-missing' : undefined} disabled={Boolean(offlineText) || deployment.isPending || missing.length > 0}>{deployment.isPending ? 'Đang lưu…' : deploymentFormText.fail}</button>
          : <>
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={Boolean(offlineText) || deployment.isPending} onClick={() => { setFailing(true); changed() }}>{deploymentFormText.fail}</button>
            <button type="submit" className={buttonClass('primary', 'sm')} aria-describedby={missing.length ? 'deploy-check-missing' : undefined} disabled={Boolean(offlineText) || deployment.isPending || missing.length > 0}>{deployment.isPending ? 'Đang lưu…' : deploymentFormText.pass}</button>
          </>}
      </div>
    </form>
  )
}

/**
 * Shared in-place modal wrapper for DeploymentCheckForm, reused by `/technical/maps` and `/technical/mapping-sessions/:id`
 * so Technical Staff can run deployment checks without navigating away from the current screen.
 */
export function DeploymentCheckModal({
  robotCode,
  mapVersionId,
  onClose,
}: {
  robotCode: string
  mapVersionId: string
  onClose: () => void
}) {
  const robots = useAllPhysicalRobots(SETUP_REFRESH_MS)
  const maps = useAllMapVersions()
  const robot = robots.data?.find(item => item.robotCode === robotCode)
  const map = maps.data?.find(item => item.map.id === mapVersionId)?.map

  return (
    <Modal open size="lg" title={`Kiểm tra triển khai · ${robotCode}`} onClose={onClose}>
      {robot && map ? (
        <DeploymentCheckForm key={`${robot.id}:${map.id}`} robot={robot} map={map} onDone={onClose} onCancel={onClose} />
      ) : robots.isPending || maps.isPending ? (
        <p role="status" className="flex items-center justify-center gap-2 py-8 text-[13px] font-semibold text-[#5b6b7f]" aria-busy="true">
          <LoaderCircle size={16} className="animate-spin text-[#2d719e] motion-reduce:animate-none" aria-hidden="true" />
          Đang tải thông tin kiểm tra triển khai…
        </p>
      ) : robots.isError || maps.isError ? (
        <p role="alert" className="text-[13px] text-[#b23e31]">{errorText(robots.error ?? maps.error)}</p>
      ) : (
        <p role="alert" className="text-[13px] text-[#b23e31]">Không tìm thấy robot hoặc phiên bản bản đồ đang gán.</p>
      )}
    </Modal>
  )
}
