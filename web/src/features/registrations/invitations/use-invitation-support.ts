import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../../api/client'
import { useAuthStore } from '../../../stores/auth-store'
import { notify } from '../../../components/ui/toast-store'
import { invitationsApi, type InvitationItem, type InvitationWrite, type ReissueRequestWrite, type ResendRequestWrite } from './api'
import { presenceSummary } from './viewer-presence'
import { REJECT_REASONS, REQUEST_REASONS } from './reissue-request'
import { RESEND_REJECT_REASONS } from './resend-request'
import { cooldownRemaining } from './email-cooldown'

/** ADR-0086 new code or ADR-0089 resend: a request to Staff, or Staff turning it down. */
type AskKind = 'reissue' | 'resend'
type AskWrite = { invitationId: string; reject: boolean; requestId: string; expectedRowVersion: string; reason?: string }
const askTitles = { reissue: ['Yêu cầu Staff cấp mã mới cho', 'Từ chối yêu cầu cấp mã mới cho'], resend: ['Nhờ Staff gửi lại email cho', 'Từ chối yêu cầu gửi lại cho'] } as const

/**
 * One registration's invitations and what may be done to them, shared by the Staff review drawer (`InvitationPanel`)
 * and the Representative's page (`RepInvitationPanel`). The two areas draw it with their own components; the reads,
 * idempotency keys, cooldown and dialogs are the same here, so the areas cannot drift apart.
 */
export function useInvitationSupport({ registrationId, rowVersion, tourRowVersion }: { registrationId: string; rowVersion: string; tourRowVersion: string }) {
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
  // ADR-0086/0089: the Representative asks Staff for a new code or, past the resend limit, to resend;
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
  return { query, mutation, requestMutation, summary, now, requests, choice, setChoice, target, choose, submit, asking, setAsking, ask, askTitle, reasons, pickReason, submitAsk }
}
