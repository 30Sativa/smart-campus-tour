import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import { auditActionLabel } from '../administration/audit/audit-labels'
import type { PhysicalRobotOption, RobotCredentialView } from './api/technical'
import { hostMovedText } from './technical-format'

const betea = {
  id: 'map-betea', areaKey: 'betea', areaName: 'Betea', versionNumber: 1, mapKey: 'betea-v1',
  packageFileName: 'betea-v1.zip', packageSha256: 'a'.repeat(64),
  imageFileName: 'map.pgm', imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map',
  validationStatus: 'VALID', uploadedAt: '2026-12-01T08:00:00Z',
}
const mapItem = {
  map: betea, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED',
  canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null,
  preparationEvidence: null, currentlyDeployedOn: [],
}

const makeRobot = (overrides: Partial<PhysicalRobotOption> = {}): PhysicalRobotOption => ({
  id: 'robot-1',
  robotCode: 'amr_05',
  displayName: 'Robot 5',
  firstAcceptedSyncAt: '2026-12-09T01:00:00Z',
  firstAcceptedMapKey: 'betea-v1',
  firstAcceptedFrameId: 'map',
  connectionStatus: 'CONNECTED',
  lastSyncReceivedAt: '2026-12-09T07:30:00Z',
  rowVersion: 'AAAAAAAAAAA=',
  assignedMapVersionId: 'map-betea',
  assignedAreaName: 'Betea',
  assignedVersionNumber: 1,
  assignedMapKey: 'betea-v1',
  assignedFrameId: 'map',
  mapAssignedAt: '2026-12-09T01:00:00Z',
  mapAssignedByName: 'Thành',
  latestDeployedMapKey: 'betea-v1',
  latestDeployedFrameId: 'map',
  latestDeploymentPassed: true,
  needsInspection: false,
  currentTourId: null,
  currentTourName: null,
  currentTourState: null,
  isDispatchEnabled: false,
  readiness: {
    state: 'READY',
    reasonCode: null,
    reason: null,
    detail: null,
    nextStep: null,
    mapVersionId: 'map-betea',
    mapLabel: 'Betea · v1',
    deploymentCheckedAt: '2026-12-09T02:00:00Z',
    reportingOnAssignedMap: true,
  },
  ...overrides,
})

const makeCredential = (robotCode: string, hint = 'ab12'): RobotCredentialView => ({
  robotCode,
  status: 'ACTIVE',
  issuedAt: '2026-12-09T00:30:00Z',
  issuedByUserId: 'tech-1',
  issuedByName: 'Thành',
  hint,
  revokedAt: null,
  revokedByUserId: null,
  revokedByName: null,
  rowVersion: 'AAAAAAAAAAA=',
  history: [],
})

const ok = (data: unknown) => new Response(
  JSON.stringify({ success: true, message: 'OK', data, errors: null }),
  { status: 200, headers: { 'Content-Type': 'application/json' } },
)

let robots: PhysicalRobotOption[] = []
let credentialsByCode: Record<string, RobotCredentialView> = {}

function api(url: URL) {
  if (url.pathname === '/api/maps/versions') return ok([mapItem])
  if (url.pathname === '/api/technical/map-areas') return ok([{ areaKey: 'betea', displayName: 'Betea' }])
  if (url.pathname === '/api/technical/physical-robots') return ok(robots)
  const credMatch = /^\/api\/robots\/([^/]+)\/credential$/.exec(url.pathname)
  if (credMatch) {
    const code = decodeURIComponent(credMatch[1])
    return ok(credentialsByCode[code] ?? makeCredential(code))
  }
  return ok([])
}

function renderAt(path = '/technical/robots') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function openIdentityStep(robotDisplayName: string) {
  const dialog = within(await screen.findByRole('dialog', { name: robotDisplayName }))
  const step = dialog.getByRole('region', { name: 'Danh tính MiniPC' })
  await waitFor(() => expect(within(step).queryByText('Đang kiểm tra khóa…')).not.toBeInTheDocument())
  return step
}

