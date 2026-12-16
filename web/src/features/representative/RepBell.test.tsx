import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import RepresentativeShell from './RepresentativeShell'
import { useAuthStore } from '../../stores/auth-store'
import { notify, useToastStore } from '../../components/ui/toast-store'
import type { RegistrationSummary } from './api/types'

const past = new Date(Date.now() - 3_600_000).toISOString()
const later = new Date(Date.now() + 14 * 24 * 3_600_000).toISOString()
const row = (over: Partial<RegistrationSummary>): RegistrationSummary => ({
  id: 'r1', tourId: 't1', tourName: 'Buổi A', tourScheduledStartAt: later, tourState: 'SCHEDULED',
  schoolName: 'THPT X', groupName: 'Lớp 12A1', state: 'SUBMITTED', rowCount: 30, submittedAt: past, updatedAt: past, ...over,
})
const ROWS = [row({ id: 'rejected', state: 'REJECTED' }), row({ id: 'approved', state: 'APPROVED', groupName: 'Lớp 12A2' })]
let DECISIONS: object[] = []
const decision = (over: Record<string, unknown>) => ({ id: 1, occurredAt: new Date().toISOString(), action: 'INVITATION_REISSUE_REQUEST_DECIDED',
  resultCode: 'ACCEPTED', registrationId: 'approved', tourName: 'Buổi A', tourScheduledStartAt: later, groupName: 'Lớp 12A2', rowName: 'Nguyễn An', reason: null, ...over })

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/dai-dien']}><Routes>
    <Route path="/dai-dien" element={<RepresentativeShell />}><Route index element={<p>Trang chủ đại diện</p>} /></Route>
  </Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  DECISIONS = []
  useToastStore.setState({ toasts: [] })
  useAuthStore.getState().setAuth('test-token', { userId: 'rep-bell', username: 'daidien', role: 'Representative' })
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'https://api.example.test')
    if (url.pathname === '/api/representative/registrations')
      return new Response(JSON.stringify({ success: true, data: ROWS, pagination: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 } }), { status: 200 })
    if (url.pathname === '/api/representative/notifications') return new Response(JSON.stringify({ success: true, data: DECISIONS }), { status: 200 })
    return new Response(JSON.stringify({ success: true, data: null }), { status: 200 })
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('RepBell', () => {
  it('draws the same bell as the consoles: unread count, one heading, opened means seen, and a way to the full list', async () => {
    renderShell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 2 chưa đọc' }))
    const panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    expect(panel.getByRole('heading', { name: 'Thông báo' })).toBeInTheDocument()
    expect(panel.getAllByText('Chưa đọc:', { exact: false })).toHaveLength(2)
    expect(panel.getByRole('link', { name: /Đơn đăng ký bị từ chối/ })).toHaveAttribute('href', '/dai-dien/dang-ky/rejected')
    expect(panel.getByRole('link', { name: 'Xem tất cả đơn đăng ký' })).toHaveAttribute('href', '/dai-dien/dang-ky')

    // Opening the bell marks what it shows as seen, as on the Staff bell; the rows stay highlighted until it closes.
    expect(panel.queryByRole('button', { name: /Đánh dấu đã đọc/ })).not.toBeInTheDocument()
    const bell = screen.getByRole('button', { name: 'Thông báo' })
    fireEvent.click(bell)
    fireEvent.click(bell)
    const reopened = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    expect(reopened.queryByText('Chưa đọc:', { exact: false })).not.toBeInTheDocument()
    expect(reopened.getByRole('button', { name: 'Xóa đã đọc (2)' })).toBeInTheDocument()
  })

  it('hears what Staff decided on the Representative requests, newest first, and links to the registration', async () => {
    DECISIONS = [
      decision({ id: 3, resultCode: 'REJECTED', reason: 'STAFF_WILL_CONTACT' }),
      decision({ id: 2, action: 'ROSTER_EMAIL_CHANGE_ACCEPTED', resultCode: 'SUCCESS', occurredAt: new Date(Date.now() - 60_000).toISOString() }),
      decision({ id: 1, action: 'SOMETHING_NEW', resultCode: 'OK' }),
    ]
    renderShell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 4 chưa đọc' })
    // A rejection is urgent: the pill is red until the bell is opened.
    expect(bell.querySelector('span.bg-\\[\\#dc2626\\]')).not.toBeNull()
    fireEvent.click(bell)
    const panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    const rejected = panel.getByRole('link', { name: /Yêu cầu cấp mã mới bị từ chối/ })
    expect(rejected).toHaveAttribute('href', '/dai-dien/dang-ky/approved')
    expect(rejected).toHaveTextContent('Lời mời của Nguyễn An: Staff sẽ liên hệ trao đổi.')
    expect(rejected).toHaveTextContent('Buổi A, Lớp 12A2')
    expect(panel.getByRole('link', { name: /Yêu cầu đổi email được chấp nhận/ })).toBeInTheDocument()
    // A Staff action this screen does not know is left out, not shown as a code.
    expect(panel.queryByText(/SOMETHING_NEW/)).not.toBeInTheDocument()
    const titles = panel.getAllByRole('link').map((link) => link.textContent ?? '')
    expect(titles.findIndex((t) => t.includes('Yêu cầu cấp mã mới bị từ chối'))).toBeLessThan(titles.findIndex((t) => t.includes('đổi email')))
  })

  it('clears read notices off the panel for good, while new ones keep coming', async () => {
    DECISIONS = [decision({ id: 5 })]
    const first = renderShell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 3 chưa đọc' })
    fireEvent.click(bell)
    let panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    // Just-seen notices are not offered for clearing until the bell has been closed once.
    expect(panel.queryByRole('button', { name: /Xóa đã đọc/ })).not.toBeInTheDocument()
    fireEvent.click(bell)
    fireEvent.click(bell)
    panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    fireEvent.click(panel.getByRole('button', { name: 'Xóa đã đọc (3)' }))
    expect(panel.queryByRole('link', { name: /Staff đã duyệt yêu cầu cấp mã mới/ })).not.toBeInTheDocument()
    expect(panel.getByText('Đã xóa hết thông báo đã đọc.')).toBeInTheDocument()
    first.unmount()

    // After a reload the cleared ones stay gone; a later Staff decision still arrives as new.
    DECISIONS = [decision({ id: 6, action: 'INVITATION_REVOKE', resultCode: 'OK' }), decision({ id: 5 })]
    renderShell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 1 chưa đọc' }))
    panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    expect(panel.getByRole('link', { name: /Staff đã thu hồi mã mời/ })).toBeInTheDocument()
    expect(panel.getAllByRole('listitem')).toHaveLength(1)
  })

  it('closes on Escape and gives focus back to the bell', async () => {
    renderShell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 2 chưa đọc' })
    fireEvent.click(bell)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Bảng thông báo' })).not.toBeInTheDocument()
    expect(bell).toHaveFocus()
  })
})

describe('Representative notifications', () => {
  it('shows what notify() reports, like the other consoles (Hồ sơ and invitations save through it)', async () => {
    renderShell()
    await screen.findByText('Trang chủ đại diện')
    act(() => { notify({ title: 'Đã lưu họ tên' }) })
    expect(await screen.findByRole('status')).toHaveTextContent('Đã lưu họ tên')
  })
})
