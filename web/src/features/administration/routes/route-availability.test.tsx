import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManageRouteCatalogPage from '../../../routes/staff/manage/StaffManageRouteCatalogPage'
import StaffManageRouteDetailsPage from '../../../routes/staff/manage/StaffManageRouteDetailsPage'
import { ApiError } from '../../../api/client'
import { useAuthStore } from '../../../stores/auth-store'
import { routeAvailabilityError } from './route-messages'

const route = (overrides: object) => ({ routeId: 'route-1', revisionId: 'rev-1', revisionNumber: 2, name: 'Tuyến Thư viện', mapKey: 'map1', isSubmitted: true, verificationStatus: 'PASS',
  stops: [], revisionHistory: [], eligibilityIssues: [], isActive: true, rowVersion: 'a'.repeat(64), ...overrides })
const SCHEDULED = [{ id: 'tour-9', name: 'Tour sáng thứ Bảy', scheduledStartAt: '2099-01-03T02:00:00Z', state: 'SCHEDULED' }]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const page = (data: unknown[]) => json({ success: true, data, pagination: { page: 1, pageSize: 100, totalItems: data.length, totalPages: 1 } })
let writes: { path: string; body: Record<string, unknown> }[] = []
let refuseWrite: Response | null = null
let reads: URL[] = []

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><StaffManageRouteCatalogPage /></MemoryRouter></QueryClientProvider>)
}
function showDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/staff/manage/routes/route-1']}><Routes>
    <Route path="/staff/manage/routes/:routeId" element={<StaffManageRouteDetailsPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
}
const DETAIL = route({ mapVersionId: 'map-1', startX: 0, startY: 0, startYaw: 0, endMode: 'LAST_POI', endX: null, endY: null, endYaw: null, testRuns: [], effectiveTestRunId: null,
  revisionHistory: [{ revisionId: 'rev-1', revisionNumber: 2, isSubmitted: true, verificationStatus: 'PASS', createdAt: '2026-11-01T02:00:00Z' }] })

