import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from '../../components/ui/toast-store'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import type { PhysicalRobotOption, RobotCredentialView } from '../robots/api/robots'
import type { MapVersion, MapVersionItem } from '../maps/api/maps'
import { mapText } from './map-text'
import { deploymentFormText } from './deployment-text'

const raster = vi.hoisted(() => ({
  state: {
    map: {
      imageUrl: 'data:image/png;base64,AA==',
      width: 200,
      height: 160,
      resolution: 0.05,
      origin: [0, 0, 0] as const,
      pixels: null,
    },
    error: null as string | null,
    retry: vi.fn(),
  },
}))
vi.mock('../maps/raster/use-map-raster', () => ({ useMapRaster: () => raster.state }))

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

const makeMap = (id: string, areaKey: string, areaName: string, versionNumber = 1): MapVersion => ({
  id,
  areaKey,
  areaName,
  versionNumber,
  mapKey: `${areaKey}-v${versionNumber}`,
  packageFileName: `${areaKey}-v${versionNumber}.zip`,
  packageSha256: 'ab'.repeat(32),
  imageFileName: `${areaKey}.pgm`,
  imageWidth: 200,
  imageHeight: 160,
  resolution: 0.05,
  originX: 0,
  originY: 0,
  originYaw: 0,
  negate: false,
  occupiedThreshold: 0.65,
  freeThreshold: 0.25,
  frameId: 'map',
  validationStatus: 'VALID',
  uploadedAt: '2026-12-11T08:00:00Z',
  status: 'ACTIVE',
  source: 'ROBOT_SCAN',
  scannedByRobotCode: 'amr_02',
})

const makeRobot = (overrides: Partial<PhysicalRobotOption> = {}): PhysicalRobotOption => ({
  id: 'robot-2',
  robotCode: 'amr_02',
  displayName: 'Robot tham quan tầng 5',
  firstAcceptedSyncAt: '2026-12-09T08:32:00Z',
  firstAcceptedMapKey: 'phong-co-huong-v1',
  firstAcceptedFrameId: 'map',
  connectionStatus: 'CONNECTED',
  lastSyncReceivedAt: '2026-12-11T12:28:00Z',
  rowVersion: 'AAAAAAAAAAA=',
  configVersion: 1,
  assignedMapVersionId: 'map-pch',
  assignedAreaName: 'phòng Cô Hương',
  assignedVersionNumber: 1,
  assignedMapKey: 'phong-co-huong-v1',
  assignedFrameId: 'map',
  mapAssignedAt: '2026-12-11T11:57:00Z',
  mapAssignedByName: 'technicalStaff',
  latestDeployedMapKey: 'phong-co-huong-v1',
  latestDeployedFrameId: 'map',
  latestDeploymentPassed: true,
  needsInspection: false,
  currentTourId: null,
  currentTourName: null,
  currentTourState: null,
  isDispatchEnabled: false,
  navActive: false,
  navStartGate: { allowed: true, reasonCode: null },
  readiness: {
    state: 'READY',
    reasonCode: null,
    reason: null,
    mapVersionId: 'map-pch',
    mapLabel: 'phòng Cô Hương · v1',
    deploymentCheckedAt: '2026-12-11T12:01:00Z',
    reportingOnAssignedMap: true,
  },
  mapLoad: {
    state: 'LOADED',
    loadedMapVersionId: 'map-pch',
    loadedPackageSha256: 'ab'.repeat(32),
    mapLoadedAt: '2026-12-11T11:57:00Z',
    openCommandId: null,
    openCommandState: null,
    lastErrorCode: null,
    lastErrorAt: null,
    matchesAssignedMap: true,
    reportingAfterLoad: false,
  },
  ...overrides,
})

const activeCredential: RobotCredentialView = {
  robotCode: 'amr_02',
  status: 'ACTIVE',
  issuedAt: '2026-12-09T08:00:00Z',
  issuedByUserId: 'tech-1',
  issuedByName: 'tech',
  hint: 'KUKo',
  revokedAt: null,
  revokedByUserId: null,
  revokedByName: null,
  configVersion: 1,
  history: [],
}

