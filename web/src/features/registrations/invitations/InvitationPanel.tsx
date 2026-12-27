import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { toneClass } from '../../../components/ui/status-tone'
import type { InvitationItem } from './api'
import { cooldownHint } from './email-cooldown'
import { invitationActionName, invitationConfirmLabel, invitationDialogTitle, invitationEffectText, invitationEmailLabel, invitationErrorText, invitationRequestErrorText } from './invitation-text'
import { reissueRequestLine } from './reissue-request'
import { resendRequestLine } from './resend-request'
import { useInvitationSupport } from './use-invitation-support'
import { time, viewerPresence } from './viewer-presence'

function ConsolePresence({ item }: { item: InvitationItem }) {
  const view = viewerPresence(item)
  return view && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-600"><span>Người xem:</span>
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${toneClass[view.tone]}`}>{view.label}</span>
    {view.firstEntered && <span>{view.firstEntered}</span>}{view.hint && <span className="basis-full">{view.hint}</span>}</p>
}

/** Invitation support for Staff, in the registration review drawer. */
export function InvitationPanel(props: { registrationId: string; rowVersion: string; tourRowVersion: string }) {
  const { query, mutation, requestMutation, summary, now, choice, setChoice, target, choose, submit, asking, setAsking, ask, askTitle, reasons, pickReason, submitAsk } = useInvitationSupport(props)
  return <section aria-label="Hỗ trợ lời mời" className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-slate-900">Lời mời và email</h2>
      <button className={buttonClass('secondary', 'sm')} disabled={mutation.isPending} onClick={() => void query.refetch()}>Tải lại lời mời</button>
    </div>
    {query.isPending && <p aria-busy="true">Đang tải lời mời…</p>}
    {query.isError && <p role="alert">Không tải được lời mời. Vui lòng thử tải lại.</p>}
    {mutation.isError && <p role="alert" className="mb-3 text-sm text-red-700">{invitationErrorText(mutation.error)}</p>}
    {requestMutation.isError && !asking && <p role="alert" className="mb-3 text-sm text-red-700">{invitationRequestErrorText(requestMutation.error)}</p>}
    {query.data && !query.isError && <>
      {!query.data.enabled && <p>Hỗ trợ lời mời chưa được bật. Liên hệ quản trị hệ thống.</p>}
      {query.data.canIssue && <button className={buttonClass('primary', 'sm')} disabled={mutation.isPending} onClick={() => choose('issue')}>Cấp và gửi lời mời</button>}
      {query.data.enabled && query.data.items.length === 0 && !query.data.canIssue && <p>Đăng ký này chưa có lời mời được cấp.</p>}
      {summary && <p className="mt-3 text-[13px] text-slate-600">{summary}</p>}
      <div className="@container mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200">{query.data.items.map(item => <article key={item.id} className="flex flex-col gap-2 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">{item.displayName} <span className="text-xs text-slate-500">· {item.rowType === 'SHARED_VIEWING' ? 'Điểm xem chung' : 'Cá nhân'}</span></p>
          <p className="break-all text-sm text-slate-600">{item.email}</p>
          <p className="text-[13px] text-slate-600">{item.revokedAt ? 'Đã thu hồi mã' : new Date(item.expiresAt) <= new Date() ? 'Mã đã hết hạn' : 'Mã còn hiệu lực'} · Hạn: {time(item.expiresAt)}</p>
          <p className="text-[13px] font-medium text-slate-700">{invitationEmailLabel[item.emailStatus] ?? 'Chưa biết kết quả'}</p>
          <ConsolePresence item={item} />
          {reissueRequestLine(item.reissueRequest) && <p className={`text-[13px] ${item.reissueRequest?.state === 'PENDING' ? 'font-semibold text-[#1d4ed8]' : 'text-slate-600'}`}>{reissueRequestLine(item.reissueRequest)!.text}</p>}
          {resendRequestLine(item.resendRequest) && <p className={`text-[13px] ${item.resendRequest?.state === 'PENDING' ? 'font-semibold text-[#1d4ed8]' : 'text-slate-600'}`}>{resendRequestLine(item.resendRequest)!.text}</p>}
        </div>
        {/* The panel sits in a drawer narrower than the window: the row turns by its own width, and the buttons wrap
            within half of it so the name and email always keep room. */}
        <div className="flex flex-wrap gap-2 @3xl:max-w-[50%] @3xl:justify-end">
          <button className={buttonClass('secondary', 'sm')} disabled={!item.canSend || mutation.isPending} aria-label={`${invitationActionName.resend} ${item.displayName}`} onClick={() => choose('resend', item)}>{item.resendRequest?.state === 'PENDING' ? 'Duyệt và gửi lại' : 'Gửi lại email'}</button>
          {item.canRejectResendRequest && <button className={buttonClass('secondary', 'sm')} disabled={requestMutation.isPending} aria-label={`Từ chối yêu cầu gửi lại của ${item.displayName}`} onClick={() => ask(item, true, 'resend')}>Từ chối gửi lại</button>}
          <button className={buttonClass('secondary', 'sm')} disabled={!item.canReissue || mutation.isPending} aria-label={`${invitationActionName.reissue} ${item.displayName}`} onClick={() => choose('reissue', item)}>{item.reissueRequest?.state === 'PENDING' ? 'Duyệt và cấp mã mới' : 'Thu hồi và cấp mã mới'}</button>
          {item.canRejectReissueRequest && <button className={buttonClass('secondary', 'sm')} disabled={requestMutation.isPending} aria-label={`Từ chối yêu cầu cấp mã mới của ${item.displayName}`} onClick={() => ask(item, true)}>Từ chối yêu cầu</button>}
          <button className={buttonClass('danger', 'sm')} disabled={!item.canRevoke || mutation.isPending} aria-label={`${invitationActionName.revoke} ${item.displayName}`} onClick={() => choose('revoke', item)}>Thu hồi mã</button>
          {cooldownHint(item, now) && <p className="basis-full text-xs text-muted tabular-nums">{cooldownHint(item, now)}</p>}
        </div>
      </article>)}</div>
      {query.data.items.length > 0 && <p className="mt-3 text-xs text-slate-500">Gửi lại giữ nguyên mã và phiên đang xem. Cấp mã mới ngắt phiên cũ, giữ nguyên hạn. “Đã gửi đi” nghĩa là dịch vụ email đã nhận thư để gửi, chưa xác nhận người nhận đã nhận thư.</p>}
    </>}
    <ConfirmationDialog open={choice !== null} title={invitationDialogTitle(choice?.operation, target)}
      description={invitationEffectText(choice?.operation, 'Mỗi dòng đã duyệt sẽ nhận một email riêng gồm lịch, link Tour và mã truy cập.')}
      confirmLabel={invitationConfirmLabel(choice?.operation)}
      withReason={false}
      tone={choice?.operation === 'revoke' || choice?.operation === 'reissue' ? 'danger' : 'default'} busy={mutation.isPending}
      error={mutation.isError ? invitationErrorText(mutation.error) : undefined} onConfirm={submit} onCancel={() => { if (!mutation.isPending) setChoice(null) }} />
    <ConfirmationDialog open={asking !== null} title={askTitle}
      description={asking?.kind === 'resend' ? 'Không gửi email. Người đại diện thấy lý do từ chối ở danh sách lời mời và có thể nhờ lại sau.'
        : 'Mã và phiên đang xem giữ nguyên. Người đại diện thấy lý do từ chối ở danh sách lời mời và có thể gửi yêu cầu khác.'}
      confirmLabel="Từ chối yêu cầu" withReason={false} busy={requestMutation.isPending}
      error={requestMutation.isError ? invitationRequestErrorText(requestMutation.error) : undefined} onConfirm={submitAsk} onCancel={() => { if (!requestMutation.isPending) setAsking(null) }}>
      <label className="grid gap-1.5 text-[13px] font-medium text-slate-700">Lý do từ chối
        <select className={inputClass} title="" value={asking?.write.reason ?? ''} disabled={requestMutation.isPending} onChange={event => pickReason(event.target.value)}>
          {Object.entries(reasons ?? {}).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </ConfirmationDialog>
  </section>
}
