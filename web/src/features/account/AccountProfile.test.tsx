import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import type { AppRole } from '../../auth/roles'
import AdminProfilePage from '../../routes/admin/AdminProfilePage'
import TechnicalProfilePage from '../../routes/technical/TechnicalProfilePage'
import StaffProfilePage from '../../routes/staff/StaffProfilePage'
import RepProfilePage from '../../routes/representative/RepProfilePage'

// Every role opens the same "Hồ sơ của tôi" (AccountProfile); a role only adds its own sections below it.
const later = new Date(Date.now() + 7 * 86_400_000).toISOString()
const REGISTRATION = { id: 'r1', tourId: 't1', tourName: 'Buổi A', tourScheduledStartAt: later, tourState: 'SCHEDULED',
  schoolName: 'THPT X', groupName: 'Lớp 12A1', state: 'SUBMITTED', rowCount: 30, submittedAt: later, updatedAt: later }
let registrations: object[] = []
const page = (data: object[]) => ({ success: true, data, pagination: { page: 1, pageSize: 50, totalItems: data.length, totalPages: 1 } })
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

function renderAs(role: AppRole, ui: ReactElement) {
  useAuthStore.setState({ isAuthReady: true, isAuthenticated: true, accessToken: 'test-token', user: { userId: 'u1', username: 'me', role } })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  registrations = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/account/me') return ok({ success: true, data: { id: 'u1', username: 'me', fullName: 'Nguyễn Văn A', role: 'Staff', isActive: true, createdAt: '2026-11-01T00:00:00Z', updatedAt: null } })
    if (path === '/api/representative/registrations') return ok(page(registrations))
    if (path === '/api/representative/registrations/r1') return ok({ success: true, data: { summary: REGISTRATION, contactName: 'Trần Thị B', contactEmail: 'b@x.edu.vn' } })
    if (path === '/api/staff/manage/tours') return ok(page([]))
    return ok({ success: true, data: null })
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('AccountProfile', () => {
  it.each([
    ['Admin', <AdminProfilePage />],
    ['TechnicalStaff', <TechnicalProfilePage />],
    ['Staff', <StaffProfilePage />],
    ['Representative', <RepProfilePage />],
  ] as const)('gives %s the same account page: name, avatar and password', async (role, ui) => {
    renderAs(role, ui)
    expect(screen.getByRole('heading', { level: 1, name: 'Hồ sơ của tôi' })).toBeInTheDocument()
    expect(await screen.findByDisplayValue('Nguyễn Văn A')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument()
  })

  it('adds the Staff shift and role permissions below the account', async () => {
    renderAs('Staff', <StaffProfilePage />)
    const shift = screen.getByRole('heading', { name: 'Ca hôm nay' }).closest('section')!
    expect(await within(shift).findByText('Không còn Tour nào đang chạy hoặc sắp tới hôm nay.')).toBeInTheDocument()
    expect(within(shift).getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('href', '/staff')
    expect(screen.getByRole('heading', { name: 'Quyền của vai trò Staff' })).toBeInTheDocument()
  })

  it('adds the Representative contact of the latest registration and the recent registrations', async () => {
    registrations = [REGISTRATION]
    renderAs('Representative', <RepProfilePage />)
    expect(await screen.findByText('Trần Thị B')).toBeInTheDocument()
    expect(screen.getByText('b@x.edu.vn')).toBeInTheDocument()
    expect(screen.getByText('THPT X')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Đăng ký của tôi' })).toHaveAttribute('href', '/dai-dien/dang-ky')
  })

  it('tells a Representative without registrations where to start', async () => {
    renderAs('Representative', <RepProfilePage />)
    expect(await screen.findByText('Thông tin liên hệ sẽ hiện sau khi bạn gửi đăng ký đầu tiên.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Xem buổi tham quan' })).toHaveAttribute('href', '/dai-dien/buoi')
  })
})
