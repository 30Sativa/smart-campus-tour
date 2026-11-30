import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { FleetBreakdown, HealthSummary, RobotResourceChart, WorkQueueChart } from './TechnicalOverviewCharts'
import type { TechnicalActionItem, TechnicalKpiSummary, TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption, RobotReadinessState } from './api/technical'

const kpis = (overrides: Partial<TechnicalKpiSummary> = {}): TechnicalKpiSummary => ({
  totalRobots: 3, connectedRobots: 2, awaitingDataRobots: 0, disconnectedRobots: 1, unconfirmedRobots: 0, wrongMapRobots: 0,
  heldForInspectionCount: 1, pendingPoiVerificationsCount: 4, pendingRouteTestsCount: 2, activeMapVersionsCount: 2, ...overrides,
})

const physical = (id: string, state: RobotReadinessState) => ({
  id, readiness: { state, reasonCode: null, reason: null, mapVersionId: null, mapLabel: null, deploymentCheckedAt: null },
}) as unknown as PhysicalRobotOption

const robot = (overrides: Partial<TechnicalRobotSummary>): TechnicalRobotSummary => ({
  id: 'r', robotCode: 'amr-01', displayName: null, connectionStatus: 'CONNECTED', syncFresh: true, lastSeenAt: '2026-11-05T08:00:00Z',
  batteryPercent: 82, assignedMapKey: null, assignedFrameId: null, latestDeployedMapKey: null, latestDeployedFrameId: null,
  latestDeploymentPassed: null, contextMismatch: false, localized: true, motionReady: true, needsInspection: false, currentTourId: null,
  currentTourName: null, currentTourState: null, rowVersion: 'AAAA', hasDiagnostics: true, diagnosticsFresh: true, cpuPercent: 37,
  cpuTemperatureCelsius: 61, lidarStatus: 'OK', imuStatus: 'OK', ...overrides,
} as TechnicalRobotSummary)

const inRouter = (node: React.ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>)

describe('Technical overview charts', () => {
  it('splits the fleet by connection and by the server readiness, naming every state with its count', () => {
    inRouter(<FleetBreakdown kpis={kpis()} robots={[physical('a', 'READY'), physical('b', 'NOT_READY'), physical('c', 'READY')]} />)
    const card = within(screen.getByRole('region', { name: 'Tình trạng robot' }))
    expect(card.getByRole('img', { name: 'Trực tuyến: 2, Sai bản đồ: 0, Ngoại tuyến: 1, Chưa nhận dữ liệu: 0, Chưa xác nhận kết nối: 0' })).toBeInTheDocument()
    expect(card.getByRole('img', { name: 'Sẵn sàng: 2, Chưa sẵn sàng: 1, Chưa thiết lập: 0' })).toBeInTheDocument()
  })

  it('says readiness is still loading instead of drawing it as zero', () => {
    inRouter(<FleetBreakdown kpis={kpis()} robots={undefined} />)
    expect(screen.queryByRole('img', { name: /Sẵn sàng:/ })).not.toBeInTheDocument()
    expect(screen.getByText(/Đang tải mức sẵn sàng/)).toBeInTheDocument()
  })

  it('draws each work queue as a link to the page that clears it, and the rerun row only when the server counts reruns', () => {
    const { unmount } = inRouter(<WorkQueueChart kpis={kpis()} />)
    expect(screen.getByRole('link', { name: 'POI chờ kiểm chứng: 4' })).toHaveAttribute('href', '/technical/pois')
    expect(screen.getByRole('link', { name: 'Tuyến chờ chạy thử: 2' })).toHaveAttribute('href', '/technical/route-tests')
    expect(screen.getByRole('link', { name: 'Robot chờ kiểm tra tại chỗ: 1' })).toHaveAttribute('href', '/technical/robots')
    expect(screen.queryByRole('link', { name: /Tuyến cần chạy lại/ })).not.toBeInTheDocument()
    expect(screen.getByText('7 việc trong hàng chờ')).toBeInTheDocument()
    unmount()
    inRouter(<WorkQueueChart kpis={kpis({ routeRerunsCount: 0, pendingPoiVerificationsCount: 0, pendingRouteTestsCount: 0, heldForInspectionCount: 0 })} />)
    expect(screen.getByRole('link', { name: 'Tuyến cần chạy lại: 0' })).toBeInTheDocument()
    expect(screen.getByText('Không còn việc trong hàng chờ')).toBeInTheDocument()
  })

  it('draws only current readings, marks stale ones and flags low battery and high CPU in words', () => {
    inRouter(<RobotResourceChart robots={[
      robot({ id: 'low', robotCode: 'amr-low', batteryPercent: 12, cpuPercent: 91 }),
      robot({ id: 'stale', robotCode: 'amr-stale', syncFresh: false, batteryPercent: 10, diagnosticsFresh: false, cpuPercent: 99 }),
      robot({ id: 'none', robotCode: 'amr-none', lastSeenAt: null, syncFresh: false, batteryPercent: null, hasDiagnostics: false, diagnosticsFresh: false, cpuPercent: null }),
    ]} />)
    const low = within(screen.getByRole('listitem', { name: 'Robot amr-low' }))
    expect(low.getByText('Pin yếu')).toBeInTheDocument()
    expect(low.getByText('Tải cao')).toBeInTheDocument()
    expect(low.getByText('61 °C', { exact: false })).toBeInTheDocument()

    // An old report keeps its figure battery keeps its figure marked old with no alarm; an old CPU load is not printed at all.
    const stale = within(screen.getByRole('listitem', { name: 'Robot amr-stale' }))
    expect(stale.getByText('cũ')).toBeInTheDocument()
    expect(stale.getByText('10%')).toBeInTheDocument()
    expect(stale.getByText(/Dữ liệu cũ/)).toBeInTheDocument()
    expect(stale.queryByText('99%')).not.toBeInTheDocument()
    expect(stale.queryByText('Pin yếu')).not.toBeInTheDocument()
    expect(stale.queryByText('Tải cao')).not.toBeInTheDocument()
    expect(stale.queryByText(/°C/)).not.toBeInTheDocument()

    const none = within(screen.getByRole('listitem', { name: 'Robot amr-none' }))
    expect(none.getAllByText(/Chưa có dữ liệu/)).toHaveLength(2)
  })

  it('titles each card with what its figures mean now, not just what it measures', () => {
    const { unmount } = inRouter(<FleetBreakdown kpis={kpis()} robots={[]} />)
    expect(screen.getByRole('heading', { name: '1 trên 3 robot chưa trực tuyến' })).toBeInTheDocument()
    unmount()
    const all = inRouter(<FleetBreakdown kpis={kpis({ connectedRobots: 3, disconnectedRobots: 0 })} robots={[]} />)
    expect(screen.getByRole('heading', { name: 'Cả 3 robot đang trực tuyến' })).toBeInTheDocument()
    all.unmount()
    const queue = inRouter(<WorkQueueChart kpis={kpis()} />)
    expect(screen.getByRole('heading', { name: '7 việc trong hàng chờ' })).toBeInTheDocument()
    expect(screen.getByText('Nhiều nhất: POI chờ kiểm chứng (4)')).toBeInTheDocument()
    queue.unmount()
    // Only a current reading is counted: the stale robot's 10% battery and 99% CPU are not news about now.
    inRouter(<RobotResourceChart robots={[
      robot({ id: 'low', robotCode: 'amr-low', batteryPercent: 12 }),
      robot({ id: 'ok', robotCode: 'amr-ok' }),
      robot({ id: 'stale', robotCode: 'amr-stale', syncFresh: false, batteryPercent: 10, diagnosticsFresh: false, cpuPercent: 99 }),
    ]} />)
    expect(screen.getByRole('heading', { name: '1 robot pin yếu hoặc CPU tải cao' })).toBeInTheDocument()
  })
})

