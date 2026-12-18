import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fleetKey, type FleetRobot, type FleetSnapshot } from '../../features/staff/operations/fleet-telemetry'
import { useAuthStore } from '../../stores/auth-store'
import DigitalTwinPage from './DigitalTwinPage'

// WebGL is checked in a browser; here the scene only says what it was given.
type SceneRobot = { id: string; name: string; synthetic?: boolean; stale: boolean; labelNote?: string; focused: boolean }
vi.mock('../../features/digital-twin/TwinScene', () => ({
  default: ({ modelKey, robots, focus, route, follow, trails }: { modelKey?: string; robots: SceneRobot[]; focus?: { position: number[] } | null; route?: { stops: { name: string }[]; targetIndex: number | null } | null; follow?: { id: string } | null; trails?: unknown[] }) =>
    <div data-testid="scene">
      <span data-testid="scene-model">{modelKey}</span>
      <span data-testid="scene-follow">{follow ? follow.id : 'none'}</span>
      <span data-testid="scene-trails">{trails ? 'trails' : 'no trails'}</span>
      <span data-testid="scene-robots">{robots.map(robot => `${robot.name}${robot.synthetic ? '(sim)' : ''}${robot.stale ? `[${robot.labelNote}]` : ''}${robot.focused ? '*' : ''}`).join(',')}</span>
      <span data-testid="scene-focus">{focus ? 'focus' : 'none'}</span>
      <span data-testid="scene-route">{route ? `${route.stops.map(stop => stop.name).join('>')} @${route.targetIndex}` : 'no route'}</span>
    </div>,
}))

const robot = (patch: Partial<FleetRobot> = {}): FleetRobot => ({
  id: 'amr_01', name: 'AMR 01', connectionState: 'Live', batteryPercent: 80, lastSeenAt: new Date().toISOString(),
  telemetryAgeSeconds: 0, source: 'Physical', pose: { x: -0.319, y: -0.535, yaw: 0, capturedAt: new Date().toISOString() },
  poseAgeSeconds: 0.5, localized: true, motionReady: true, syncFresh: true, poseFresh: true, executionStatus: 'IDLE',
  mapKey: 'map2-v2', frameId: 'map', legId: null, faultCode: null, needsCheck: false, ...patch,
})

const RUNNING = {
  id: 'tour-run', name: 'Tour sáng', description: null, routeId: 'r', routeName: 'Tuyến', activeRouteId: 'r', scheduledStartAt: '2026-11-15T02:00:00Z',
  state: 'RUNNING', createdByUserId: 'u', createdAt: '2026-11-01T00:00:00Z', updatedAt: null, rowVersion: 'v', registrationCount: 1, invitationCount: 1, routeRevisionId: 'rev',
  reservation: { robotCode: 'amr_02', startsAt: '2026-11-15T01:45:00Z', endsAt: '2026-11-15T03:00:00Z', measuredDurationSeconds: 600, expectedDurationSeconds: 900, releasedAt: null },
  execution: { operationalStatus: 'NORMAL', assistanceReason: null, currentStep: 'NAVIGATING', commandState: 'ACCEPTED', needsReconcile: false },
}
const DETAIL = {
  tour: RUNNING, reservation: RUNNING.reservation,
  execution: { currentRevisionStopId: 'stop-2', currentStep: 'NAVIGATING', operationalStatus: 'NORMAL' },
  routeRevision: { revisionId: 'rev', mapVersionId: 'mv', mapKey: 'map2-v2', startX: 0, startY: 0, endMode: 'LAST_POI', endX: null, endY: null, stops: [
    { id: 'stop-1', stopOrder: 1, name: 'Sảnh', poiRevisionId: 'p1', x: 0, y: 0, yaw: 0, dwellSeconds: 30 },
    { id: 'stop-2', stopOrder: 2, name: 'Phòng Lab', poiRevisionId: 'p2', x: 1, y: 1, yaw: 0, dwellSeconds: 30 },
  ] },
}

