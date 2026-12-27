import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { Link } from 'react-router'
import { LoadingPanel, PageHeader, PanelHead, panelClass } from '../../components/ui/ConsolePrimitives'
import { EmptyState } from '../../components/ui/EmptyState'
import { DropOutline } from '../../components/ui/DropOutline'
import { useFileDrop } from '../../components/ui/file-drop'
import { buttonClass, inputClass, labelClass, rowClass, tdClass, thClass } from '../../components/ui/ui-classes'
import { RobotPicker } from '../../features/technical/RobotPicker'
import { TechnicalPage } from '../../features/technical/TechnicalUi'
import { poiImportActionLabel, poiImportText } from '../../features/technical/pose-file-text'
import { robotForMap } from '../../features/technical/robot-readiness'
import { Notice } from '../../components/ui/Notice'
import { errorText } from '../../api/error-text'
import { ToneBadge } from '../../components/ui/ToneBadge'
import type { MapVersionItem } from '../../features/maps/api/maps'
import { mapCheckLabel } from '../../features/maps/map-labels'
import { usePhysicalRobots } from '../../features/robots/hooks'
import { useMapLabel, useMapVersions } from '../../features/maps/hooks'
import type { PoiProposal } from '../../features/pois/api/pois'
import { narrationStatus, verificationMethodLabel } from '../../features/pois/poi-labels'
import { usePoiProposals } from '../../features/pois/hooks'
import type { PoiImportResult } from '../../features/technical/api/poi-imports'
import { useImportPoiFiles, usePreviewPoiImport } from '../../features/technical/poi-check-hooks'

const mapCheckTone = (status: string) => status === 'PASSED' ? 'ok' : status === 'FAILED' ? 'danger' : 'warn'
/**
 * A check that once passed is history: with no robot ready on the version now, nothing imported can be marked Đạt,
 * so the badge says so and loses its green.
 */
function mapCheckBadge(status: string, noReadyRobot: boolean): { tone: 'ok' | 'danger' | 'warn' | 'muted'; label: string } {
  if (status === 'PASSED' && noReadyRobot) return { tone: 'muted', label: `${mapCheckLabel(status)} · ${poiImportText.noReadyRobotOnMap}` }
  return { tone: mapCheckTone(status), label: mapCheckLabel(status) }
}
const verifiedLabel = (verified: boolean | null) => verified === null ? '-' : verified ? verificationMethodLabel.POSE_CAPTURE : 'Chờ kiểm chứng'

/**
 * Imports the pose files recorded on the robot. Every rule lives on the server:
 * this page shows its per-file verdict and sends nothing until that verdict is clean.
 */
