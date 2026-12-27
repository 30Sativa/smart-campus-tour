import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import { InitialPoseButton, RobotMapPose } from './RobotMapPose'
import { hasPoseSinceNavOn, poseStatusText } from './robot-pose-status'
import { useInitialPosePlacement } from './use-initial-pose-placement'
import type { PhysicalRobotOption, RobotSavedPose } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'

// ADR-0100 update (17/12/2026): the robot page Map section places the robot with the deployment check's own
// placement, and after navigation comes on offers the pose saved before the restart. Nothing is sent unasked.

const raster = vi.hoisted(() => ({
  state: {
    map: { imageUrl: 'data:image/png;base64,AA==', width: 200, height: 160, resolution: 0.05, origin: [0, 0, 0] as const, pixels: null },
    error: null as string | null,
    retry: vi.fn(),
  },
}))
vi.mock('../maps/raster/use-map-raster', () => ({ useMapRaster: () => raster.state }))

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

const map = {
  id: 'map-1', areaKey: 'lib', areaName: 'Thư viện', versionNumber: 1, mapKey: 'lib-v1', packageFileName: 'lib-v1.zip',
  packageSha256: 'ab'.repeat(32), imageFileName: 'lib.pgm', imageWidth: 200, imageHeight: 160, resolution: 0.05, originX: 0, originY: 0,
  originYaw: 0, negate: false, occupiedThreshold: 0.65, freeThreshold: 0.25, frameId: 'map', validationStatus: 'VALID',
  uploadedAt: '2026-12-11T08:00:00Z', status: 'ACTIVE', source: 'ROBOT_SCAN', scannedByRobotCode: 'amr_01',
} as MapVersion

const NAV_ON = '2026-12-17T00:30:00Z'
const saved: RobotSavedPose = { x: 1.5, y: 2.25, yawDeg: 90, mapVersionId: 'map-1', savedAt: '2026-12-16T10:05:00Z' }

const robotWith = (overrides: Partial<PhysicalRobotOption> = {}) => ({
  id: 'robot-1', robotCode: 'amr_01', displayName: 'Robot 1', connectionStatus: 'CONNECTED', assignedMapVersionId: 'map-1',
  navActive: true, navChangedAt: NAV_ON, lastSavedPose: saved, ...overrides,
}) as PhysicalRobotOption

let reportedPose: { x: number; y: number; yaw: number; capturedAt: string } | null = null
let requests: Array<{ path: string; method: string; body: unknown }> = []

beforeEach(() => {
  reportedPose = null
  requests = []
  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    requests.push({ path: url.pathname, method, body: init?.body ? JSON.parse(String(init.body)) : null })
    if (url.pathname === '/api/technical/robots/amr_01/diagnostics') {
      return ok({ robotCode: 'amr_01', assignedMapKey: 'lib-v1', assignedFrameId: 'map', telemetryFresh: true, pose: reportedPose })
    }
    if (url.pathname === '/api/technical/physical-robots/robot-1/initial-pose' && method === 'POST') {
      return ok({ commandId: 'cmd-1', robotId: 'robot-1', mapKey: 'lib-v1', frameId: 'map', x: 1.5, y: 2.25, yaw: 1.57, yawDeg: 90, state: 'Queued' })
    }
    return ok([])
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
})

function MapSection({ robot }: { robot: PhysicalRobotOption }) {
  const placement = useInitialPosePlacement(robot)
  return <div><InitialPoseButton robot={robot} placement={placement} /><RobotMapPose robot={robot} map={map} placement={placement} /></div>
}

const renderSection = (robot: PhysicalRobotOption) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MapSection robot={robot} /></QueryClientProvider>,
)

const posts = () => requests.filter(r => r.path.endsWith('/initial-pose') && r.method === 'POST')

describe('A1: Đặt vị trí ban đầu in the Map section', () => {
  it('is bright while navigation runs and dimmed with "Bật dẫn đường trước" when it does not', async () => {
    const off = renderSection(robotWith({ navActive: false }))
    expect(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' })).toBeDisabled()
    expect(screen.getByText('Bật dẫn đường trước')).toBeInTheDocument()
    off.unmount()

    renderSection(robotWith())
    expect(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' })).toBeEnabled()
    expect(screen.queryByText('Bật dẫn đường trước')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' }))
    expect(await screen.findByTestId('initial-pose-hit-layer')).toBeInTheDocument()
  })
})

describe('B3: after navigation comes on', () => {
  it('offers the saved pose; Dùng lại sends it once with source lastSaved', async () => {
    renderSection(robotWith())
    const offer = within(await screen.findByRole('group', { name: 'Vị trí ban đầu sau khi bật dẫn đường' }))
    // 2026-12-16T10:05Z is 17:05 on 16/12 in Asia/Ho_Chi_Minh.
    expect(offer.getByText('Vị trí lần trước: 17:05 16/12')).toBeInTheDocument()
    expect(offer.getByRole('button', { name: 'Đặt lại' })).toBeInTheDocument()
    // Nothing is sent before someone presses a button.
    expect(posts()).toHaveLength(0)

    fireEvent.click(offer.getByRole('button', { name: 'Dùng lại' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({ x: 1.5, y: 2.25, yawDeg: 90, source: 'lastSaved' })
  })

  it('without a saved pose on this map offers only Đặt lại, which opens the press-and-drag placement', async () => {
    renderSection(robotWith({ lastSavedPose: { ...saved, mapVersionId: 'other-map' } }))
    const offer = within(await screen.findByRole('group', { name: 'Vị trí ban đầu sau khi bật dẫn đường' }))
    expect(offer.queryByRole('button', { name: 'Dùng lại' })).not.toBeInTheDocument()
    fireEvent.click(offer.getByRole('button', { name: 'Đặt lại' }))
    expect(await screen.findByTestId('initial-pose-hit-layer')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Vị trí ban đầu sau khi bật dẫn đường' })).not.toBeInTheDocument()
    expect(posts()).toHaveLength(0)
  })

  it('is not shown once the robot reported a new pose after navigation came on', async () => {
    reportedPose = { x: 1, y: 1, yaw: 0, capturedAt: '2026-12-17T00:31:00Z' }
    renderSection(robotWith())
    expect(await screen.findByTestId('robot-map-dot')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Vị trí ban đầu sau khi bật dẫn đường' })).not.toBeInTheDocument()
    expect(posts()).toHaveLength(0)
  })
})

describe('A2: Vị trí in the navigation line', () => {
  it('counts only a fresh pose reported after navigation came on', () => {
    const robot = { navActive: true, navChangedAt: NAV_ON }
    expect(poseStatusText(robot, null, true)).toBe('Vị trí: chưa có')
    expect(poseStatusText(robot, { capturedAt: '2026-12-17T00:20:00Z' }, true)).toBe('Vị trí: chưa có')
    // 00:42Z is 07:42 in Asia/Ho_Chi_Minh.
    expect(poseStatusText(robot, { capturedAt: '2026-12-17T00:42:00Z' }, true)).toBe('Vị trí: đã có lúc 07:42')
    expect(hasPoseSinceNavOn(robot, { capturedAt: '2026-12-17T00:42:00Z' }, false)).toBe(false)
    expect(hasPoseSinceNavOn({ navActive: false, navChangedAt: NAV_ON }, { capturedAt: '2026-12-17T00:42:00Z' }, true)).toBe(false)
  })
})
