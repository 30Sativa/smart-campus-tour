import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import { deploymentFormText, mapLoadStatusText } from './technical-format'
import type { PhysicalRobotOption, RobotCredentialView, RobotMapLoadStatus } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'

const map: MapVersion = {
  id: 'map-v2',
  areaKey: 'campus',
  areaName: 'Campus',
  versionNumber: 2,
  mapKey: 'campus-v2',
  frameId: 'map',
  packageFileName: 'campus-v2.zip',
  packageSha256: 'ab'.repeat(32),
  imageFileName: 'campus-v2.pgm',
  imageWidth: 100,
  imageHeight: 100,
  resolution: 0.05,
  originX: 0,
  originY: 0,
  originYaw: 0,
  negate: false,
  occupiedThreshold: 0.65,
  freeThreshold: 0.25,
  validationStatus: 'VALID',
  uploadedAt: '2026-12-07T01:00:00Z',
  status: 'ACTIVE',
  retiredAt: null,
  retiredByName: null,
  retirementReason: null,
}

const makeRobot = (mapLoad: RobotMapLoadStatus | null, overrides: Partial<PhysicalRobotOption> = {}): PhysicalRobotOption => ({
  id: 'robot-1',
  robotCode: 'amr_01',
  displayName: 'AMR 01',
  firstAcceptedSyncAt: '2026-12-07T01:00:00Z',
  firstAcceptedMapKey: 'campus-v2',
  firstAcceptedFrameId: 'map',
  connectionStatus: 'CONNECTED',
  lastSyncReceivedAt: '2026-12-07T02:05:00Z',
  rowVersion: 'AAAAAAAAAAA=',
  configVersion: 1,
  assignedMapVersionId: 'map-v2',
  assignedAreaName: 'Campus',
  assignedVersionNumber: 2,
  assignedMapKey: 'campus-v2',
  assignedFrameId: 'map',
  mapAssignedAt: '2026-12-07T02:00:00Z',
  mapAssignedByName: 'Tech',
  latestDeployedMapKey: null,
  latestDeployedFrameId: null,
  latestDeploymentPassed: null,
  needsInspection: false,
  currentTourId: null,
  currentTourName: null,
  currentTourState: null,
  navActive: true,
  isDispatchEnabled: false,
  readiness: {
    state: 'NOT_READY',
    reasonCode: 'ROBOT_DEPLOYMENT_CHECK_REQUIRED',
    reason: 'Chưa kiểm tra triển khai',
    nextStep: 'DEPLOYMENT_CHECK',
    mapVersionId: 'map-v2',
    mapLabel: 'Campus · v2',
    deploymentCheckedAt: null,
    reportingOnAssignedMap: true,
  },
  mapLoad,
  ...overrides,
})

function renderForm(robot: PhysicalRobotOption) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <DeploymentCheckForm robot={robot} map={map} onDone={vi.fn()} onCancel={vi.fn()} />
    </QueryClientProvider>,
  )
}

