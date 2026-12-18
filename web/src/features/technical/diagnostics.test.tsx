import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalDashboardPage from '../../routes/technical/TechnicalDashboardPage'
import TechnicalMonitoringPage from '../../routes/technical/TechnicalMonitoringPage'
import { useAuthStore } from '../../stores/auth-store'
import type { RobotDiagnosticsDetail, TechnicalDashboard, TechnicalRobotSummary } from './api/diagnostics-api'
import { connectionStatusView, reading, sensorStatusView, sourceState } from './diagnostics-status'

const robotSummary = (overrides: Partial<TechnicalRobotSummary> = {}): TechnicalRobotSummary => ({
  id: 'robot-1', robotCode: 'amr-01', displayName: 'AMR 01', connectionStatus: 'CONNECTED', syncFresh: true, lastSeenAt: '2026-11-05T08:00:00Z',
  batteryPercent: 82, assignedMapKey: 'library-v1', assignedFrameId: 'map', latestDeployedMapKey: 'library-v1', latestDeployedFrameId: 'map',
  latestDeploymentPassed: true, contextMismatch: false, localized: true, motionReady: true, needsInspection: false, currentTourId: null,
  currentTourName: null, currentTourState: null, rowVersion: 'AAAA', configVersion: 1, hasDiagnostics: true, diagnosticsFresh: true, cpuPercent: 37,
  cpuTemperatureCelsius: 61, lidarStatus: 'OK', imuStatus: 'WARN', ...overrides,
})

const dashboardFixture = (robots: TechnicalRobotSummary[]): TechnicalDashboard => ({
  collectedAt: '2026-11-05T08:00:05Z',
  kpis: { totalRobots: robots.length, connectedRobots: 1, awaitingDataRobots: 0, disconnectedRobots: robots.length - 1, unconfirmedRobots: 0, heldForInspectionCount: 0, pendingPoiVerificationsCount: 2, pendingRouteTestsCount: 1, activeMapVersionsCount: 3 },
  actionItems: [{ type: 'POI_QUEUE', severity: 'INFO', title: '2 POI đang chờ kiểm chứng kỹ thuật', description: 'Có đề xuất POI mới.', targetId: null, linkUrl: '/technical/poi-import' }],
  robots,
})

const detailFixture = (overrides: Partial<RobotDiagnosticsDetail> = {}): RobotDiagnosticsDetail => ({
  robotCode: 'amr-01', displayName: 'AMR 01', connectionStatus: 'CONNECTED', assignedMapKey: 'library-v1', assignedFrameId: 'map', assignedAreaName: 'Library',
  assignedVersionNumber: 1, latestDeployedMapKey: 'library-v1', latestDeployedFrameId: 'map', latestDeploymentPassed: true, needsInspection: false,
  currentTourName: null, currentTourState: null, lastSeenAt: '2026-11-05T08:00:00Z', telemetryFresh: true,
  pose: { x: 1.5, y: 2.25, yaw: 0.5, capturedAt: '2026-11-05T08:00:00Z' }, batteryPercent: 82, operationalStatus: 'IDLE', localized: true, motionReady: true,
  faultCode: null, lastDiagnosticsReceivedAt: '2026-11-05T08:00:00Z', diagnosticsFresh: true,
  miniPc: { cpuPercent: 37, cpuTemperatureCelsius: null, memory: { totalBytes: 8 * 1024 ** 3, availableBytes: 4 * 1024 ** 3, usedBytes: 4 * 1024 ** 3, usedPercent: 50 }, gpu: { supported: false, utilizationPercent: null, temperatureCelsius: null, memoryUsedPercent: null, modelName: null }, disk: null },
  ros2: { middlewareStatus: 'OK', nodes: [{ nodeName: '/amcl', state: 'ACTIVE', rateHz: 10 }], tfValid: true, nav2State: 'IDLE' },
  sensors: {
    lidar: { status: 'OK', message: null, rateHz: 10, lastValidAt: '2026-11-05T08:00:00Z' },
    imu: { status: 'OK', message: null, yawValid: true, firmwareRearmCount: 0, firmwareResetSeenCount: 0, outages: 0, lastValidAt: '2026-11-05T08:00:00Z' },
    odometry: { status: 'OK', message: null, rateHz: 20, lastValidAt: '2026-11-05T08:00:00Z' },
    depthCamera: { status: 'NOT_EQUIPPED', message: null, rateHz: null, lastValidAt: null },
  },
  ...overrides,
})

