import { describe, expect, it, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { computeInitialPoseFromImageDrag } from './initial-pose'
import { scanRobotRow } from './robot-readiness'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import { MapVersionTable } from './MapVersionTable'
import { ScanMapDialog } from './ScanMapDialog'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { MapVersion, MapVersionItem } from '../maps/api/maps'

function makeMapVersion(overrides: Partial<MapVersion> = {}): MapVersion {
  return {
    id: 'map-v1',
    areaKey: 'room-huong',
    areaName: 'Phòng Cô Hương',
    versionNumber: 1,
    mapKey: 'room-huong-v1',
    packageFileName: 'room-huong-v1.zip',
    packageSha256: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    imageFileName: 'map.pgm',
    imageWidth: 100,
    imageHeight: 80,
    resolution: 0.05,
    originX: -2.0,
    originY: -1.0,
    originYaw: 0,
    negate: false,
    occupiedThreshold: 0.65,
    freeThreshold: 0.25,
    frameId: 'map',
    validationStatus: 'VALID',
    uploadedAt: '2026-12-13T07:00:00Z',
    status: 'ACTIVE',
    source: 'ROBOT_SCAN',
    ...overrides,
  }
}

function makeRobot(overrides: Partial<PhysicalRobotOption> = {}): PhysicalRobotOption {
  return {
    id: 'robot-2',
    robotCode: 'amr_02',
    displayName: 'AMR 02',
    firstAcceptedSyncAt: '2026-12-13T06:00:00Z',
    connectionStatus: 'CONNECTED',
    lastSyncReceivedAt: '2026-12-13T07:59:55Z',
    lastPollAt: '2026-12-13T07:59:58Z',
    credentialStatus: 'ACTIVE',
    rowVersion: 'v1',
    configVersion: 1,
    assignedMapVersionId: 'map-v1',
    assignedAreaKey: 'room-huong',
    assignedAreaName: 'Phòng Cô Hương',
    assignedVersionNumber: 1,
    assignedMapKey: 'room-huong-v1',
    assignedFrameId: 'map',
    assignedMapVersionChecked: false,
    isDispatchEnabled: false,
    navActive: true,
    readiness: {
      state: 'NOT_READY',
      reasonCode: 'DEPLOYMENT_CHECK_REQUIRED',
      reason: 'Cần kiểm tra triển khai.',
      mapVersionId: 'map-v1',
      mapLabel: 'Phòng Cô Hương · v1',
      deploymentCheckedAt: null,
      reportingOnAssignedMap: false,
    },
    mappingStart: { allowed: false, reasonCode: 'ROBOT_MAP_ASSIGNED' },
    ...overrides,
  } as PhysicalRobotOption
}

function makeMapItem(overrides: Partial<MapVersionItem> = {}): MapVersionItem {
  const map = overrides.map ?? makeMapVersion()
  return {
    map,
    technicalCheckStatus: 'PENDING',
    canUseForPoiPreparation: false,
    preparationBlockReason: null,
    preparationEvidence: null,
    latestDeployment: null,
    latestPassedDeployment: null,
    assignedRobots: [],
    runningRobot: null,
    currentlyDeployedOn: [],
    ...overrides,
  } as MapVersionItem
}

function renderWithProviders(ui: React.ReactElement, initialPath = '/technical/maps') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        {ui}
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function jsonResponse(data: unknown) {
  return new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('initial-pose math (D4)', () => {
  it('converts image click+drag to ROS map coordinates with Y flipped and exact yaw', () => {
    const grid = {
      width: 100,
      height: 50,
      resolution: 0.05,
      origin: [-2.0, -1.0, 0] as const,
    }
    // Start at pixel (40, 20): x = -2 + 40*0.05 = 0.0, y = -1 + (50-20)*0.05 = 0.5
    // Drag straight UP in image (40, 10): y increases (+0.5m) => yaw = +90 deg (+pi/2)
    const up = computeInitialPoseFromImageDrag(grid, { u: 40, v: 20 }, { u: 40, v: 10 })
    expect(up.x).toBeCloseTo(0.0, 4)
    expect(up.y).toBeCloseTo(0.5, 4)
    expect(up.yawDeg).toBeCloseTo(90, 1)
    expect(up.yaw).toBeCloseTo(Math.PI / 2, 5)

    // Drag straight RIGHT in image (60, 20): x increases => yaw = 0 deg
    const right = computeInitialPoseFromImageDrag(grid, { u: 40, v: 20 }, { u: 60, v: 20 })
    expect(right.yawDeg).toBeCloseTo(0, 1)
    expect(right.yaw).toBeCloseTo(0, 5)

    expect(computeInitialPoseFromImageDrag(grid, { u: 0, v: 0 }, { u: 1, v: 0 })).toMatchObject({ x: -2, y: 1.5 })
    expect(computeInitialPoseFromImageDrag(grid, { u: 0, v: 50 }, { u: 1, v: 50 })).toMatchObject({ x: -2, y: -1 })
  })
})

describe('scanRobotRow (A2 / C2)', () => {
  const now = Date.parse('2026-12-13T08:00:00Z')

  it('allows selecting a robot holding an unchecked version of the target area', () => {
    const robot = makeRobot({
      assignedMapVersionId: 'map-v1',
      assignedAreaKey: 'room-huong',
      assignedMapVersionChecked: false,
      mappingStart: { allowed: false, reasonCode: 'ROBOT_MAP_ASSIGNED' },
    })
    const row = scanRobotRow(robot, now, () => 'Phòng Cô Hương · v1', 'room-huong')
    expect(row?.selectable).toBe(true)
  })

  it('refuses a robot holding a checked version of the target area with exact reason', () => {
    const robot = makeRobot({
      assignedMapVersionId: 'map-v1',
      assignedAreaKey: 'room-huong',
      assignedMapVersionChecked: true,
    })
    const row = scanRobotRow(robot, now, () => 'Phòng Cô Hương · v1', 'room-huong')
    expect(row?.selectable).toBe(false)
    if (row && !row.selectable) {
      expect(row.reason).toContain('đang gán bản đã kiểm, gỡ gán trước')
    }
  })
})

describe('MapVersionTable next step actions & menus (B2, B3, B4)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/technical/map-areas')) {
        return jsonResponse([
          { areaKey: 'a-unassigned', displayName: 'Khu 1', activeVersionCount: 1, canDelete: true },
          { areaKey: 'a-waiting', displayName: 'Khu 2', activeVersionCount: 1, canDelete: false },
          { areaKey: 'a-offline', displayName: 'Khu 3', activeVersionCount: 1, canDelete: false },
          { areaKey: 'a-checked', displayName: 'Khu 4', activeVersionCount: 1, canDelete: false },
          { areaKey: 'a-former', displayName: 'Khu 5', activeVersionCount: 1, canDelete: false },
        ])
      }
      return jsonResponse([])
    }))
  })

  it('renders the 5 status actions and triggers in-place callbacks without changing URL', async () => {
    const onAssignMap = vi.fn()
    const onDeployCheck = vi.fn()
    const onViewRobot = vi.fn()
    const onUnassignRobot = vi.fn()
    const onRetire = vi.fn()
    const onRescan = vi.fn()
    const onUpload = vi.fn()

    const onlineRobot = makeRobot({ id: 'r-online', robotCode: 'amr_02', connectionStatus: 'CONNECTED' })
    const offlineRobot = makeRobot({
      id: 'r-offline',
      robotCode: 'amr_03',
      connectionStatus: 'DISCONNECTED',
      lastSyncReceivedAt: '2026-12-13T07:15:00Z',
    })
    const readyRobot = makeRobot({ id: 'r-ready', robotCode: 'amr_04', connectionStatus: 'CONNECTED', assignedMapVersionChecked: true })

    const items: MapVersionItem[] = [
      makeMapItem({ map: makeMapVersion({ id: 'm1', areaKey: 'a-unassigned', areaName: 'Khu 1' }) }),
      makeMapItem({
        map: makeMapVersion({ id: 'm2', areaKey: 'a-waiting', areaName: 'Khu 2' }),
        assignedRobots: [{ robotId: onlineRobot.id, robotCode: onlineRobot.robotCode }],
      }),
      makeMapItem({
        map: makeMapVersion({ id: 'm3', areaKey: 'a-offline', areaName: 'Khu 3' }),
        assignedRobots: [{ robotId: offlineRobot.id, robotCode: offlineRobot.robotCode }],
      }),
      makeMapItem({
        map: makeMapVersion({ id: 'm4', areaKey: 'a-checked', areaName: 'Khu 4' }),
        technicalCheckStatus: 'PASSED',
        canUseForPoiPreparation: true,
        latestPassedDeployment: { robotCode: 'amr_04', recordedAt: '2026-12-13T07:00:00Z', packageSha256: 'abc' },
        assignedRobots: [{ robotId: readyRobot.id, robotCode: readyRobot.robotCode }],
      }),
      makeMapItem({
        map: makeMapVersion({ id: 'm5', areaKey: 'a-former', areaName: 'Khu 5' }),
        technicalCheckStatus: 'PASSED',
        canUseForPoiPreparation: true,
        latestPassedDeployment: { robotCode: 'amr_05', recordedAt: '2026-12-13T07:00:00Z', packageSha256: 'abc' },
        assignedRobots: [],
      }),
    ]

    renderWithProviders(
      <MapVersionTable
        items={items}
        robots={[onlineRobot, offlineRobot, readyRobot]}
        onRescan={onRescan}
        onUpload={onUpload}
        onRetire={onRetire}
        onAssignMap={onAssignMap}
        onDeployCheck={onDeployCheck}
        onViewRobot={onViewRobot}
        onUnassignRobot={onUnassignRobot}
      />,
    )

    // 1. Unchecked unassigned -> Gán robot
    const row1 = screen.getByRole('listitem', { name: /Khu 1 a-unassigned/ })
    fireEvent.click(within(row1).getAllByRole('button', { name: 'Gán robot' })[0])
    expect(onAssignMap).toHaveBeenCalledWith('m1')

    // 2. Unchecked assigned online -> Kiểm tra triển khai
    const row2 = screen.getByRole('listitem', { name: /Khu 2 a-waiting/ })
    fireEvent.click(within(row2).getAllByRole('button', { name: 'Kiểm tra triển khai' })[0])
    expect(onDeployCheck).toHaveBeenCalledWith('amr_02', 'm2')

    // 3. Assigned offline -> Xem robot + amber warning
    const row3 = screen.getByRole('listitem', { name: /Khu 3 a-offline/ })
    expect(within(row3).getByText(/Robot mất kết nối từ/)).toBeInTheDocument()
    fireEvent.click(within(row3).getAllByRole('button', { name: 'Xem robot' })[0])
    expect(onViewRobot).toHaveBeenCalledWith('r-offline', 'amr_03')

    // 4. Checked assigned -> Kiểm POI link with ?area=a-checked
    const row4 = screen.getByRole('listitem', { name: /Khu 4 a-checked/ })
    expect(within(row4).getAllByRole('link', { name: 'Kiểm POI' })[0]).toHaveAttribute('href', '/technical/pois?area=a-checked')

    // 5. Formerly checked unassigned -> Gán robot + label
    const row5 = screen.getByRole('listitem', { name: /Khu 5 a-former/ })
    expect(within(row5).getByText(/Từng kiểm đạt \(amr_05\) · hiện chưa gán robot/)).toBeInTheDocument()
    fireEvent.click(within(row5).getAllByRole('button', { name: 'Gán robot' })[0])
    expect(onAssignMap).toHaveBeenCalledWith('m5')

    // No "trong trang Robot" text anywhere
    expect(screen.queryByText(/trong trang Robot/i)).not.toBeInTheDocument()
  })
})

