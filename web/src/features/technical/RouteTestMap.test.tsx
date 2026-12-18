import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import type { RouteRobotTestLegView, RouteRobotTestRunView } from './api/technical'
import { RouteTestMap, type MapRoute } from './RouteTestMap'

// The raster is a downloaded map package; the drawing on top of it is what this screen owns.
vi.mock('../administration/pois/map/use-map-raster', () => ({
  useMapRaster: () => ({ map: { width: 200, height: 200, resolution: 0.05, origin: [0, 0, 0], imageUrl: 'map.png' }, error: null, retry: () => {} }),
}))

const stop = (poiRevisionId: string, name: string, stopOrder: number, x: number, y: number) => ({
  poiRevisionId, sourcePoiVerificationRecordId: `rec-${poiRevisionId}`, stopOrder, dwellSeconds: 30, headSteps: [],
  name, x, y, yaw: 0, cameraPreset: 'FRONT',
})

const route: MapRoute = {
  mapVersionId: 'map-v1', mapKey: 'thu-vien', startX: 1, startY: 1,
  stops: [stop('poi-a', 'Sảnh A', 1, 2, 1), stop('poi-b', 'Phòng B', 2, 3, 2), stop('poi-c', 'Phòng C', 3, 2, 3)],
}

const leg = (legIndex: number, fromNode: string, toNode: string, status: RouteRobotTestLegView['status']): RouteRobotTestLegView =>
  ({ legIndex, fromNode, toNode, fromName: fromNode, toName: toNode, isApproach: false, status, distanceErrorM: null, failureCode: null, startedAt: null, finishedAt: null })

const run: RouteRobotTestRunView = {
  id: 'run-1', routeRevisionId: 'rev-1', mapVersionId: 'map-v1', robotId: 'robot-1', robotCode: 'amr-01', robotDisplayName: 'AMR 01',
  startedByUserId: 'tech-1', startedByName: 'Nguyễn Kỹ Thuật', startedAt: '2026-12-10T02:50:00Z', status: 'Running', currentLegIndex: 2, legCount: 4,
  failureCode: null, failureMessage: null, abortReason: null, finishedAt: null, passedRouteTestRunId: null, failedStops: [],
  legs: [leg(0, 'S', 'poi-a', 'Arrived'), leg(1, 'poi-a', 'poi-b', 'Arrived'), leg(2, 'poi-b', 'poi-c', 'Running'), leg(3, 'poi-c', 'S', 'Pending')],
}

/** What the robot's diagnostics report says about where it is and where it plans to drive. */
type ReportedDiagnostics = {
  assignedMapKey: string | null
  telemetryFresh: boolean
  pose: { x: number; y: number; yaw: number; capturedAt: string } | null
  plannedPath?: { capturedAt: string; points: { x: number; y: number }[] } | null
  plannedPathFresh?: boolean
}

/** The robot's Nav2 plan for the leg it is driving: it ends at stop 3 (poi-c), where the running leg goes. */
const planToStopThree = {
  capturedAt: '2026-12-10T02:55:00Z',
  points: [{ x: 2.6, y: 1.8 }, { x: 2.95, y: 2.4 }, { x: 2.5, y: 2.9 }, { x: 2, y: 3 }],
}

const freshDiagnostics: ReportedDiagnostics = {
  assignedMapKey: 'thu-vien', telemetryFresh: true, pose: { x: 2.6, y: 1.8, yaw: 0.4, capturedAt: '2026-12-10T02:55:00Z' },
  plannedPath: planToStopThree, plannedPathFresh: true,
}

let diagnostics: ReportedDiagnostics = freshDiagnostics

function renderMap(over: Partial<Parameters<typeof RouteTestMap>[0]> = {}) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RouteTestMap route={route} run={run} robotCode="amr-01" running {...over} />
  </QueryClientProvider>)
}

beforeEach(() => {
  diagnostics = freshDiagnostics
  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    const body = url.pathname === '/api/technical/robots/amr-01/diagnostics'
      ? { robotCode: 'amr-01', displayName: 'AMR 01', ...diagnostics }
      : null
    return new Response(JSON.stringify({ success: true, message: 'OK', data: body, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('RouteTestMap', () => {
  it('draws the robot where it reports and the Nav2 path it reported for the leg it is driving', async () => {
    renderMap()
    expect(await waitFor(() => screen.getByTestId('robot-mark'))).toBeInTheDocument()
    const drawn = screen.getByTestId('route-test-leg')
    expect(drawn).toHaveAttribute('data-source', 'nav2')
    // The corner the robot has not reached yet is kept, so the line bends like the plan instead of cutting across.
    expect(drawn.querySelector('polyline')!.getAttribute('points')!.trim().split(/\s+/).length).toBeGreaterThan(2)
    // The flowing dashes run along that same reported path.
    expect(drawn.querySelector('polyline.ui-path-flow')).not.toBeNull()
    expect(screen.queryByText(/vẽ thẳng/)).not.toBeInTheDocument()
  })

  it('falls back to a straight line, and says why, when the robot reported no Nav2 path', async () => {
    diagnostics = { ...freshDiagnostics, plannedPath: null, plannedPathFresh: false }
    renderMap()
    expect(await screen.findByText(/Robot chưa báo đường Nav2/)).toBeInTheDocument()
    expect(screen.getByTestId('route-test-leg')).toHaveAttribute('data-source', 'straight')
  })

  it('does not draw a reported path that was planned for another leg', async () => {
    // This plan ends at stop 2 (poi-b, where the robot came from), not at the stop the running leg goes to.
    diagnostics = { ...freshDiagnostics, plannedPath: { capturedAt: '2026-12-10T02:55:00Z', points: [{ x: 2.6, y: 1.8 }, { x: 3, y: 2 }] } }
    renderMap()
    expect(await screen.findByText(/thuộc chặng khác/)).toBeInTheDocument()
    expect(screen.getByTestId('route-test-leg')).toHaveAttribute('data-source', 'straight')
  })

  it('fades a stale Nav2 path and says it is old instead of dropping it', async () => {
    diagnostics = { ...freshDiagnostics, plannedPathFresh: false }
    renderMap()
    expect(await screen.findByText(/Đường Nav2 robot báo đã cũ/)).toBeInTheDocument()
    const drawn = screen.getByTestId('route-test-leg')
    expect(drawn).toHaveAttribute('data-source', 'nav2')
    expect(drawn).toHaveAttribute('opacity', '0.45')
  })

  it('leaves the robot off a map it is not on, and says why', async () => {
    diagnostics = { ...diagnostics, assignedMapKey: 'toa-nha-khac' }
    renderMap()
    expect(await screen.findByText(/Robot báo vị trí trên bản đồ khác\./)).toBeInTheDocument()
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
  })

  it('says the robot has not reported a position yet instead of drawing one', async () => {
    diagnostics = { ...diagnostics, pose: null }
    renderMap()
    expect(await screen.findByText(/Robot chưa báo vị trí\./)).toBeInTheDocument()
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
  })

  it('draws no leg before the route has been driven', async () => {
    renderMap({ run: null, running: false })
    expect(await waitFor(() => screen.getByTestId('robot-mark'))).toBeInTheDocument()
    expect(screen.queryByTestId('route-test-leg')).not.toBeInTheDocument()
  })

  it('asks for a robot rather than drawing an empty map note when the route has none', () => {
    renderMap({ robotCode: null, running: false })
    expect(screen.getByText(/Chưa có robot cho tuyến này\./)).toBeInTheDocument()
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
  })
})
