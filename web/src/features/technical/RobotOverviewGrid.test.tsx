import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { RobotOverviewGrid } from './RobotOverviewGrid'
import type { TechnicalRobotSummary } from './api/diagnostics-api'
import type { PhysicalRobotOption, RobotReadinessState } from '../robots/api/robots'

const robot = (overrides: Partial<TechnicalRobotSummary>): TechnicalRobotSummary => ({
  id: 'r', robotCode: 'amr-01', displayName: null, connectionStatus: 'CONNECTED', syncFresh: true, lastSeenAt: '2026-11-05T08:00:00Z',
  batteryPercent: 82, assignedMapKey: null, assignedFrameId: null, latestDeployedMapKey: null, latestDeployedFrameId: null,
  latestDeploymentPassed: null, contextMismatch: false, localized: true, motionReady: true, needsInspection: false, currentTourId: null,
  currentTourName: null, currentTourState: null, rowVersion: 'AAAA', configVersion: 1, hasDiagnostics: true, diagnosticsFresh: true, cpuPercent: 37,
  cpuTemperatureCelsius: 61, lidarStatus: 'OK', imuStatus: 'OK', ...overrides,
} as TechnicalRobotSummary)

const physical = (id: string, state: RobotReadinessState) => ({
  id, readiness: { state, reasonCode: null, reason: null, mapVersionId: null, mapLabel: null, deploymentCheckedAt: null },
}) as unknown as PhysicalRobotOption

const grid = (robots: TechnicalRobotSummary[], fleet?: PhysicalRobotOption[]) => render(
  <MemoryRouter><RobotOverviewGrid robots={robots} physical={fleet} mapLabelOf={() => null} empty={<p>Trống</p>} /></MemoryRouter>,
)

