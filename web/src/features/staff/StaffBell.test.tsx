import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import { StaffBell } from './StaffBell'

const NOTICES = [
  { id: 12, occurredAt: new Date().toISOString(), action: 'POI_TECHNICAL_VERIFIED', resultCode: 'PASS', targetId: 'p-1', subject: 'Thư viện', revisionNumber: 1, robotCode: 'amr-01', actorName: 'Kỹ thuật A' },
  { id: 11, occurredAt: new Date().toISOString(), action: 'ROUTE_TEST_FAILED', resultCode: 'FAIL', targetId: 'r-1', subject: 'Tuyến A', revisionNumber: 2, robotCode: 'amr-01', actorName: 'Kỹ thuật A' },
]

const empty = { success: true, data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } }

const HOUR = 3_600_000
const registration = (over: Record<string, unknown> = {}) => ({ id: 'reg-1', tourId: 'tour-1', tourName: 'Tour sáng', tourScheduledStartAt: new Date(Date.now() + 30 * HOUR).toISOString(),
  tourState: 'SCHEDULED', schoolName: 'THPT A', groupName: 'Lớp 12A', state: 'SUBMITTED', rowCount: 3, representativeName: 'Đại diện A',
  submittedAt: new Date(Date.now() - HOUR).toISOString(), updatedAt: new Date(Date.now() - HOUR).toISOString(), ...over })
type Registrations = { pending?: object[]; closing?: object[]; emails?: object[]; quickTourIds?: string[]; fail?: boolean }
const page = (data: object[]) => ({ success: true, data, pagination: { page: 1, pageSize: 20, totalItems: data.length, totalPages: 1 } })

function stubApi({ toursFail = false, registrations = {} as Registrations } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/staff/notifications') return new Response(JSON.stringify({ success: true, data: NOTICES }), { status: 200 })
    const regs = registrations
    if (regs.fail && (url.pathname.startsWith('/api/staff/manage/registrations') || url.pathname.startsWith('/api/staff/manage/roster-email-change-requests')))
      return new Response(JSON.stringify({ success: false, message: 'down' }), { status: 500 })
    if (url.pathname === '/api/staff/manage/roster-email-change-requests') return new Response(JSON.stringify({ success: true, data: regs.emails ?? [] }), { status: 200 })
    if (url.pathname === '/api/staff/manage/registrations')
      return new Response(JSON.stringify(page((url.searchParams.has('from') ? regs.closing : regs.pending) ?? [])), { status: 200 })
    if (url.pathname === '/api/staff/manage/tours' && url.searchParams.get('size') === '50' && regs.quickTourIds)
      return new Response(JSON.stringify(page(regs.quickTourIds.map(id => ({ id, isShortNotice: true })))), { status: 200 })
    if (toursFail) return new Response(JSON.stringify({ success: false, message: 'down' }), { status: 500 })
    return new Response(JSON.stringify(empty), { status: 200 })
  }))
}

