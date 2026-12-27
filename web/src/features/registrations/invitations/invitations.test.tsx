import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../../stores/auth-store'
import { useToastStore } from '../../../components/ui/toast-store'
import { InvitationPanel as ConsoleInvitationPanel } from './InvitationPanel'
import { RepInvitationPanel } from '../../representative/components/RepInvitationPanel'
import { StudentInvitationPage } from '../../student/invitation/StudentInvitationPage'
import type { InvitationDetails } from './api'
import { presenceSummary, time, viewerPresence } from './viewer-presence'
import { resendRequestLine } from './resend-request'
import { cooldownHint, cooldownRemaining } from './email-cooldown'

let client: QueryClient
const initial: InvitationDetails = { enabled: true, canIssue: false, items: [{
  id: 'invite', rowNumber: 2, rowType: 'SHARED_VIEWING', displayName: 'Phòng A', email: 'room@example.test',
  rowVersion: 'AAAAAAAAAAE=', accessVersion: 1, expiresAt: '2026-10-30T00:00:00Z', revokedAt: null,
  emailStatus: 'UNKNOWN', lastEmailAt: '2026-10-10T00:00:00Z', canSend: true, canReissue: true, canRevoke: true,
}] }
function response(data: unknown, status = 200) { return new Response(JSON.stringify({ success: status === 200, data }), { status }) }
/** Both areas draw one hook (`useInvitationSupport`), so the same cases run against each view. */
function InvitationPanel({ variant = 'console', ...props }: Parameters<typeof ConsoleInvitationPanel>[0] & { variant?: 'console' | 'representative' }) {
  return variant === 'representative' ? <RepInvitationPanel {...props} /> : <ConsoleInvitationPanel {...props} />
}
function mount(element: React.ReactNode) { return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>) }
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } })
  useAuthStore.getState().setAuth('owner-token', { userId: 'rep', username: 'representative', role: 'Representative' })
})
afterEach(() => { client.clear(); useAuthStore.getState().logout(); vi.unstubAllGlobals() })

it('shows truthful email status and keeps the request ID when retrying an uncertain write', async () => {
  const writes: Record<string, unknown>[] = []
  const fetch = vi.fn(async (_input: string, options?: RequestInit) => {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer owner-token')
    if (options?.method === 'POST') {
      writes.push(JSON.parse(options.body as string))
      if (writes.length === 1) throw new TypeError('connection lost after commit')
      return response(null)
    }
    return response(initial)
  })
  vi.stubGlobal('fetch', fetch)
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  expect(await screen.findByText('Chưa biết kết quả')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Gửi lại email cho Phòng A' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(dialog).getByText(/giữ nguyên/i)).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi lại' }))
  await waitFor(() => expect(writes).toHaveLength(1))
  await screen.findAllByText(/Không xác nhận được kết quả/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi lại' }))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[0]).toEqual(writes[1])
  expect(writes[0].expectedRowVersion).toBe('AAAAAAAAAAE=')
  expect(JSON.stringify(writes)).not.toContain('room@example.test')
  await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Đã lưu thao tác'))
})

it('lays a Staff invitation row out by the panel width, keeping room for the name and email beside the buttons', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  const email = await screen.findByText('room@example.test')
  const row = email.closest('article')!
  // The panel sits in the review drawer, far narrower than the window: a window breakpoint once put the row side by
  // side there and squeezed the name and email to one letter per line.
  expect(row.parentElement).toHaveClass('@container')
  expect(row.className).toContain('@3xl:flex-row')
  expect(row.className).not.toMatch(/(^|\s)lg:flex-row/)
  expect(email.parentElement).toHaveClass('min-w-0', 'flex-1')
  const buttons = within(row).getByRole('button', { name: 'Gửi lại email cho Phòng A' }).parentElement!
  expect(buttons).not.toHaveClass('shrink-0')
  expect(buttons.className).toContain('@3xl:max-w-[50%]')
})

it('confirms that reissue closes old sessions and never restores the code after email failure', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Thu hồi và cấp mã mới cho Phòng A' }))
  expect(within(screen.getByRole('dialog')).getByText(/gửi email lỗi không khôi phục mã cũ/i)).toBeInTheDocument()
})

