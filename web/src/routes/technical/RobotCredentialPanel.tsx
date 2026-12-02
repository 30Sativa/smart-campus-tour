import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, KeyRound, RotateCcw, ShieldAlert } from 'lucide-react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { buttonClass } from '../../components/ui/ui-classes'
import { copyText } from '../../components/ui/clipboard'
import { Modal } from '../../components/ui/Drawer'
import { credentialText, errorText, runningTourText } from '../../features/technical/technical-format'
import { formatDateTime } from '../../components/ui/date-time'
import { technicalApi, type RobotCredentialSecret } from '../../features/technical/api/technical'
import { useRobotCredential } from '../../features/technical/technical-hooks'
import { Notice } from '../../components/ui/Notice'

/**
 * `step` names where this sits in the robot setup (for example "Bước 2/5"), so the dialog does not feel like a detour.
 * `runningTour` is the Tour the robot is running: a new key is refused until it ends, revoking stays possible (round 5).
 */
export function RobotCredentialPanel({ robotCode, step, runningTour, onClose }: {
  robotCode: string; step?: string; runningTour?: { name: string | null } | null; onClose: () => void
}) {
  const queryClient = useQueryClient()
  const credential = useRobotCredential(robotCode)
  const [pending, setPending] = useState(false)
  const [confirming, setConfirming] = useState<'rotate' | 'revoke' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [oneTimeSecret, setOneTimeSecret] = useState<RobotCredentialSecret | null>(null)
  const [copyResult, setCopyResult] = useState<'copied' | 'failed' | null>(null)
  // Closing while the one-time secret is on screen loses it for good, so ask first.
  const [leaving, setLeaving] = useState(false)
  const showSecret = (secret: RobotCredentialSecret | null) => { setOneTimeSecret(secret); setCopyResult(null) }
  const clearAndClose = () => {
    if (confirming || leaving) return
    if (oneTimeSecret) { setLeaving(true); return }
    onClose()
  }
  const copySecret = async () => { if (oneTimeSecret) setCopyResult(await copyText(oneTimeSecret.secret) ? 'copied' : 'failed') }
  const refreshRobotViews = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['technical', 'robot-credential', robotCode] }),
    // The deployment-check picker uses this same physical-robot query.
    queryClient.invalidateQueries({ queryKey: ['technical', 'physical-robots'] }),
  ])

  const change = async (operation: 'issue' | 'rotate' | 'revoke', reason = '') => {
    const current = credential.data
    if (!current || pending) return
    setPending(true)
    setError(null)
    try {
      const input = { requestId: crypto.randomUUID(), expectedRowVersion: current.rowVersion }
      if (operation === 'revoke') {
        await technicalApi.revokeRobotCredential(robotCode, { ...input, reason })
      } else {
        const secret = operation === 'issue'
          ? await technicalApi.issueRobotCredential(robotCode, input)
          : await technicalApi.rotateRobotCredential(robotCode, input)
        showSecret(secret)
      }
      await refreshRobotViews()
    } catch (cause) {
      setError(errorText(cause))
      await refreshRobotViews()
    } finally { setPending(false) }
  }

  return <><Modal open title={credentialText.title(robotCode)} description={`${step ? `${step} trong thiết lập robot. ` : ''}Quản lý khóa của robot. Bí mật chỉ xuất hiện trong phản hồi cấp hoặc cấp lại.`} onClose={clearAndClose}
    footer={<div className="flex justify-end"><button type="button" className={buttonClass('secondary')} onClick={clearAndClose}>Đóng</button></div>}>
    {credential.isPending ? <p role="status" className="p-4">Đang tải trạng thái khóa…</p> : credential.isError ? <div role="alert" className="p-4 text-sm text-[#b23e31]">{errorText(credential.error)} <button className="underline" onClick={() => void credential.refetch()}>Thử lại</button></div> : credential.data && <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 p-3 text-sm">
        <p><strong>Trạng thái:</strong> {credential.data.status === 'ACTIVE' ? `Đang hoạt động · …${credential.data.hint ?? '????'}` : credential.data.status === 'REVOKED' ? 'Đã thu hồi' : 'Chưa cấp'}</p>
        {credential.data.issuedAt && <p className="mt-1">Cấp lúc {formatDateTime(credential.data.issuedAt)} · {credential.data.issuedByName ?? 'cấp qua CLI'}</p>}
        {credential.data.revokedAt && <p className="mt-1">Thu hồi lúc {formatDateTime(credential.data.revokedAt)} · {credential.data.revokedByName ?? '-'}</p>}
      </section>
      {credential.data.status !== 'ACTIVE' ? <button type="button" disabled={pending} className={buttonClass('primary')} onClick={() => void change('issue')}><KeyRound size={15} aria-hidden="true" />Cấp khóa</button>
        : <button type="button" disabled={pending || Boolean(runningTour)} className={buttonClass('secondary')} onClick={() => setConfirming('rotate')}><RotateCcw size={15} aria-hidden="true" />Cấp lại</button>}
      {credential.data.status === 'ACTIVE' && runningTour && <p role="status" className="text-[13px] text-amber-800">{runningTourText.blocked(runningTour.name)}</p>}
      {credential.data.status === 'ACTIVE' && <p className="text-xs text-amber-800">Cấp lại hoặc thu hồi sẽ ngắt MiniPC cho tới khi được cấu hình lại.</p>}
      {pending && <p role="status" className="text-sm text-slate-600">Đang cập nhật khóa…</p>}
      {error && <p role="alert" className="text-sm text-[#b23e31]">{error}</p>}
      {oneTimeSecret && <section aria-label="Khóa hiển thị một lần"><Notice role="none" tone="warn">
        <p className="font-semibold">Khóa chỉ hiển thị một lần</p><p className="mt-1 text-xs">{credentialText.saveHint}</p>
        <code className="mt-2 block break-all rounded border border-[#e2e8f0] bg-white p-2 text-sm text-[#0f172a]">{oneTimeSecret.secret}</code>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void copySecret()}><Copy size={14} aria-hidden="true" />Sao chép</button>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => showSecret(null)}>Đã lưu, xóa khỏi màn hình</button>
        </div>
        {copyResult === 'copied' && <p role="status" className="mt-2 text-xs font-semibold text-[#1f7a55]">Đã sao chép khóa vào bộ nhớ tạm.</p>}
        {copyResult === 'failed' && <p role="alert" className="mt-2 text-xs font-semibold text-[#b23e31]">Chưa sao chép được. Hãy chọn khóa ở trên và sao chép thủ công.</p>}
      </Notice></section>}
      {/* Revoking is destructive, so it sits last and apart from Cấp lại. */}
      {credential.data.status === 'ACTIVE' && <div className="border-t border-[#e2e8f0] pt-4">
        <button type="button" disabled={pending} className={buttonClass('danger')} onClick={() => setConfirming('revoke')}><ShieldAlert size={15} aria-hidden="true" />Thu hồi</button>
      </div>}
    </div>}
  </Modal>
  {confirming && <ConfirmationDialog open tone="danger" withReason={confirming === 'revoke'} requireReason reasonLabel="Lý do thu hồi" reasonPlaceholder="Ghi lại vì sao cần thu hồi khóa…"
    title={confirming === 'revoke' ? `Thu hồi khóa của ${robotCode}?` : `Cấp lại khóa của ${robotCode}?`}
    description={`MiniPC sẽ mất kết nối cho tới khi được cấu hình khóa mới.${confirming === 'revoke' && runningTour ? ` ${runningTourText.revokeWarning(runningTour.name)}` : ''}`}
    confirmLabel={confirming === 'revoke' ? 'Thu hồi khóa' : 'Cấp lại khóa'}
    onConfirm={reason => { setConfirming(null); void change(confirming, reason) }} onCancel={() => setConfirming(null)} />}
  {leaving && <ConfirmationDialog open tone="danger" withReason={false}
    title="Đóng khi chưa lưu khóa?"
    description={`Khóa của ${robotCode} chỉ hiển thị một lần. Sau khi đóng sẽ không xem lại được; nếu chưa lưu, bạn phải cấp lại khóa và MiniPC mất kết nối cho tới khi được cấu hình khóa mới.`}
    confirmLabel="Đóng, không xem lại"
    onConfirm={() => { setLeaving(false); showSecret(null); onClose() }} onCancel={() => setLeaving(false)} />}
  </>
}
