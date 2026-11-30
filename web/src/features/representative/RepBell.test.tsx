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

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/dai-dien']}><Routes>
    <Route path="/dai-dien" element={<RepresentativeShell />}><Route index element={<p>Trang chủ đại diện</p>} /></Route>
  </Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  localStorage.clear()
  useToastStore.setState({ toasts: [] })
  useAuthStore.getState().setAuth('test-token', { userId: 'rep-bell', username: 'daidien', role: 'Representative' })
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'https://api.example.test')
    if (url.pathname === '/api/representative/registrations')
      return new Response(JSON.stringify({ success: true, data: ROWS, pagination: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 } }), { status: 200 })
    return new Response(JSON.stringify({ success: true, data: null }), { status: 200 })
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('RepBell', () => {
  it('draws the same bell as the consoles: unread count, one heading, mark read, and a way to the full list', async () => {
    renderShell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 2 chưa đọc' }))
    const panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    expect(panel.getByRole('heading', { name: 'Thông báo' })).toBeInTheDocument()
    expect(panel.getAllByText('Chưa đọc:', { exact: false })).toHaveLength(2)
    expect(panel.getByRole('link', { name: /Đơn đăng ký bị từ chối/ })).toHaveAttribute('href', '/dai-dien/dang-ky/rejected')
    expect(panel.getByRole('link', { name: 'Xem tất cả đơn đăng ký' })).toHaveAttribute('href', '/dai-dien/dang-ky')

    fireEvent.click(panel.getByRole('button', { name: 'Đánh dấu đã đọc (2)' }))
    expect(panel.queryByText('Chưa đọc:', { exact: false })).not.toBeInTheDocument()
    expect(panel.queryByRole('button', { name: /Đánh dấu đã đọc/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Thông báo' })).toBeInTheDocument()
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