let dashboard: TechnicalDashboard
let detail: RobotDiagnosticsDetail
let requested: string[] = []

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

function renderAt(page: React.ReactNode, path: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{page}</MemoryRouter></QueryClientProvider>)
}

describe('diagnostics status mapping', () => {
  it('keeps "no report", "old report" and "live report" apart', () => {
    expect(sourceState(false, false)).toBe('UNAVAILABLE')
    expect(sourceState(true, false)).toBe('STALE')
    expect(sourceState(true, true)).toBe('LIVE')
  })

  it('labels offline, unknown and not-applicable readings in plain Vietnamese', () => {
    expect(connectionStatusView('DISCONNECTED')).toEqual({ label: 'Ngoại tuyến', tone: 'danger' })
    expect(connectionStatusView('SOMETHING_NEW').label).toBe('Không xác định')
    expect(sensorStatusView('NOT_EQUIPPED')).toEqual({ label: 'Không trang bị', tone: 'muted' })
    expect(sensorStatusView(null).label).toBe('Không xác định')
    expect(reading(null, '%')).toBe('Không đo được')
    expect(reading(37.4, '%')).toBe('37%')
  })
})

describe('Technical dashboard and Mini PC monitoring', () => {
  beforeEach(() => {
    requested = []
    useAuthStore.setState({ accessToken: 'token.test', isAuthenticated: true, isAuthReady: true, user: { userId: 'tech', username: 'tech', role: 'TechnicalStaff' } })
    dashboard = dashboardFixture([robotSummary()])
    detail = detailFixture()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      requested.push(url.pathname)
      if (url.pathname === '/api/technical/dashboard') return ok(dashboard)
      if (url.pathname.startsWith('/api/technical/robots/') && url.pathname.endsWith('/diagnostics')) return ok(detail)
      return new Response(null, { status: 404 })
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  it('shows KPIs, action items and fresh Mini PC readings from the dashboard API', async () => {
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    expect(await screen.findByText('1/1')).toBeInTheDocument()
    expect(screen.getByText('2 POI đang chờ kiểm chứng kỹ thuật')).toBeInTheDocument()
    // The server still names the old address; the link opens the page it moved to.
    expect(screen.getByRole('link', { name: 'Mở' })).toHaveAttribute('href', '/technical/pois')
    const table = within(screen.getByRole('region', { name: 'Robot và Mini PC' }))
    expect(table.getByText('37%')).toBeInTheDocument()
    expect(table.getByTitle(/61 °C/)).toBeInTheDocument()
    expect(table.getByText('Trực tuyến')).toBeInTheDocument()
    expect(table.getByRole('link', { name: 'Giám sát amr-01' })).toHaveAttribute('href', '/technical/monitoring?robot=amr-01')
    expect(requested).toContain('/api/technical/dashboard')
  })

  it('lists the online robot first among the robot cards, whatever order the server sends', async () => {
    dashboard = dashboardFixture([
      robotSummary({ id: 'r-awaiting', robotCode: 'amr_01', displayName: 'Robot tham quan tầng 6', connectionStatus: 'AWAITING_DATA', syncFresh: false }),
      robotSummary({ id: 'r-offline', robotCode: 'amr_07', displayName: 'Robot tham quan tầng 3', connectionStatus: 'DISCONNECTED', syncFresh: false }),
      robotSummary({ id: 'r-unconfirmed', robotCode: 'amr_03', displayName: 'Robot tham quan tầng 4', connectionStatus: 'UNCONFIRMED', syncFresh: false, lastSeenAt: null }),
      robotSummary({ id: 'r-online', robotCode: 'amr_02', displayName: 'Robot tham quan tầng 5' }),
    ])
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const region = within(await screen.findByRole('region', { name: 'Robot và Mini PC' }))
    const cards = region.getAllByRole('listitem', { name: /^Robot amr_/ })
    expect(cards.map(card => card.getAttribute('aria-label'))).toEqual(['Robot amr_02', 'Robot amr_07', 'Robot amr_01', 'Robot amr_03'])
    expect(within(cards[0]).getByText('Trực tuyến')).toBeInTheDocument()
  })

  it('never prints stale or missing Mini PC numbers as current', async () => {
    dashboard = dashboardFixture([
      robotSummary({ id: 'r-stale', robotCode: 'amr-stale', displayName: null, diagnosticsFresh: false, cpuPercent: 99 }),
      robotSummary({ id: 'r-none', robotCode: 'amr-none', displayName: null, connectionStatus: 'DISCONNECTED', syncFresh: false, hasDiagnostics: false, diagnosticsFresh: false, cpuPercent: null, cpuTemperatureCelsius: null }),
    ])
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const table = within(await screen.findByRole('region', { name: 'Robot và Mini PC' }))
    expect(await table.findByText('Dữ liệu cũ')).toBeInTheDocument()
    expect(table.getAllByText('Chưa có').length).toBeGreaterThan(0)
    expect(table.getByText('Ngoại tuyến')).toBeInTheDocument()
    expect(table.queryByText('99%')).not.toBeInTheDocument()
    expect(table.getByText('cũ')).toBeInTheDocument()
  })

  it('lists warnings above routine work and states every fleet connection count', async () => {
    dashboard = {
      ...dashboardFixture([robotSummary()]),
      actionItems: [
        { type: 'POI_QUEUE', severity: 'INFO', title: '2 POI đang chờ', description: 'POI mới.', targetId: null, linkUrl: '/technical/poi-import' },
        { type: 'ROUTE_RERUN', severity: 'WARNING', title: '1 tuyến cần chạy lại', description: 'Cần ghi lần chạy mới.', targetId: null, linkUrl: '/technical/confirmations' },
      ],
    }
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const rows = within(await screen.findByRole('region', { name: 'Việc cần xử lý' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('1 tuyến cần chạy lại')
    // Only a serious item carries a chip; a warning is told by its place at the top.
    expect(within(rows[0]).queryByText('Cảnh báo')).not.toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('2 POI đang chờ')
    expect(within(screen.getByRole('region', { name: 'Tình trạng robot' })).getByRole('img', { name: 'Trực tuyến: 1, Sai bản đồ: 0, Ngoại tuyến: 0, Chưa nhận dữ liệu: 0, Chưa xác nhận kết nối: 0' })).toBeInTheDocument()
  })

  it('marks only a serious item with a red chip, and the whole row opens it', async () => {
    dashboard = {
      ...dashboardFixture([robotSummary()]),
      actionItems: [{ type: 'ROBOT_OFFLINE', severity: 'DANGER', title: 'amr-01 mất kết nối', description: 'Không nhận dữ liệu.', targetId: 'robot-1', linkUrl: '/technical/robots?robot=robot-1' }],
    }
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const [row] = within(await screen.findByRole('region', { name: 'Việc cần xử lý' })).getAllByRole('listitem')
    expect(within(row).getByText('Nghiêm trọng')).toHaveClass('text-[#b23e31]')
    expect(within(row).getByRole('link', { name: 'Mở' })).toHaveClass('after:absolute', 'after:inset-0')
  })

  it('opens on a one-line summary that points at the most severe item first', async () => {
    dashboard = {
      ...dashboardFixture([robotSummary()]),
      actionItems: [
        { type: 'POI_QUEUE', severity: 'INFO', title: '2 POI đang chờ', description: 'POI mới.', targetId: null, linkUrl: '/technical/pois' },
        { type: 'ROUTE_RERUN', severity: 'WARNING', title: '1 tuyến cần chạy lại', description: 'Cần ghi lần chạy mới.', targetId: null, linkUrl: '/technical/route-tests' },
      ],
    }
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const summary = within(await screen.findByRole('region', { name: 'Tóm tắt tình trạng' }))
    expect(summary.getByRole('heading', { name: 'Không có sự cố nghiêm trọng, còn 2 việc đang chờ' })).toBeInTheDocument()
    expect(summary.getByRole('link', { name: 'Mở việc đầu tiên' })).toHaveAttribute('href', '/technical/route-tests')
    expect(within(screen.getByRole('region', { name: 'Việc cần xử lý' })).getByRole('heading', { name: '2 việc đang chờ' })).toBeInTheDocument()
    expect(screen.getByText(/Máy chủ chưa lưu lịch sử nên trang chỉ cho thấy hiện trạng/)).toBeInTheDocument()
  })

  // Round 2 F2: the backend warns about upcoming Tours the robot cannot run. The Dashboard renders it like any item.
  it('lists an upcoming Tour whose robot is not ready as a warning linking to that robot', async () => {
    dashboard = {
      ...dashboardFixture([robotSummary()]),
      actionItems: [
        { type: 'POI_QUEUE', severity: 'INFO', title: '2 POI đang chờ', description: 'POI mới.', targetId: null, linkUrl: '/technical/pois' },
        { type: 'TOUR_ROBOT_NOT_READY', severity: 'WARNING', title: 'Tour Tham quan lầu 6 nvh sinh viên 26/11 16:15 chưa chạy được', description: 'Robot amr_01 đang gán Tầng 6 · test123 · phiên bản 1, không phải bản đồ này.', targetId: 'robot-1', linkUrl: '/technical/robots?robot=robot-1' },
      ],
    }
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const rows = within(await screen.findByRole('region', { name: 'Việc cần xử lý' })).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Tour Tham quan lầu 6 nvh sinh viên 26/11 16:15 chưa chạy được')
    // The long why opens with "Chi tiết"; the short one under the routine item reads in place.
    expect(rows[0]).not.toHaveTextContent('Robot amr_01 đang gán')
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Chi tiết' }))
    expect(rows[0]).toHaveTextContent('Robot amr_01 đang gán Tầng 6 · test123 · phiên bản 1, không phải bản đồ này.')
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/technical/robots?robot=robot-1')
  })

  it('folds a long work description behind "Chi tiết" with aria-expanded, keeps a short one in place, and keeps the row opening its page', async () => {
    const long = 'Robot amr_06 chưa kiểm tra triển khai trên TEST · test · phiên bản 1 (gán lúc 05/12 16:55).'
    dashboard = {
      ...dashboardFixture([robotSummary()]),
      actionItems: [
        { type: 'ROBOT_NOT_READY', severity: 'DANGER', title: 'Robot amr_06 chưa sẵn sàng trên bản đồ được gán', description: long, targetId: null, linkUrl: '/technical/robots' },
        { type: 'POI_QUEUE', severity: 'INFO', title: '2 POI đang chờ', description: 'POI mới.', targetId: null, linkUrl: '/technical/pois' },
      ],
    }
    renderAt(<TechnicalDashboardPage />, '/technical/dashboard')
    const [first, second] = within(await screen.findByRole('region', { name: 'Việc cần xử lý' })).getAllByRole('listitem')
    expect(within(first).queryByText(long)).not.toBeInTheDocument()
    expect(within(first).getByText('Nghiêm trọng')).toBeInTheDocument()
    const toggle = within(first).getByRole('button', { name: 'Chi tiết' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // Above the whole-row link, so a click opens the text instead of the page.
    expect(toggle).toHaveClass('relative', 'z-10')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const text = within(first).getByText(long)
    expect(toggle).toHaveAttribute('aria-controls', text.id)
    fireEvent.click(toggle)
    expect(within(first).queryByText(long)).not.toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Mở' })).toHaveAttribute('href', '/technical/robots')

    expect(within(second).getByText('POI mới.')).toBeInTheDocument()
    expect(within(second).queryByRole('button', { name: 'Chi tiết' })).not.toBeInTheDocument()
  })

  it('shows one robot\'s live diagnostics with unknown and not-applicable readings labelled', async () => {
    renderAt(<TechnicalMonitoringPage />, '/technical/monitoring?robot=amr-01')
    const resources = within(await screen.findByRole('region', { name: 'Tài nguyên Mini PC' }))
    expect(resources.getByText('Đang cập nhật')).toBeInTheDocument()
    expect(resources.getByText('37%')).toBeInTheDocument()
    expect(resources.getAllByText('Không đo được').length).toBeGreaterThanOrEqual(2) // temperature and disk
    expect(resources.getByText(/Không áp dụng/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Cảm biến' })).getByText('Không trang bị')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'ROS 2' })).getByText('/amcl')).toBeInTheDocument()
    expect(requested).toContain('/api/technical/robots/amr-01/diagnostics')
  })

  it('says no Mini PC report has arrived instead of showing empty readings', async () => {
    detail = detailFixture({ lastDiagnosticsReceivedAt: null, diagnosticsFresh: false, miniPc: null, ros2: null, sensors: null })
    renderAt(<TechnicalMonitoringPage />, '/technical/monitoring?robot=amr-01')
    expect(await screen.findByText(/Kiểm tra bộ thu thập chẩn đoán trên Mini PC/)).toBeInTheDocument()
    for (const name of ['Tài nguyên Mini PC', 'Cảm biến', 'ROS 2']) {
      const panel = within(screen.getByRole('region', { name }))
      // Said once per panel: no badge repeating the body text.
      expect(panel.getAllByText(/Chưa có dữ liệu/)).toHaveLength(1)
    }
  })

  it('hides every Mini PC, sensor and ROS 2 number while the diagnostics report is stale', async () => {
    detail = detailFixture({ diagnosticsFresh: false })
    renderAt(<TechnicalMonitoringPage />, '/technical/monitoring?robot=amr-01')
    expect(await screen.findByText(/được ẩn cho tới khi có báo cáo mới/)).toBeInTheDocument()
    for (const name of ['Tài nguyên Mini PC', 'Cảm biến', 'ROS 2']) {
      const panel = within(screen.getByRole('region', { name }))
      expect(panel.getByText('Dữ liệu cũ')).toBeInTheDocument()
      expect(panel.getByText(/Không hiển thị số liệu vì báo cáo đã cũ/)).toBeInTheDocument()
    }
    expect(screen.queryByText('37%')).not.toBeInTheDocument()
    expect(screen.queryByText('10.0 Hz', { exact: false })).not.toBeInTheDocument()
    expect(screen.queryByText('/amcl')).not.toBeInTheDocument()
  })

  it('opens the first robot when no robot is named', async () => {
    renderAt(<TechnicalMonitoringPage />, '/technical/monitoring')
    expect(await screen.findByRole('region', { name: 'Tài nguyên Mini PC' })).toBeInTheDocument()
    expect(requested).toContain('/api/technical/robots/amr-01/diagnostics')
  })

  it('opens the robot with the most recent data when no robot is named', async () => {
    dashboard = dashboardFixture([
      robotSummary({ id: 'r-old', robotCode: 'amr-old', lastSeenAt: '2026-11-05T07:00:00Z' }),
      robotSummary({ id: 'r-never', robotCode: 'amr-never', lastSeenAt: null }),
      robotSummary({ id: 'r-new', robotCode: 'amr-new', lastSeenAt: '2026-11-05T08:30:00Z' }),
    ])
    renderAt(<TechnicalMonitoringPage />, '/technical/monitoring')
    expect(await screen.findByRole('region', { name: 'Tài nguyên Mini PC' })).toBeInTheDocument()
    expect(requested).toContain('/api/technical/robots/amr-new/diagnostics')
    expect(requested).not.toContain('/api/technical/robots/amr-old/diagnostics')
    expect(screen.getByLabelText('Robot')).toHaveValue('amr-new')
  })
})