beforeEach(() => {
  writes = []; refuseWrite = null; reads = []
  useAuthStore.getState().setAuth('test-token', { userId: 'staff', username: 'staff', role: 'Staff' })
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'https://api.example.test')
    if (init?.method === 'POST') {
      writes.push({ path: url.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown> })
      if (refuseWrite) return refuseWrite
      return json({ success: true, data: { routeId: 'route-1', isActive: url.pathname.endsWith('/activate'), scheduledTours: SCHEDULED } })
    }
    reads.push(url)
    if (url.pathname === '/api/routes') return page(url.searchParams.get('isActive') === 'true' ? [route({})] : [route({ routeId: 'route-2', name: 'Tuyến cũ', isActive: false })])
    if (url.pathname === '/api/staff/routes/route-1/scheduled-tours') return json({ success: true, data: SCHEDULED })
    if (url.pathname === '/api/routes/route-1/revisions') return json({ success: true, data: DETAIL })
    if (url.pathname === '/api/maps/versions') return json({ success: true, data: [] })
    throw new Error(`Unexpected endpoint: ${url.pathname}`)
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('Versioned route availability', () => {
  it('lists routes in use by default and switches to stopped routes', async () => {
    show()
    expect(await screen.findByText('Tuyến Thư viện')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Đang sử dụng' })).toHaveAttribute('aria-pressed', 'true')
    expect(reads[0].searchParams.get('isActive')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng sử dụng', pressed: false }))
    expect(await screen.findByText('Tuyến cũ')).toBeInTheDocument()
    expect(screen.queryByText('Tuyến Thư viện')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mở lại' })).toBeInTheDocument()
  })

  it('tags a passed route card when no robot is ready for its map (D1)', async () => {
    vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      const url = new URL(String(input), 'https://api.example.test')
      if (url.pathname === '/api/routes') return page([route({ hasReadyRobot: false }), route({ routeId: 'route-2', name: 'Tuyến có robot', hasReadyRobot: true })])
      return json({ success: true, data: [] })
    })
    show()
    const [noRobot, withRobot] = await screen.findAllByRole('article')
    expect(within(noRobot).getByText('Chưa có robot sẵn sàng')).toBeInTheDocument()
    expect(within(noRobot).getByText('Đã chạy thử đạt')).toBeInTheDocument()
    expect(within(withRobot).queryByText('Chưa có robot sẵn sàng')).not.toBeInTheDocument()
  })

  describe('catalog groups, filters and sort', () => {
    const stop = (name: string) => ({ poiRevisionId: `poi-${name}`, sourcePoiVerificationRecordId: 'v', stopOrder: 1, dwellSeconds: 30, headSteps: [], name, x: 0, y: 0, yaw: 0, cameraPreset: 'FRONT' })
    // The server sorts by name; the catalog keeps that order inside a group.
    const ROUTES = [
      route({ routeId: 'route-b', name: 'Tuyến chờ robot', stops: [stop('Thư viện')], hasReadyRobot: false }),
      route({ routeId: 'route-c', name: 'Tuyến nháp', isSubmitted: false, verificationStatus: 'NOT_CHECKED', stops: [stop('Phòng lab')] }),
      route({ routeId: 'route-a', name: 'Tuyến sẵn sàng', stops: [stop('Sảnh'), stop('Hội trường')], hasReadyRobot: true }),
    ]
    const names = () => screen.getAllByRole('article').map(card => within(card).getAllByRole('link')[0].textContent)
    const card = (name: string) => screen.getByRole('link', { name }).closest('article')!

    beforeEach(() => vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
      const url = new URL(String(input), 'https://api.example.test')
      reads.push(url)
      if (url.pathname === '/api/routes') return page(ROUTES)
      return json({ success: true, data: [] })
    }))

    it('reads each card group from the server fields and puts schedulable routes first', async () => {
      show()
      await screen.findByText('Tuyến sẵn sàng')
      expect(names()).toEqual(['Tuyến sẵn sàng', 'Tuyến chờ robot', 'Tuyến nháp'])
      expect(within(card('Tuyến sẵn sàng')).getByText('Đủ điều kiện')).toBeInTheDocument()
      expect(within(card('Tuyến sẵn sàng')).getByText('Có thể chuyển sang lập lịch')).toBeInTheDocument()
      expect(within(card('Tuyến chờ robot')).getByText('Chờ robot')).toBeInTheDocument()
      expect(within(card('Tuyến chờ robot')).getByText('Chưa có robot sẵn sàng')).toBeInTheDocument()
      expect(within(card('Tuyến nháp')).getByText('Cần xử lý')).toBeInTheDocument()
      expect(within(card('Tuyến nháp')).getByText('Cần gửi chạy thử')).toBeInTheDocument()
      // Robot readiness comes with the list: no call per route.
      expect(reads.filter(url => url.pathname !== '/api/routes' && url.pathname !== '/api/maps/versions')).toEqual([])
      // The stops are buttons on a metro line, numbered in order.
      expect(within(card('Tuyến sẵn sàng')).getByRole('button', { name: 'Điểm 2: Hội trường' })).toBeInTheDocument()
    })

    it('filters by a summary figure and toggles back to all with a second click', async () => {
      show()
      const waiting = await screen.findByRole('button', { name: 'Chờ robot sẵn sàng: 1' })
      expect(screen.getByRole('button', { name: 'Đủ điều kiện lập lịch: 1' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cần xử lý: 1' })).toBeInTheDocument()
      fireEvent.click(waiting)
      expect(waiting).toHaveAttribute('aria-pressed', 'true')
      expect(names()).toEqual(['Tuyến chờ robot'])
      fireEvent.click(waiting)
      expect(names()).toHaveLength(3)
    })

    it('finds a route by one of its stops, says when nothing matches, and clears the filters', async () => {
      show()
      fireEvent.change(await screen.findByRole('searchbox', { name: 'Tìm tuyến' }), { target: { value: 'lab' } })
      expect(names()).toEqual(['Tuyến nháp'])
      fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm tuyến' }), { target: { value: 'không có' } })
      expect(screen.getByText('Không tìm thấy tuyến phù hợp')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả tuyến' }))
      expect(names()).toHaveLength(3)
      expect(screen.queryByRole('button', { name: 'Xóa bộ lọc' })).not.toBeInTheDocument()
    })

    it('sorts by name in the server order or by the number of stops', async () => {
      show()
      const sort = await screen.findByRole('combobox', { name: 'Sắp xếp tuyến' })
      fireEvent.change(sort, { target: { value: 'name' } })
      expect(names()).toEqual(['Tuyến chờ robot', 'Tuyến nháp', 'Tuyến sẵn sàng'])
      fireEvent.change(sort, { target: { value: 'stops-desc' } })
      expect(names()[0]).toBe('Tuyến sẵn sàng')
    })

    it('loads every page before searching, so a match on a later page is found', async () => {
      vi.mocked(fetch).mockImplementation(async (input: string | URL | Request) => {
        const url = new URL(String(input), 'https://api.example.test')
        if (url.pathname !== '/api/routes') return json({ success: true, data: [] })
        const second = url.searchParams.get('page') === '2'
        return json({ success: true, data: second ? [ROUTES[1]] : [ROUTES[0]], pagination: { page: second ? 2 : 1, pageSize: 100, totalItems: 2, totalPages: 2 } })
      })
      show()
      fireEvent.change(await screen.findByRole('searchbox', { name: 'Tìm tuyến' }), { target: { value: 'Phòng lab' } })
      expect(await screen.findByText('Tuyến nháp')).toBeInTheDocument()
      expect(names()).toEqual(['Tuyến nháp'])
    })
  })

  it('offers stopping a route on its detail page, not on the catalog card', async () => {
    show()
    await screen.findByText('Tuyến Thư viện')
    expect(within(screen.getByRole('article')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('keeps stopping a route in the danger zone at the end of the detail page, not in the header', async () => {
    showDetail()
    const danger = await screen.findByRole('region', { name: 'Vùng nguy hiểm' })
    expect(within(danger).getByRole('button', { name: 'Ngừng sử dụng' })).toHaveClass('text-[#b23e31]')
    expect(screen.getAllByRole('button', { name: 'Ngừng sử dụng' })).toHaveLength(1)
  })

  it('confirms with the scheduled Tours linked before stopping a route', async () => {
    showDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng sử dụng' }))
    const dialog = await screen.findByRole('dialog')
    const link = await within(dialog).findByRole('link', { name: 'Tour sáng thứ Bảy' })
    expect(link).toHaveAttribute('href', '/staff/manage/tours/tour-9')
    expect(writes).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng sử dụng' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].path).toBe('/api/staff/routes/route-1/deactivate')
    expect(writes[0].body).toMatchObject({ expectedRowVersion: 'a'.repeat(64) })
    expect(writes[0].body.requestId).toEqual(expect.any(String))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('keeps the dialog and shows the backend reason when stopping is refused', async () => {
    refuseWrite = json({ success: false, message: 'Tuyến vừa được thay đổi. Tải lại danh sách rồi thử lại.', errors: { code: 'STALE_ROUTE' } }, 409)
    showDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng sử dụng' }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('link', { name: 'Tour sáng thứ Bảy' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng sử dụng' }))
    expect(await within(dialog).findByText('Tuyến vừa được thay đổi. Tải lại danh sách rồi thử lại.')).toBeInTheDocument()
  })

  it('reopens a stopped route without a confirmation step', async () => {
    show()
    await screen.findByText('Tuyến Thư viện')
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng sử dụng', pressed: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mở lại' }))
    await waitFor(() => expect(writes[0]?.path).toBe('/api/staff/routes/route-2/activate'))
    expect(await screen.findByText('Đã mở lại tuyến Tuyến cũ.')).toBeInTheDocument()
  })

  it('falls back to a plain message when an availability call meets an empty 404', () => {
    expect(routeAvailabilityError(new ApiError(404, ''))).toBe('Không kết nối được chức năng này, có thể máy chủ chưa cập nhật.')
    expect(routeAvailabilityError(new ApiError(404, JSON.stringify({ message: 'Không tìm thấy tuyến.' })))).toBe('Không tìm thấy tuyến.')
  })
})