it('uses only an access code for Student entry and never refreshes/logs out an account on invalid Student access', async () => {
  const calls: { path: string; options?: RequestInit }[] = []
  let joined = false
  vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
    calls.push({ path, options })
    expect(new Headers(options?.headers).get('Authorization')).toBeNull()
    expect(options?.credentials).toBe('include')
    if (path.endsWith('/join')) { joined = true; return response({ tourId: 'tour', tourName: 'Tour được mời', tourState: 'SCHEDULED', scheduledStartAt: '2026-10-20T02:00:00Z', invitationExpiresAt: '2026-10-21T02:00:00Z', rowType: 'SHARED_VIEWING', hasFallbackVideo: false }) }
    return response(null, 401)
  }))
  mount(<StudentInvitationPage tourId="tour" />)
  const input = await screen.findByRole('textbox', { name: 'Mã truy cập' })
  expect(screen.queryByLabelText(/Email|Họ tên|Lớp|Mã đoàn/)).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: 'ABCDE-FGHIJ-KLMNO-PQRST' } })
  fireEvent.click(screen.getByRole('button', { name: 'Vào Tour' }))
  expect(await screen.findByText('Bạn đã vào phòng chờ')).toBeInTheDocument()
  expect(joined).toBe(true)
  const body = JSON.parse(calls.find(c => c.path.endsWith('/join'))!.options!.body as string)
  expect(body).toEqual({ accessCode: 'ABCDE-FGHIJ-KLMNO-PQRST' })
  expect(calls.some(c => c.path.includes('/api/auth/'))).toBe(false)
  expect(calls.every(c => !c.path.includes('ABCDE'))).toBe(true)
  expect(useAuthStore.getState().accessToken).toBe('owner-token')
  await act(async () => { client.clear() })
})

const base = initial.items[0]
const withPresence: InvitationDetails = { enabled: true, canIssue: false, items: [
  { ...base, id: 'a', displayName: 'Em An', viewerPresence: 'CONNECTED', firstEnteredAt: '2026-10-20T02:00:00Z', lastSeenAt: '2026-10-20T02:30:00Z', sessionExpiresAt: '2026-10-20T02:40:00Z' },
  { ...base, id: 'b', displayName: 'Em Bình', viewerPresence: 'DISCONNECTED', firstEnteredAt: '2026-10-20T02:01:00Z', lastSeenAt: '2026-10-20T02:10:00Z', sessionExpiresAt: '2026-10-20T02:20:00Z' },
  { ...base, id: 'c', displayName: 'Em Chi', viewerPresence: 'LEFT', firstEnteredAt: '2026-10-20T02:02:00Z', lastSeenAt: '2026-10-20T02:15:00Z', sessionExpiresAt: null },
  { ...base, id: 'd', displayName: 'Em Dũng', viewerPresence: 'NOT_ENTERED', firstEnteredAt: null, lastSeenAt: null, sessionExpiresAt: null },
  { ...base, id: 'e', displayName: 'Em Én', viewerPresence: 'NOT_ENTERED', firstEnteredAt: null, lastSeenAt: null, sessionExpiresAt: null },
] }
const rowOf = (name: string, variant: 'console' | 'representative') =>
  screen.getByText(name).closest(variant === 'console' ? 'article' : 'tr') as HTMLElement

