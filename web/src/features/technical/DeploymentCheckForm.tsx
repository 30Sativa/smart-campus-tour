import { useState, type FormEvent } from 'react'
import { Check, X } from 'lucide-react'
import { buttonClass, inputClass, labelClass } from '../../components/ui/ui-classes'
import { CheckRow, ResultToggle, SaveBlockedHint } from './TechnicalUi'
import type { MapVersion, PhysicalRobotOption } from './api/technical'
import { useDuplicateAreaNames, useRecordDeployment } from './technical-hooks'
import { deploymentErrorText, mapLoadErrorLabel } from './technical-format'
import { EvidencePhotoField } from './EvidencePhotos'
import { useEvidencePhotos } from './use-evidence-photos'
import { mapShortLabel } from './poi-labels'

const shortSha = (sha: string) => (sha.length > 16 ? `${sha.slice(0, 8)}…${sha.slice(-4)}` : sha)

type MachineCheck = { id: string; label: string; ok: boolean; reason: string }

function buildMachineChecks(robot: PhysicalRobotOption, map: MapVersion): MachineCheck[] {
  const connectionOk = Boolean(robot.firstAcceptedSyncAt)
  const load = robot.mapLoad
  const mapLoadedOk = load ? load.state === 'LOADED' && load.matchesAssignedMap : robot.readiness?.reportingOnAssignedMap === true
  const mapLoadReason = !load
    ? (mapLoadedOk ? 'Robot đã báo về trên bản đồ này.' : 'Robot chưa nạp bản đồ này.')
    : load.state === 'LOADING' ? 'Robot đang tải và nạp bản đồ.'
    : load.state === 'FAILED' ? `Nạp thất bại: ${mapLoadErrorLabel(load.lastErrorCode)}.`
    : mapLoadedOk ? `Đã nạp đúng gói (checksum ${shortSha(map.packageSha256)}).`
    : 'Robot chưa nạp đúng gói bản đồ sau lần gán gần nhất.'

  const telemetryOk = load ? load.reportingAfterLoad : robot.readiness?.reportingOnAssignedMap === true
  const telemetryReason = telemetryOk
    ? 'Đang nhận telemetry theo bản đồ này sau lúc nạp.'
    : 'Chưa nhận telemetry mới theo bản đồ này sau lúc nạp.'

  return [
    {
      id: 'connection',
      label: 'Kết nối MiniPC đã xác nhận',
      ok: connectionOk,
      reason: connectionOk ? 'Robot đã xác nhận kết nối với hệ thống.' : 'Robot chưa xác nhận kết nối lần nào.',
    },
    {
      id: 'map-loaded',
      label: 'Robot đã tự nạp đúng gói bản đồ',
      ok: mapLoadedOk,
      reason: mapLoadReason,
    },
    {
      id: 'telemetry',
      label: 'Telemetry trên bản đồ mới sau lúc nạp',
      ok: telemetryOk,
      reason: telemetryReason,
    },
  ]
}

/**
 * ADR-0090: On-robot deployment check. Machine checks (connection, map self-load + checksum, telemetry after load)
 * are evaluated automatically; Technical Staff tick only the single human localization check.
 */
