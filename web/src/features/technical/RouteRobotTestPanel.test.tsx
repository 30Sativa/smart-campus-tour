import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from '../../components/ui/toast-store'
import { useAuthStore } from '../../stores/auth-store'
import { robotSetupPath, routeReturnPath } from './robot-readiness'
import { RouteRobotTestPanel } from './RouteRobotTestPanel'
import type { RouteLegEvidenceView, RouteRevisionRobotTestRunsView, RouteRobotTestLegView, RouteRobotTestRunView } from './api/route-tests'

/** A stop as the revision carries it; the map only reads its order and its pose. */
const stop = (poiRevisionId: string, name: string, stopOrder: number, x: number, y: number) => ({
  poiRevisionId, sourcePoiVerificationRecordId: `rec-${poiRevisionId}`, stopOrder, dwellSeconds: 30, headSteps: [],
  name, x, y, yaw: 0, cameraPreset: 'FRONT',
})

const route = {
  revisionId: 'rev-1', name: 'Tuyến thư viện', mapVersionId: 'map-v1', mapKey: 'thu-vien', verificationStatus: 'NOT_TESTED',
  startX: 1, startY: 1,
  stops: [stop('poi-a', 'Sảnh A', 1, 2, 1), stop('poi-b', 'Phòng B', 2, 3, 2), stop('poi-c', 'Phòng C', 3, 2, 3)],
}

const leg = (legIndex: number, fromNode: string, toNode: string, fromName: string, toName: string, status: RouteRobotTestLegView['status'], distanceErrorM: number | null = null, isApproach = false): RouteRobotTestLegView =>
  ({ legIndex, fromNode, toNode, fromName, toName, isApproach, status, distanceErrorM, failureCode: null, startedAt: null, finishedAt: null })

/** S → Sảnh A → Phòng B → Phòng C → S, after the approach leg from where the robot stood. */
const makeRun = (overrides: Partial<RouteRobotTestRunView> = {}): RouteRobotTestRunView => ({
  id: 'run-1', routeRevisionId: 'rev-1', mapVersionId: 'map-v1', robotId: 'robot-1', robotCode: 'amr-01', robotDisplayName: 'AMR 01',
  startedByUserId: 'tech-1', startedByName: 'Nguyễn Kỹ Thuật', startedAt: '2026-12-10T02:50:00Z', status: 'Running', currentLegIndex: 3, legCount: 5,
  failureCode: null, failureMessage: null, abortReason: null, finishedAt: null, passedRouteTestRunId: null, failedStops: [],
  legs: [
    leg(0, 'CURRENT', 'S', 'Vị trí hiện tại', 'Điểm xuất phát', 'Arrived', 1.5, true),
    leg(1, 'S', 'poi-a', 'Điểm xuất phát', 'Sảnh A', 'Arrived', 0.123),
    leg(2, 'poi-a', 'poi-b', 'Sảnh A', 'Phòng B', 'Arrived', 0.3),
    leg(3, 'poi-b', 'poi-c', 'Phòng B', 'Phòng C', 'Running'),
    leg(4, 'poi-c', 'S', 'Phòng C', 'Điểm xuất phát', 'Pending'),
  ],
  ...overrides,
})

const baseView: RouteRevisionRobotTestRunsView = {
  routeRevisionId: 'rev-1', canStart: true, blockerCode: null, blockerMessage: null, unverifiedPois: [],
  readyRobotId: 'robot-1', readyRobotCode: 'amr-01', readyRobotDisplayName: 'AMR 01', mapAreaName: 'Thư viện', mapVersionNumber: 2, runs: [],
}

let view: RouteRevisionRobotTestRunsView = baseView
/** What the revision list says after a start or cancel was sent; unset keeps `view`. */
let viewAfterPost: RouteRevisionRobotTestRunsView | null = null
let runReads: RouteRobotTestRunView | null = null
let evidence: RouteLegEvidenceView = { routeRevisionId: 'rev-1', legs: [] }
/** What the robot reports about itself; the map draws its pose only when it is on this route's map. */
let diagnostics: Record<string, unknown> = {}
let startReply: { status: number; body: unknown } | null = null
let requests: Array<{ url: URL; init?: RequestInit }> = []

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, message: 'OK', data, errors: null })
const posts = (path: string) => requests.filter(item => item.url.pathname === path && item.init?.method === 'POST')