describe('Robot MiniPC host identity on Robot page and Setup dialog', () => {
  beforeEach(() => {
    robots = []
    credentialsByCode = {
      amr_05: makeCredential('amr_05', 'ab12'),
      amr_06: makeCredential('amr_06', 'cd34'),
    }
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => api(new URL(String(input), 'http://localhost'))))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  it('1. Chưa có thông tin MiniPC: keeps normal connection status, no MiniPC line, and normal step 2 credential line', async () => {
    robots = [makeRobot({ lastHostId: null, lastHostname: null, hostSeenAt: null })]
    renderAt('/technical/robots')

    const row = (await screen.findByText('amr_05')).closest('tr')!
    expect(within(row).getByText('Trực tuyến')).toBeInTheDocument()
    expect(within(row).queryByText(/MiniPC:/)).not.toBeInTheDocument()
    expect(within(row).queryByText(/đã chuyển sang/)).not.toBeInTheDocument()

    fireEvent.click(within(row).getByRole('button', { name: 'Thiết lập amr_05' }))
    const step2 = await openIdentityStep('Robot 5')
    expect(within(step2).getByText(/Khóa đang dùng \(kết thúc bằng …ab12\)/)).toBeInTheDocument()
    expect(within(step2).queryByText(/đang chạy trên/)).not.toBeInTheDocument()

    fireEvent.click(within(step2).getByRole('button', { name: 'Xem / đổi' }))
    expect(within(step2).getByText(/Khóa đang dùng \(kết thúc bằng …ab12\)/)).toBeInTheDocument()
    expect(within(step2).queryByText(/đang chạy trên/)).not.toBeInTheDocument()
  })

  it('2. Đang chạy trên MiniPC: shows MiniPC hostname in table and "Khóa …ab12 · đang chạy trên minipc-01" in step 2', async () => {
    robots = [makeRobot({
      connectionStatus: 'CONNECTED',
      lastHostId: 'a1b2c3d4',
      lastHostname: 'minipc-01',
      hostSeenAt: '2026-12-09T07:30:00Z',
    })]
    renderAt('/technical/robots')

    const row = (await screen.findByText('amr_05')).closest('tr')!
    expect(within(row).getByText('Trực tuyến')).toBeInTheDocument()
    expect(within(row).getByText('MiniPC: minipc-01')).toBeInTheDocument()

    fireEvent.click(within(row).getByRole('button', { name: 'Thiết lập amr_05' }))
    const step2 = await openIdentityStep('Robot 5')
    // Collapsed summary shows the key + running MiniPC hostname.
    expect(within(step2).getByText('Khóa …ab12 · đang chạy trên minipc-01')).toBeInTheDocument()

    // Expanded content also shows the key + running MiniPC hostname.
    fireEvent.click(within(step2).getByRole('button', { name: 'Xem / đổi' }))
    expect(within(step2).getByText('Khóa …ab12 · đang chạy trên minipc-01')).toBeInTheDocument()
  })

  it('3. MiniPC đã chuyển sang robot khác: replaces "Mất kết nối" with calm moved notice and step 2 does not claim running on it', async () => {
    // 2026-12-09T07:35:00Z is 14:35 in Asia/Ho_Chi_Minh (UTC+7).
    robots = [
      makeRobot({
        id: 'robot-1',
        robotCode: 'amr_05',
        displayName: 'Robot 5',
        connectionStatus: 'DISCONNECTED',
        lastHostId: 'a1b2c3d4',
        lastHostname: 'minipc-01',
        hostSeenAt: '2026-12-09T07:00:00Z',
        hostMovedToRobotId: 'robot-2',
        hostMovedToRobotCode: 'amr_06',
        hostMovedToRobotDisplayName: 'Robot 6',
        hostMovedAt: '2026-12-09T07:35:00Z',
      }),
      makeRobot({
        id: 'robot-2',
        robotCode: 'amr_06',
        displayName: 'Robot 6',
        connectionStatus: 'CONNECTED',
        lastHostId: 'a1b2c3d4',
        lastHostname: 'minipc-01',
        hostSeenAt: '2026-12-09T07:35:00Z',
      }),
    ]
    renderAt('/technical/robots')

    const rowOld = (await screen.findByText('amr_05')).closest('tr')!
    const movedLine = within(rowOld).getByText('MiniPC minipc-01 đã chuyển sang amr_06 lúc 14:35')
    expect(movedLine).toBeInTheDocument()
    expect(movedLine.className).not.toContain('text-[#b23e31]')
    expect(within(rowOld).queryByText(/Mất kết nối/)).not.toBeInTheDocument()
    expect(within(rowOld).queryByText('MiniPC: minipc-01')).not.toBeInTheDocument()

    const rowNew = screen.getByText('amr_06').closest('tr')!
    expect(within(rowNew).getByText('Trực tuyến')).toBeInTheDocument()
    expect(within(rowNew).getByText('MiniPC: minipc-01')).toBeInTheDocument()

    fireEvent.click(within(rowOld).getByRole('button', { name: 'Thiết lập amr_05' }))
    const step2 = await openIdentityStep('Robot 5')
    expect(within(step2).queryByText(/đang chạy trên minipc-01/)).not.toBeInTheDocument()

    fireEvent.click(within(step2).getByRole('button', { name: 'Xem / đổi' }))
    expect(within(step2).queryByText(/đang chạy trên minipc-01/)).not.toBeInTheDocument()
    expect(within(step2).getByText('MiniPC minipc-01 đã chuyển sang amr_06 lúc 14:35')).toBeInTheDocument()
  })

  it('falls back gracefully when hostname or target code is omitted and labels ROBOT_HOST_CHANGED in audit', () => {
    expect(hostMovedText({
      lastHostname: null,
      lastHostId: 'a1b2c3d4',
      hostMovedToRobotId: 'robot-2',
      hostMovedToRobotCode: null,
      hostMovedAt: '2026-12-09T07:35:00Z',
    }, [{ id: 'robot-2', robotCode: 'amr_06' }])).toBe('MiniPC a1b2c3d4 đã chuyển sang amr_06 lúc 14:35')

    expect(hostMovedText({
      lastHostname: null,
      lastHostId: null,
      hostMovedToRobotId: 'robot-missing',
      hostMovedToRobotCode: null,
      hostMovedAt: '2026-12-09T07:35:00Z',
    }, [])).toBe('MiniPC này đã chuyển sang robot khác lúc 14:35')

    expect(auditActionLabel('ROBOT_HOST_CHANGED')).toBe('Đổi máy điều khiển của robot')
  })
})