describe('ScanMapDialog combobox consequence line (C1)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('shows unchecked-replace consequence when picking an area holding an unchecked version', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/technical/map-areas')) {
        return jsonResponse([{ areaKey: 'room-huong', displayName: 'Phòng Cô Hương', activeVersionCount: 1, canDelete: false }])
      }
      if (url.includes('/api/maps/versions')) {
        return jsonResponse([
          makeMapItem({
            map: makeMapVersion({ id: 'm1', areaKey: 'room-huong', areaName: 'Phòng Cô Hương', versionNumber: 1 }),
            assignedRobots: [{ robotId: 'r2', robotCode: 'amr_02' }],
          }),
        ])
      }
      if (url.includes('/api/technical/physical-robots')) {
        return jsonResponse([makeRobot({ id: 'r2', robotCode: 'amr_02', assignedAreaKey: 'room-huong', assignedMapVersionChecked: false })])
      }
      return jsonResponse([])
    }))

    renderWithProviders(<ScanMapDialog onClose={() => {}} />)
    const combo = await screen.findByRole('combobox', { name: /Khu vực/i })
    fireEvent.focus(combo)
    fireEvent.change(combo, { target: { value: 'Phòng Cô Hương' } })
    await waitFor(() => {
      expect(screen.getByText(/Bản v1 chưa kiểm sẽ được thay bằng bản quét mới; amr_02 sẽ gỡ gán để quét rồi gán lại\./)).toBeInTheDocument()
    })
  })
})

