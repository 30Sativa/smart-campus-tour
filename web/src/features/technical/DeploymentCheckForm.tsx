import { useState, type FormEvent } from 'react'
import { Check, Clock, LoaderCircle, X } from 'lucide-react'
import { formatTime } from '../../components/ui/date-time'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { fitView } from '../administration/pois/map/fit-view'
import { rosToImage } from '../administration/pois/map/occupancy-grid'
import { useMapRaster } from '../administration/pois/map/use-map-raster'
import { ZoomableMap } from '../administration/pois/map/ZoomableMap'
import { CheckRow, SaveBlockedHint } from './TechnicalUi'
import type { MapVersion, PhysicalRobotOption } from './api/technical'
import { useDuplicateAreaNames, useRecordDeployment, useRobotDiagnostics } from './technical-hooks'
import { deploymentErrorText, deploymentFormText, mapLoadErrorLabel } from './technical-format'
import { EvidencePhotoField } from './EvidencePhotos'
import { useEvidencePhotos } from './use-evidence-photos'
import { mapShortLabel } from './poi-labels'
import { robotOfflineWarning } from './robot-readiness'
import { SETUP_REFRESH_MS } from './robot-setup-helpers'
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

/** Small map showing the robot's latest reported pose from `/api/technical/robots/{code}/diagnostics` (same source as Giám sát). */
function DeploymentRobotMiniMap({ robot, map }: { robot: PhysicalRobotOption; map: MapVersion }) {
  const raster = useMapRaster(map.id)
  const diagnostics = useRobotDiagnostics(robot.robotCode, SETUP_REFRESH_MS)
  const detail = diagnostics.data
  const sameMap = !detail?.assignedMapKey || detail.assignedMapKey === map.mapKey
  const pose = detail?.pose && sameMap ? detail.pose : null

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
            className="h-48"
            role="img"
            label={`Bản đồ ${map.areaName} v${map.versionNumber} với vị trí robot ${robot.robotCode}`}
          >
            {view => {
              if (!robotAt) return null
              const r = 7 * view.unit
              return (
                <g
                  data-testid="deployment-robot-dot"
                  transform={`translate(${robotAt.u} ${robotAt.v})`}
                  opacity={detail?.telemetryFresh ? 1 : 0.45}
                >
                  <circle r={r * 1.9} fill="#dc2626" fillOpacity={0.18} />
                  <g transform={`rotate(${(heading * 180) / Math.PI})`}>
                    <path
                      d={`M ${r * 0.7} ${-r * 0.55} L ${r * 1.9} 0 L ${r * 0.7} ${r * 0.55} Z`}
                      fill="#dc2626"
                      stroke="#fff"
                      strokeWidth={1.2 * view.unit}
                      strokeLinejoin="round"
                    />
                  </g>
                  <circle r={r} fill="#dc2626" stroke="#fff" strokeWidth={1.8 * view.unit} />
                </g>
              )
            }}
          </ZoomableMap>
        )
      })()}
      <p className="border-t border-[#e2e8f0] bg-white px-3 py-1.5 text-xs text-[#64748b]">
        {diagnostics.isError
          ? 'Không lấy được vị trí robot lúc này.'
          : !pose
            ? 'Chưa có chấm vị trí từ robot trên bản đồ này.'
            : detail?.telemetryFresh
              ? `Vị trí robot trên bản đồ lúc ${formatTime(pose.capturedAt)}.`
              : `Vị trí robot đã cũ (lúc ${formatTime(pose.capturedAt)}).`}
      </p>
    </div>
  )
}

/**
 * ADR-0090: On-robot deployment check. Machine checks (connection, map self-load + checksum, telemetry after load)
 * are evaluated automatically; Technical Staff tick only the single on-site localization check. "Ghi PASS" needs every
 * machine check and the tick; "Ghi FAIL" first opens a reason, then records it (the tick does not apply to a FAIL).
 */
export function DeploymentCheckForm({ robot, map, onDone, onCancel }: { robot: PhysicalRobotOption; map: MapVersion; onDone: () => void; onCancel: () => void }) {
  const deployment = useRecordDeployment()
  const duplicates = useDuplicateAreaNames()
  const nav = useRobotNav(robot)
  const offlineText = robotOfflineWarning(robot)
  const [note, setNote] = useState('')
  const [failing, setFailing] = useState(false)
  const [failReason, setFailReason] = useState('')
  const [localizationPassed, setLocalizationPassed] = useState(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const photos = useEvidencePhotos(() => { deployment.reset(); setRequestId(crypto.randomUUID()) })

  const machineChecks = buildMachineChecks(robot, map)
  const allMachineChecksPassed = machineChecks.every(item => item.state === 'ok')

  const missingToSave = failing
    ? [!failReason.trim() && 'ghi lý do FAIL', photos.uploading && 'chờ tải ảnh xong']
    : [!allMachineChecksPassed && 'chờ mọi mục máy đạt', !localizationPassed && 'tick ô đối chiếu vị trí tại chỗ',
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
                    {offlineText ? (
                      <span className="text-xs font-medium text-amber-800">{offlineText}</span>
                    ) : (
                      <span className="text-xs text-[#64748b]">
                        rồi đặt vị trí ban đầu bằng <code className="rounded bg-[#eef2f6] px-1 py-0.5 font-mono text-[11.5px] text-[#0f172a]">robot viewer</code> trên MiniPC.
                      </span>
                    )}
                  </div>
                  {!offlineText && nav.disabledReason && <p className="text-xs text-[#64748b]">{nav.disabledReason}</p>}
                  {nav.error && <p role="alert" className="text-xs text-[#b23e31]">{nav.error}</p>}
                </div>
              ) : (
                <p className="text-xs text-[#64748b]">{item.reason}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-[#334155]">{deploymentFormText.guide}</p>
      {!failing && <DeploymentRobotMiniMap robot={robot} map={map} />}
      {!failing && <CheckRow checked={localizationPassed} onChange={value => { setLocalizationPassed(value); changed() }}>{deploymentFormText.tick}</CheckRow>}
      {failing && <div>
        <label className={labelClass} htmlFor="deploy-check-fail-reason">{deploymentFormText.failReason}</label>
        <textarea id="deploy-check-fail-reason" rows={2} className={`${inputClass} mt-1`} required autoFocus maxLength={1000} value={failReason}
          onChange={event => { setFailReason(event.target.value); changed() }} placeholder="Robot lệch bao nhiêu, ở đâu, so với chấm trên bản đồ…" />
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
          ? <button type="submit" className={buttonClass('danger', 'sm')} aria-describedby={missing.length ? 'deploy-check-missing' : undefined} disabled={deployment.isPending || missing.length > 0}>{deployment.isPending ? 'Đang lưu…' : deploymentFormText.fail}</button>
          : <>
            <button type="button" className={buttonClass('secondary', 'sm')} disabled={deployment.isPending} onClick={() => { setFailing(true); changed() }}>{deploymentFormText.fail}</button>
            <button type="submit" className={buttonClass('primary', 'sm')} aria-describedby={missing.length ? 'deploy-check-missing' : undefined} disabled={deployment.isPending || missing.length > 0}>{deployment.isPending ? 'Đang lưu…' : deploymentFormText.pass}</button>
          </>}
      </div>
    </form>
  )
}