const item = (overrides: Partial<TechnicalActionItem>): TechnicalActionItem => ({
  type: 'POI_QUEUE', severity: 'INFO', title: '5 POI đang chờ kiểm chứng', description: 'Có đề xuất POI mới.', targetId: null, linkUrl: '/technical/pois', ...overrides,
})

describe('Technical overview health summary', () => {
  const summary = () => within(screen.getByRole('region', { name: 'Tóm tắt tình trạng' }))

  it('names the one serious item and opens it', () => {
    inRouter(<HealthSummary kpis={kpis()} robots={undefined} items={[
      item({ type: 'ROBOT_OFFLINE', severity: 'DANGER', title: 'AMR-02 mất kết nối', description: 'Không nhận được đồng bộ.', linkUrl: '/technical/monitoring?robot=AMR-02' }),
      item({}),
    ]} />)
    expect(summary().getByRole('heading', { name: 'Việc nghiêm trọng: AMR-02 mất kết nối' })).toBeInTheDocument()
    expect(summary().getByText('Không nhận được đồng bộ.')).toBeInTheDocument()
    expect(summary().getByRole('link', { name: 'Xử lý ngay' })).toHaveAttribute('href', '/technical/monitoring?robot=AMR-02')
  })

  it('counts several serious items and points at the first', () => {
    inRouter(<HealthSummary kpis={kpis()} robots={undefined} items={[
      item({ severity: 'DANGER', title: 'AMR-02 mất kết nối', linkUrl: '/technical/monitoring?robot=AMR-02' }),
      item({ severity: 'DANGER', title: 'AMR-03 sai bản đồ' }),
    ]} />)
    expect(summary().getByRole('heading', { name: '2 việc nghiêm trọng cần xử lý' })).toBeInTheDocument()
    expect(summary().getByText(/Việc đầu tiên: AMR-02 mất kết nối/)).toBeInTheDocument()
  })

  it('says nothing is serious when only warnings wait', () => {
    inRouter(<HealthSummary kpis={kpis()} robots={undefined} items={[item({ severity: 'WARNING', title: '1 tuyến cần chạy lại', linkUrl: '/technical/route-tests' })]} />)
    expect(summary().getByRole('heading', { name: 'Không có sự cố nghiêm trọng, còn 1 việc đang chờ' })).toBeInTheDocument()
    expect(summary().getByRole('link', { name: 'Mở việc đầu tiên' })).toHaveAttribute('href', '/technical/route-tests')
  })

  it('says all clear with the connection count and offers no link when nothing waits', () => {
    inRouter(<HealthSummary kpis={kpis()} robots={undefined} items={[]} />)
    expect(summary().getByRole('heading', { name: 'Mọi thứ ổn, không có việc kỹ thuật cần xử lý' })).toBeInTheDocument()
    expect(summary().getByText('2/3 robot trực tuyến.')).toBeInTheDocument()
    expect(summary().queryByRole('link')).not.toBeInTheDocument()
  })
})
