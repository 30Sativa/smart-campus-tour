import { useState, type FormEvent } from 'react'
import { Check, Clock, LoaderCircle, X } from 'lucide-react'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { CheckRow, SaveBlockedHint } from './TechnicalUi'
import type { MapVersion, PhysicalRobotOption } from './api/technical'
import { useDuplicateAreaNames, useRecordDeployment } from './technical-hooks'
import { deploymentErrorText, deploymentFormText, mapLoadErrorLabel } from './technical-format'
import { EvidencePhotoField } from './EvidencePhotos'
import { useEvidencePhotos } from './use-evidence-photos'
import { mapShortLabel } from './poi-labels'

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
    ? 'Đang nhận telemetry theo bản đồ này sau lúc nạp.'
    : 'Chưa nhận telemetry mới theo bản đồ này sau lúc nạp.'

  const navOk = Boolean(robot.navActive)

  return [
    {
      id: 'connection',
      label: 'Kết nối MiniPC đã xác nhận',
      state: connectionOk ? 'ok' : 'failed',
      reason: connectionOk ? 'Robot đã xác nhận kết nối với hệ thống.' : 'Robot chưa xác nhận kết nối lần nào.',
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
      reason: navOk ? 'Dẫn đường đang chạy trên bản đồ này.' : 'Bật dẫn đường ở mục trên',
    },
    {
      id: 'telemetry',
      label: 'Telemetry trên bản đồ mới sau lúc nạp',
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
  const duplicates = useDuplicateAreaNames()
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
      <p className="text-[13px] text-[#334155]">Robot <span className="font-semibold">{robot.robotCode}</span> · bản đồ <span className="font-semibold">{mapShortLabel(map, duplicates)}</span> (checksum {shortSha(map.packageSha256)}).</p>
      <ul aria-label="Kiểm tra tự động từ robot" className="space-y-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5 text-[13px]">
        {machineChecks.map(item => (
          <li key={item.id} className="flex items-start gap-2">
            {machineCheckIcon(item.state)}
            <div>
              <p className={`font-medium ${machineCheckTitleClass[item.state]}`}>{item.label}</p>
              <p className="text-xs text-[#64748b]">{item.reason}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-[#334155]">{deploymentFormText.guide}</p>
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