function renderBell() {
  useAuthStore.getState().setAuth('test-token', { userId: 'bell-user', username: 'staff', role: 'Staff' })
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><StaffBell /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => localStorage.clear())
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('StaffBell', () => {
  it('counts unread Technical Staff notices and links each to what it is about', async () => {
    stubApi()
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 2 thông báo chưa đọc' })
    fireEvent.click(bell)
    const panel = screen.getByRole('region', { name: 'Bảng thông báo' })
    expect(within(panel).getByRole('link', { name: /POI "Thư viện" \(bản 1\) đã được duyệt/ })).toHaveAttribute('href', '/staff/manage/pois/p-1')
    expect(within(panel).getByRole('link', { name: /Tuyến "Tuyến A" \(bản 2\) chạy thử không đạt/ })).toHaveAttribute('href', '/staff/manage/routes/r-1')
    expect(within(panel).getByRole('heading', { name: 'Từ Kỹ thuật' })).toBeInTheDocument()
    expect(within(panel).queryByText(/Technical Staff/)).not.toBeInTheDocument()
    expect(await within(panel).findByText('Không có việc cần chú ý.')).toBeInTheDocument()
  })

  it('clears the count once opened, keeps what was new marked while open, and remembers it', async () => {
    stubApi()
    const { unmount } = renderBell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 2 thông báo chưa đọc' }))
    // Opening is seeing: the count is gone at once.
    expect(screen.getByRole('button', { name: 'Thông báo' })).toBeInTheDocument()
    const panel = screen.getByRole('region', { name: 'Bảng thông báo' })
    // What was new is still marked while the panel is open.
    expect(within(panel).getAllByText('Chưa đọc:', { exact: false })).toHaveLength(2)
    expect(within(panel).queryByRole('button', { name: /Đánh dấu đã đọc/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }))
    expect(within(screen.getByRole('region', { name: 'Bảng thông báo' })).queryByText('Chưa đọc:', { exact: false })).not.toBeInTheDocument()
    unmount()

    renderBell()
    // Seen survives a reload: the bell comes back without a count.
    await screen.findByRole('button', { name: 'Thông báo' })
    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }))
    expect(await screen.findByRole('link', { name: /POI "Thư viện"/ })).toBeInTheDocument()
    expect(screen.queryByText('Chưa đọc:', { exact: false })).not.toBeInTheDocument()
  })

  it('clears read Technical notices off the panel for good, and only once they are no longer new', async () => {
    stubApi()
    const { unmount } = renderBell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 2 thông báo chưa đọc' }))
    // Still marked new while this first look is open: nothing to clear yet.
    expect(within(screen.getByRole('region', { name: 'Bảng thông báo' })).queryByRole('button', { name: /Xóa đã đọc/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }))
    const panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    fireEvent.click(panel.getByRole('button', { name: 'Xóa đã đọc (2)' }))
    expect(panel.queryByRole('link', { name: /POI "Thư viện"/ })).not.toBeInTheDocument()
    expect(panel.getByText('Đã xóa hết thông báo đã đọc.')).toBeInTheDocument()
    expect(panel.queryByRole('button', { name: /Xóa đã đọc/ })).not.toBeInTheDocument()
    unmount()

    renderBell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo' }))
    expect(await screen.findByText('Đã xóa hết thông báo đã đọc.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Tuyến "Tuyến A"/ })).not.toBeInTheDocument()
  })

  it('never says "nothing to do" when the Tours could not be read', async () => {
    stubApi({ toursFail: true })
    renderBell()
    fireEvent.click(await screen.findByRole('button', { name: /thông báo chưa đọc/ }))
    expect(await screen.findByText(/Không đọc được danh sách Tour/)).toBeInTheDocument()
    expect(screen.queryByText('Không có việc cần chú ý.')).not.toBeInTheDocument()
  })
  it('lists the group-registration work Staff decides, counts it, and links each row to it', async () => {
    stubApi({ registrations: {
      pending: [registration()],
      closing: [registration({ id: 'reg-close', groupName: 'Lớp 11B', tourScheduledStartAt: new Date(Date.now() + 26 * HOUR).toISOString() })],
      emails: [{ id: 'e1', registrationId: 'reg-mail', rowNumber: 2, currentEmail: 'cu@example.com', proposedEmail: 'moi@example.com',
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 20 * HOUR).toISOString(), canReview: true }],
    } })
    renderBell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 3 việc về đăng ký đoàn, 1 cần xử lý ngay, 2 thông báo chưa đọc' })
    fireEvent.click(bell)
    const panel = screen.getByRole('region', { name: 'Bảng thông báo' })
    expect(within(panel).getByRole('heading', { name: /Đăng ký đoàn/ })).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: /Một đăng ký sắp hết hạn duyệt/ })).toHaveAttribute('href', '/staff/manage/registrations/pending?review=reg-close')
    expect(within(panel).getByRole('link', { name: /Một yêu cầu đổi email chờ duyệt/ })).toHaveAttribute('href', '/staff/manage/registrations/pending?review=reg-mail')
    expect(within(panel).getByRole('link', { name: /Một đăng ký chờ duyệt/ })).toHaveAttribute('href', '/staff/manage/registrations/pending?sort=-submittedAt')
    expect(within(panel).getByText(/Mới nhất: Lớp 12A \(THPT A\)/)).toBeInTheDocument()
  })

  it('does not warn about a review close for a quick Tour, which has none', async () => {
    stubApi({ registrations: { closing: [registration()], quickTourIds: ['tour-1'] } })
    renderBell()
    fireEvent.click(await screen.findByRole('button', { name: /thông báo chưa đọc/ }))
    expect(await screen.findByText('Không có đăng ký hay yêu cầu nào chờ duyệt.')).toBeInTheDocument()
    expect(screen.queryByText(/sắp hết hạn duyệt/)).not.toBeInTheDocument()
  })

  it('never says "nothing to review" when the registrations could not be read', async () => {
    stubApi({ registrations: { fail: true } })
    renderBell()
    fireEvent.click(await screen.findByRole('button', { name: /thông báo chưa đọc/ }))
    expect(await screen.findByText(/Không đọc được đăng ký đoàn/)).toBeInTheDocument()
    expect(screen.queryByText('Không có đăng ký hay yêu cầu nào chờ duyệt.')).not.toBeInTheDocument()
  })
})