it.each(['console', 'representative'] as const)('shows viewer presence for each invitation in the %s variant', async variant => {
  vi.stubGlobal('fetch', vi.fn(async () => response(withPresence)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant={variant} />)
  expect(await screen.findByText('1 đang xem · 1 mất kết nối · 1 đã rời · 2 chưa vào')).toBeInTheDocument()
  if (variant === 'representative') expect(screen.getByRole('columnheader', { name: 'Người xem' })).toBeInTheDocument()

  const connected = within(rowOf('Em An', variant))
  expect(connected.getByText('Đang xem')).toBeInTheDocument()
  expect(connected.getByText(`Vào lần đầu ${time('2026-10-20T02:00:00Z')}`)).toBeInTheDocument()

  const disconnected = within(rowOf('Em Bình', variant))
  expect(disconnected.getByText(`Mất kết nối · lần cuối ${time('2026-10-20T02:10:00Z')}`)).toBeInTheDocument()
  // ADR-0083: only Staff can reissue, so the Representative is not told to issue a new code.
  if (variant === 'console') expect(disconnected.getByText(`Cấp mã mới để vào lại ngay, hoặc đợi tới ${time('2026-10-20T02:20:00Z')}.`)).toBeInTheDocument()
  else expect(disconnected.queryByText(/Cấp mã mới để vào/)).not.toBeInTheDocument()

  const left = within(rowOf('Em Chi', variant))
  expect(left.getByText(`Đã rời · lần cuối ${time('2026-10-20T02:15:00Z')}`)).toBeInTheDocument()
  expect(left.queryByText(/Cấp mã mới để vào/)).not.toBeInTheDocument()

  const notEntered = within(rowOf('Em Dũng', variant))
  expect(notEntered.getByText('Chưa vào')).toBeInTheDocument()
  expect(notEntered.queryByText(/Vào lần đầu/)).not.toBeInTheDocument()

  if (variant === 'representative') {
    expect(connected.getByText('Đang xem')).toHaveClass('rep-badge--ok')
    expect(disconnected.getByText(/Mất kết nối/)).toHaveClass('rep-badge--warn')
    expect(left.getByText(/Đã rời/)).toHaveClass('rep-badge--muted')
    expect(notEntered.getByText('Chưa vào')).toHaveClass('rep-badge--muted')
    expect(disconnected.getByText(/Mất kết nối/).closest('td')).toHaveAttribute('data-label', 'Người xem')
  }
  // The support actions are unchanged by presence.
  if (variant === 'console') expect(within(rowOf('Em Bình', variant)).getByRole('button', { name: 'Thu hồi và cấp mã mới cho Em Bình' })).toBeEnabled()
  else expect(within(rowOf('Em Bình', variant)).getByRole('button', { name: 'Gửi lại email cho Em Bình' })).toBeInTheDocument()
})

it.each(['console', 'representative'] as const)('leaves out viewer presence when an older backend omits it (%s)', async variant => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant={variant} />)
  expect(await screen.findByText('Phòng A')).toBeInTheDocument()
  expect(screen.queryByText(/Người xem/)).not.toBeInTheDocument()
  expect(screen.queryByText(/đang xem ·/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Gửi lại email cho Phòng A' })).toBeEnabled()
})

it('keeps a resend primary in the representative dialog', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  for (const [button, confirm, kind] of [
    ['Gửi lại email cho Phòng A', 'Gửi lại', 'rep-btn--primary'],
  ]) {
    fireEvent.click(await screen.findByRole('button', { name: button }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByRole('button', { name: confirm })).toHaveClass(kind)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quay lại' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  }
})

it('lets a Representative only resend and points revoke or reissue to Staff (ADR-0083)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByRole('button', { name: 'Gửi lại email cho Phòng A' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Thu hồi và cấp mã mới cho Phòng A' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Thu hồi mã của Phòng A' })).not.toBeInTheDocument()
  expect(screen.queryByText('Thao tác khác')).not.toBeInTheDocument()
  expect(screen.getByText('Mã bị lộ hoặc cần chặn một người xem? Liên hệ Staff để thu hồi hoặc cấp mã mới.')).toBeInTheDocument()
})

it('labels an accepted email as sent, not received', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response({ ...initial, items: [{ ...initial.items[0], emailStatus: 'ACCEPTED' }] })))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByText('Đã gửi đi (chưa biết đã nhận)')).toBeInTheDocument()
})

it.each(['console', 'representative'] as const)('keeps the row actions usable while the list refreshes in the background (%s)', async variant => {
  let release!: (value: Response) => void
  let calls = 0
  vi.stubGlobal('fetch', vi.fn(async () => ++calls === 1 ? response(initial) : new Promise<Response>(done => { release = done })))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant={variant} />)
  const resend = await screen.findByRole('button', { name: 'Gửi lại email cho Phòng A' })
  act(() => { void client.refetchQueries() })
  await waitFor(() => expect(calls).toBe(2))
  expect(client.isFetching()).toBeGreaterThan(0)
  expect(resend).toBeEnabled()
  if (variant === 'console') expect(screen.getByRole('button', { name: 'Thu hồi mã của Phòng A' })).toBeEnabled()
  await act(async () => { release(response(initial)) })
})

it('offers no new-code hint for a disconnected viewer when reissue is not allowed', () => {
  const disconnected = withPresence.items[1]
  expect(viewerPresence({ ...disconnected, canReissue: true })?.hint).toBe(`Cấp mã mới để vào lại ngay, hoặc đợi tới ${time('2026-10-20T02:20:00Z')}.`)
  const view = viewerPresence({ ...disconnected, canReissue: false })
  expect(view?.state).toBe('DISCONNECTED')
  expect(view?.hint).toBeUndefined()
})