function renderRoutes(initialEntry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/technical/maps" element={<TechnicalMapsPage />} />
          <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Maps & Robots UX improvements (13/12)', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'technical', role: 'TechnicalStaff' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
    useToastStore.setState({ toasts: [] })
  })

  it('shows all three map status labels, offline warning, online-only ready filter, and folds technical facts', async () => {
    const pch = makeMap('map-pch', 'phong-co-huong', 'phòng Cô Hương', 1)
    const testbeata = makeMap('map-tb', 'testbeata', 'testbeata', 2)
    const betea = makeMap('map-betea', 'betea', 'Betea', 2)

    const items: MapVersionItem[] = [
      {
        map: pch,
        latestDeployment: null,
        latestPassedDeployment: { robotCode: 'amr_02', recordedAt: '2026-12-11T12:01:00Z', packageSha256: 'ab'.repeat(32) },
        technicalCheckStatus: 'PASSED',
        canUseForPoiPreparation: true,
        preparationBlockReasonCode: null,
        preparationBlockReason: null,
        preparationEvidence: { id: 'chk-1', mapVersionId: 'map-pch', robotCode: 'amr_02', packageSha256: 'ab'.repeat(32), localizationPassed: true, displayPassed: true, passed: true, evidenceNote: 'OK', checkedAt: '2026-12-11T12:01:00Z' },
        currentlyDeployedOn: [],
        runningRobot: { id: 'robot-2', robotCode: 'amr_02', displayName: 'Robot tham quan tầng 5', readiness: makeRobot().readiness },
        assignedRobots: [{ robotId: 'robot-2', robotCode: 'amr_02' }],
        poiClearanceMeters: 0.4,
        routeMinStops: 2,
        routeMinStopSeparationMeters: 1,
      },
      {
        map: testbeata,
        latestDeployment: null,
        latestPassedDeployment: null,
        technicalCheckStatus: 'PENDING',
        canUseForPoiPreparation: false,
        preparationBlockReasonCode: 'NO_CHECK',
        preparationBlockReason: 'Chưa có kết quả kiểm tra kỹ thuật.',
        preparationEvidence: null,
        currentlyDeployedOn: [],
        runningRobot: null,
        assignedRobots: [],
        poiClearanceMeters: 0.4,
        routeMinStops: 2,
        routeMinStopSeparationMeters: 1,
      },
      {
        map: betea,
        latestDeployment: null,
        latestPassedDeployment: { robotCode: 'amr_02', recordedAt: '2026-12-02T04:28:00Z', packageSha256: 'ab'.repeat(32) },
        technicalCheckStatus: 'PASSED',
        canUseForPoiPreparation: true,
        preparationBlockReasonCode: null,
        preparationBlockReason: null,
        preparationEvidence: null,
        currentlyDeployedOn: [],
        runningRobot: null,
        assignedRobots: [],
        poiClearanceMeters: 0.4,
        routeMinStops: 2,
        routeMinStopSeparationMeters: 1,
      },
    ]

    const offlineRobot = makeRobot({ connectionStatus: 'DISCONNECTED', lastSyncReceivedAt: '2026-12-11T12:28:00Z' })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/maps/versions') return ok(items)
      if (url.pathname === '/api/technical/physical-robots') return ok([offlineRobot])
      if (url.pathname === '/api/technical/map-areas') return ok([
        { areaKey: 'phong-co-huong', displayName: 'phòng Cô Hương' },
        { areaKey: 'testbeata', displayName: 'testbeata' },
        { areaKey: 'betea', displayName: 'Betea' },
      ])
      return ok([])
    }))

    renderRoutes('/technical/maps')

    const pchRow = await screen.findByRole('listitem', { name: 'phòng Cô Hương phong-co-huong' })
    expect(pchRow).toHaveTextContent('Đã kiểm tra')
    expect(pchRow).toHaveTextContent('Đang gán: amr_02')
    expect(await within(pchRow).findByText('Robot mất kết nối từ 19:28')).toBeInTheDocument()

    // Ready filter excludes offline robots.
    expect(screen.getByRole('button', { name: 'Có robot sẵn sàng: 0' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chưa kiểm triển khai: 1' })).toBeInTheDocument()

    const tbRow = screen.getByRole('listitem', { name: 'testbeata testbeata' })
    expect(tbRow).toHaveTextContent('Chưa kiểm triển khai')
    expect(within(tbRow).getAllByRole('button', { name: 'Gán robot' })[0]).toBeInTheDocument()

    const beteaRow = screen.getByRole('listitem', { name: 'Betea betea' })
    expect(beteaRow).toHaveTextContent('Dùng được để soạn POI')
    expect(beteaRow).toHaveTextContent('Từng kiểm đạt (amr_02) · hiện chưa gán robot')

    // Detail drawer for unchecked version: guidance, 3 buttons, collapsed Kỹ thuật section.
    fireEvent.click(within(tbRow).getByRole('button', { name: 'Xem chi tiết testbeata · v2' }))
    const dialog = within(screen.getByRole('dialog', { name: 'testbeata · v2' }))
    expect(dialog.getByText(mapText.uncheckedDetail)).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Tải .zip về sửa' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Gán robot để kiểm' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Tải lên phiên bản đã sửa (.zip)' })).toBeInTheDocument()

    const techDetails = dialog.getByText('Kỹ thuật').closest('details')!
    expect(techDetails).not.toHaveAttribute('open')
    expect(within(techDetails).getByText('Thông số bản đồ')).toBeInTheDocument()
    expect(within(techDetails).getByText('Checksum tệp')).toBeInTheDocument()
  })

  it('shows a toast after downloading the .zip package', async () => {
    const testbeata = makeMap('map-tb', 'testbeata', 'testbeata', 2)
    URL.createObjectURL = vi.fn(() => 'blob:zip')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname.endsWith('/package')) return new Response(new Blob(['zip']), { status: 200 })
      if (url.pathname === '/api/maps/versions') {
        return ok([{
          map: testbeata,
          latestDeployment: null,
          latestPassedDeployment: null,
          technicalCheckStatus: 'PENDING',
          canUseForPoiPreparation: false,
          preparationBlockReasonCode: null,
          preparationBlockReason: null,
          preparationEvidence: null,
          currentlyDeployedOn: [],
          runningRobot: null,
        }])
      }
      return ok([])
    }))

    renderRoutes('/technical/maps?map=map-tb')
    const dialog = within(await screen.findByRole('dialog', { name: 'testbeata · v2' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Tải .zip về sửa' }))

    await waitFor(() => {
      expect(useToastStore.getState().toasts.at(-1)?.title).toBe(
        'Đã tải testbeata-v2.zip. Sửa xong, nén lại và bấm Tải lên phiên bản đã sửa.',
      )
    })
    click.mockRestore()
  })

  it('deep-links ?mapVersion=<id> without a robot into the robot picker with the version pre-selected', async () => {
    const testbeata = makeMap('map-tb', 'testbeata', 'testbeata', 2)
    const freeRobot = makeRobot({ id: 'robot-6', robotCode: 'amr_06', displayName: 'Robot tầng 2', assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null })
    const requests: Array<{ path: string; method: string; body?: string }> = []

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      requests.push({ path: url.pathname, method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined })
      if (url.pathname === '/api/maps/versions') {
        return ok([{
          map: testbeata,
          latestDeployment: null,
          latestPassedDeployment: null,
          technicalCheckStatus: 'PENDING',
          canUseForPoiPreparation: false,
          preparationBlockReasonCode: null,
          preparationBlockReason: null,
          preparationEvidence: null,
          currentlyDeployedOn: [],
          runningRobot: null,
        }])
      }
      if (url.pathname === '/api/technical/map-areas') return ok([{ areaKey: 'testbeata', displayName: 'testbeata' }])
      if (url.pathname === '/api/technical/physical-robots') return ok([freeRobot])
      if (url.pathname === '/api/technical/physical-robots/robot-6/map-assignment' && init?.method === 'PUT') {
        return ok({ id: 'robot-6', robotCode: 'amr_06', assignedMapVersionId: 'map-tb', assignedAreaName: 'testbeata', assignedVersionNumber: 2, assignedMapKey: 'testbeata-v2', assignedFrameId: 'map', mapAssignedAt: '2026-12-13T07:00:00Z', mapAssignedByName: 'technical', configVersion: 2 })
      }
      if (url.pathname === '/api/robots/amr_06/credential') return ok({ ...activeCredential, robotCode: 'amr_06' })
      return ok([])
    }))

    renderRoutes('/technical/robots?mapVersion=map-tb')
    const dialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
    expect(await dialog.findByRole('combobox', { name: 'Phiên bản bản đồ' })).toHaveDisplayValue(/^Phiên bản 2/)

    fireEvent.click(within(dialog.getByRole('radiogroup', { name: 'Chọn robot' })).getByRole('radio', { name: /amr_06/ }))
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu bản đồ' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho amr_06?' })).getByRole('button', { name: 'Gán bản đồ' }))

    await waitFor(() => {
      expect(requests.some(r => r.path === '/api/technical/physical-robots/robot-6/map-assignment' && r.method === 'PUT')).toBe(true)
    })
    // The robot is online, so its deployment check on that version opens in place of the picker.
    expect(await screen.findByRole('dialog', { name: 'Kiểm tra triển khai · amr_06' })).toBeInTheDocument()
  })

  it('opens the deployment check of the robot right after assigning it from the Maps page', async () => {
    const testbeata = makeMap('map-tb', 'testbeata', 'testbeata', 2)
    let freeRobot = makeRobot({ id: 'robot-6', robotCode: 'amr_06', displayName: 'Robot tầng 2', assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/maps/versions') {
        return ok([{
          map: testbeata, latestDeployment: null, latestPassedDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false,
          preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [], runningRobot: null,
        }])
      }
      if (url.pathname === '/api/technical/map-areas') return ok([{ areaKey: 'testbeata', displayName: 'testbeata' }])
      if (url.pathname === '/api/technical/physical-robots') return ok([freeRobot])
      if (url.pathname === '/api/technical/physical-robots/robot-6/map-assignment' && init?.method === 'PUT') {
        freeRobot = { ...freeRobot, assignedMapVersionId: 'map-tb', assignedAreaName: 'testbeata', assignedVersionNumber: 2, assignedMapKey: 'testbeata-v2', rowVersion: 'BBBBBBBBBBB=', configVersion: 2 }
        return ok({ id: 'robot-6', robotCode: 'amr_06', assignedMapVersionId: 'map-tb', assignedAreaName: 'testbeata', assignedVersionNumber: 2, assignedMapKey: 'testbeata-v2', assignedFrameId: 'map', mapAssignedAt: '2026-12-13T07:00:00Z', mapAssignedByName: 'technical', configVersion: 2 })
      }
      if (url.pathname === '/api/robots/amr_06/credential') return ok({ ...activeCredential, robotCode: 'amr_06' })
      return ok([])
    }))

    renderRoutes('/technical/maps')
    fireEvent.click((await screen.findAllByRole('button', { name: 'Gán robot' }))[0])
    const dialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
    fireEvent.click(within(await dialog.findByRole('radiogroup', { name: 'Chọn robot' })).getByRole('radio', { name: /amr_06/ }))
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu bản đồ' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho amr_06?' })).getByRole('button', { name: 'Gán bản đồ' }))

    expect(await screen.findByRole('dialog', { name: 'Kiểm tra triển khai · amr_06' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Gán bản đồ cho robot' })).not.toBeInTheDocument()
  })

  it('supports inline Gỡ gán in Bản đồ step and inline Bật dẫn đường (online & offline) + mini-map in DeploymentCheckForm', async () => {
    const pch = makeMap('map-pch', 'phong-co-huong', 'phòng Cô Hương', 1)
    const requests: Array<{ path: string; method: string; body?: string }> = []
    const robot = makeRobot({ navActive: false })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      requests.push({ path: url.pathname, method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined })
      if (url.pathname === '/api/maps/versions') {
        return ok([{
          map: pch,
          latestDeployment: null,
          latestPassedDeployment: null,
          technicalCheckStatus: 'PENDING',
          canUseForPoiPreparation: false,
          preparationBlockReasonCode: null,
          preparationBlockReason: null,
          preparationEvidence: null,
          currentlyDeployedOn: [],
          runningRobot: null,
        }])
      }
      if (url.pathname === '/api/technical/physical-robots') return ok([robot])
      if (url.pathname === '/api/robots/amr_02/credential') return ok(activeCredential)
      if (url.pathname === '/api/technical/robots/amr_02/diagnostics') {
        return ok({
          robotCode: 'amr_02',
          displayName: 'Robot tham quan tầng 5',
          connectionStatus: 'CONNECTED',
          assignedMapKey: 'phong-co-huong-v1',
          assignedFrameId: 'map',
          assignedAreaName: 'phòng Cô Hương',
          assignedVersionNumber: 1,
          latestDeployedMapKey: 'phong-co-huong-v1',
          latestDeployedFrameId: 'map',
          latestDeploymentPassed: true,
          needsInspection: false,
          currentTourName: null,
          currentTourState: null,
          lastSeenAt: '2026-12-13T07:00:00Z',
          telemetryFresh: true,
          pose: { x: 2.5, y: 1.5, yaw: 0.4, capturedAt: '2026-12-13T07:00:00Z' },
          batteryPercent: 80,
          operationalStatus: 'IDLE',
          localized: true,
          motionReady: true,
          faultCode: null,
          lastDiagnosticsReceivedAt: null,
          diagnosticsFresh: false,
          miniPc: null,
          ros2: null,
          sensors: null,
        })
      }
      if (url.pathname === '/api/technical/physical-robots/robot-2/nav' && init?.method === 'PUT') {
        return ok({ commandId: 'cmd-nav-1', robotId: 'robot-2', kind: 'StartNav', state: 'PENDING' })
      }
      if (url.pathname === '/api/technical/physical-robots/robot-2/map-assignment' && init?.method === 'DELETE') {
        return ok({ id: 'robot-2', robotCode: 'amr_02', assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null, configVersion: 2 })
      }
      return ok([])
    }))

    renderRoutes('/technical/robots')
    fireEvent.click(await screen.findByRole('button', { name: 'Thiết lập · Bản đồ amr_02' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Robot tham quan tầng 5' }))
    // A ready robot with dispatch off opens on "Vận hành"; the map step is under "Thiết lập".
    fireEvent.click(dialog.getByRole('tab', { name: /^Thiết lập/ }))
    const mapStep = within(dialog.getByRole('region', { name: 'Bản đồ' }))
    fireEvent.click(mapStep.getByRole('button', { name: 'Xem / đổi' }))
    expect(mapStep.getByRole('button', { name: 'Gỡ gán' })).toBeInTheDocument()

    // Inline Gỡ gán confirmation sends DELETE.
    fireEvent.click(mapStep.getByRole('button', { name: 'Gỡ gán' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Gỡ bản đồ khỏi amr_02?' })).getByRole('button', { name: 'Gỡ gán' }))
    await waitFor(() => {
      expect(requests.some(r => r.path === '/api/technical/physical-robots/robot-2/map-assignment' && r.method === 'DELETE')).toBe(true)
    })

    // DeploymentCheckForm online: active Bật dẫn đường button sends PUT /nav + robot viewer hint + embedded robot dot.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <DeploymentCheckForm robot={robot} map={pch} onDone={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(screen.getByText(deploymentFormText.subtitle)).toBeInTheDocument()
    expect(screen.getByText('Khóa MiniPC đã xác thực')).toBeInTheDocument()
    expect(screen.getByText('Robot đã báo vị trí trên bản đồ này')).toBeInTheDocument()
    expect(screen.queryByText(/robot viewer/i)).not.toBeInTheDocument()
    expect(await screen.findByTestId('deployment-robot-dot')).toBeInTheDocument()

    fireEvent.click(within(screen.getByText('Dẫn đường đang chạy').closest('li')!).getByRole('button', { name: 'Bật dẫn đường' }))
    await waitFor(() => {
      expect(requests.some(r => r.path === '/api/technical/physical-robots/robot-2/nav' && r.method === 'PUT' && r.body === '{"active":true}')).toBe(true)
    })

    // Offline robot disables Bật dẫn đường and prints the offline timestamp warning.
    rerender(
      <QueryClientProvider client={client}>
        <DeploymentCheckForm robot={makeRobot({ navActive: false, connectionStatus: 'DISCONNECTED', lastSyncReceivedAt: '2026-12-11T12:28:00Z' })} map={pch} onDone={vi.fn()} onCancel={vi.fn()} />
      </QueryClientProvider>,
    )
    const navRow = within(screen.getByText('Dẫn đường đang chạy').closest('li')!)
    expect(navRow.getByRole('button', { name: 'Bật dẫn đường' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Robot mất kết nối từ 19:28 — không kiểm được')
  })
})
