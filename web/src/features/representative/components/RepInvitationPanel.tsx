import type { InvitationItem } from '../../registrations/invitations/api'
import { cooldownHint } from '../../registrations/invitations/email-cooldown'
import { invitationActionName, invitationConfirmLabel, invitationDialogTitle, invitationEffectText, invitationEmailLabel, invitationErrorText, invitationRequestErrorText } from '../../registrations/invitations/invitation-text'
import { reissueRequestLine } from '../../registrations/invitations/reissue-request'
import { RESEND_LIMIT, resendQuotaLine, resendRequestLine } from '../../registrations/invitations/resend-request'
import { useInvitationSupport } from '../../registrations/invitations/use-invitation-support'
import { time, viewerPresence } from '../../registrations/invitations/viewer-presence'
import { repButton } from '../rep-classes'
import { Callout, ConfirmationDialog } from './RepUi'

function RepPresence({ item }: { item: InvitationItem }) {
  const view = viewerPresence(item)
  return view && <div className="rep-table-cell"><span className={`rep-badge rep-badge--${view.tone}`}>{view.label}</span>
    {view.firstEntered && <p className="rep-hint num">{view.firstEntered}</p>}{view.hint && <p className="rep-hint">{view.hint}</p>}</div>
}

/** Invitation support for the Representative who owns the registration: resend, or ask Staff for a new code. */
export function RepInvitationPanel(props: { registrationId: string; rowVersion: string; tourRowVersion: string }) {
  const { query, mutation, requestMutation, summary, now, requests, choice, setChoice, target, choose, submit, asking, setAsking, ask, askTitle, reasons, pickReason, submitAsk } = useInvitationSupport(props)
  return <section aria-label="Hỗ trợ lời mời" className="rep-panel rep-stack">
    <div className="rep-panel-head"><h2>Lời mời và email</h2><button type="button" className={repButton('secondary', 'sm')} disabled={mutation.isPending} onClick={() => void query.refetch()}>Tải lại lời mời</button></div>
    {query.isPending && <p aria-busy="true">Đang tải lời mời…</p>}
    {query.isError && <Callout tone="danger" title="Không tải được lời mời" role="alert">Thử tải lại danh sách. Thông tin đã có chưa bị thay đổi.</Callout>}
    {mutation.isError && !choice && <Callout tone="danger" title={invitationErrorText(mutation.error)} role="alert" />}
    {requestMutation.isError && !asking && <Callout tone="danger" title={invitationRequestErrorText(requestMutation.error)} role="alert" />}
    {query.data && !query.isError && <>
      {!query.data.enabled && <p>Hỗ trợ lời mời chưa được bật. Liên hệ quản trị hệ thống.</p>}
      {query.data.canIssue && <div className="rep-inline-actions"><button type="button" className={repButton('primary')} disabled={mutation.isPending} onClick={() => choose('issue')}>Cấp và gửi lời mời</button></div>}
      {query.data.enabled && query.data.items.length === 0 && !query.data.canIssue && <p>Đăng ký này chưa có lời mời được cấp.</p>}
      {summary && <p className="rep-hint num">{summary}</p>}
      {query.data.items.length > 0 && <div className="rep-table-wrap"><table className="rep-table" aria-label="Lời mời và email"><thead><tr><th scope="col">Người nhận</th><th scope="col">Hiệu lực mã</th><th scope="col">Email lời mời</th>{summary && <th scope="col">Người xem</th>}<th scope="col">Thao tác</th></tr></thead><tbody>{query.data.items.map(item => <tr key={item.id}>
        <td data-label="Người nhận"><div className="rep-table-cell"><strong>{item.displayName}</strong><p className="rep-hint">{item.rowType === 'SHARED_VIEWING' ? 'Điểm xem chung' : 'Cá nhân'}</p><p className="rep-hint">{item.email}</p></div></td>
        <td data-label="Hiệu lực mã"><div className="rep-table-cell"><span className={`rep-badge rep-badge--${item.revokedAt || new Date(item.expiresAt) <= new Date() ? 'muted' : 'ok'}`}>{item.revokedAt ? 'Đã thu hồi mã' : new Date(item.expiresAt) <= new Date() ? 'Mã đã hết hạn' : 'Mã còn hiệu lực'}</span><p className="rep-hint num">Hạn: {time(item.expiresAt)}</p>{reissueRequestLine(item.reissueRequest) && <p className="rep-hint">{reissueRequestLine(item.reissueRequest)!.text}</p>}</div></td>
        <td data-label="Email lời mời"><div className="rep-table-cell"><span className={`rep-badge rep-badge--${item.emailStatus === 'FAILED' ? 'danger' : item.emailStatus === 'ACCEPTED' ? 'info' : 'muted'}`}>{invitationEmailLabel[item.emailStatus] ?? 'Chưa biết kết quả'}</span>
          {resendRequestLine(item.resendRequest) && <p className="rep-hint">{resendRequestLine(item.resendRequest)!.text}</p>}</div></td>
        {summary && <td data-label="Người xem"><RepPresence item={{ ...item, canReissue: false }} /></td>}
        <td data-label="Thao tác"><div className="rep-stack">{item.canRequestResend || (item.resendsLeft === 0 && item.resendRequest?.state === 'PENDING')
          ? <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canRequestResend || requestMutation.isPending} aria-label={`Nhờ Staff gửi lại email cho ${item.displayName}`} onClick={() => ask(item, false, 'resend')}>Nhờ Staff gửi lại</button>
          : <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canSend || mutation.isPending} aria-label={`${invitationActionName.resend} ${item.displayName}`} onClick={() => choose('resend', item)}>Gửi lại email</button>}
          {item.resendsLeft !== 0 && cooldownHint(item, now) && <p className="rep-hint num">{cooldownHint(item, now)}</p>}
          {resendQuotaLine(item) && <p className="rep-hint num">{resendQuotaLine(item)}</p>}
          {item.canRequestReissue !== undefined && <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canRequestReissue || requestMutation.isPending} aria-label={`Yêu cầu cấp mã mới cho ${item.displayName}`} onClick={() => ask(item, false)}>Yêu cầu cấp mã mới</button>}</div></td>
      </tr>)}</tbody></table></div>}
      {query.data.items.length > 0 && <p className="rep-hint">{requests
        ? 'Mã bị lộ hoặc người nhận không vào được? Bấm “Yêu cầu cấp mã mới”: Staff duyệt rồi gửi mã mới tới email đã duyệt. Cần chặn hẳn một người xem? Liên hệ Staff để thu hồi mã.'
        : 'Mã bị lộ hoặc cần chặn một người xem? Liên hệ Staff để thu hồi hoặc cấp mã mới.'}</p>}
      {query.data.items.length > 0 && <p className="rep-hint">Gửi lại giữ nguyên mã và phiên đang xem. “Đã gửi đi” nghĩa là dịch vụ email đã nhận thư để gửi, chưa xác nhận người nhận đã nhận thư.</p>}
    </>}
    <ConfirmationDialog open={choice !== null} title={invitationDialogTitle(choice?.operation, target)}
      confirmLabel={invitationConfirmLabel(choice?.operation)}
      tone={choice?.operation === 'revoke' || choice?.operation === 'reissue' ? 'danger' : 'primary'} busy={mutation.isPending} onConfirm={submit} onClose={() => { if (!mutation.isPending) setChoice(null) }}>
      <p>{invitationEffectText(choice?.operation, 'Các dòng đã được chấp nhận và đủ điều kiện sẽ nhận lời mời riêng gồm lịch, link Tour và mã truy cập.')}</p>
      {mutation.isError && <p className="rep-error-message" role="alert">{invitationErrorText(mutation.error)}</p>}
    </ConfirmationDialog>
    <ConfirmationDialog open={asking !== null} title={askTitle} confirmLabel="Gửi yêu cầu" busy={requestMutation.isPending}
      dialogRole="dialog" onConfirm={submitAsk} onClose={() => { if (!requestMutation.isPending) setAsking(null) }}>
      <p>{asking?.kind === 'resend'
        ? `Bạn đã tự gửi lại ${RESEND_LIMIT} lần trong 24 giờ. Staff sẽ kiểm tra rồi gửi lại email với mã hiện tại tới email đã duyệt; mã và phiên đang xem giữ nguyên.`
        : 'Staff sẽ xem yêu cầu. Khi được duyệt, mã cũ và phiên đang xem ngừng hiệu lực và mã mới được gửi tới email đã duyệt. Tới lúc đó mã hiện tại vẫn dùng được.'}</p>
      {reasons && <label className="rep-field"><span>Lý do</span><select value={asking?.write.reason ?? ''} disabled={requestMutation.isPending} onChange={event => pickReason(event.target.value)}>
        {Object.entries(reasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      {requestMutation.isError && <p className="rep-error-message" role="alert">{invitationRequestErrorText(requestMutation.error)}</p>}
    </ConfirmationDialog>
  </section>
}