describe('Robot self-load map UI (ADR-0090)', () => {
  it('formats map self-load states accurately', () => {
    const fmt = () => '09:15'
    expect(mapLoadStatusText({ assignedMapVersionId: null, assignedVersionNumber: null, mapLoad: null }, fmt)).toBe('Chưa gán bản đồ')
    expect(mapLoadStatusText({
      assignedMapVersionId: 'map-v2',
      assignedVersionNumber: 2,
      mapLoad: {
        state: 'LOADING', loadedMapVersionId: null, loadedPackageSha256: null, mapLoadedAt: null,
        openCommandId: 'cmd-1', openCommandState: 'PENDING', lastErrorCode: null, lastErrorAt: null,
        matchesAssignedMap: false, reportingAfterLoad: false,
      },
    }, fmt)).toBe('Đang nạp bản đồ v2')
    expect(mapLoadStatusText({
      assignedMapVersionId: 'map-v2',
      assignedVersionNumber: 2,
      mapLoad: {
        state: 'LOADED', loadedMapVersionId: 'map-v2', loadedPackageSha256: 'ab'.repeat(32), mapLoadedAt: '2026-12-07T02:15:00Z',
        openCommandId: null, openCommandState: null, lastErrorCode: null, lastErrorAt: null,
        matchesAssignedMap: true, reportingAfterLoad: true,
      },
    }, fmt)).toBe('Đã nạp v2 lúc 09:15')
    expect(mapLoadStatusText({
      assignedMapVersionId: 'map-v2',
      assignedVersionNumber: 2,
      mapLoad: {
        state: 'FAILED', loadedMapVersionId: null, loadedPackageSha256: null, mapLoadedAt: null,
        openCommandId: null, openCommandState: null, lastErrorCode: 'NAV_START_FAILED', lastErrorAt: '2026-12-07T02:16:00Z',
        matchesAssignedMap: false, reportingAfterLoad: false,
      },
    }, fmt)).toBe('Nạp thất bại: Không khởi động lại được Nav2')
  })

  it('shows only one on-site tick and enables Ghi PASS only when every machine check passed and it is ticked', () => {
    const { rerender } = renderForm(makeRobot({
      state: 'LOADING',
      loadedMapVersionId: null,
      loadedPackageSha256: null,
      mapLoadedAt: null,
      openCommandId: 'cmd-1',
      openCommandState: 'DELIVERED',
      lastErrorCode: null,
      lastErrorAt: null,
      matchesAssignedMap: false,
      reportingAfterLoad: false,
    }))

    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(screen.queryByRole('group', { name: 'Kết quả' })).not.toBeInTheDocument()
    expect(screen.getByText(deploymentFormText.guide)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(deploymentFormText.tick))
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeDisabled()          // the map is still loading
    expect(screen.getByRole('button', { name: 'Ghi FAIL' })).toBeEnabled()

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    rerender(
      <QueryClientProvider client={client}>
        <DeploymentCheckForm
          robot={makeRobot({
            state: 'LOADED',
            loadedMapVersionId: 'map-v2',
            loadedPackageSha256: 'ab'.repeat(32),
            mapLoadedAt: '2026-12-07T02:04:00Z',
            openCommandId: null,
            openCommandState: null,
            lastErrorCode: null,
            lastErrorAt: null,
            matchesAssignedMap: true,
            reportingAfterLoad: true,
          })}
          map={map}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeEnabled()          // ticked, every machine check passed
    fireEvent.click(screen.getByLabelText(deploymentFormText.tick))
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeDisabled()
    expect(screen.getByText('Chưa lưu được: tick ô đối chiếu vị trí tại chỗ.')).toBeInTheDocument()
  })

  it('requires Dẫn đường đang chạy and shows an inline Bật dẫn đường button when navActive is false', () => {
    const loaded: RobotMapLoadStatus = {
      state: 'LOADED',
      loadedMapVersionId: 'map-v2',
      loadedPackageSha256: 'ab'.repeat(32),
      mapLoadedAt: '2026-12-07T02:04:00Z',
      openCommandId: null,
      openCommandState: null,
      lastErrorCode: null,
      lastErrorAt: null,
      matchesAssignedMap: true,
      reportingAfterLoad: true,
    }
    const { rerender } = renderForm(makeRobot(loaded, { navActive: false }))

    expect(screen.getByText('Dẫn đường đang chạy')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bật dẫn đường' })).toBeEnabled()
    expect(screen.queryByText(/robot viewer/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(deploymentFormText.tick))
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ghi FAIL' })).toBeEnabled()

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    rerender(
      <QueryClientProvider client={client}>
        <DeploymentCheckForm robot={makeRobot(loaded, { navActive: true })} map={map} onDone={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('button', { name: 'Bật dẫn đường' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeEnabled()
  })

  it('shows waiting spinner without red X while LoadMap is open, neutral idle when NOT_LOADED, red X only on FAILED, and green check when LOADED', () => {
    const mapLoadedRow = () => within(screen.getByText('Robot đã tự nạp đúng gói bản đồ').closest('li')!)
    const { rerender } = renderForm(makeRobot({
      state: 'LOADING',
      loadedMapVersionId: null,
      loadedPackageSha256: null,
      mapLoadedAt: null,
      openCommandId: 'cmd-1',
      openCommandState: 'DELIVERED',
      lastErrorCode: null,
      lastErrorAt: null,
      matchesAssignedMap: false,
      reportingAfterLoad: false,
    }))

    expect(mapLoadedRow().getByLabelText('Đang tải và nạp')).toBeInTheDocument()
    expect(mapLoadedRow().getByText('Đang tải và nạp…')).toBeInTheDocument()
    expect(mapLoadedRow().queryByLabelText('Chưa đạt')).not.toBeInTheDocument()

    // Even if an openCommandId lingers with another state, open LoadMap still renders the waiting state, not red X.
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DeploymentCheckForm
          robot={makeRobot({
            state: 'NOT_LOADED',
            loadedMapVersionId: null,
            loadedPackageSha256: null,
            mapLoadedAt: null,
            openCommandId: 'cmd-2',
            openCommandState: 'PENDING',
            lastErrorCode: null,
            lastErrorAt: null,
            matchesAssignedMap: false,
            reportingAfterLoad: false,
          })}
          map={map}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(mapLoadedRow().getByLabelText('Đang tải và nạp')).toBeInTheDocument()
    expect(mapLoadedRow().getByText('Đang tải và nạp…')).toBeInTheDocument()
    expect(mapLoadedRow().queryByLabelText('Chưa đạt')).not.toBeInTheDocument()

    // NOT_LOADED with no open command shows neutral idle state, still without red X.
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DeploymentCheckForm
          robot={makeRobot({
            state: 'NOT_LOADED',
            loadedMapVersionId: null,
            loadedPackageSha256: null,
            mapLoadedAt: null,
            openCommandId: null,
            openCommandState: null,
            lastErrorCode: null,
            lastErrorAt: null,
            matchesAssignedMap: false,
            reportingAfterLoad: false,
          })}
          map={map}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(mapLoadedRow().getByLabelText('Chưa nạp')).toBeInTheDocument()
    expect(mapLoadedRow().queryByLabelText('Chưa đạt')).not.toBeInTheDocument()

    // Red X appears ONLY when LoadMap FAILED, with reason.
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DeploymentCheckForm
          robot={makeRobot({
            state: 'FAILED',
            loadedMapVersionId: null,
            loadedPackageSha256: null,
            mapLoadedAt: null,
            openCommandId: null,
            openCommandState: null,
            lastErrorCode: 'CHECKSUM_MISMATCH',
            lastErrorAt: '2026-12-07T02:04:00Z',
            matchesAssignedMap: false,
            reportingAfterLoad: false,
          })}
          map={map}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(mapLoadedRow().getByLabelText('Chưa đạt')).toBeInTheDocument()
    expect(mapLoadedRow().getByText('Nạp thất bại: Checksum gói bản đồ không khớp.')).toBeInTheDocument()

    // LOADED on the matching assigned map renders green Check with checksum.
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DeploymentCheckForm
          robot={makeRobot({
            state: 'LOADED',
            loadedMapVersionId: 'map-v2',
            loadedPackageSha256: 'ab'.repeat(32),
            mapLoadedAt: '2026-12-07T02:04:00Z',
            openCommandId: null,
            openCommandState: null,
            lastErrorCode: null,
            lastErrorAt: null,
            matchesAssignedMap: true,
            reportingAfterLoad: true,
          })}
          map={map}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(mapLoadedRow().getByLabelText('Đạt')).toBeInTheDocument()
    expect(mapLoadedRow().getByText(/Đã nạp đúng gói \(checksum abababab…abab\)\./)).toBeInTheDocument()
  })
})

describe('Robot self-load map 5s polling fallback in setup dialog', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  it('updates DeploymentCheckForm from waiting spinner to green check automatically via 5s poll', async () => {
    const mapItem = {
      map, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PENDING',
      canUseForPoiPreparation: false, preparationBlockReasonCode: null, preparationBlockReason: null,
      preparationEvidence: null, currentlyDeployedOn: [],
    }
    const credential: RobotCredentialView = {
      robotCode: 'amr_01', status: 'ACTIVE', issuedAt: '2026-12-07T00:50:00Z', issuedByUserId: 'tech-1', issuedByName: 'Tech',
      hint: 'ab12', revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [],
    }
    let currentRobot = makeRobot({
      state: 'LOADING',
      loadedMapVersionId: null,
      loadedPackageSha256: null,
      mapLoadedAt: null,
      openCommandId: 'cmd-1',
      openCommandState: 'DELIVERED',
      lastErrorCode: null,
      lastErrorAt: null,
      matchesAssignedMap: false,
      reportingAfterLoad: false,
    })

    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/maps/versions') return ok([mapItem])
      if (url.pathname === '/api/technical/physical-robots') return ok([currentRobot])
      if (url.pathname === '/api/robots/amr_01/credential') return ok(credential)
      return ok([])
    }))

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/technical/robots?robot=robot-1']}>
          <Routes><Route path="/technical/robots" element={<TechnicalRobotsPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const dialog = within(await screen.findByRole('dialog', { name: 'AMR 01' }))
    fireEvent.click(await dialog.findByRole('button', { name: 'Kiểm tra triển khai' }))
    const mapLoadedRow = () => within(dialog.getByText('Robot đã tự nạp đúng gói bản đồ').closest('li')!)
    expect(mapLoadedRow().getByLabelText('Đang tải và nạp')).toBeInTheDocument()
    expect(mapLoadedRow().getByText('Đang tải và nạp…')).toBeInTheDocument()
    expect(mapLoadedRow().queryByLabelText('Chưa đạt')).not.toBeInTheDocument()

    currentRobot = makeRobot({
      state: 'LOADED',
      loadedMapVersionId: 'map-v2',
      loadedPackageSha256: 'ab'.repeat(32),
      mapLoadedAt: '2026-12-07T02:04:00Z',
      openCommandId: null,
      openCommandState: null,
      lastErrorCode: null,
      lastErrorAt: null,
      matchesAssignedMap: true,
      reportingAfterLoad: true,
    })

    expect(await mapLoadedRow().findByLabelText('Đạt', undefined, { timeout: 7000 })).toBeInTheDocument()
    expect(mapLoadedRow().getByText(/Đã nạp đúng gói/)).toBeInTheDocument()
  }, 10_000)
})
