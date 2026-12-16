import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TourDetails } from '../../../administration/tours/types'
import { fleetKey, type FleetRobot, type FleetSnapshot } from '../fleet-telemetry'
import { LiveTwin } from './LiveTwin'

// WebGL is checked in a browser; here the scene only says what it was given.
vi.mock('../../../digital-twin/TwinScene', () => ({
  default: ({ robots, route, follow, trails, showLabels }: { robots: { name: string; focused: boolean }[]; route?: { stops: { name: string }[]; targetIndex: number | null } | null; follow?: { id: string } | null; trails?: unknown[]; showLabels: boolean }) =>
    <div data-testid="scene">
      <span data-testid="scene-names">{showLabels ? 'names' : 'numbers'}</span>
      <span data-testid="scene-robots">{robots.map(robot => `${robot.name}${robot.focused ? '*' : ''}`).join(',')}</span>
      <span data-testid="scene-route">{route ? `${route.stops.map(stop => stop.name).join('>')} @${route.targetIndex}` : 'no route'}</span>
      <span data-testid="scene-follow">{follow ? follow.id : 'none'}</span>
      <span data-testid="scene-trails">{trails ? 'trails' : 'no trails'}</span>
    </div>,
}))

const robot = (patch: Partial<FleetRobot> = {}): FleetRobot => ({
  id: 'amr_01', name: 'AMR 01', connectionState: 'Live', batteryPercent: 80, lastSeenAt: new Date().toISOString(),
  telemetryAgeSeconds: 0, source: 'Physical', pose: { x: -0.319, y: -0.535, yaw: 0, capturedAt: new Date().toISOString() },
  poseAgeSeconds: 0.5, localized: true, motionReady: true, syncFresh: true, poseFresh: true, executionStatus: 'NAVIGATING',
  mapKey: 'map2-v2', frameId: 'map', legId: null, faultCode: null, needsCheck: false, ...patch,
})

const detail = (mapKey = 'map2-v2') => ({
  tour: { id: 'tour-1', name: 'Tour sáng', state: 'RUNNING', reservation: { robotCode: 'amr_01' } },
  reservation: { robotCode: 'amr_01' },
  execution: { currentRevisionStopId: 'stop-2', currentStep: 'NAVIGATING', operationalStatus: 'NORMAL', assistanceReason: null, command: null },
  routeRevision: { revisionId: 'rev', mapVersionId: 'mv', mapKey, startX: 0, startY: 0, endMode: 'LAST_POI', endX: null, endY: null, stops: [
    { id: 'stop-1', stopOrder: 1, name: 'Sảnh', poiRevisionId: 'p1', x: 0, y: 0, yaw: 0, dwellSeconds: 30 },
    { id: 'stop-2', stopOrder: 2, name: 'Phòng Lab', poiRevisionId: 'p2', x: 1, y: 1, yaw: 0, dwellSeconds: 30 },
  ] },
}) as unknown as TourDetails

function renderTwin(tour: TourDetails, robots: FleetRobot[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData<FleetSnapshot>(fleetKey, { robots, receivedAt: Date.now() })
  return render(<QueryClientProvider client={client}><MemoryRouter><LiveTwin detail={tour} /></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 404 }))) })
afterEach(() => vi.unstubAllGlobals())

