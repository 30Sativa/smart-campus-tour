import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from '../../components/ui/ConsolePrimitives'
import { useAuthStore } from '../../stores/auth-store'
import TechnicalShell from './TechnicalShell'

// The shell owns the /hubs/technical connection; these tests cover its layout, not realtime.
vi.mock('../../api/signalr', () => ({ createHubConnection: () => ({
  start: () => new Promise(() => {}), stop: async () => {}, on: () => {}, off: () => {}, onreconnected: () => {}, onclose: () => {},
}) }))

const DASHBOARD = {
  collectedAt: '2026-11-13T07:00:00Z',
  kpis: { totalRobots: 1, connectedRobots: 1, awaitingDataRobots: 0, disconnectedRobots: 0, unconfirmedRobots: 0, heldForInspectionCount: 1, pendingPoiVerificationsCount: 2, pendingRouteTestsCount: 0, activeMapVersionsCount: 1 },
  actionItems: [
    { type: 'POI_QUEUE', severity: 'INFO', title: '2 POI chờ kiểm chứng', description: 'Staff đã gửi POI mới.', targetId: null, linkUrl: '/technical/poi-import' },
    { type: 'HELD_ROBOT', severity: 'DANGER', title: 'Robot amr-01 chờ kiểm tra tại chỗ', description: 'Tour kết thúc sớm.', targetId: 'r1', linkUrl: '/technical/robots?robot=r1' },
    { type: 'MAP_MISMATCH', severity: 'WARNING', title: 'Bản đồ khác bản đã gán', description: 'Kiểm tra lại bản đồ trên robot.', targetId: 'r1', linkUrl: 'https://example.test/x' },
  ],
  robots: [],
}

/** The bell reads the robot list too when a map mismatch is waiting, for the robot's own readiness reason. */
const ROBOTS = [{ id: 'r1', robotCode: 'amr-01', readiness: { state: 'NOT_READY', reasonCode: 'ROBOT_DEPLOYMENT_CHECK_REQUIRED', reason: 'Lần kiểm tra triển khai mới nhất của robot amr-01 là trên Betea · v1.', mapVersionId: 'm1', mapLabel: 'Tầng 6 · v1', deploymentCheckedAt: null, reportingOnAssignedMap: true } }]

function stubDashboard(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).includes('/api/technical/physical-robots')
    ? new Response(JSON.stringify({ success: true, data: ROBOTS }), { status: 200 })
    : new Response(JSON.stringify(body), { status })))
}

function renderShell(path = '/technical/dashboard', client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  useAuthStore.getState().setAuth('test-token', { userId: 'tech-user', username: 'kythuat', role: 'TechnicalStaff' })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/technical" element={<TechnicalShell />}>
      <Route path="dashboard" element={<PageHeader eyebrow="Giám sát" title="Tổng quan" description="" />} />
      <Route path="robots" element={<h1>Danh sách</h1>} />
      <Route path="pois" element={<h1>POI</h1>} />
      <Route path="monitoring" element={<PageHeader eyebrow="Giám sát" title="Giám sát robot và Mini PC" description="" />} />
    </Route>
  </Routes></MemoryRouter></QueryClientProvider>)
}

afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals(); localStorage.clear() })