it.each(['console', 'representative'] as const)('names the row and its email in each per-row dialog (%s)', async variant => {
  vi.stubGlobal('fetch', vi.fn(async () => response(initial)))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant={variant} />)
  for (const [button, title] of [
    ['Gửi lại email cho Phòng A', 'Gửi lại email cho Phòng A (room@example.test)?'],
    ...(variant === 'console' ? [
      ['Thu hồi và cấp mã mới cho Phòng A', 'Thu hồi và cấp mã mới cho Phòng A (room@example.test)?'],
      ['Thu hồi mã của Phòng A', 'Thu hồi mã của Phòng A (room@example.test)?'],
    ] : []),
  ]) {
    fireEvent.click(await screen.findByRole('button', { name: button }))
    const role = variant === 'representative' ? 'alertdialog' : 'dialog'
    const dialog = screen.getByRole(role, { name: title })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quay lại' }))
    await waitFor(() => expect(screen.queryByRole(role)).not.toBeInTheDocument())
  }
})

it('counts every invitation in the presence summary, left viewers included', () => {
  expect(presenceSummary(withPresence.items)).toBe('1 đang xem · 1 mất kết nối · 1 đã rời · 2 chưa vào')
  const three = [withPresence.items[0], withPresence.items[2], withPresence.items[3]]
  const counts = presenceSummary(three)!.match(/[0-9]+/g)!.map(Number)
  expect(counts.reduce((a, b) => a + b, 0)).toBe(three.length)
})

it('formats invitation times as Vietnam date then hour and minute, without seconds', () => {
  expect(time('2026-11-22T01:15:00Z')).toBe('22/11/2026 08:15')
  expect(time('2026-11-21T17:05:59Z')).toBe('22/11/2026 00:05')
})

const requestable: InvitationDetails = { ...initial, items: [{ ...initial.items[0], canReissue: false, canRevoke: false,
  reissueRequest: null, canRequestReissue: true, canRejectReissueRequest: false }] }
function writer(details: () => InvitationDetails) {
  const posts: { path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
    if (options?.method === 'POST') { posts.push({ path, body: JSON.parse(options.body as string) }); return response(null) }
    return response(details())
  }))
  return posts
}

it('lets a Representative ask Staff for a new code with a listed reason, never reissuing it (ADR-0086)', async () => {
  const posts = writer(() => requestable)
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu cấp mã mới cho Phòng A' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(/Tới lúc đó mã hiện tại vẫn dùng được/)).toBeInTheDocument()
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Lý do' }), { target: { value: 'DEVICE_CONFLICT' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi yêu cầu' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0].path).toMatch(/\/api\/registrations\/group\/invitations\/invite\/reissue-request$/)
  expect(posts[0].body).toMatchObject({ reason: 'DEVICE_CONFLICT', expectedRowVersion: 'AAAAAAAAAAE=' })
  expect(posts[0].body.requestId).toEqual(expect.any(String))
  await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Đã gửi yêu cầu cho Staff'))
  expect(screen.queryByRole('button', { name: 'Thu hồi và cấp mã mới cho Phòng A' })).not.toBeInTheDocument()
  expect(screen.getByText(/Bấm “Yêu cầu cấp mã mới”: Staff duyệt/)).toBeInTheDocument()
})