let running: unknown[] = []
function renderAt(path: string, robots: FleetRobot[] | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (robots) client.setQueryData<FleetSnapshot>(fleetKey, { robots, receivedAt: Date.now() })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/staff/digital-twin" element={<DigitalTwinPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
  return client
}
const simSwitch = () => screen.getByRole('switch', { name: 'Robot mô phỏng' })

beforeEach(() => {
  running = []
  useAuthStore.getState().setAuth('test-token', { userId: 'u', username: 'staff', role: 'Staff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    const json = (data: unknown, extra = {}) => new Response(JSON.stringify({ success: true, data, ...extra }), { status: 200 })
    if (url.pathname === '/api/staff/manage/tours') {
      const rows = url.searchParams.get('phase') === 'RUNNING' ? running : []
      return json(rows, { pagination: { page: 1, pageSize: 20, totalItems: rows.length, totalPages: 1 } })
    }
    if (url.pathname === '/api/staff/manage/tours/tour-run') return json(DETAIL)
    return new Response(JSON.stringify({ success: false }), { status: 404 })
  }))
})
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('Digital Twin page', () => {
  it('shows only the real robot by default, with the simulation off and the camera on it', async () => {
    renderAt('/staff/digital-twin', [robot()])
    expect(screen.getByRole('heading', { name: 'Digital Twin', level: 1 })).toBeInTheDocument()
    expect(simSwitch()).not.toBeChecked()
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^amr_01\*$/)
    expect(screen.getByTestId('scene-focus')).toHaveTextContent('focus')
    expect(screen.getByTestId('fleet-summary')).toHaveTextContent('1 robot thật · amr_01 đang chờ')
    expect(screen.queryByText(/6 robot · Chưa kết nối miniPC/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Mô phỏng \(/)).not.toBeInTheDocument()
    // Traffic and density exist only with the simulation.
    expect(screen.getByRole('button', { name: 'Giao thông' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Mật độ di chuyển' })).toBeDisabled()
    // Nothing moves on its own: the scene draws only when something changes.
    expect(screen.getByTestId('twin-stage')).toHaveAttribute('data-frameloop', 'demand')
  })

  it('never counts simulated robots: S1–S6 are dimmed extras, not real robots', async () => {
    renderAt('/staff/digital-twin', [robot()])
    fireEvent.click(simSwitch())
    const scene = await screen.findByTestId('scene-robots')
    expect(scene).toHaveTextContent('amr_01*,S1(sim),S2(sim),S3(sim),S4(sim),S5(sim),S6(sim)')
    expect(screen.getByTestId('twin-stage')).toHaveAttribute('data-frameloop', 'always')
    expect(screen.getByTestId('fleet-summary')).toHaveTextContent(/^1 robot thật · amr_01 đang chờ$/)
    expect(screen.getByRole('heading', { name: 'Robot thật (1)' })).toBeInTheDocument()
    expect(screen.getByText('Mô phỏng (6)')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('dữ liệu mô phỏng, không phải robot thật')
    expect(screen.getByRole('button', { name: 'Mật độ di chuyển' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Mật độ di chuyển' }))
    expect(screen.getByRole('note')).toHaveTextContent('Mật độ di chuyển tính từ dữ liệu mô phỏng')
  })

  it('offers the simulation when no real robot has ever sent a pose', async () => {
    renderAt('/staff/digital-twin', [robot({ pose: null, poseAgeSeconds: null })])
    expect(screen.getByText('Chưa có robot thật nào gửi vị trí')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bật mô phỏng để xem demo' }))
    expect(simSwitch()).toBeChecked()
    expect(screen.queryByText('Chưa có robot thật nào gửi vị trí')).not.toBeInTheDocument()
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent('S1(sim)')
  })

  it('lets Staff dismiss the no-pose notice to inspect the 3D campus map freely even while a Tour runs', () => {
    running = [RUNNING]
    renderAt('/staff/digital-twin', [robot({ pose: null, poseAgeSeconds: null })])
    expect(screen.getByText('Chưa có robot thật nào gửi vị trí')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xem bản đồ 3D' }))
    expect(screen.queryByText('Chưa có robot thật nào gửi vị trí')).not.toBeInTheDocument()
  })

  it('locks the simulation off while a Tour is RUNNING, and draws that robot’s route', async () => {
    running = [RUNNING]
    renderAt('/staff/digital-twin?robot=amr_02', [robot(), robot({ id: 'amr_02', executionStatus: 'NAVIGATING' })])
    expect(await screen.findByText('Đang có Tour chạy, đã tắt mô phỏng')).toBeInTheDocument()
    expect(simSwitch()).toBeDisabled()
    expect(simSwitch()).not.toBeChecked()
    expect(screen.getByTestId('twin-stage')).toHaveAttribute('data-frameloop', 'demand')
    expect(await screen.findByTestId('scene-route')).toHaveTextContent('Sảnh>Phòng Lab @1')
    const details = screen.getByRole('region', { name: 'Chi tiết amr_02' })
    expect(within(details).getByRole('link', { name: 'Tour sáng' })).toHaveAttribute('href', '/staff/live/tour-run')
    expect(within(details).getByText('2. Phòng Lab')).toBeInTheDocument()
    const tours = screen.getByRole('region', { name: 'Tour đang chạy (1)' })
    expect(within(tours).getByRole('link', { name: 'Tour sáng' })).toHaveAttribute('href', '/staff/live/tour-run')
    expect(screen.getByTestId('fleet-summary')).toHaveTextContent('2 robot thật · amr_01 đang chờ · amr_02 đang chạy')
  })

  it('follows the robot in view and draws its trail, both of which can be switched off', async () => {
    renderAt('/staff/digital-twin', [robot()])
    expect(await screen.findByTestId('scene-follow')).toHaveTextContent('amr_01')
    expect(screen.getByTestId('scene-trails')).toHaveTextContent(/^trails$/)
    fireEvent.click(screen.getByRole('button', { name: 'Thôi bám theo robot' }))
    expect(screen.getByTestId('scene-follow')).toHaveTextContent('none')
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn vệt đường đi' }))
    expect(screen.getByTestId('scene-trails')).toHaveTextContent('no trails')
  })

  it('shows the running Tour’s progress over the map for the robot in view', async () => {
    running = [RUNNING]
    renderAt('/staff/digital-twin?robot=amr_02', [robot(), robot({ id: 'amr_02', executionStatus: 'NAVIGATING' })])
    const progress = await screen.findByRole('status', { name: 'Tiến độ Tour' })
    expect(within(progress).getByText('Tour sáng')).toBeInTheDocument()
    expect(within(progress).getByText('Điểm dừng 2/2: Phòng Lab')).toBeInTheDocument()
    expect(within(progress).getByText('Đã qua 1/2 điểm dừng')).toBeInTheDocument()
  })

  it('opens the robot camera only when asked', async () => {
    renderAt('/staff/digital-twin', [robot()])
    await screen.findByTestId('scene-robots')
    expect(screen.queryByRole('region', { name: 'Camera amr_01' })).not.toBeInTheDocument()
    expect(vi.mocked(fetch).mock.calls.some(([input]) => String(input).includes('/camera-lease'))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Xem camera robot' }))
    expect(screen.getByRole('region', { name: 'Camera amr_01' })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('region', { name: 'Camera amr_01' })).getByRole('button', { name: 'Đóng camera robot' }))
    expect(screen.queryByRole('region', { name: 'Camera amr_01' })).not.toBeInTheDocument()
  })

  it('reads ?robot= to choose the robot in view', async () => {
    renderAt('/staff/digital-twin?robot=AMR_02', [robot({ poseAgeSeconds: 0.1 }), robot({ id: 'amr_02', poseAgeSeconds: 1 })])
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent('amr_01,amr_02*')
  })

  it('greys a stale robot and says how old its data is', async () => {
    renderAt('/staff/digital-twin', [robot({ poseAgeSeconds: 125 })])
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent('amr_01[dữ liệu cũ, 2 phút trước]')
    expect(screen.getByTestId('fleet-summary')).toHaveTextContent('1 robot thật · amr_01 dữ liệu cũ')
  })

  it('draws a robot on the Tầng 1 khu 1 map on ĐH FPT HCM tầng 1 only', async () => {
    renderAt('/staff/digital-twin', [robot({ id: 'amr_05', name: 'AMR 05', mapKey: 'tang-1-khu-1-v1', pose: { x: 40, y: 10, yaw: 0, capturedAt: new Date().toISOString() } })])
    // NVH tầng 6 opens first; this map is not fitted to it.
    expect(await screen.findByTestId('scene-model')).toHaveTextContent('nvh-v3')
    expect(screen.getByTestId('scene-robots')).toBeEmptyDOMElement()
    fireEvent.click(screen.getByRole('button', { name: 'ĐH FPT HCM tầng 1' }))
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^amr_05\*$/)
    expect(screen.getByTestId('scene-focus')).toHaveTextContent('focus')
    expect(screen.getByRole('note')).toHaveTextContent('chỉ robot chạy bản đồ Tầng 1 khu 1 hiện trên đó')
    expect(screen.getByRole('button', { name: 'Bay tới amr_05' })).toBeEnabled()
  })

  it('switches the 3D map to ĐH FPT HCM tầng 1, where a map2 robot is not drawn', async () => {
    renderAt('/staff/digital-twin', [robot()])
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^amr_01\*$/)
    expect(screen.getByTestId('scene-model')).toHaveTextContent('nvh-v3')
    fireEvent.click(screen.getByRole('button', { name: 'ĐH FPT HCM tầng 1' }))
    expect(await screen.findByTestId('scene-model')).toHaveTextContent('fpt-hcm-f1')
    // map2-v2 is fitted to NVH tầng 6 only: the robot stays listed but is not drawn.
    expect(screen.getByTestId('scene-robots')).toBeEmptyDOMElement()
    expect(screen.getByRole('note')).toHaveTextContent('chỉ robot chạy bản đồ Tầng 1 khu 1 hiện trên đó')
    expect(within(screen.getByRole('region', { name: 'Chi tiết amr_01' })).getByText('Bản đồ này chưa hiệu chỉnh với mô hình ĐH FPT HCM tầng 1.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bay tới amr_01' })).toBeDisabled()
    // FPT has its own simulation: three robots round the corridor loop; traffic and density stay NVH's.
    fireEvent.click(simSwitch())
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^S1\(sim\),S2\(sim\),S3\(sim\)$/)
    expect(screen.getByText('Mô phỏng (3)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Giao thông' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'NVH tầng 6' }))
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent('amr_01*,S1(sim),S2(sim),S3(sim),S4(sim),S5(sim),S6(sim)')
  })

  it('draws a robot on betea-v2 on the Quán Cafe Beta 3D map and jumps there when ?robot= requests it', async () => {
    renderAt('/staff/digital-twin', [robot({ id: 'amr_beta', name: 'AMR Beta', mapKey: 'betea-v2', pose: { x: 2.2, y: 0.4, yaw: 0.1, capturedAt: new Date().toISOString() } })])
    expect(await screen.findByTestId('scene-model')).toHaveTextContent('nvh-v3')
    expect(screen.getByTestId('scene-robots')).toBeEmptyDOMElement()
    fireEvent.click(screen.getByRole('button', { name: 'Quán Cafe Beta' }))
    expect(await screen.findByTestId('scene-model')).toHaveTextContent('fpt-beta')
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^amr_beta\*$/)
    expect(screen.getByRole('note')).toHaveTextContent('Mô hình 3D Quán Cafe Beta dựng tỉ lệ 1:1 theo bản đồ LiDAR betea-v2')
    fireEvent.click(simSwitch())
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent('amr_beta*,S1(sim),S2(sim)')

    cleanup()
    renderAt('/staff/digital-twin?robot=amr_beta', [robot({ id: 'amr_beta', name: 'AMR Beta', mapKey: 'betea-v2', pose: { x: 0, y: 0.2, yaw: 0, capturedAt: new Date().toISOString() } })])
    expect(await screen.findByTestId('scene-model')).toHaveTextContent('fpt-beta')
    expect(await screen.findByTestId('scene-robots')).toHaveTextContent(/^amr_beta\*$/)
  })

  it('shows the renderer numbers only with ?perf=1', () => {
    renderAt('/staff/digital-twin', [robot()])
    expect(screen.queryByLabelText('Hiệu năng 3D')).not.toBeInTheDocument()
    cleanup()
    renderAt('/staff/digital-twin?perf=1', [robot()])
    const overlay = screen.getByLabelText('Hiệu năng 3D')
    for (const label of ['FPS', 'Lệnh vẽ', 'Tam giác', 'Texture']) expect(within(overlay).getByText(label)).toBeInTheDocument()
    expect(within(overlay).getByText('demand')).toBeInTheDocument()
  })

  it('counts the real robots by state, lists their problems and picks one from the list', async () => {
    renderAt('/staff/digital-twin', [robot(), robot({ id: 'amr_02', faultCode: 'MOTOR_OVERHEAT', executionStatus: 'FAULT' }), robot({ id: 'amr_03', pose: null })])
    const overview = await screen.findByLabelText('Số robot theo trạng thái')
    expect(overview).toHaveTextContent('Tổng robot thật3')
    expect(overview).toHaveTextContent('Sẵn sàng1')
    expect(overview).toHaveTextContent('Mất tín hiệu1')
    const alerts = screen.getByRole('list', { name: 'Cảnh báo robot' })
    expect(within(alerts).getAllByRole('listitem').map(item => item.textContent)).toEqual(['amr_02Lỗi thiết bị MOTOR_OVERHEAT', 'amr_03Chưa gửi vị trí'])
    expect(screen.getByRole('region', { name: 'Robot đang chọn' })).toHaveTextContent('amr_01')
    fireEvent.click(within(alerts).getByRole('button', { name: /amr_02/ }))
    expect(screen.getByRole('region', { name: 'Chi tiết amr_02' })).toBeInTheDocument()
    expect(screen.getByTestId('scene-robots')).toHaveTextContent('amr_02*')
    expect(within(screen.getByRole('listitem', { name: 'Robot amr_02' })).getAllByRole('button')[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Bay tới amr_03' })).toBeDisabled()
  })

  it('logs what this page saw: each robot once when it first reports, then only changes', async () => {
    const client = renderAt('/staff/digital-twin', [robot()])
    const log = await screen.findByRole('list', { name: 'Nhật ký sự kiện' })
    expect(within(log).getAllByRole('listitem')).toHaveLength(1)
    expect(log).toHaveTextContent('amr_01 báo về · ')
    // The hub re-sends the same state every second: nothing new is logged.
    await act(async () => { client.setQueryData<FleetSnapshot>(fleetKey, { robots: [robot()], receivedAt: Date.now() }); await new Promise(resolve => setTimeout(resolve, 10)) })
    expect(within(log).getAllByRole('listitem')).toHaveLength(1)
    await act(async () => { client.setQueryData<FleetSnapshot>(fleetKey, { robots: [robot({ pose: null })], receivedAt: Date.now() }); await new Promise(resolve => setTimeout(resolve, 10)) })
    expect(within(log).getAllByRole('listitem')[0]).toHaveTextContent(/amr_01: .+ → Chưa gửi vị trí/)
  })

  it('names every icon-only button with a title and a label', () => {
    renderAt('/staff/digital-twin', [robot()])
    for (const name of ['Nhìn từ trên', 'Toàn màn hình', 'Hiện tên điểm dừng', 'Thôi bám theo robot', 'Ẩn vệt đường đi', 'Xem camera robot']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('title', name)
    }
  })
})