describe('TechnicalShell', () => {
  it('puts the menu button at the top left of the header, not floating over the page', () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell()
    const menu = screen.getByRole('button', { name: 'Mở điều hướng kỹ thuật' })
    expect(menu.closest('header')).toHaveClass('sticky')
    expect(menu).not.toHaveClass('fixed')
    expect(menu).toHaveAttribute('aria-controls', 'technical-navigation')
    fireEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Đóng menu' })).toHaveFocus()
  })

  it('makes the scrolling page the box hidden inputs are placed in, so a file picker cannot scroll it to blank space', () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell()
    const main = screen.getByRole('main')
    expect(main).toHaveClass('overflow-y-auto')
    expect(main).toHaveClass('relative')
  })

  it('names the page once in the breadcrumb, after its menu group', () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell()
    const crumbs = within(screen.getByRole('navigation', { name: 'Vị trí trang' }))
    expect(crumbs.getAllByRole('listitem').map((item) => item.textContent?.replace('/', '').trim())).toEqual(['Giám sát', 'Tổng quan'])
    expect(crumbs.getByText('Tổng quan')).toHaveAttribute('aria-current', 'page')
    // Header breadcrumb and the page heading: twice, never three times.
    expect(screen.getAllByText('Tổng quan', { selector: 'li, h1' })).toHaveLength(2)
  })

  it('keeps one Robot entry lit while a robot is monitored, and shows no connection status', () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell('/technical/monitoring?robot=amr-01')
    const nav = screen.getByRole('navigation', { name: 'Điều hướng kỹ thuật' })
    expect(within(nav).getByRole('link', { name: 'Robot' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).queryByRole('link', { name: /Mini PC/ })).not.toBeInTheDocument()
    const crumbs = within(screen.getByRole('navigation', { name: 'Vị trí trang' }))
    expect(crumbs.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByText(/Cập nhật trực tiếp/)).not.toBeInTheDocument()
  })

  it('shows how many POIs and route tests were sent on their menu entries', async () => {
    stubDashboard({ success: true, data: { ...DASHBOARD, kpis: { ...DASHBOARD.kpis, pendingRouteTestsCount: 1, routeRerunsCount: 1 } } })
    renderShell()
    const nav = within(screen.getByRole('navigation', { name: 'Điều hướng kỹ thuật' }))
    expect(await nav.findByLabelText('2 POI mới chờ kiểm chứng')).toHaveTextContent('2')
    expect(nav.getByLabelText('2 tuyến mới chờ chạy thử')).toHaveTextContent('2')
  })

  it('takes the badge off once its page is open, and keeps it off after leaving', async () => {
    stubDashboard({ success: true, data: { ...DASHBOARD, kpis: { ...DASHBOARD.kpis, pendingRouteTestsCount: 1 } } })
    const first = renderShell('/technical/pois')
    const nav = within(screen.getByRole('navigation', { name: 'Điều hướng kỹ thuật' }))
    expect(await nav.findByLabelText('1 tuyến mới chờ chạy thử')).toBeInTheDocument()
    expect(nav.queryByLabelText(/POI mới chờ kiểm chứng/)).not.toBeInTheDocument()
    first.unmount()

    renderShell('/technical/dashboard')
    const again = within(screen.getByRole('navigation', { name: 'Điều hướng kỹ thuật' }))
    expect(await again.findByLabelText('1 tuyến mới chờ chạy thử')).toBeInTheDocument()
    expect(again.queryByLabelText(/POI mới chờ kiểm chứng/)).not.toBeInTheDocument()
  })

  it('shows no menu count when nothing waits', async () => {
    stubDashboard({ success: true, data: { ...DASHBOARD, kpis: { ...DASHBOARD.kpis, pendingPoiVerificationsCount: 0 } } })
    renderShell()
    await screen.findByRole('button', { name: /^Thông báo, 3 việc đang chờ/ })
    const nav = within(screen.getByRole('navigation', { name: 'Điều hướng kỹ thuật' }))
    expect(nav.queryByLabelText(/POI chờ kiểm chứng/)).not.toBeInTheDocument()
    expect(nav.queryByLabelText(/tuyến chờ chạy thử/)).not.toBeInTheDocument()
  })

  it('lists the Dashboard work items in the bell, most serious first, linking only inside the area', async () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell()
    const bell = await screen.findByRole('button', { name: 'Thông báo, 3 việc đang chờ, 1 nghiêm trọng' })
    fireEvent.click(bell)
    const panel = screen.getByRole('region', { name: 'Bảng thông báo' })
    const rows = within(panel).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Robot amr-01 chờ kiểm tra tại chỗ')
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/technical/robots?robot=r1')
    expect(within(rows[1]).queryByRole('link')).not.toBeInTheDocument()
    // The server still names the old address; the link opens the page it moved to.
    expect(within(panel).getByRole('link', { name: /2 POI chờ kiểm chứng/ })).toHaveAttribute('href', '/technical/pois')
    // "Lệch cấu hình bản đồ" says what is wrong in the robot's readiness words, not the dashboard's key comparison.
    expect(await within(rows[1]).findByText('Lần kiểm tra triển khai mới nhất của robot amr-01 là trên Betea · v1.')).toBeInTheDocument()
    expect(within(rows[1]).queryByText('Kiểm tra lại bản đồ trên robot.')).not.toBeInTheDocument()
  })

  // Round 2 F2: an upcoming Tour the robot cannot run shows in the bell like the other items.
  it('lists an upcoming Tour whose robot is not ready in the bell, linking to the robot', async () => {
    stubDashboard({ success: true, data: { ...DASHBOARD, actionItems: [
      { type: 'TOUR_ROBOT_NOT_READY', severity: 'WARNING', title: '3 Tour sắp tới của robot amr_01 chưa chạy được', description: 'Robot amr_01 đang gán Tầng 6 · test123 · phiên bản 1, không phải bản đồ này.', targetId: 'r1', linkUrl: '/technical/robots?robot=r1' },
    ] } })
    renderShell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo, 1 việc đang chờ' }))
    const row = within(within(screen.getByRole('region', { name: 'Bảng thông báo' })).getByRole('listitem'))
    expect(row.getByText('3 Tour sắp tới của robot amr_01 chưa chạy được')).toBeInTheDocument()
    expect(row.getByText('Robot amr_01 đang gán Tầng 6 · test123 · phiên bản 1, không phải bản đồ này.')).toBeInTheDocument()
    expect(row.getByRole('link')).toHaveAttribute('href', '/technical/robots?robot=r1')
  })

  it('says nothing is waiting only when the Dashboard answered, and says so when it failed', async () => {
    stubDashboard({ success: false, message: 'down' }, 500)
    renderShell()
    fireEvent.click(await screen.findByRole('button', { name: 'Thông báo' }))
    expect(await screen.findByText(/Không đọc được việc đang chờ/)).toBeInTheDocument()
    expect(screen.queryByText('Không có việc đang chờ.')).not.toBeInTheDocument()
  })

  it('keeps the last list when a re-read fails and says since when it is not updated', async () => {
    stubDashboard({ success: true, data: DASHBOARD })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderShell('/technical/dashboard', client)
    await screen.findByRole('button', { name: 'Thông báo, 3 việc đang chờ, 1 nghiêm trọng' })
    expect(screen.queryByText(/Không cập nhật được từ/)).not.toBeInTheDocument()

    stubDashboard({ success: false, message: 'down' }, 500)
    await client.refetchQueries({ queryKey: ['technical', 'dashboard'] })
    fireEvent.click(screen.getByRole('button', { name: 'Thông báo, 3 việc đang chờ, 1 nghiêm trọng' }))
    const panel = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
    expect(await panel.findByText(/^Không cập nhật được từ \d{2}:\d{2}$/)).toBeInTheDocument()
    expect(panel.getAllByRole('listitem')).toHaveLength(3)
  })

  it('shows the signed-in account with its profile and sign-out', () => {
    stubDashboard({ success: true, data: DASHBOARD })
    renderShell()
    fireEvent.click(within(screen.getByLabelText('Tài khoản đang đăng nhập')).getByRole('button', { name: 'Tài khoản kythuat' }))
    const menu = screen.getByRole('menu', { name: 'Tài khoản' })
    expect(within(menu).getByRole('menuitem', { name: 'Hồ sơ của tôi' })).toHaveAttribute('href', '/technical/profile')
    expect(within(menu).getByRole('menuitem', { name: 'Đăng xuất' })).toBeInTheDocument()
  })
})
