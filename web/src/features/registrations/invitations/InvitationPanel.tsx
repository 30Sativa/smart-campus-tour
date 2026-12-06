import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../../api/client'
import { useAuthStore } from '../../../stores/auth-store'
import { ConfirmationDialog } from '../../../components/ui/ConfirmationDialog'
import { notify } from '../../../components/ui/toast-store'
import { buttonClass, inputClass } from '../../../components/ui/ui-classes'
import { toneClass } from '../../../components/ui/status-tone'
import { invitationsApi, type InvitationItem, type InvitationWrite, type ReissueRequestWrite, type ResendRequestWrite } from './api'
import { ConfirmationDialog as RepConfirmationDialog, Callout } from '../../representative/components/RepUi'
import { repButton } from '../../representative/rep-classes'
import { presenceSummary, time, viewerPresence } from './viewer-presence'
import { REJECT_REASONS, REQUEST_REASONS, reissueRequestLine } from './reissue-request'
import { RESEND_LIMIT, RESEND_REJECT_REASONS, resendQuotaLine, resendRequestLine } from './resend-request'

import { cooldownHint, cooldownRemaining } from './email-cooldown'

const statusLabel = { NOT_REQUESTED: 'Chưa gửi', PENDING: 'Đang chờ gửi', ACCEPTED: 'Đã gửi đi (chưa biết đã nhận)', FAILED: 'Gửi thất bại', UNKNOWN: 'Chưa biết kết quả' }
function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.body.includes('RESEND_LIMIT_REACHED'))
      return `Bạn đã tự gửi lại ${RESEND_LIMIT} lần trong 24 giờ cho lời mời này. Tải lại rồi bấm “Nhờ Staff gửi lại”.`
    if (error.status === 409) return 'Dữ liệu hoặc quyền thao tác đã thay đổi. Tải lại trước khi tiếp tục; gửi lại cần cách nhau một phút.'
    if (error.status === 403 || error.status === 404) return 'Bạn không có quyền hỗ trợ đăng ký này.'
  }
  return 'Không xác nhận được kết quả. Thử lại cùng yêu cầu hoặc tải lại danh sách.'
}
function requestMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Yêu cầu hoặc lời mời đã thay đổi. Tải lại danh sách để xem trạng thái mới.'
    if (error.status === 403 || error.status === 404) return 'Bạn không có quyền với yêu cầu này.'
    if (error.status === 400) return 'Chọn một lý do trong danh sách.'
  }
  return 'Không xác nhận được kết quả. Thử lại cùng yêu cầu hoặc tải lại danh sách.'
}
/** Per-row action names, so a screen reader hears which row a button acts on. */
const actionName = { resend: 'Gửi lại email cho', reissue: 'Thu hồi và cấp mã mới cho', revoke: 'Thu hồi mã của' } as const
/** ADR-0086 new code or ADR-0088 resend: a request to Staff, or Staff turning it down. */
type AskKind = 'reissue' | 'resend'
type AskWrite = { invitationId: string; reject: boolean; requestId: string; expectedRowVersion: string; reason?: string }
const askTitles = { reissue: ['Yêu cầu Staff cấp mã mới cho', 'Từ chối yêu cầu cấp mã mới cho'], resend: ['Nhờ Staff gửi lại email cho', 'Từ chối yêu cầu gửi lại cho'] } as const
/** The dialog names the row and its email, shown in full as in the list. */
function dialogTitle(operation: InvitationWrite['operation'] | undefined, item: InvitationItem | null) {
  if (operation === 'issue' || !operation) return 'Cấp và gửi lời mời?'
  return item ? `${actionName[operation]} ${item.displayName} (${item.email})?`
    : operation === 'resend' ? 'Gửi lại email?' : operation === 'reissue' ? 'Thu hồi và cấp mã mới?' : 'Thu hồi mã?'
}
function RepPresence({ item }: { item: InvitationItem }) {
  const view = viewerPresence(item)
  return view && <div className="rep-table-cell"><span className={`rep-badge rep-badge--${view.tone}`}>{view.label}</span>
    {view.firstEntered && <p className="rep-hint num">{view.firstEntered}</p>}{view.hint && <p className="rep-hint">{view.hint}</p>}</div>
}
function ConsolePresence({ item }: { item: InvitationItem }) {
  const view = viewerPresence(item)
  return view && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-600"><span>Người xem:</span>
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${toneClass[view.tone]}`}>{view.label}</span>
    {view.firstEntered && <span>{view.firstEntered}</span>}{view.hint && <span className="basis-full">{view.hint}</span>}</p>
}
export function InvitationPanel({ registrationId, rowVersion, tourRowVersion, variant = 'console' }: { registrationId: string; rowVersion: string; tourRowVersion: string; variant?: 'console' | 'representative' }) {
  const owner = useAuthStore(s => s.user?.userId)
  const client = useQueryClient()
  const key = ['registration-invitations', owner, registrationId]
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => invitationsApi.get(registrationId, signal),
    enabled: Boolean(owner), retry: false, refetchInterval: 15_000 })
  const mutation = useMutation({ mutationFn: (write: InvitationWrite) => invitationsApi.write(registrationId, write),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ['invitation-reissue-requests'] }),
      client.invalidateQueries({ queryKey: ['invitation-resend-requests'] })]) })
  const requestMutation = useMutation({ mutationFn: ({ kind, write }: { kind: AskKind; write: AskWrite }) => kind === 'resend'
      ? invitationsApi.resendRequest(registrationId, write as ResendRequestWrite)
      : invitationsApi.reissueRequest(registrationId, write as ReissueRequestWrite),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ['invitation-reissue-requests'] }),
      client.invalidateQueries({ queryKey: ['invitation-resend-requests'] })]) })
  // ADR-0086/0088: the Representative asks Staff for a new code or, past the resend limit, to resend;
  // Staff approve by reissuing or resending, or reject here.
  const [asking, setAsking] = useState<{ kind: AskKind; item: InvitationItem; write: AskWrite } | null>(null)
  const [choice, setChoice] = useState<InvitationWrite | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const items = query.data?.items
  const { refetch } = query
  // Ticks once a second only while a row is inside the email cooldown, then reloads so the buttons enable
  // without waiting for the 15-second poll. The backend flags stay the gate; this only explains the wait.
  useEffect(() => {
    if (!items?.some(item => cooldownRemaining(item.lastEmailAt, Date.now()) > 0)) return
    const timer = setInterval(() => {
      const tick = Date.now()
      setNow(tick)
      if (!items.some(item => cooldownRemaining(item.lastEmailAt, tick) > 0)) { clearInterval(timer); void refetch() }
    }, 1000)
    return () => clearInterval(timer)
  }, [items, refetch])
  const [target, setTarget] = useState<InvitationItem | null>(null)
  // Null when the backend predates viewer presence: the "Người xem" parts are then left out entirely.
  const summary = query.data ? presenceSummary(query.data.items) : null
  const choose = (operation: InvitationWrite['operation'], item?: InvitationItem) => {
    mutation.reset()
    setTarget(item ?? null)
    setChoice({ operation, invitationId: item?.id, requestId: crypto.randomUUID(),
      expectedRowVersion: item?.rowVersion ?? rowVersion, ...(item ? {} : { expectedTourRowVersion: tourRowVersion }) })
  }
  const ask = (item: InvitationItem, reject: boolean, kind: AskKind = 'reissue') => {
    requestMutation.reset()
    const reason = kind === 'resend' ? (reject ? 'ALREADY_SENT' : undefined) : reject ? 'CODE_STILL_VALID' : 'CODE_LEAKED'
    setAsking({ kind, item, write: { invitationId: item.id, reject, requestId: crypto.randomUUID(), expectedRowVersion: item.rowVersion,
      ...(reason ? { reason } : {}) } })
  }
  // A new reason is a new request: retrying the old ID would replay the first reason.
  const pickReason = (reason: string) => setAsking(current => current && { ...current,
    write: { ...current.write, reason, requestId: crypto.randomUUID() } })
  const submitAsk = () => {
    if (!asking) return
    const resend = asking.kind === 'resend'
    requestMutation.mutate({ kind: asking.kind, write: asking.write }, { onSuccess: () => { setAsking(null); notify(asking.write.reject
      ? resend ? { title: 'Đã từ chối yêu cầu gửi lại', detail: 'Người đại diện thấy lý do ở danh sách lời mời.' }
        : { title: 'Đã từ chối yêu cầu cấp mã mới', detail: 'Mã hiện tại giữ nguyên. Người đại diện thấy lý do ở danh sách lời mời.' }
      : resend ? { title: 'Đã nhờ Staff gửi lại', detail: 'Staff sẽ gửi lại email với mã hiện tại tới email đã duyệt.' }
        : { title: 'Đã gửi yêu cầu cho Staff', detail: 'Mã hiện tại vẫn dùng được cho tới khi Staff cấp mã mới.' }) },
      onError: failure => { if (failure instanceof ApiError && failure.status === 409) { setAsking(null); void query.refetch() } } })
  }
  const reasons: Record<string, string> | null = asking?.kind === 'resend' ? (asking.write.reject ? RESEND_REJECT_REASONS : null)
    : asking?.write.reject ? REJECT_REASONS : REQUEST_REASONS
  const askTitle = asking ? `${askTitles[asking.kind][asking.write.reject ? 1 : 0]} ${asking.item.displayName} (${asking.item.email})?` : ''
  // An older backend omits the request fields; keep the ADR-0083 wording there.
  const requests = query.data?.items.some(item => item.canRequestReissue !== undefined) ?? false
  const submit = () => {
    if (!choice) return
    mutation.mutate(choice, { onSuccess: () => { setChoice(null); notify({ title: 'Đã lưu thao tác', detail: 'Kết quả gửi email sẽ cập nhật ở danh sách.' }) },
      onError: failure => { if (failure instanceof ApiError && failure.status === 409) { setChoice(null); void query.refetch() } } })
  }
  if (variant === 'representative') return <section aria-label="Hỗ trợ lời mời" className="rep-panel rep-stack">
    <div className="rep-panel-head"><h2>Lời mời và email</h2><button type="button" className={repButton('secondary', 'sm')} disabled={mutation.isPending} onClick={() => void query.refetch()}>Tải lại lời mời</button></div>
    {query.isPending && <p aria-busy="true">Đang tải lời mời…</p>}
    {query.isError && <Callout tone="danger" title="Không tải được lời mời" role="alert">Thử tải lại danh sách. Thông tin đã có chưa bị thay đổi.</Callout>}
    {mutation.isError && !choice && <Callout tone="danger" title={message(mutation.error)} role="alert" />}
    {requestMutation.isError && !asking && <Callout tone="danger" title={requestMessage(requestMutation.error)} role="alert" />}
    {query.data && !query.isError && <>
      {!query.data.enabled && <p>Hỗ trợ lời mời chưa được bật. Liên hệ quản trị hệ thống.</p>}
      {query.data.canIssue && <div className="rep-inline-actions"><button type="button" className={repButton('primary')} disabled={mutation.isPending} onClick={() => choose('issue')}>Cấp và gửi lời mời</button></div>}
      {query.data.enabled && query.data.items.length === 0 && !query.data.canIssue && <p>Đăng ký này chưa có lời mời được cấp.</p>}
      {summary && <p className="rep-hint num">{summary}</p>}
      {query.data.items.length > 0 && <div className="rep-table-wrap"><table className="rep-table" aria-label="Lời mời và email"><thead><tr><th scope="col">Người nhận</th><th scope="col">Hiệu lực mã</th><th scope="col">Email lời mời</th>{summary && <th scope="col">Người xem</th>}<th scope="col">Thao tác</th></tr></thead><tbody>{query.data.items.map(item => <tr key={item.id}>
        <td data-label="Người nhận"><div className="rep-table-cell"><strong>{item.displayName}</strong><p className="rep-hint">{item.rowType === 'SHARED_VIEWING' ? 'Điểm xem chung' : 'Cá nhân'}</p><p className="rep-hint">{item.email}</p></div></td>
        <td data-label="Hiệu lực mã"><div className="rep-table-cell"><span className={`rep-badge rep-badge--${item.revokedAt || new Date(item.expiresAt) <= new Date() ? 'muted' : 'ok'}`}>{item.revokedAt ? 'Đã thu hồi mã' : new Date(item.expiresAt) <= new Date() ? 'Mã đã hết hạn' : 'Mã còn hiệu lực'}</span><p className="rep-hint num">Hạn: {time(item.expiresAt)}</p>{reissueRequestLine(item.reissueRequest) && <p className="rep-hint">{reissueRequestLine(item.reissueRequest)!.text}</p>}</div></td>
        <td data-label="Email lời mời"><div className="rep-table-cell"><span className={`rep-badge rep-badge--${item.emailStatus === 'FAILED' ? 'danger' : item.emailStatus === 'ACCEPTED' ? 'info' : 'muted'}`}>{statusLabel[item.emailStatus] ?? 'Chưa biết kết quả'}</span>
          {resendRequestLine(item.resendRequest) && <p className="rep-hint">{resendRequestLine(item.resendRequest)!.text}</p>}</div></td>
        {summary && <td data-label="Người xem"><RepPresence item={{ ...item, canReissue: false }} /></td>}
        <td data-label="Thao tác"><div className="rep-stack">{item.canRequestResend || (item.resendsLeft === 0 && item.resendRequest?.state === 'PENDING')
          ? <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canRequestResend || requestMutation.isPending} aria-label={`Nhờ Staff gửi lại email cho ${item.displayName}`} onClick={() => ask(item, false, 'resend')}>Nhờ Staff gửi lại</button>
          : <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canSend || mutation.isPending} aria-label={`${actionName.resend} ${item.displayName}`} onClick={() => choose('resend', item)}>Gửi lại email</button>}
          {resendQuotaLine(item) && <p className="rep-hint num">{resendQuotaLine(item)}</p>}
        <td data-label="Thao tác"><div className="rep-stack"><button type="button" className={repButton('secondary', 'sm')} disabled={!item.canSend || mutation.isPending} aria-label={`${actionName.resend} ${item.displayName}`} onClick={() => choose('resend', item)}>Gửi lại email</button>{cooldownHint(item, now) && <p className="rep-hint num">{cooldownHint(item, now)}</p>}
          {item.canRequestReissue !== undefined && <button type="button" className={repButton('secondary', 'sm')} disabled={!item.canRequestReissue || requestMutation.isPending} aria-label={`Yêu cầu cấp mã mới cho ${item.displayName}`} onClick={() => ask(item, false)}>Yêu cầu cấp mã mới</button>}</div></td>
      </tr>)}</tbody></table></div>}
      {query.data.items.length > 0 && <p className="rep-hint">{requests
        ? 'Mã bị lộ hoặc người nhận không vào được? Bấm “Yêu cầu cấp mã mới”: Staff duyệt rồi gửi mã mới tới email đã duyệt. Cần chặn hẳn một người xem? Liên hệ Staff để thu hồi mã.'
        : 'Mã bị lộ hoặc cần chặn một người xem? Liên hệ Staff để thu hồi hoặc cấp mã mới.'}</p>}
      {query.data.items.length > 0 && <p className="rep-hint">Gửi lại giữ nguyên mã và phiên đang xem. “Đã gửi đi” nghĩa là dịch vụ email đã nhận thư để gửi, chưa xác nhận người nhận đã nhận thư.</p>}
    </>}
    <RepConfirmationDialog open={choice !== null} title={dialogTitle(choice?.operation, target)}
      confirmLabel={choice?.operation === 'resend' ? 'Gửi lại' : choice?.operation === 'issue' ? 'Cấp và gửi' : 'Xác nhận thu hồi'}
      tone={choice?.operation === 'revoke' || choice?.operation === 'reissue' ? 'danger' : 'primary'} busy={mutation.isPending} onConfirm={submit} onClose={() => { if (!mutation.isPending) setChoice(null) }}>
      <p>{choice?.operation === 'issue' ? 'Các dòng đã được chấp nhận và đủ điều kiện sẽ nhận lời mời riêng gồm lịch, link Tour và mã truy cập.' : choice?.operation === 'resend' ? 'Gửi cùng mã hiện hành tới email đã duyệt; phiên đang xem được giữ nguyên.' : choice?.operation === 'reissue' ? 'Mã và mọi phiên cũ sẽ bị thu hồi ngay. Mã mới giữ nguyên hạn; gửi email lỗi không khôi phục mã cũ.' : 'Mã và mọi phiên đang dùng lời mời này sẽ ngừng hiệu lực. Người nhận sẽ được báo qua email, không kèm mã.'}</p>
      {mutation.isError && <p className="rep-error-message" role="alert">{message(mutation.error)}</p>}
    </RepConfirmationDialog>
    <RepConfirmationDialog open={asking !== null} title={askTitle} confirmLabel="Gửi yêu cầu" busy={requestMutation.isPending}
      dialogRole="dialog" onConfirm={submitAsk} onClose={() => { if (!requestMutation.isPending) setAsking(null) }}>
      <p>{asking?.kind === 'resend'
        ? `Bạn đã tự gửi lại ${RESEND_LIMIT} lần trong 24 giờ. Staff sẽ kiểm tra rồi gửi lại email với mã hiện tại tới email đã duyệt; mã và phiên đang xem giữ nguyên.`
        : 'Staff sẽ xem yêu cầu. Khi được duyệt, mã cũ và phiên đang xem ngừng hiệu lực và mã mới được gửi tới email đã duyệt. Tới lúc đó mã hiện tại vẫn dùng được.'}</p>
      {reasons && <label className="rep-field"><span>Lý do</span><select value={asking?.write.reason ?? ''} disabled={requestMutation.isPending} onChange={event => pickReason(event.target.value)}>
        {Object.entries(reasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      {requestMutation.isError && <p className="rep-error-message" role="alert">{requestMessage(requestMutation.error)}</p>}
    </RepConfirmationDialog>
  </section>
  return <section aria-label="Hỗ trợ lời mời" className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-slate-900">Lời mời và email</h2>
      <button className={buttonClass('secondary', 'sm')} disabled={mutation.isPending} onClick={() => void query.refetch()}>Tải lại lời mời</button>
    </div>
    {query.isPending && <p aria-busy="true">Đang tải lời mời…</p>}
    {query.isError && <p role="alert">Không tải được lời mời. Vui lòng thử tải lại.</p>}
    {mutation.isError && <p role="alert" className="mb-3 text-sm text-red-700">{message(mutation.error)}</p>}
    {requestMutation.isError && !asking && <p role="alert" className="mb-3 text-sm text-red-700">{requestMessage(requestMutation.error)}</p>}
    {query.data && !query.isError && <>
      {!query.data.enabled && <p>Hỗ trợ lời mời chưa được bật. Liên hệ quản trị hệ thống.</p>}
      {query.data.canIssue && <button className={buttonClass('primary', 'sm')} disabled={mutation.isPending} onClick={() => choose('issue')}>Cấp và gửi lời mời</button>}
      {query.data.enabled && query.data.items.length === 0 && !query.data.canIssue && <p>Đăng ký này chưa có lời mời được cấp.</p>}
      {summary && <p className="mt-3 text-[13px] text-slate-600">{summary}</p>}
      <div className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200">{query.data.items.map(item => <article key={item.id} className="flex flex-col gap-2 p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{item.displayName} <span className="text-xs text-slate-500">· {item.rowType === 'SHARED_VIEWING' ? 'Điểm xem chung' : 'Cá nhân'}</span></p>
          <p className="break-all text-sm text-slate-600">{item.email}</p>
          <p className="text-[13px] text-slate-600">{item.revokedAt ? 'Đã thu hồi mã' : new Date(item.expiresAt) <= new Date() ? 'Mã đã hết hạn' : 'Mã còn hiệu lực'} · Hạn: {time(item.expiresAt)}</p>
          <p className="text-[13px] font-medium text-slate-700">{statusLabel[item.emailStatus] ?? 'Chưa biết kết quả'}</p>
          <ConsolePresence item={item} />
          {reissueRequestLine(item.reissueRequest) && <p className={`text-[13px] ${item.reissueRequest?.state === 'PENDING' ? 'font-semibold text-[#1d4ed8]' : 'text-slate-600'}`}>{reissueRequestLine(item.reissueRequest)!.text}</p>}
          {resendRequestLine(item.resendRequest) && <p className={`text-[13px] ${item.resendRequest?.state === 'PENDING' ? 'font-semibold text-[#1d4ed8]' : 'text-slate-600'}`}>{resendRequestLine(item.resendRequest)!.text}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button className={buttonClass('secondary', 'sm')} disabled={!item.canSend || mutation.isPending} aria-label={`${actionName.resend} ${item.displayName}`} onClick={() => choose('resend', item)}>{item.resendRequest?.state === 'PENDING' ? 'Duyệt và gửi lại' : 'Gửi lại email'}</button>
          {item.canRejectResendRequest && <button className={buttonClass('secondary', 'sm')} disabled={requestMutation.isPending} aria-label={`Từ chối yêu cầu gửi lại của ${item.displayName}`} onClick={() => ask(item, true, 'resend')}>Từ chối gửi lại</button>}
          <button className={buttonClass('secondary', 'sm')} disabled={!item.canReissue || mutation.isPending} aria-label={`${actionName.reissue} ${item.displayName}`} onClick={() => choose('reissue', item)}>{item.reissueRequest?.state === 'PENDING' ? 'Duyệt và cấp mã mới' : 'Thu hồi và cấp mã mới'}</button>
          {item.canRejectReissueRequest && <button className={buttonClass('secondary', 'sm')} disabled={requestMutation.isPending} aria-label={`Từ chối yêu cầu cấp mã mới của ${item.displayName}`} onClick={() => ask(item, true)}>Từ chối yêu cầu</button>}
          <button className={buttonClass('danger', 'sm')} disabled={!item.canRevoke || mutation.isPending} aria-label={`${actionName.revoke} ${item.displayName}`} onClick={() => choose('revoke', item)}>Thu hồi mã</button>
          {cooldownHint(item, now) && <p className="basis-full text-xs text-muted tabular-nums">{cooldownHint(item, now)}</p>}
        </div>
      </article>)}</div>
      {query.data.items.length > 0 && <p className="mt-3 text-xs text-slate-500">Gửi lại giữ nguyên mã và phiên đang xem. Cấp mã mới ngắt phiên cũ, giữ nguyên hạn. “Đã gửi đi” nghĩa là dịch vụ email đã nhận thư để gửi, chưa xác nhận người nhận đã nhận thư.</p>}
    </>}
    <ConfirmationDialog open={choice !== null} title={dialogTitle(choice?.operation, target)}
      description={choice?.operation === 'issue' ? 'Mỗi dòng đã duyệt sẽ nhận một email riêng gồm lịch, link Tour và mã truy cập.' : choice?.operation === 'resend' ? 'Gửi cùng mã hiện hành tới email đã duyệt; phiên đang xem được giữ nguyên.' : choice?.operation === 'reissue' ? 'Mã và mọi phiên cũ sẽ bị thu hồi ngay. Mã mới giữ nguyên hạn; gửi email lỗi không khôi phục mã cũ.' : 'Mã và mọi phiên đang dùng lời mời này sẽ ngừng hiệu lực. Người nhận sẽ được báo qua email, không kèm mã.'}
      confirmLabel={choice?.operation === 'resend' ? 'Gửi lại' : choice?.operation === 'issue' ? 'Cấp và gửi' : 'Xác nhận thu hồi'}
      withReason={false}
      tone={choice?.operation === 'revoke' || choice?.operation === 'reissue' ? 'danger' : 'default'} busy={mutation.isPending}
      error={mutation.isError ? message(mutation.error) : undefined} onConfirm={submit} onCancel={() => { if (!mutation.isPending) setChoice(null) }} />
    <ConfirmationDialog open={asking !== null} title={askTitle}
      description={asking?.kind === 'resend' ? 'Không gửi email. Người đại diện thấy lý do từ chối ở danh sách lời mời và có thể nhờ lại sau.'
        : 'Mã và phiên đang xem giữ nguyên. Người đại diện thấy lý do từ chối ở danh sách lời mời và có thể gửi yêu cầu khác.'}
      confirmLabel="Từ chối yêu cầu" withReason={false} busy={requestMutation.isPending}
      error={requestMutation.isError ? requestMessage(requestMutation.error) : undefined} onConfirm={submitAsk} onCancel={() => { if (!requestMutation.isPending) setAsking(null) }}>
      <label className="grid gap-1.5 text-[13px] font-medium text-slate-700">Lý do từ chối
        <select className={inputClass} title="" value={asking?.write.reason ?? ''} disabled={requestMutation.isPending} onChange={event => pickReason(event.target.value)}>
          {Object.entries(reasons ?? {}).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </ConfirmationDialog>
  </section>
}