describe('live Tour map', () => {
  it('opens on the 3D floor, following the Tour robot along its route with its trail', async () => {
    renderTwin(detail(), [robot(), robot({ id: 'amr_09' })])
    expect(await screen.findByTestId('scene-route')).toHaveTextContent('Sảnh>Phòng Lab @1')
    expect(screen.getByTestId('scene-robots')).toHaveTextContent('amr_01*,amr_09')
    expect(screen.getByTestId('scene-follow')).toHaveTextContent('amr_01')
    expect(screen.getByTestId('scene-trails')).toHaveTextContent(/^trails$/)
    // A running Tour has no simulation: the scene draws only on a change.
    expect(screen.getByTestId('live-twin-stage')).toHaveAttribute('data-frameloop', 'demand')
    // The Staff Digital Twin page is gone: the map links nowhere else.
    expect(screen.queryByRole('link', { name: 'Mở Digital Twin' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Thôi bám theo robot' }))
    expect(screen.getByTestId('scene-follow')).toHaveTextContent('none')
  })

  it('shows the stop numbers only, and every stop name on request', async () => {
    renderTwin(detail(), [robot()])
    expect(await screen.findByTestId('scene-names')).toHaveTextContent('numbers')
    fireEvent.click(screen.getByRole('button', { name: 'Hiện tên điểm dừng' }))
    expect(screen.getByTestId('scene-names')).toHaveTextContent('names')
    expect(screen.getByRole('button', { name: 'Ẩn tên điểm dừng' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('switches to the flat map and back', async () => {
    renderTwin(detail(), [robot()])
    await screen.findByTestId('scene')
    fireEvent.click(screen.getByRole('button', { name: '2D' }))
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    expect(await screen.findByText('Không tải được bản đồ.')).toBeInTheDocument()
    // Only the leg being driven is drawn: no driven or later legs in the key.
    expect(screen.getByText('Đang tới')).toBeInTheDocument()
    expect(screen.queryByText('Đã đi')).not.toBeInTheDocument()
    expect(screen.queryByText('Sắp đi')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '3D' }))
    expect(await screen.findByTestId('scene')).toBeInTheDocument()
  })

  it('keeps only the flat map for a route on a map not calibrated for the 3D model', async () => {
    renderTwin(detail('tang-6-v1'), [robot()])
    expect(await screen.findByText('Không tải được bản đồ.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '3D' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Kiểu bản đồ' })).not.toBeInTheDocument()
  })

  it('says when the Tour robot has not reported a position', async () => {
    renderTwin(detail(), [robot({ pose: null, poseAgeSeconds: null })])
    expect(await screen.findByText('Robot chưa báo vị trí.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /bám theo robot/i })).toBeDisabled()
  })

  it('says whether the leg being driven follows the path the robot planned', async () => {
    const plannedPath = { capturedAt: new Date().toISOString(), points: [{ x: -0.3, y: -0.5 }, { x: 1, y: 1 }] }
    const leg = '3f2c8a51-6b7d-4e0a-9c1f-2d4e6a8b0c13'
    const fresh = { plannedPath, plannedPathAgeSeconds: 1, plannedPathFresh: true }
    const cases: [Partial<FleetRobot>, string][] = [
      [{ ...fresh, legId: leg.toUpperCase() }, 'Chặng đang tới theo đường robot tự tính.'],
      [{ plannedPath, plannedPathAgeSeconds: 9, plannedPathFresh: false, legId: leg }, 'Đường robot tính đã cũ, vẽ mờ đến khi robot báo đường mới.'],
      [{ legId: leg }, 'Robot chưa gửi đường Nav2, chặng đang tới vẽ thẳng.'],
      // Right after a leg changes, the report can still carry the previous goal's plan.
      [{ ...fresh, legId: '00000000-0000-0000-0000-000000000001' }, 'Đường robot gửi là của chặng khác, chặng đang tới vẽ thẳng.'],
      // Without the fleet command path the robot reports no leg: a path to this leg's stop is still its plan.
      [{ ...fresh, legId: null }, 'Chặng đang tới theo đường robot tự tính.'],
      [{ ...fresh, legId: null, plannedPath: { ...plannedPath, points: [{ x: 1, y: 1 }, { x: 5, y: 5 }] } }, 'Đường Nav2 robot gửi kết thúc cách điểm dừng này 5.7 m, chặng đang tới vẽ thẳng.'],
    ]
    const tour = detail('tang-6-v1')
    tour.execution = { ...tour.execution!, currentLegId: leg }
    for (const [patch, note] of cases) {
      const { unmount } = renderTwin(tour, [robot({ mapKey: 'tang-6-v1', ...patch })])
      expect(await screen.findByText(note, { exact: false })).toBeInTheDocument()
      unmount()
    }
  })
})