describe('DeploymentCheckForm D3/D4/D6', () => {
  it('opens the initial pose button as soon as navigation runs, and ticks the position item only once the robot reports it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ pose: null, assignedMapKey: 'room-huong-v1', telemetryFresh: true })))
    const load = { state: 'LOADED', loadedMapVersionId: 'map-v1', loadedPackageSha256: 'a'.repeat(64), mapLoadedAt: '2026-12-16T11:00:00Z',
      openCommandId: null, openCommandState: null, lastErrorCode: null, lastErrorAt: null, matchesAssignedMap: true, reportingAfterLoad: false,
      openCommandDeliveredAt: null } as const
    const positionItem = () => within(screen.getByText('Robot đã báo vị trí trên bản đồ này').closest('li')!)
    const navOff = renderWithProviders(
      <DeploymentCheckForm robot={makeRobot({ navActive: false, mapLoad: load })} map={makeMapVersion()} onDone={() => {}} onCancel={() => {}} />,
    )
    expect(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' })).toBeDisabled()
    navOff.unmount()

    const noPose = renderWithProviders(
      <DeploymentCheckForm robot={makeRobot({ mapLoad: load })} map={makeMapVersion()} onDone={() => {}} onCancel={() => {}} />,
    )
    expect(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' })).toBeEnabled()
    expect(positionItem().getByLabelText('Chưa đạt')).toBeInTheDocument()
    noPose.unmount()

    renderWithProviders(
      <DeploymentCheckForm robot={makeRobot({ mapLoad: { ...load, reportingAfterLoad: true } })} map={makeMapVersion()} onDone={() => {}} onCancel={() => {}} />,
    )
    expect(positionItem().getByLabelText('Đạt')).toBeInTheDocument()
  })

  it('shows offline banner and disables action buttons when robot is disconnected (D6)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ pose: null, assignedMapKey: 'room-huong-v1', telemetryFresh: false })))
    const offlineRobot = makeRobot({
      connectionStatus: 'DISCONNECTED',
      lastSyncReceivedAt: '2026-12-13T07:15:00Z',
      navActive: false,
    })
    renderWithProviders(
      <DeploymentCheckForm robot={offlineRobot} map={makeMapVersion()} onDone={() => {}} onCancel={() => {}} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(/Robot mất kết nối từ .* — không kiểm được/)
    expect(screen.getByRole('button', { name: 'Bật dẫn đường' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ghi FAIL' })).toBeDisabled()
    // D3: no "robot viewer" text
    expect(screen.queryByText(/robot viewer/i)).not.toBeInTheDocument()
  })
})