export default function TechnicalPoiFileImportPage() {
  const maps = useMapVersions()
  const mapLabel = useMapLabel()
  const robots = usePhysicalRobots()
  const preview = usePreviewPoiImport()
  const importFiles = useImportPoiFiles()
  const [mapVersionId, setMapVersionId] = useState('')
  const [robotCode, setRobotCode] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [evidenceNote, setEvidenceNote] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [imported, setImported] = useState<PoiImportResult | null>(null)
  const selectedMap = maps.data?.find(item => item.map.id === mapVersionId)
  // ADR-0066 robotReadiness, said before any file is chosen: the server would import such files to the queue.
  const readyRobot = robots.isSuccess && selectedMap ? robotForMap(robots.data, selectedMap.map.id).ready : undefined
  const noReadyRobot = robots.isSuccess && Boolean(selectedMap) && !readyRobot
  const robotNotReady = Boolean(robotCode && selectedMap && robots.isSuccess && readyRobot?.robotCode !== robotCode)
  const checkBadge = selectedMap ? mapCheckBadge(selectedMap.technicalCheckStatus, noReadyRobot) : null

  // Any change makes this a different import, so it must not reuse a retry key or an old verdict.
  const changed = () => {
    setRequestId(crypto.randomUUID())
    setImported(null)
    preview.reset()
    importFiles.reset()
  }
  const pickFiles = (picked: FileList | null) => {
    setFiles(Array.from(picked ?? []))
    changed()
  }
  // Several pose files, or the ZIP holding them, can be dropped here (Lucian #032).
  const { over, dropProps } = useFileDrop({ onFiles: dropped => { setFiles(dropped); changed() } })
  // The robot ready on the chosen version is almost always the one that recorded the poses, so it starts chosen.
  const chooseMap = (id: string) => {
    setMapVersionId(id)
    const ready = robotForMap(robots.data, id).ready
    if (ready) setRobotCode(ready.robotCode)
    changed()
  }
  const runPreview = () => preview.mutate({ mapVersionId, robotCode, files })
  const runImport = () => importFiles.mutate({ requestId, mapVersionId, robotCode, evidenceNote: evidenceNote.trim(), files }, {
    onSuccess: result => { setImported(result); setRequestId(crypto.randomUUID()); setFiles([]); setEvidenceNote(''); preview.reset() },
    // A rule can change after the preview: refresh the table so the failing file is named.
    onError: runPreview,
  })

  const ready = Boolean(mapVersionId && robotCode && files.length)
  const canImport = ready && preview.data?.canImport === true && evidenceNote.trim().length > 0 && !importFiles.isPending

  return (
    <TechnicalPage>
      <PageHeader eyebrow="Chuẩn bị" title="Nhập POI từ file" description="Nhập tệp pose đã ghi trên robot. Đây là bằng chứng ghi pose, không thay cho chạy thử toàn tuyến. Staff bổ sung tên và thuyết minh sau." />

      <section className={`${panelClass} space-y-4 p-4`} aria-label="Chọn tệp nhập">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="import-map">Phiên bản bản đồ</label>
            <select title="" id="import-map" className={`${inputClass} mt-1`} required value={mapVersionId} disabled={maps.isPending || maps.isError} onChange={event => chooseMap(event.target.value)}>
              <option value="">Chọn phiên bản</option>
              {maps.data?.map(item => <option key={item.map.id} value={item.map.id}>{mapLabel(item.map)}</option>)}
            </select>
            {maps.isError && <p role="alert" className="mt-1 text-sm text-[#b23e18]">{errorText(maps.error)}</p>}
            {checkBadge && <p className="mt-1.5"><ToneBadge tone={checkBadge.tone}>{checkBadge.label}</ToneBadge></p>}
          </div>
          <div>
            <RobotPicker id="import-robot" label="Robot đã ghi pose" mapVersionId={selectedMap?.map.id} value={robotCode} onChange={value => { setRobotCode(value); changed() }} robots={robots} emptyText="Chưa có robot vật lý được đăng ký." />
            {robotNotReady && <p role="status" className="mt-1.5 text-[12.5px] text-[#8a5a06]">{poiImportText.robotNotReady}</p>}
          </div>
        </div>

        <label htmlFor="import-files" {...dropProps}
          className={`group relative flex cursor-pointer flex-col items-center gap-1 rounded-xl px-4 py-6 text-center text-sm text-[#475569] transition-[background-color,transform] duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${over ? 'scale-[1.02] bg-[#f1f8fe]' : 'bg-[#f8fafc]'}`}>
          <DropOutline over={over} radius={12} idle="stroke-[#cbd5e1] group-hover:stroke-[#9cc3de]" />
          <FileUp size={20} aria-hidden="true" className={`text-[#2d719e] transition-transform duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${over ? '-translate-y-2 scale-110 -rotate-6' : 'group-hover:-translate-y-1'}`} />
          <span className="font-semibold">{files.length ? `Đã chọn ${files.length} tệp` : 'Kéo thả tệp vào đây hoặc bấm để chọn'}</span>
          <span className="text-xs text-[#64748b]">.yaml, .yml tối đa 50 tệp, mỗi tệp 64 KB, hoặc một tệp ZIP chứa chúng ở thư mục gốc</span>
          <input id="import-files" type="file" multiple accept=".yaml,.yml,.zip" className="sr-only" onChange={event => pickFiles(event.target.files)} />
        </label>

        <div className="flex justify-end">
          <button type="button" className={buttonClass('secondary')} disabled={!ready || preview.isPending} onClick={runPreview}>{preview.isPending ? 'Đang kiểm tra…' : 'Xem trước'}</button>
        </div>
        {preview.isError && <p role="alert" className="text-sm text-[#b23e18]">{errorText(preview.error)}</p>}
      </section>

      {preview.isPending && <div className="mt-3"><LoadingPanel label="Đang kiểm tra tệp…" /></div>}

      {preview.data && (
        <section className={`${panelClass} mt-3`} aria-label="Xem trước nhập POI">
          <PanelHead title="Xem trước" description={preview.data.canImport ? 'Tất cả tệp hợp lệ.' : 'Có tệp lỗi nên chưa thể nhập. Lần nhập chỉ thành công khi mọi tệp đều hợp lệ.'} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="border-b border-[#e2e8f0]"><tr><th className={thClass}>Tệp</th><th className={thClass}>Mã POI</th><th className={thClass}>Tên</th><th className={thClass}>x / y / yaw</th><th className={thClass}>Kiểm chứng</th><th className={thClass}>Kết quả</th></tr></thead>
              <tbody className="divide-y divide-[#eef1f4]">
                {preview.data.files.map(file => <tr key={`${file.fileName}:${file.fileSha256}`} className={rowClass}>
                  <td className={`${tdClass} break-all`}>{file.fileName}</td>
                  <td className={`${tdClass} font-mono text-xs`}>{file.poiId ?? '-'}</td>
                  <td className={tdClass}>{file.name ?? '-'}</td>
                  <td className={`${tdClass} font-mono text-xs`}>{file.x === null ? '-' : `${file.x} / ${file.y} / ${file.yaw}`}</td>
                  <td className={tdClass}>{verifiedLabel(file.verified)}</td>
                  <td className={tdClass}>{file.errorCode
                    ? <><ToneBadge tone="danger">Lỗi</ToneBadge><p className="mt-0.5 text-[11.5px] text-[#b23e18]">{file.errorMessage}</p></>
                    : <ToneBadge tone={file.action === 'NO_CHANGE' ? 'muted' : 'ok'}>{poiImportActionLabel[file.action ?? ''] ?? '-'}</ToneBadge>}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 border-t border-[#eef1f4] p-4">
            <div>
              <label className={labelClass} htmlFor="import-evidence">Ghi chú bằng chứng</label>
              <textarea id="import-evidence" rows={3} className={`${inputClass} mt-1`} required maxLength={1700} placeholder="Ví dụ: Đã đối chiếu tọa độ với bản đồ đang dùng" value={evidenceNote} onChange={event => { setEvidenceNote(event.target.value); importFiles.reset() }} />
            </div>
            {preview.data.robotReadiness && !preview.data.robotReadiness.ready && <Notice role="none" tone="warn">{preview.data.robotReadiness.message ? `${preview.data.robotReadiness.message} ` : ''}Các tệp sẽ vào hàng chờ kiểm chứng, không được ghi Đạt.</Notice>}
            <Notice role="none">Tệp ghi verified: true được lưu là "{verificationMethodLabel.POSE_CAPTURE}", không ghi nhận robot đã tự chạy tới điểm. Tệp verified: false vào hàng chờ kiểm chứng.</Notice>
            {importFiles.isError && <Notice tone="danger">{errorText(importFiles.error)}</Notice>}
            <div className="flex justify-end"><button type="button" className={buttonClass('primary')} disabled={!canImport} onClick={runImport}>{importFiles.isPending ? 'Đang nhập…' : `Nhập ${preview.data.files.length} điểm`}</button></div>
          </div>
        </section>
      )}

      {imported && <ImportResult result={imported} />}

      <ImportedPoiList maps={maps.data ?? []} />
    </TechnicalPage>
  )
}

/** What one import did, file by file, and where each POI goes next for Technical and for Staff. */
function ImportResult({ result }: { result: PoiImportResult }) {
  const waiting = result.files.filter(file => !file.verified).length
  return (
    <section className={`${panelClass} mt-3`} aria-label="Kết quả nhập POI">
      <PanelHead title="Đã nhập" description={`Tạo mới ${result.createdProposalIds.length} POI, thêm phiên bản cho ${result.updatedProposalIds.length} POI.`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left">
          <thead className="border-b border-[#e2e8f0]"><tr><th className={thClass}>Mã POI</th><th className={thClass}>Tệp</th><th className={thClass}>Thay đổi</th><th className={thClass}>Kiểm chứng</th></tr></thead>
          <tbody className="divide-y divide-[#eef1f4]">
            {result.files.map(file => <tr key={`${file.fileName}:${file.proposalRevisionId}`} className={rowClass}>
              <td className={`${tdClass} font-mono text-xs`}>{file.poiId}</td>
              <td className={`${tdClass} break-all`}>{file.fileName}</td>
              <td className={tdClass}>{poiImportActionLabel[file.action] ?? file.action}</td>
              <td className={tdClass}>{file.verified ? <ToneBadge tone="ok">Đạt · {verificationMethodLabel.POSE_CAPTURE}</ToneBadge> : <ToneBadge tone="warn">Chờ kiểm chứng</ToneBadge>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 border-t border-[#eef1f4] p-4 text-sm text-[#334155]">
        {waiting > 0 && <p>{waiting} POI chờ kiểm chứng nằm ở trang Kiểm chứng POI, cần cho robot chạy tới điểm rồi ghi kết quả.</p>}
        <p>Tour Staff thấy các POI này ở Quản lý POI, trên đúng phiên bản bản đồ đã chọn, để đặt tên và viết thuyết minh. Chưa có thuyết minh thì POI chưa đưa vào tuyến được.</p>
        {waiting > 0 && <Link className={buttonClass('secondary', 'sm')} to="/technical/pois">Mở hàng chờ kiểm chứng</Link>}
      </div>
    </section>
  )
}

const importedStatus = (proposal: PoiProposal): { tone: 'ok' | 'warn' | 'danger'; label: string } =>
  proposal.revision.navigationStatus === 'PASS' ? { tone: 'ok', label: proposal.revision.verificationMethod ? `Đạt · ${verificationMethodLabel[proposal.revision.verificationMethod] ?? ''}` : 'Đạt' }
    : proposal.revision.navigationStatus === 'FAIL' ? { tone: 'danger', label: 'Không đạt' }
    : { tone: 'warn', label: 'Chờ kiểm chứng' }

/** Every POI that came from a robot pose file, so Technical can see what each import left behind. */
function ImportedPoiList({ maps }: { maps: MapVersionItem[] }) {
  const proposals = usePoiProposals()
  const mapLabel = useMapLabel()
  const imported = (proposals.data ?? []).filter(proposal => proposal.sourcePoiId)
  const mapName = (id: string, fallback: string) => {
    const found = maps.find(item => item.map.id === id)?.map
    return found ? mapLabel(found) : fallback
  }
  return (
    <section className={`${panelClass} mt-3`} aria-label="POI đã nhập từ file">
      <PanelHead title="POI đã nhập từ file" description="Mỗi mã POI là một điểm trong khu vực bản đồ. Nhập lại cùng mã sẽ thêm phiên bản mới cho điểm đó." />
      {proposals.isPending ? <p role="status" aria-busy="true" className="px-4 py-6 text-center text-[13px] text-[#64748b]">Đang tải POI đã nhập…</p>
        : proposals.isError ? <div role="alert" className="space-y-2 p-4 text-[13px] text-[#b23e31]"><p>{errorText(proposals.error)}</p><button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void proposals.refetch()}>Tải lại</button></div>
        : !imported.length ? <EmptyState variant="empty" title="Chưa có POI nào được nhập từ file." />
        : <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead className="border-b border-[#e2e8f0]"><tr><th className={thClass}>Mã POI</th><th className={thClass}>Tên</th><th className={thClass}>Bản đồ</th><th className={thClass}>Kiểm chứng</th><th className={thClass}>Thuyết minh</th></tr></thead>
            <tbody className="divide-y divide-[#eef1f4]">
              {imported.map(proposal => {
                const status = importedStatus(proposal)
                return <tr key={proposal.id} className={rowClass}>
                  <td className={`${tdClass} font-mono text-xs`}>{proposal.sourcePoiId}</td>
                  <td className={tdClass}>{proposal.revision.name}<span className="block text-[11.5px] text-[#64748b]">Phiên bản POI {proposal.currentRevision}</span></td>
                  <td className={tdClass}>{mapName(proposal.revision.mapVersionId, proposal.revision.mapKey)}</td>
                  <td className={tdClass}><ToneBadge tone={status.tone}>{status.label}</ToneBadge></td>
                  <td className={tdClass}><ToneBadge tone={narrationStatus(proposal.narration).tone}>{narrationStatus(proposal.narration).label}</ToneBadge></td>
                </tr>
              })}
            </tbody>
          </table>
        </div>}
    </section>
  )
}
