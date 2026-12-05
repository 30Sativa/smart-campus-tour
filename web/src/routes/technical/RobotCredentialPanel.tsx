import { useState } from 'react'
import { KeyRound, RotateCcw, ShieldAlert } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { buttonClass } from '../../components/ui/ui-classes'
import { Modal } from '../../components/ui/Drawer'
import { credentialStatusLine, credentialText, errorText, runningTourText } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { useRobotCredential, useRobotCredentialChange } from '../../features/technical/technical-hooks'
import { KeyLeaveDialog, MiniPcSetupScript, type MiniPcSetup } from '../../features/technical/MiniPcSetupScript'

/**
 * For a lost key, a new MiniPC or a key that may have leaked; a first key is issued in the setup's MiniPC step.
 * `step` names where this sits in the robot setup (for example "Bước 3/4"), so the dialog does not feel like a detour.
 * `setup` is the assigned map: without one there is no MapKey to install with, so no key is issued here.
 * `runningTour` is the Tour the robot is running: a new key is refused until it ends, revoking stays possible (round 5).
 */
export function RobotCredentialPanel({ robotCode, setup, step, runningTour, onClose }: {
  robotCode: string; setup: MiniPcSetup | null; step?: string; runningTour?: { name: string | null } | null; onClose: () => void
}) {
  const credential = useRobotCredential(robotCode)
  const keyChange = useRobotCredentialChange(robotCode)
  const [confirming, setConfirming] = useState<'rotate' | 'revoke' | null>(null)
  const [leaving, setLeaving] = useState(false)
  const secret = keyChange.secret
  const clearAndClose = () => {
    if (confirming || leaving) return
    if (secret) { setLeaving(true); return }
    onClose()
  }
  const done = () => { keyChange.clear(); onClose() }
  const change = (operation: 'issue' | 'rotate' | 'revoke', reason?: string) => { if (credential.data) void keyChange.change(operation, credential.data, reason) }
  const active = credential.data?.status === 'ACTIVE'

  return <><Modal open title={credentialText.title(robotCode)} description={`${step ? `${step} trong thiết lập robot. ` : ''}${credentialText.description}`} onClose={clearAndClose}
    footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={clearAndClose}>Đóng</button></div>}>
    {credential.isPending ? <p role="status" className="p-4">Đang tải trạng thái khóa…</p> : credential.isError ? <div role="alert" className="p-4 text-sm text-[#b23e31]">{errorText(credential.error)} <button className="underline" onClick={() => void credential.refetch()}>Thử lại</button></div> : credential.data && <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 p-3 text-sm">
        <p><strong>Trạng thái:</strong> {credentialStatusLine(credential.data)}</p>
        {credential.data.revokedAt && <p className="mt-1">Thu hồi lúc {formatDateTime(credential.data.revokedAt)} · {credential.data.revokedByName ?? '-'}</p>}
      </section>
      {keyChange.pending && <p role="status" className="text-sm text-slate-600">Đang cập nhật khóa…</p>}
      {keyChange.error && <p role="alert" className="text-sm text-[#b23e31]">{keyChange.error}</p>}
      {/* A new key on screen: only how to install it and the one button that clears it. */}
      {secret && setup ? <MiniPcSetupScript robotCode={robotCode} setup={setup} secret={secret.secret} onDone={done} /> : <>
        {!setup ? <p className="text-[13px] text-[#475569]">{credentialText.needsMap}</p>
          : active ? <button type="button" disabled={keyChange.pending || Boolean(runningTour)} className={buttonClass('secondary')} onClick={() => setConfirming('rotate')}><RotateCcw size={15} aria-hidden="true" />{credentialText.rotate}</button>
            : <button type="button" disabled={keyChange.pending} className={buttonClass('primary')} onClick={() => change('issue')}><KeyRound size={15} aria-hidden="true" />{credentialText.issue}</button>}
        {active && runningTour && <p role="status" className="text-[13px] text-amber-800">{runningTourText.blocked(runningTour.name)}</p>}
        {active && <p className="text-xs text-amber-800">{credentialText.changeWarning}</p>}
        {/* Revoking is destructive, so it sits last and apart from Cấp lại khóa. */}
        {active && <div className="border-t border-[#e2e8f0] pt-4">
          <button type="button" disabled={keyChange.pending} className={buttonClass('danger', 'sm')} onClick={() => setConfirming('revoke')}><ShieldAlert size={14} aria-hidden="true" />{credentialText.revoke}</button>
        </div>}
      </>}
    </div>}
  </Modal>
  {confirming && <ConfirmationDialog open tone="danger" withReason={confirming === 'revoke'} requireReason reasonLabel="Lý do thu hồi" reasonPlaceholder="Ghi lại vì sao cần thu hồi khóa…"
    title={confirming === 'revoke' ? `Thu hồi khóa của ${robotCode}?` : `Cấp lại khóa của ${robotCode}?`}
    description={confirming === 'revoke'
      ? `${credentialText.revokeWarning}${runningTour ? ` ${runningTourText.revokeWarning(runningTour.name)}` : ''}`
      : credentialText.rotateWarning}
    confirmLabel={confirming === 'revoke' ? 'Thu hồi khóa' : 'Cấp lại khóa'}
    onConfirm={reason => { setConfirming(null); change(confirming, reason) }} onCancel={() => setConfirming(null)} />}
  {leaving && <KeyLeaveDialog robotCode={robotCode} onConfirm={() => { setLeaving(false); keyChange.clear(); onClose() }} onCancel={() => setLeaving(false)} />}
  </>
}
