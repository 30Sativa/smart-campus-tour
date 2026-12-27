import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { FleetBreakdown, HealthSummary, WorkQueueChart } from './TechnicalOverviewCharts'
import type { TechnicalActionItem, TechnicalKpiSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption, RobotReadinessState } from '../robots/api/robots'

const kpis = (overrides: Partial<TechnicalKpiSummary> = {}): TechnicalKpiSummary => ({
  totalRobots: 3, connectedRobots: 2, awaitingDataRobots: 0, disconnectedRobots: 1, unconfirmedRobots: 0, wrongMapRobots: 0,
  heldForInspectionCount: 1, pendingPoiVerificationsCount: 4, pendingRouteTestsCount: 2, activeMapVersionsCount: 2, ...overrides,
})

const physical = (id: string, state: RobotReadinessState) => ({
  id, readiness: { state, reasonCode: null, reason: null, mapVersionId: null, mapLabel: null, deploymentCheckedAt: null },
}) as unknown as PhysicalRobotOption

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

  it('titles each card with what its figures mean now, not just what it measures', () => {
    const { unmount } = inRouter(<FleetBreakdown kpis={kpis()} robots={[]} />)
    expect(screen.getByRole('heading', { name: '1 trên 3 robot chưa trực tuyến' })).toBeInTheDocument()
    unmount()
    const all = inRouter(<FleetBreakdown kpis={kpis({ connectedRobots: 3, disconnectedRobots: 0 })} robots={[]} />)
    expect(screen.getByRole('heading', { name: 'Cả 3 robot đang trực tuyến' })).toBeInTheDocument()
    all.unmount()
    inRouter(<WorkQueueChart kpis={kpis()} />)
    expect(screen.getByRole('heading', { name: '7 việc trong hàng chờ' })).toBeInTheDocument()
    expect(screen.getByText('Nhiều nhất: POI chờ kiểm chứng (4)')).toBeInTheDocument()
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
