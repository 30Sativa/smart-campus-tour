import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManageRouteDetailsPage from '../../../routes/staff/manage/StaffManageRouteDetailsPage'
import TechnicalRouteTestsPage from '../../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../../stores/auth-store'

/** ADR-0102: deleting a route no Tour uses, and a revision Technical returned to Staff, on both roles' pages. */
const route = (overrides: object) => ({
  routeId: 'route-1', revisionId: 'rev-1', revisionNumber: 2, name: 'Tuyến Thư viện', mapKey: 'map1', mapVersionId: 'map-1',
  isSubmitted: true, verificationStatus: 'PASS', stops: [], eligibilityIssues: [], isActive: true, rowVersion: 'a'.repeat(64),
  startX: 0, startY: 0, startYaw: 0, endMode: 'LAST_POI', endX: null, endY: null, endYaw: null, testRuns: [], effectiveTestRunId: null,
  dwellDurationSeconds: 60,
  revisionHistory: [{ revisionId: 'rev-1', revisionNumber: 2, isSubmitted: true, verificationStatus: 'PASS', createdAt: '2026-11-01T02:00:00Z' }],
  ...overrides,
})
const RETURNED = {
  verificationStatus: 'RETURNED', returnReason: 'Điểm dừng thứ hai đặt sai phòng.',
  returnedBy: { userId: 'tech-1', name: 'Nguyễn Kỹ Thuật', at: '2026-12-16T03:00:00Z' },
  revisionHistory: [{ revisionId: 'rev-1', revisionNumber: 2, isSubmitted: true, verificationStatus: 'RETURNED', createdAt: '2026-11-01T02:00:00Z' }],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const ok = (data: unknown) => json({ success: true, data })
let detail: object = route({})
let catalog: object[] = []
let deletes: string[] = []

function showDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/staff/manage/routes/route-1']}><Routes>
    <Route path="/staff/manage/routes/:routeId" element={<StaffManageRouteDetailsPage />} />
    <Route path="/staff/manage/routes" element={<p>Danh mục tuyến</p>} />
  </Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  detail = route({}); catalog = []; deletes = []
  useAuthStore.getState().setAuth('test-token', { userId: 'staff', username: 'staff', role: 'Staff' })
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'https://api.example.test')
    if (init?.method === 'DELETE') { deletes.push(url.pathname); return ok({ routeId: 'route-1', name: 'Tuyến Thư viện' }) }
    if (url.pathname === '/api/routes/route-1/revisions') return ok(detail)
    if (url.pathname === '/api/routes') return json({ success: true, data: catalog, pagination: { page: 1, pageSize: 100, totalItems: catalog.length, totalPages: 1 } })
    return ok([])
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('Staff route page (ADR-0102)', () => {
  it('shows a returned route as Bị trả lại with the reason and a Sửa và gửi lại link', async () => {
    detail = route(RETURNED)
    showDetail()
    expect(await screen.findByText(/Lý do: Điểm dừng thứ hai đặt sai phòng\./)).toBeInTheDocument()
    expect(screen.getByText(/Bị trả lại bởi Nguyễn Kỹ Thuật/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Tổng quan tuyến' })).getByText('Bị trả lại')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sửa và gửi lại' })).toHaveAttribute('href', '/staff/manage/routes/route-1/edit')
  })

  it('offers Xóa tuyến on a passed route no Tour uses, and deletes it only after its name is typed', async () => {
    detail = route({ canDelete: true, deleteBlockedBy: [] })
    showDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa tuyến' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Xóa tuyến Tuyến Thư viện?' }))
    const confirm = dialog.getByRole('button', { name: 'Xóa tuyến' })
    expect(confirm).toBeDisabled()
    fireEvent.change(dialog.getByRole('textbox', { name: /Gõ đúng tên/ }), { target: { value: 'Tuyến Thư viện' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(deletes).toEqual(['/api/technical/routes/route-1']))
    expect(await screen.findByText('Danh mục tuyến')).toBeInTheDocument()
  })

  it('names the Tours that keep a route instead of offering Xóa tuyến', async () => {
    detail = route({ canDelete: false, deleteBlockedBy: ['Tour sáng', 'Tour chiều', 'Tour tối'], deleteBlockedMore: 2 })
    showDetail()
    expect(await screen.findByText('Đã dùng trong Tour Tour sáng, Tour chiều, Tour tối và 2 Tour khác, chỉ ngừng sử dụng được.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xóa tuyến' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ngừng sử dụng' })).toBeInTheDocument()
  })
})

describe('Technical route test page (ADR-0102)', () => {
  it('lists a returned route under Bị trả lại with its reason, not among the routes waiting for a run', async () => {
    useAuthStore.getState().setAuth('test-token', { userId: 'tech', username: 'tech', role: 'TechnicalStaff' })
    catalog = [route({ ...RETURNED, name: 'Tuyến bị trả' }), route({ routeId: 'route-2', revisionId: 'rev-2', name: 'Tuyến đạt' })]
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter>
    </QueryClientProvider>)
    const tile = await screen.findByRole('button', { name: 'Bị trả lại: 1' })
    fireEvent.click(tile)
    const list = within(screen.getByRole('region', { name: 'Danh sách kiểm chứng tuyến' }))
    expect(list.getByText('Tuyến bị trả')).toBeInTheDocument()
    expect(list.queryByText('Tuyến đạt')).not.toBeInTheDocument()
    expect(list.getAllByText('Bị trả lại · chờ Staff').length).toBeGreaterThan(0)
    expect(list.getByText('Lý do: Điểm dừng thứ hai đặt sai phòng.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Chờ chạy thử/ }))
    expect(list.queryByText('Tuyến bị trả')).not.toBeInTheDocument()
  })
})