function renderPanel(over: Partial<typeof route> = {}) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><RouteRobotTestPanel route={{ ...route, ...over }} /></MemoryRouter>
  </QueryClientProvider>)
}

/** The point sequence, one entry per point, as people read it. */
const points = () => within(screen.getByRole('list', { name: 'Các điểm của lần chạy' })).getAllByRole('listitem')

beforeEach(() => {
  view = baseView
  viewAfterPost = null
  runReads = null
  evidence = { routeRevisionId: 'rev-1', legs: [] }
  diagnostics = { robotCode: 'amr-01', assignedMapKey: 'thu-vien', telemetryFresh: true, pose: { x: 2.4, y: 1.8, yaw: 0.2, capturedAt: '2026-12-10T02:59:00Z' } }
  startReply = null
  requests = []
  useToastStore.setState({ toasts: [] })
  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    requests.push({ url, init })
    if (url.pathname === '/api/technical/route-revisions/rev-1/test-runs' && init?.method === 'POST') {
      if (startReply) return json(startReply.body, startReply.status)
      const started = makeRun({ id: 'run-2', status: 'Queued', currentLegIndex: 0, legs: makeRun().legs.map(item => ({ ...item, status: 'Pending' as const, distanceErrorM: null })) })
      viewAfterPost = { ...view, runs: [started, ...view.runs] }
      return ok(started)
    }
    if (url.pathname === '/api/technical/route-revisions/rev-1/test-runs') return ok(viewAfterPost ?? view)
    if (url.pathname === '/api/technical/route-revisions/rev-1/leg-evidence') return ok(evidence)
    if (url.pathname.match(/^\/api\/technical\/route-test-runs\/[^/]+\/cancel$/) && init?.method === 'POST') {
      // Since v1.41 a cancel is a heavy stop: the run ends Aborted with reason CANCELLED.
      const cancelled = { ...view.runs[0], status: 'Aborted' as const, abortReason: 'CANCELLED' as const, finishedAt: '2026-12-10T03:00:00Z' }
      viewAfterPost = { ...view, runs: [cancelled] }
      return ok(cancelled)
    }
    if (url.pathname.match(/^\/api\/technical\/route-test-runs\/[^/]+$/)) {
      const id = url.pathname.split('/').at(-1)
      return ok(runReads ?? [...(viewAfterPost?.runs ?? []), ...view.runs].find(item => item.id === id) ?? null)
    }
    if (url.pathname === '/api/technical/route-revisions/rev-1/return' && init?.method === 'POST') return ok({ ...route, routeId: 'route-1', verificationStatus: 'RETURNED' })
    if (url.pathname === '/api/technical/physical-robots') return ok([])
    // The map raster needs a real package, which jsdom cannot read; the map keeps its loading state here and is
    // looked at in the browser instead (e2e/technical-route-result.e2e.ts).
    if (url.pathname === '/api/maps/versions/map-v1') return ok(null)
    if (url.pathname === '/api/technical/robots/amr-01/diagnostics') return ok(diagnostics)
    return ok([])
  }))
})
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('RouteRobotTestPanel', () => {
  it('draws S → POIs → S with each leg state, the approach leg dimmed, and counts scored legs only in the summary', async () => {
    view = { ...baseView, runs: [makeRun()] }
    renderPanel()
    const block = within(await screen.findByRole('region', { name: 'Lần chạy' }))
    expect(await block.findByText('Chặng 3/4 · đang đi Phòng B → Phòng C')).toBeInTheDocument()
    const items = points()
    expect(items.map(item => item.textContent)).toEqual([
      'SVị trí hiện tại về điểm xuất phát✓ Đã tới · lệch 1,50 m',
      '1Sảnh A✓ Đã tới · lệch 0,12 m',
      '2Phòng B✓ Đã tới · lệch 0,30 m',
      '3Phòng CĐang đi',
      'SĐiểm xuất phátChưa đi',
    ])
    // The approach leg is shown, but quieter: it is not part of the test.
    expect(items[0]).toHaveClass('opacity-60')
    expect(items[1]).not.toHaveClass('opacity-60')
    expect(items[3]).toHaveAttribute('aria-current', 'step')
    // No new run while the robot is on this one; it is read on its own while open.
    expect(screen.queryByRole('button', { name: /Chạy thử tuyến|Chạy lại/ })).not.toBeInTheDocument()
    await waitFor(() => expect(requests.some(item => item.url.pathname === '/api/technical/route-test-runs/run-1')).toBe(true))
  })

  it('reads the map position from the robot on the run, and falls back to a straight leg when it reports no Nav2 path', async () => {
    view = { ...baseView, runs: [makeRun()] }
    renderPanel()
    const map = within(await screen.findByRole('region', { name: 'Vị trí robot trên bản đồ' }))
    await waitFor(() => expect(requests.some(item => item.url.pathname === '/api/technical/robots/amr-01/diagnostics')).toBe(true))
    // This robot reports no path, so the leg is drawn straight and the caption says why; nothing invents a path.
    expect(await map.findByText(/Robot chưa báo đường Nav2/)).toBeInTheDocument()
  })

  it('does not draw a pose the robot reports on another map', async () => {
    view = { ...baseView, runs: [makeRun()] }
    diagnostics = { ...diagnostics, assignedMapKey: 'khu-a' }
    renderPanel()
    const map = within(await screen.findByRole('region', { name: 'Vị trí robot trên bản đồ' }))
    expect(await map.findByText(/Robot báo vị trí trên bản đồ khác\./)).toBeInTheDocument()
  })

  it('says the robot is heading back to the start while on the approach leg', async () => {
    const legs = makeRun().legs.map(item => item.isApproach ? { ...item, status: 'Running' as const, distanceErrorM: null } : { ...item, status: 'Pending' as const, distanceErrorM: null })
    view = { ...baseView, runs: [makeRun({ currentLegIndex: 0, legs })] }
    renderPanel()
    expect(await screen.findByText('Đang về điểm xuất phát')).toBeInTheDocument()
    expect(points()[0]).toHaveTextContent('về điểm xuất phátĐang đi')
  })

  it('follows a running run to its end from its own read, and says who passed the route and when', async () => {
    view = { ...baseView, runs: [makeRun()] }
    runReads = makeRun({ status: 'Passed', finishedAt: '2026-12-10T03:05:00Z', legs: makeRun().legs.map(item => ({ ...item, status: 'Arrived' as const, distanceErrorM: item.distanceErrorM ?? 0.2 })) })
    renderPanel()
    expect(await screen.findByText('Tuyến PASS lúc 10:05 bởi Nguyễn Kỹ Thuật')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hủy' })).not.toBeInTheDocument()
    // The run just ended: the revision's list is read again for its PASS.
    await waitFor(() => expect(requests.filter(item => item.url.pathname === '/api/technical/route-revisions/rev-1/test-runs')).toHaveLength(2))
  })

  it('shows a passed route with its history, largest deviation and leg counts, and no start button', async () => {
    const passed = makeRun({ status: 'Passed', finishedAt: '2026-12-10T03:05:00Z', legs: makeRun().legs.map(item => ({ ...item, status: 'Arrived' as const, distanceErrorM: item.distanceErrorM ?? 0.21 })) })
    const failed = makeRun({ id: 'run-0', status: 'Failed', startedAt: '2026-12-09T02:00:00Z', startedByName: 'Trần Minh', finishedAt: '2026-12-09T02:10:00Z',
      legs: [leg(0, 'S', 'poi-a', 'Điểm xuất phát', 'Sảnh A', 'Deviated', 0.85), leg(1, 'poi-a', 'poi-b', 'Sảnh A', 'Phòng B', 'Pending')] })
    view = { ...baseView, canStart: false, blockerCode: 'ROUTE_ALREADY_PASSED', runs: [failed, passed] }
    evidence = { routeRevisionId: 'rev-1', legs: [{ fromNode: 'S', toNode: 'poi-a', fromName: null, toName: 'Sảnh A', timesRun: 3, timesWithin: 2 }] }
    renderPanel({ verificationStatus: 'PASS' })
    expect(await screen.findByText('Tuyến PASS lúc 10:05 bởi Nguyễn Kỹ Thuật')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Chạy thử tuyến|Chạy lại/ })).not.toBeInTheDocument()
    const history = within(screen.getByRole('region', { name: 'Các lần chạy thử' }))
    const rows = history.getAllByRole('row').slice(1)
    // Newest first; the approach leg (1,50 m) is not the largest deviation of a run.
    expect(within(rows[0]).getByText('Đạt')).toBeInTheDocument()
    expect(within(rows[0]).getByText('0,30 m')).toBeInTheDocument()
    expect(within(rows[0]).getByText('10/12/2026 09:50')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Không đạt')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Trần Minh')).toBeInTheDocument()
    expect(within(rows[1]).getByText('0,85 m')).toBeInTheDocument()
    const legs = within(await screen.findByRole('region', { name: 'Các chặng đã đi' }))
    expect(legs.getByRole('columnheader', { name: 'Số lần đi / đúng' })).toBeInTheDocument()
    expect(legs.getAllByRole('row')[1]).toHaveTextContent('Điểm xuất phát → Sảnh A3 / 2')
  })

  it('says why a run failed and offers Chạy lại', async () => {
    const failed = makeRun({ status: 'Failed', finishedAt: '2026-12-10T03:00:00Z', failureMessage: 'Robot kẹt ở cửa Phòng C.',
      legs: [...makeRun().legs.slice(0, 3), leg(3, 'poi-b', 'poi-c', 'Phòng B', 'Phòng C', 'Failed'), leg(4, 'poi-c', 'S', 'Phòng C', 'Điểm xuất phát', 'Pending')] })
    view = { ...baseView, runs: [failed] }
    renderPanel({ verificationStatus: 'FAIL' })
    expect(await screen.findByText('Tuyến FAIL: Robot kẹt ở cửa Phòng C.')).toBeInTheDocument()
    expect(points()[3]).toHaveTextContent('Phòng CThất bại: Robot kẹt ở cửa Phòng C.')
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeEnabled()
  })

  it('names a leg that arrived too far off', async () => {
    const deviated = makeRun({ status: 'Failed', finishedAt: '2026-12-10T03:00:00Z',
      legs: [leg(0, 'S', 'poi-a', 'Điểm xuất phát', 'Sảnh A', 'Deviated', 0.854), leg(1, 'poi-a', 'S', 'Sảnh A', 'Điểm xuất phát', 'Pending')] })
    view = { ...baseView, runs: [deviated] }
    renderPanel({ verificationStatus: 'FAIL' })
    expect(await screen.findByText('Tuyến FAIL: lệch quá ngưỡng ở Sảnh A (0,85 m)')).toBeInTheDocument()
    // No approach leg: the sequence starts at S without a state.
    expect(points().map(item => item.textContent)).toEqual(['SĐiểm xuất phát', '1Sảnh A✕ lệch · 0,85 m', 'SĐiểm xuất phátChưa đi'])
  })

  describe('a light error fails its point and the robot drives on (18/12)', () => {
    const deviatedB = { ...leg(2, 'poi-a', 'poi-b', 'Sảnh A', 'Phòng B', 'Deviated', 0.9), failureCode: 'DEVIATED' }
    const stopB = { legIndex: 2, poiRevisionId: 'poi-b', proposalId: 'proposal-b', poiName: 'Phòng B', fromPoiName: 'Sảnh A', reason: 'DEVIATED', offsetM: 0.9 }

    it('shows ✕ in the middle of the sequence and keeps following the robot on the next leg', async () => {
      view = { ...baseView, runs: [makeRun({ legs: [...makeRun().legs.slice(0, 2), deviatedB, ...makeRun().legs.slice(3)], failedStops: [stopB] })] }
      renderPanel()
      expect(await screen.findByText('Chặng 3/4 · đang đi Phòng B → Phòng C')).toBeInTheDocument()
      const items = points()
      expect(items[2]).toHaveTextContent('2Phòng B✕ lệch · 0,90 m')
      expect(items[3]).toHaveTextContent('3Phòng CĐang đi')
      expect(items[3]).toHaveAttribute('aria-current', 'step')
      expect(items[4]).toHaveTextContent('Chưa đi')
      // Still on the run: no result block and no new run yet.
      expect(screen.queryByRole('region', { name: 'Điểm lỗi của lần chạy' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Chạy lại' })).not.toBeInTheDocument()
    })

    it('ends Failed with a block of the failed points, each with where the robot came from, a POI link, the hint and Chạy lại', async () => {
      const notReachedC = { ...leg(3, 'poi-b', 'poi-c', 'Phòng B', 'Phòng C', 'Failed'), failureCode: 'NAV2_ABORTED' }
      const stopC = { legIndex: 3, poiRevisionId: 'poi-c', proposalId: null, poiName: 'Phòng C', fromPoiName: 'Phòng B', reason: 'NAV2_ABORTED', offsetM: null }
      const failed = makeRun({ status: 'Failed', finishedAt: '2026-12-10T03:00:00Z', failureCode: 'LEGS_FAILED', failureMessage: 'Tuyến chưa đạt · 2 điểm lỗi.',
        legs: [...makeRun().legs.slice(0, 2), deviatedB, notReachedC, leg(4, 'poi-c', 'S', 'Phòng C', 'Điểm xuất phát', 'Arrived', 0.2)], failedStops: [stopC, stopB] })
      view = { ...baseView, runs: [failed] }
      renderPanel({ verificationStatus: 'FAIL' })
      expect(await screen.findByText('Tuyến chưa đạt · 2 điểm lỗi', { selector: 'p' })).toBeInTheDocument()
      expect(points().map(item => item.textContent)).toEqual([
        'SVị trí hiện tại về điểm xuất phát✓ Đã tới · lệch 1,50 m',
        '1Sảnh A✓ Đã tới · lệch 0,12 m',
        '2Phòng B✕ lệch · 0,90 m',
        '3Phòng C✕ không tới được',
        'SĐiểm xuất phát✓ Đã tới · lệch 0,20 m',
      ])
      const block = within(screen.getByRole('region', { name: 'Điểm lỗi của lần chạy' }))
      expect(block.getByRole('heading', { name: 'Tuyến chưa đạt · 2 điểm lỗi' })).toBeInTheDocument()
      const rows = block.getAllByRole('listitem')
      expect(rows[0]).toHaveTextContent('Phòng B✕ lệch · 0,90 mtừ Sảnh AKiểm lại POI Phòng B theo hướng Sảnh A → Phòng B')
      expect(rows[1]).toHaveTextContent('Phòng C✕ không tới đượctừ Phòng BKiểm lại POI Phòng C theo hướng Phòng B → Phòng C')
      expect(within(rows[0]).getByRole('link', { name: 'Phòng B' })).toHaveAttribute('href', '/technical/pois?poi=proposal-b')
      expect(within(rows[1]).queryByRole('link')).not.toBeInTheDocument()
      // One Chạy lại, in the block; it starts a new run (the two runs are never merged into a PASS).
      expect(screen.getAllByRole('button', { name: 'Chạy lại' })).toHaveLength(1)
      fireEvent.click(block.getByRole('button', { name: 'Chạy lại' }))
      await waitFor(() => expect(posts('/api/technical/route-revisions/rev-1/test-runs')).toHaveLength(1))
      const history = within(screen.getByRole('region', { name: 'Các lần chạy thử' }))
      expect(await history.findByText('Không đạt (2 điểm lỗi)')).toBeInTheDocument()
    })

    it.each([
      ['TIMEOUT', 'quá giờ'],
      ['DISCONNECTED', 'mất kết nối'],
      ['CANCELLED', 'đã hủy'],
      ['ESTOP', 'e-stop'],
    ] as const)('shows an Aborted run (%s) with its stop reason, the later legs not driven, and Chạy lại', async (abortReason, text) => {
      const aborted = makeRun({ status: 'Aborted', abortReason, currentLegIndex: 3, finishedAt: '2026-12-10T03:00:00Z', failureMessage: 'Robot dừng ở chặng Phòng B → Phòng C.',
        legs: [...makeRun().legs.slice(0, 2), deviatedB, { ...leg(3, 'poi-b', 'poi-c', 'Phòng B', 'Phòng C', 'Failed'), failureCode: abortReason }, leg(4, 'poi-c', 'S', 'Phòng C', 'Điểm xuất phát', 'Pending')],
        failedStops: [stopB] })
      view = { ...baseView, runs: [aborted] }
      renderPanel({ verificationStatus: 'FAIL' })
      expect(await screen.findByText(`Lần chạy đã dừng · ${text}`)).toBeInTheDocument()
      expect(points()[3]).toHaveTextContent(`Phòng CDừng: ${text}`)
      expect(points()[4]).toHaveTextContent('Chưa đi')
      const reason = within(screen.getByRole('region', { name: 'Lý do dừng' }))
      expect(reason.getByText(`Đã dừng: ${text}`)).toBeInTheDocument()
      expect(reason.getByText('Robot dừng ở chặng Phòng B → Phòng C.')).toBeInTheDocument()
      expect(reason.getByRole('button', { name: 'Chạy lại' })).toBeEnabled()
      // An aborted run is not the "N điểm lỗi" result: the run did not drive to the end.
      expect(screen.queryByRole('region', { name: 'Điểm lỗi của lần chạy' })).not.toBeInTheDocument()
      const history = within(screen.getByRole('region', { name: 'Các lần chạy thử' }))
      expect(history.getByText(`Đã dừng (${text})`)).toBeInTheDocument()
    })
  })

  describe('a run that cannot start', () => {
    const blocked = (blockerCode: string, extra: Partial<RouteRevisionRobotTestRunsView> = {}) => {
      view = { ...baseView, canStart: false, blockerCode, readyRobotId: null, readyRobotCode: null, readyRobotDisplayName: null, ...extra }
      return renderPanel()
    }
    const startButton = () => screen.findByRole('button', { name: 'Chạy thử tuyến' })

    it('names the map and version when no robot is ready on it, with the robot guidance', async () => {
      blocked('NO_READY_ROBOT')
      expect(await startButton()).toBeDisabled()
      expect(screen.getByText('Chưa có robot sẵn sàng trên Thư viện · v2.')).toBeInTheDocument()
      expect(await screen.findByRole('link', { name: 'Gán bản đồ trong trang Robot' })).toHaveAttribute('href', `/technical/robots?returnTo=${encodeURIComponent(routeReturnPath('rev-1'))}`)
    })

    it('links to the robot page to turn navigation on', async () => {
      blocked('NAV_OFF', { readyRobotId: 'robot-1' })
      expect(await startButton()).toBeDisabled()
      expect(screen.getByText('Robot chưa bật dẫn đường.')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Mở trang Robot để bật dẫn đường' })).toHaveAttribute('href', robotSetupPath('robot-1', undefined, routeReturnPath('rev-1')))
    })

    it.each([
      ['ROBOT_HELD_FOR_TOUR', 'Robot đang được giữ cho một Tour, chưa chạy thử được.'],
      ['ROBOT_BUSY', 'Robot đang bận chạy lệnh khác.'],
      ['NOT_LOCALIZED', 'Robot chưa có vị trí trên bản đồ. Đặt vị trí ban đầu cho robot rồi chạy lại.'],
      ['ROUTE_ALREADY_PASSED', 'Phiên bản tuyến này đã đạt, không cần chạy thử lại.'],
    ])('says why for %s', async (code, text) => {
      blocked(code)
      expect(await startButton()).toBeDisabled()
      expect(screen.getByText(text)).toBeInTheDocument()
    })

    it('prefers the server sentence when it sends one', async () => {
      blocked('ROBOT_BUSY', { blockerMessage: 'Robot amr-01 đang chạy thử POI Sảnh A.' })
      expect(await startButton()).toBeDisabled()
      expect(screen.getByText('Robot amr-01 đang chạy thử POI Sảnh A.')).toBeInTheDocument()
    })

    it('lists each POI not verified yet, each linking to its POI page', async () => {
      blocked('POI_NOT_VERIFIED', { blockerMessage: 'POI chưa đạt: Sảnh A, Phòng B.', unverifiedPois: [
        { proposalId: 'proposal-a', poiRevisionId: 'poi-a', name: 'Sảnh A' },
        { proposalId: 'proposal-b', poiRevisionId: 'poi-b', name: 'Phòng B' },
      ] })
      expect(await startButton()).toBeDisabled()
      expect(screen.getByText(/^Còn POI của tuyến chưa kiểm chứng đạt\./)).toBeInTheDocument()
      const list = within(screen.getByRole('list', { name: 'POI chưa kiểm chứng' }))
      expect(list.getByRole('link', { name: 'Sảnh A' })).toHaveAttribute('href', '/technical/pois?poi=proposal-a')
      expect(list.getByRole('link', { name: 'Phòng B' })).toHaveAttribute('href', '/technical/pois?poi=proposal-b')
    })
  })

  it('starts a run with one POST and shows it, saying so once', async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy thử tuyến' }))
    await waitFor(() => expect(posts('/api/technical/route-revisions/rev-1/test-runs')).toHaveLength(1))
    expect(posts('/api/technical/route-revisions/rev-1/test-runs')[0].init?.body).toBeUndefined()
    expect(await screen.findByText('Đang chờ robot nhận lệnh')).toBeInTheDocument()
    expect(points()).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'Hủy' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chạy thử tuyến' })).not.toBeInTheDocument()
    expect(useToastStore.getState().toasts.map(toast => toast.title)).toEqual(['Đã gửi lệnh chạy thử tuyến'])
  })

  it('shows a refused start (409) beside the button, not as a toast', async () => {
    startReply = { status: 409, body: { success: false, message: 'Robot amr-01 vừa nhận lệnh khác.', data: null, errors: { code: 'ROBOT_BUSY' } } }
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy thử tuyến' }))
    // As the server: the list read after the refusal says the robot is busy too.
    view = { ...baseView, canStart: false, blockerCode: 'ROBOT_BUSY' }
    expect(await screen.findByText('Robot amr-01 vừa nhận lệnh khác.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Chạy thử tuyến' })).toBeDisabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('names the POIs of a refused start from the refusal when the list has none', async () => {
    startReply = { status: 409, body: { success: false, message: '', data: null, errors: { code: 'POI_NOT_VERIFIED', blockers: [{ code: 'POI', message: 'Sảnh A' }] } } }
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy thử tuyến' }))
    view = { ...baseView, canStart: false, blockerCode: 'POI_NOT_VERIFIED' }
    const list = within(await screen.findByRole('list', { name: 'POI chưa kiểm chứng' }))
    expect(list.getByText('Sảnh A')).toBeInTheDocument()
    expect(list.queryByRole('link')).not.toBeInTheDocument()
  })

  it('asks before cancelling, goes back on Quay lại, then cancels with one POST', async () => {
    view = { ...baseView, runs: [makeRun()] }
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Hủy lần chạy thử Tuyến thư viện?' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Quay lại' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(posts('/api/technical/route-test-runs/run-1/cancel')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hủy lần chạy' }))
    await waitFor(() => expect(posts('/api/technical/route-test-runs/run-1/cancel')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Lần chạy đã dừng · đã hủy')).toBeInTheDocument()
    expect(useToastStore.getState().toasts.map(toast => toast.title)).toEqual(['Đã hủy lần chạy thử tuyến'])
  })

  it('returns a waiting route to Staff only with a reason of at least 10 characters (ADR-0102)', async () => {
    renderPanel()
    fireEvent.click(await screen.findByRole('button', { name: 'Trả lại Staff' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Trả lại Tuyến thư viện cho Staff?' }))
    const confirm = dialog.getByRole('button', { name: 'Trả lại Staff' })
    expect(confirm).toBeDisabled()
    const reason = dialog.getByRole('textbox', { name: /Lý do trả lại/ })
    fireEvent.change(reason, { target: { value: 'Sai điểm' } })
    expect(confirm).toBeDisabled()
    expect(dialog.getByText('Cần ít nhất 10 ký tự, còn thiếu 2.')).toBeInTheDocument()
    fireEvent.change(reason, { target: { value: 'Điểm dừng thứ hai đặt sai phòng.' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(posts('/api/technical/route-revisions/rev-1/return')).toHaveLength(1))
    expect(JSON.parse(String(posts('/api/technical/route-revisions/rev-1/return')[0].init?.body))).toEqual({ reason: 'Điểm dừng thứ hai đặt sai phòng.' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(useToastStore.getState().toasts.map(toast => toast.title)).toEqual(['Đã trả lại tuyến Tuyến thư viện cho Staff'])
  })

  it('keeps the run button off on a returned route, says why, and offers no second return', async () => {
    view = { ...baseView, canStart: false, blockerCode: 'ROUTE_RETURNED', blockerMessage: null }
    renderPanel({ verificationStatus: 'RETURNED' })
    expect(await screen.findByText('Tuyến đã bị trả lại cho Staff nên không chạy thử được. Chờ Staff sửa và gửi phiên bản mới.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy thử tuyến' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Trả lại Staff' })).not.toBeInTheDocument()
  })

  it('hides Chạy thử tuyến and Trả lại Staff on an older revision and offers a link to the latest revision', async () => {
    const onOpenLatest = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <RouteRobotTestPanel
            route={route}
            olderRevision={{ revisionNumber: 1, latestTo: '/technical/route-tests?routeId=route-1&revisionId=rev-2', onOpenLatest }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/Đang xem phiên bản 1 \(cũ\)/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chạy thử tuyến' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trả lại Staff' })).not.toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Mở phiên bản mới nhất' })
    expect(link).toHaveAttribute('href', '/technical/route-tests?routeId=route-1&revisionId=rev-2')
    fireEvent.click(link)
    expect(onOpenLatest).toHaveBeenCalledTimes(1)
  })
})
