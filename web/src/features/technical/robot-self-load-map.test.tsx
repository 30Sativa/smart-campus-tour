import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import { deploymentFormText, mapLoadStatusText } from './technical-format'
import type { MapVersion, PhysicalRobotOption, RobotMapLoadStatus } from './api/technical'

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
    fireEvent.click(screen.getByLabelText('Robot đứng đúng vị trí trên bản đồ (đã đối chiếu tại chỗ)'))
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
    fireEvent.click(screen.getByLabelText('Robot đứng đúng vị trí trên bản đồ (đã đối chiếu tại chỗ)'))
    expect(screen.getByRole('button', { name: 'Ghi PASS' })).toBeDisabled()
    expect(screen.getByText('Chưa lưu được: tick ô đối chiếu vị trí tại chỗ.')).toBeInTheDocument()
  })
})