it('shows a pending request to the Representative and disables a second one', async () => {
  writer(() => ({ ...requestable, items: [{ ...requestable.items[0], canRequestReissue: false,
    reissueRequest: { state: 'PENDING', reason: 'CODE_LEAKED', requestedAt: '2026-10-12T03:00:00Z', decidedAt: null, rejectReason: null } }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByRole('button', { name: 'Yêu cầu cấp mã mới cho Phòng A' })).toBeDisabled()
  expect(screen.getByText(/Yêu cầu cấp mã mới \(Mã bị lộ\).*đang chờ Staff duyệt\./)).toBeInTheDocument()
})

it('shows a rejection with its reason', async () => {
  writer(() => ({ ...requestable, items: [{ ...requestable.items[0],
    reissueRequest: { state: 'REJECTED', reason: 'OTHER', requestedAt: '2026-10-12T03:00:00Z', decidedAt: '2026-10-12T04:00:00Z', rejectReason: 'CODE_STILL_VALID' } }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByText(/Staff từ chối \(Mã hiện tại vẫn dùng được\)\./)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Yêu cầu cấp mã mới cho Phòng A' })).toBeEnabled()
})

it('lets Staff approve a pending request by reissuing, or reject it with a listed reason', async () => {
  useAuthStore.getState().setAuth('staff-token', { userId: 'staff', username: 'staff', role: 'Staff' })
  const posts = writer(() => ({ ...initial, items: [{ ...initial.items[0], canRequestReissue: false, canRejectReissueRequest: true,
    reissueRequest: { state: 'PENDING', reason: 'CODE_NOT_WORKING', requestedAt: '2026-10-12T03:00:00Z', decidedAt: null, rejectReason: null } }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  expect(await screen.findByRole('button', { name: 'Thu hồi và cấp mã mới cho Phòng A' })).toHaveTextContent('Duyệt và cấp mã mới')
  expect(screen.getByText(/Người nhận không dùng được mã.*đang chờ Staff duyệt/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối yêu cầu cấp mã mới của Phòng A' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Lý do từ chối' }), { target: { value: 'STAFF_WILL_CONTACT' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Từ chối yêu cầu' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0].path).toMatch(/\/invitations\/invite\/reissue-request\/reject$/)
  expect(posts[0].body).toMatchObject({ reason: 'STAFF_WILL_CONTACT' })
  await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Đã từ chối yêu cầu cấp mã mới'))
})

const limited: InvitationDetails = { ...initial, items: [{ ...initial.items[0], canSend: false, canReissue: false, canRevoke: false,
  resendRequest: null, resendsLeft: 0, resendLimitResetAt: '2026-10-13T03:00:00Z', canRequestResend: true, canRejectResendRequest: false }] }

it('shows the Representative how many own resends are left (ADR-0089)', async () => {
  writer(() => ({ ...limited, items: [{ ...limited.items[0], canSend: true, resendsLeft: 2, resendLimitResetAt: null, canRequestResend: false }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByRole('button', { name: 'Gửi lại email cho Phòng A' })).toBeEnabled()
  expect(screen.getByText('Còn 2/3 lần tự gửi lại trong 24 giờ.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nhờ Staff gửi lại email cho Phòng A' })).not.toBeInTheDocument()
})

it('past the limit, swaps resend for asking Staff, with no reason to pick', async () => {
  const posts = writer(() => limited)
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Nhờ Staff gửi lại email cho Phòng A' }))
  expect(screen.queryByRole('button', { name: 'Gửi lại email cho Phòng A' })).not.toBeInTheDocument()
  expect(screen.getByText('Đã dùng hết 3 lần tự gửi lại trong 24 giờ; tự gửi lại được từ 13/10/2026 10:00.')).toBeInTheDocument()
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi yêu cầu' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0].path).toMatch(/\/api\/registrations\/group\/invitations\/invite\/resend-request$/)
  expect(posts[0].body).toMatchObject({ expectedRowVersion: 'AAAAAAAAAAE=' })
  expect(posts[0].body.reason).toBeUndefined()
  await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Đã nhờ Staff gửi lại'))
})

it('keeps the ask button disabled while a resend request is pending', async () => {
  writer(() => ({ ...limited, items: [{ ...limited.items[0], canRequestResend: false,
    resendRequest: { state: 'PENDING', requestedAt: '2026-10-12T03:00:00Z', decidedAt: null, rejectReason: null } }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByRole('button', { name: 'Nhờ Staff gửi lại email cho Phòng A' })).toBeDisabled()
  expect(screen.getByText('Nhờ Staff gửi lại email lúc 12/10/2026 10:00: đang chờ Staff gửi.')).toBeInTheDocument()
})

it('explains a refused fourth resend instead of a generic conflict', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_path: string, options?: RequestInit) => options?.method === 'POST'
    ? new Response(JSON.stringify({ success: false, message: 'limit', errors: { code: 'RESEND_LIMIT_REACHED' } }), { status: 409, headers: { 'Content-Type': 'application/json' } })
    : response({ ...limited, items: [{ ...limited.items[0], canSend: true, resendsLeft: 1, canRequestResend: false }] })))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại email cho Phòng A' }))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Gửi lại' }))
  expect(await screen.findByText(/Bạn đã tự gửi lại 3 lần trong 24 giờ.*Nhờ Staff gửi lại/)).toBeInTheDocument()
})

it('lets Staff approve a resend request by resending, or reject it with a listed reason', async () => {
  useAuthStore.getState().setAuth('staff-token', { userId: 'staff', username: 'staff', role: 'Staff' })
  const posts = writer(() => ({ ...initial, items: [{ ...initial.items[0], resendsLeft: null, canRequestResend: false, canRejectResendRequest: true,
    resendRequest: { state: 'PENDING', requestedAt: '2026-10-12T03:00:00Z', decidedAt: null, rejectReason: null } }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  expect(await screen.findByRole('button', { name: 'Gửi lại email cho Phòng A' })).toHaveTextContent('Duyệt và gửi lại')
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối yêu cầu gửi lại của Phòng A' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Lý do từ chối' }), { target: { value: 'STAFF_WILL_CONTACT' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Từ chối yêu cầu' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0].path).toMatch(/\/invitations\/invite\/resend-request\/reject$/)
  expect(posts[0].body).toMatchObject({ reason: 'STAFF_WILL_CONTACT' })
  await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Đã từ chối yêu cầu gửi lại'))
})

it('words every resend request state on one line', () => {
  const asked = { requestedAt: '2026-10-12T03:00:00Z', decidedAt: '2026-10-12T04:00:00Z', rejectReason: null }
  expect(resendRequestLine({ ...asked, state: 'ACCEPTED' })?.text).toMatch(/Staff đã gửi lại lúc 12\/10\/2026 11:00\.$/)
  expect(resendRequestLine({ ...asked, state: 'REJECTED', rejectReason: 'ALREADY_SENT' })?.text).toMatch(/Staff từ chối \(Email đã gửi, nhờ người nhận kiểm tra cả thư rác\)\.$/)
  expect(resendRequestLine({ ...asked, state: 'WITHDRAWN' })?.text).toMatch(/Đại diện đã tự gửi lại\.$/)
  expect(resendRequestLine({ ...asked, state: 'RESOLVED' })?.text).toMatch(/mã đã được đổi/)
  expect(resendRequestLine(null)).toBeNull()
})

it('explains the email cooldown with seconds left and names only the actions it disables', () => {
  const now = Date.parse('2026-12-04T03:00:00Z')
  const queued = { ...initial.items[0], lastEmailAt: '2026-12-04T02:59:20Z', canSend: false, canReissue: false }
  expect(cooldownRemaining(queued.lastEmailAt, now)).toBe(20)
  expect(cooldownHint(queued, now)).toBe('Gửi lại email và cấp mã mới mở lại sau 20 giây (mỗi người nhận cách nhau ít nhất 1 phút).')
  expect(cooldownHint({ ...queued, revokedAt: '2026-12-04T02:59:20Z' }, now)).toMatch(/^Cấp mã mới mở lại sau 20 giây/)
  expect(cooldownHint(queued, now + 20_000)).toBeNull()
  expect(cooldownHint({ ...queued, lastEmailAt: null }, now)).toBeNull()
  // The backend already allows both actions: nothing to explain.
  expect(cooldownHint({ ...queued, canSend: true, canReissue: true }, now)).toBeNull()
  // A browser clock behind the server never shows more than the one-minute cooldown.
  expect(cooldownRemaining('2026-12-04T03:05:00Z', now)).toBe(60)
})

it('shows the cooldown under the disabled buttons right after approval and reloads when it ends', async () => {
  const justQueued = { ...initial, items: [{ ...initial.items[0], emailStatus: 'PENDING' as const,
    lastEmailAt: new Date(Date.now() - 59_000).toISOString(), canSend: false, canReissue: false }] }
  const fetch = vi.fn(async () => response(fetch.mock.calls.length > 1 ? { ...justQueued, items: [{ ...justQueued.items[0], canSend: true, canReissue: true }] } : justQueued))
  vi.stubGlobal('fetch', fetch)
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" />)
  expect(await screen.findByText(/Gửi lại email và cấp mã mới mở lại sau [12] giây/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Gửi lại email cho Phòng A' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Thu hồi mã của Phòng A' })).toBeEnabled()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gửi lại email cho Phòng A' })).toBeEnabled(), { timeout: 4000 })
  expect(screen.queryByText(/mở lại sau/)).not.toBeInTheDocument()
})

it('past the resend limit, shows when own resends reopen instead of the one-minute countdown', async () => {
  writer(() => ({ ...limited, items: [{ ...limited.items[0], lastEmailAt: new Date(Date.now() - 10_000).toISOString() }] }))
  mount(<InvitationPanel registrationId="group" rowVersion="AAAAAAAAAAE=" tourRowVersion="AAAAAAAAAAI=" variant="representative" />)
  expect(await screen.findByText(/Đã dùng hết 3 lần tự gửi lại/)).toBeInTheDocument()
  expect(screen.queryByText(/mở lại sau/)).not.toBeInTheDocument()
})
