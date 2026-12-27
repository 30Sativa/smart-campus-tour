import { useState, type FormEvent } from 'react'
import { Check, Clock, Crosshair, LoaderCircle, X } from 'lucide-react'
import { Modal } from '../../components/ui/Drawer'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { RobotPoseMiniMap } from './RobotPoseMiniMap'
import { CheckRow } from './TechnicalUi'
import { useRecordDeployment } from './technical-hooks'
import { useInitialPosePlacement } from './use-initial-pose-placement'
import { deploymentErrorText, deploymentFormText, mapLoadErrorLabel } from './technical-format'
import { EvidencePhotoField } from './EvidencePhotos'
import { useEvidencePhotos } from './use-evidence-photos'
import { robotOfflineWarning } from './robot-readiness'
import { SETUP_REFRESH_MS } from './robot-setup-helpers'
import { useRobotNav } from './use-robot-nav'
import { Notice } from '../../components/ui/Notice'
import { errorText } from '../../api/error-text'
import { SaveBlockedHint } from '../../components/ui/SaveBlockedHint'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'
import { mapShortLabel } from '../maps/map-labels'
import { useAllPhysicalRobots } from '../robots/hooks'
import { useAllMapVersions, useDuplicateAreaNames } from '../maps/hooks'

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

/**
 * ADR-0090: On-robot deployment check. Machine checks (connection, map self-load + checksum, telemetry after load)
 * are evaluated automatically; Technical Staff tick only the single on-site localization check. "Ghi PASS" needs every
 * machine check and the tick; "Ghi FAIL" first opens a reason, then records it (the tick does not apply to a FAIL).
 */
export function DeploymentCheckForm({ robot, map, onDone, onCancel }: { robot: PhysicalRobotOption; map: MapVersion; onDone: () => void; onCancel: () => void }) {
  const deployment = useRecordDeployment()
  const placement = useInitialPosePlacement(robot)
  const initialPose = placement.mutation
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
  const { picking: pickingPose, draft: poseDraft, setDraft: setPoseDraft, waiting: waitingForPose } = placement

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
        <Notice tone="warn">{offlineText} — không kiểm được</Notice>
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
                      onClick={placement.togglePicking}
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
        <RobotPoseMiniMap
          robot={robot}
          map={map}
          pickingPose={pickingPose}
          sendingPose={initialPose.isPending}
          waitingForPose={waitingForPose}
          draft={pickingPose || waitingForPose ? poseDraft : null}
          onDraft={setPoseDraft}
          onPoseChosen={pose => placement.send(pose)}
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
      {deployment.error && <Notice tone="danger">{deploymentErrorText(deployment.error)}</Notice>}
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