describe('Technical overview robot cards', () => {
  // The screenshot case: amr-02 is the one online robot and came last from the server; it now opens the grid.
  it('shows online robots first and keeps the server order inside each connection state', () => {
    grid([
      robot({ id: 'a', robotCode: 'amr-awaiting', connectionStatus: 'AWAITING_DATA', syncFresh: false }),
      robot({ id: 'o', robotCode: 'amr-offline', connectionStatus: 'DISCONNECTED', syncFresh: false }),
      robot({ id: 'u', robotCode: 'amr-unconfirmed', connectionStatus: 'UNCONFIRMED', syncFresh: false, lastSeenAt: null }),
      robot({ id: 'c1', robotCode: 'amr-online-1' }),
      robot({ id: 'w', robotCode: 'amr-wrong-map', connectionStatus: 'WRONG_MAP' }),
      robot({ id: 'c2', robotCode: 'amr-online-2' }),
    ])
    expect(screen.getAllByRole('listitem').map(card => card.getAttribute('aria-label'))).toEqual([
      'Robot amr-online-1', 'Robot amr-online-2', 'Robot amr-wrong-map', 'Robot amr-offline', 'Robot amr-awaiting', 'Robot amr-unconfirmed',
    ])
  })

  it('draws only current readings, marks stale ones and flags low battery and high CPU in words', () => {
    grid([
      robot({ id: 'low', robotCode: 'amr-low', batteryPercent: 12, cpuPercent: 91 }),
      robot({ id: 'stale', robotCode: 'amr-stale', syncFresh: false, batteryPercent: 10, diagnosticsFresh: false, cpuPercent: 99 }),
      robot({ id: 'none', robotCode: 'amr-none', lastSeenAt: null, syncFresh: false, batteryPercent: null, hasDiagnostics: false, diagnosticsFresh: false, cpuPercent: null }),
    ])
    const low = within(screen.getByRole('listitem', { name: 'Robot amr-low' }))
    expect(low.getByText('Pin yếu')).toBeInTheDocument()
    expect(low.getByText('Tải cao')).toBeInTheDocument()
    // The temperature rides in the CPU line's tooltip, next to the load.
    expect(low.getByTitle('CPU: 91%, 61 °C')).toBeInTheDocument()

    // An old report keeps its battery figure marked old with no alarm; an old CPU load is not printed at all.
    const stale = within(screen.getByRole('listitem', { name: 'Robot amr-stale' }))
    expect(stale.getByText('cũ')).toBeInTheDocument()
    expect(stale.getByText('10%')).toBeInTheDocument()
    expect(stale.getByText(/Dữ liệu cũ/)).toBeInTheDocument()
    expect(stale.queryByText('99%')).not.toBeInTheDocument()
    expect(stale.queryByText('Pin yếu')).not.toBeInTheDocument()
    expect(stale.queryByText('Tải cao')).not.toBeInTheDocument()
    expect(stale.queryByText(/°C/)).not.toBeInTheDocument()
    expect(stale.queryByTitle(/°C/)).not.toBeInTheDocument()

    const none = within(screen.getByRole('listitem', { name: 'Robot amr-none' }))
    expect(none.getAllByText('Chưa có')).toHaveLength(2)
  })

  it('titles the grid with how many robots need a look, counting only current readings', () => {
    const { unmount } = grid([
      robot({ id: 'low', robotCode: 'amr-low', batteryPercent: 12 }),
      robot({ id: 'ok', robotCode: 'amr-ok' }),
      // A stale 10% battery and 99% CPU are not news about now.
      robot({ id: 'stale', robotCode: 'amr-stale', syncFresh: false, batteryPercent: 10, diagnosticsFresh: false, cpuPercent: 99 }),
    ])
    expect(screen.getByRole('heading', { name: '1 trên 3 robot cần chú ý' })).toBeInTheDocument()
    unmount()
    grid([robot({ id: 'ok', robotCode: 'amr-ok' })], [physical('ok', 'READY')])
    expect(screen.getByRole('heading', { name: 'Cả 1 robot không có gì cần chú ý' })).toBeInTheDocument()
  })

  it('counts a disconnected robot, one held for inspection and one the server does not call ready', () => {
    grid([
      robot({ id: 'off', robotCode: 'amr-off', connectionStatus: 'DISCONNECTED', syncFresh: false }),
      robot({ id: 'held', robotCode: 'amr-held', needsInspection: true }),
      robot({ id: 'setup', robotCode: 'amr-setup' }),
      robot({ id: 'ok', robotCode: 'amr-ok' }),
    ], [physical('off', 'NOT_READY'), physical('held', 'READY'), physical('setup', 'NOT_SET_UP'), physical('ok', 'READY')])
    expect(screen.getByRole('heading', { name: '3 trên 4 robot cần chú ý' })).toBeInTheDocument()
    // The hold is one of the card's notes: counted beside "Chi tiết", read once it opens.
    const held = within(screen.getByRole('listitem', { name: 'Robot amr-held' }))
    fireEvent.click(held.getByRole('button', { name: /^Chi tiết/ }))
    expect(held.getByText('Chờ kiểm tra tại chỗ')).toBeInTheDocument()
    const setup = within(screen.getByRole('listitem', { name: 'Robot amr-setup' }))
    expect(setup.getByText('Chưa thiết lập')).toBeInTheDocument()
    // A robot not set up gets the way to its setup; a ready one does not.
    expect(setup.getByRole('link', { name: 'Mở thiết lập' })).toHaveAttribute('href', '/technical/robots?robot=setup')
    expect(within(screen.getByRole('listitem', { name: 'Robot amr-ok' })).queryByRole('link', { name: 'Mở thiết lập' })).not.toBeInTheDocument()
  })

  it('keeps the card short: connection and map on one line, no sensor line and no last-seen footer', () => {
    grid([robot({ id: 'ok', robotCode: 'amr-ok' })], [physical('ok', 'READY')])
    const card = within(screen.getByRole('listitem', { name: 'Robot amr-ok' }))
    expect(card.getByText('Trực tuyến').parentElement).toHaveTextContent('Trực tuyến · chưa gán bản đồ')
    expect(card.getByText('Sẵn sàng')).toBeInTheDocument()
    expect(card.queryByText(/LiDAR/)).not.toBeInTheDocument()
    expect(card.queryByText(/Lần nhận cuối/)).not.toBeInTheDocument()
  })

  it('folds the long text behind "Chi tiết": hidden at first, counted, and opened in place with aria-expanded', () => {
    grid([robot({
      id: 'm', robotCode: 'amr-01', displayName: 'Robot tầng 1', connectionStatus: 'AWAITING_DATA', syncFresh: false, assignedMapKey: 'tang-1-v1',
      contextMismatch: true, needsInspection: true, lastSeenAt: '2026-12-08T06:43:00Z',
    })], [{ id: 'm', readiness: { state: 'NOT_READY', reasonCode: 'X', reason: 'Robot amr_01 chưa kiểm tra triển khai trên Tầng 1 · v1.', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null } } as unknown as PhysicalRobotOption])
    const card = within(screen.getByRole('listitem', { name: 'Robot amr-01' }))
    // Folded: the name, the chip, one short status line and the meters; no warning sentence, MapKey or last report.
    expect(card.getByText('Chưa nhận dữ liệu').parentElement).toHaveTextContent('Chưa nhận dữ liệu · tang-1-v1')
    expect(card.queryByText('Robot amr_01 chưa kiểm tra triển khai trên Tầng 1 · v1.')).not.toBeInTheDocument()
    expect(card.queryByText('Chờ kiểm tra tại chỗ')).not.toBeInTheDocument()
    expect(card.queryByText('MapKey tang-1-v1')).not.toBeInTheDocument()
    expect(card.queryByText('Lần nhận cuối')).not.toBeInTheDocument()

    const toggle = card.getByRole('button', { name: /^Chi tiết/ })
    // A native button, so Tab reaches it and Enter or Space opens it; it names the part it opens and counts the notes inside.
    expect(toggle.tagName).toBe('BUTTON')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('2 lưu ý')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const details = card.getByTestId('robot-card-details')
    expect(toggle).toHaveAttribute('aria-controls', details.id)
    expect(within(details).getByText('Robot amr_01 chưa kiểm tra triển khai trên Tầng 1 · v1.')).toBeInTheDocument()
    expect(within(details).getByText('Chờ kiểm tra tại chỗ')).toBeInTheDocument()
    expect(within(details).getByText('MapKey tang-1-v1')).toBeInTheDocument()
    expect(within(details).getByText('Lần nhận cuối')).toBeInTheDocument()
    // A current Mini PC report adds its temperature, which the folded card keeps only in the CPU tooltip.
    expect(within(details).getByText('Nhiệt độ CPU')).toBeInTheDocument()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(card.queryByTestId('robot-card-details')).not.toBeInTheDocument()
  })

  it('gives the server reason a robot is not ready and its current Mini PC readings only inside the details', () => {
    grid([
      robot({ id: 'n', robotCode: 'amr-06', assignedMapKey: 'test-v1' }),
      robot({ id: 'old', robotCode: 'amr-old', diagnosticsFresh: false }),
    ], [
      { id: 'n', readiness: { state: 'NOT_READY', reasonCode: 'X', reason: 'Robot amr_06 chưa kiểm tra triển khai trên TEST · v1.', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null } } as unknown as PhysicalRobotOption,
      physical('old', 'READY'),
    ])
    const card = within(screen.getByRole('listitem', { name: 'Robot amr-06' }))
    expect(card.queryByText(/chưa kiểm tra triển khai/)).not.toBeInTheDocument()
    // A reason is not a warning of its own: the chip already says "Chưa sẵn sàng".
    expect(card.getByRole('button', { name: 'Chi tiết' })).not.toHaveTextContent('lưu ý')
    fireEvent.click(card.getByRole('button', { name: 'Chi tiết' }))
    expect(card.getByText('Robot amr_06 chưa kiểm tra triển khai trên TEST · v1.')).toBeInTheDocument()
    expect(card.getByText('61 °C')).toBeInTheDocument()
    expect(card.getByText('LiDAR bình thường · IMU bình thường')).toBeInTheDocument()

    const old = within(screen.getByRole('listitem', { name: 'Robot amr-old' }))
    fireEvent.click(old.getByRole('button', { name: 'Chi tiết' }))
    expect(old.queryByText('Nhiệt độ CPU')).not.toBeInTheDocument()
    expect(old.queryByText(/LiDAR/)).not.toBeInTheDocument()
  })

  it('names the robot as the link to its monitoring, with the code under a display name', () => {
    grid([robot({ id: 'ok', robotCode: 'amr-ok', displayName: 'Robot sảnh' })], [physical('ok', 'READY')])
    const card = within(screen.getByRole('listitem', { name: 'Robot amr-ok' }))
    const name = card.getByRole('link', { name: 'Giám sát amr-ok' })
    expect(name).toHaveTextContent('Robot sảnh')
    expect(name).toHaveAttribute('href', '/technical/monitoring?robot=amr-ok')
    expect(card.getByText('amr-ok')).toBeInTheDocument()
  })

  it('draws the CPU line from the snapshots the page has seen, and starts over when the reading goes old', () => {
    const view = (robots: TechnicalRobotSummary[], at: string) => (
      <MemoryRouter><RobotOverviewGrid robots={robots} physical={undefined} mapLabelOf={() => null} collectedAt={at} empty={<p>Trống</p>} /></MemoryRouter>
    )
    const { rerender } = render(view([robot({ id: 'a', cpuPercent: 20 })], '2026-11-05T08:00:00Z'))
    // One sample is not a line yet: the bar stands in.
    expect(screen.queryByTestId('cpu-sparkline')).not.toBeInTheDocument()
    rerender(view([robot({ id: 'a', cpuPercent: 45 })], '2026-11-05T08:00:10Z'))
    expect(screen.getByTestId('cpu-sparkline')).toBeInTheDocument()
    expect(screen.getByText('45%')).toBeInTheDocument()
    // The same snapshot again adds nothing; an old reading drops the line and the figure.
    rerender(view([robot({ id: 'a', diagnosticsFresh: false, cpuPercent: 45 })], '2026-11-05T08:00:20Z'))
    expect(screen.queryByTestId('cpu-sparkline')).not.toBeInTheDocument()
    rerender(view([robot({ id: 'a', cpuPercent: 30 })], '2026-11-05T08:00:30Z'))
    expect(screen.queryByTestId('cpu-sparkline')).not.toBeInTheDocument()
  })

  it('shows the empty state in place of the grid when no robot is in use', () => {
    grid([])
    expect(screen.getByRole('heading', { name: 'Chưa có robot để giám sát' })).toBeInTheDocument()
    expect(screen.getByText('Trống')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})