export function DeploymentCheckForm({ robot, map, onDone, onCancel }: { robot: PhysicalRobotOption; map: MapVersion; onDone: () => void; onCancel: () => void }) {
  const deployment = useRecordDeployment()
  const duplicates = useDuplicateAreaNames()
  const [note, setNote] = useState('')
  const [resultCode, setResultCode] = useState<'PASS' | 'FAIL' | null>(null)
  const [localizationPassed, setLocalizationPassed] = useState(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const photos = useEvidencePhotos(() => { deployment.reset(); setRequestId(crypto.randomUUID()) })

  const machineChecks = buildMachineChecks(robot, map)
  const allMachineChecksPassed = machineChecks.every(item => item.ok)

  const missingToSave = [
    !resultCode && 'chọn kết quả',
    resultCode === 'PASS' && !allMachineChecksPassed && 'chờ mọi mục máy đạt',
    resultCode === 'PASS' && !localizationPassed && 'tick xác nhận định vị để ghi Đạt',
    resultCode === 'FAIL' && localizationPassed && 'bỏ tick mục định vị khi ghi Không đạt',
    !note.trim() && (resultCode === 'FAIL' ? 'ghi lý do không đạt vào bằng chứng' : 'nhập bằng chứng kiểm tra'),
    photos.uploading && 'chờ tải ảnh xong',
  ].filter((value): value is string => Boolean(value))

  const changed = () => { deployment.reset(); setRequestId(crypto.randomUUID()) }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (missingToSave.length || deployment.isPending) return
    deployment.mutate({
      mapVersionId: map.id,
      requestId,
      robotCode: robot.robotCode,
      packageSha256: map.packageSha256,
      localizationPassed,
      evidenceNote: note,
      evidencePhotoUrls: photos.photos,
    }, { onSuccess: onDone })
  }

  return (
    <form aria-label="Kiểm tra triển khai" className="space-y-3" onSubmit={submit}>
      <p className="text-[13px] text-[#334155]">Robot <span className="font-semibold">{robot.robotCode}</span> · bản đồ <span className="font-semibold">{mapShortLabel(map, duplicates)}</span> (checksum {shortSha(map.packageSha256)}).</p>
      <ul aria-label="Kiểm tra tự động từ robot" className="space-y-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5 text-[13px]">
        {machineChecks.map(item => (
          <li key={item.id} className="flex items-start gap-2">
            {item.ok
              ? <Check size={15} className="mt-0.5 shrink-0 text-[#166534]" aria-label="Đạt" />
              : <X size={15} className="mt-0.5 shrink-0 text-[#b23e31]" aria-label="Chưa đạt" />}
            <div>
              <p className={`font-medium ${item.ok ? 'text-[#0f172a]' : 'text-[#b23e31]'}`}>{item.label}</p>
              <p className="text-xs text-[#64748b]">{item.reason}</p>
            </div>
          </li>
        ))}
      </ul>
      <ResultToggle id="deploy-check-result" value={resultCode} passDisabled={!allMachineChecksPassed} onChange={value => { setResultCode(value); changed() }} hint="Ghi Không đạt khi robot định vị lệch và ghi rõ lý do vào bằng chứng." />
      <div className="space-y-2">
        <CheckRow checked={localizationPassed} onChange={value => { setLocalizationPassed(value); changed() }}>Robot định vị đúng vị trí trên bản đồ</CheckRow>
      </div>
      <div>
        <label className={labelClass} htmlFor="deploy-check-note">Bằng chứng kiểm tra</label>
        <textarea id="deploy-check-note" rows={3} className={`${inputClass} mt-1`} required maxLength={2000} value={note} onChange={event => { setNote(event.target.value); changed() }} placeholder="Ghi nhận quan sát thực tế, sai lệch, ảnh chụp kèm theo cho thấy gì…" />
      </div>
      <EvidencePhotoField id="deploy-check-photos" state={photos} />
      {deployment.error && <p role="alert" className="rounded-lg bg-[#fff1ef] px-3 py-2 text-[13px] font-semibold text-[#b23e31]">{deploymentErrorText(deployment.error)}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SaveBlockedHint id="deploy-check-missing" missing={missingToSave} tone="neutral" />
        <button type="button" className={buttonClass('secondary', 'sm')} onClick={onCancel}>Hủy</button>
        <button type="submit" className={buttonClass('primary', 'sm')} aria-describedby={missingToSave.length ? 'deploy-check-missing' : undefined} disabled={deployment.isPending || missingToSave.length > 0}>{deployment.isPending ? 'Đang lưu…' : 'Lưu kết quả kiểm tra'}</button>
      </div>
    </form>
  )
}
