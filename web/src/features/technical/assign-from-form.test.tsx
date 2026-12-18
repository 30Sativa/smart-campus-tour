import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import TechnicalPoisPage from '../../routes/technical/TechnicalPoisPage'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import TechnicalRouteTestsPage from '../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../stores/auth-store'

// One-way map assignment: the POI check and the route test link directly to the Robot page with `returnTo`
// (and `robot`/`map` when a robot already runs another map of the same area name) instead of opening a picker dialog.
const map = {
  id: 'map-v1', areaKey: 'tang-6', areaName: 'Tầng 6', versionNumber: 1, mapKey: 'tang-6-v1',
  packageFileName: 'tang-6.zip', packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm',
  imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-27T10:00:00Z',
}
const otherTang6 = {
  id: 'map-other', areaKey: 'tang-6-cu', areaName: 'Tầng 6', versionNumber: 1, mapKey: 'tang-6-cu-v1',
  packageFileName: 'tang-6-cu.zip', packageSha256: 'b'.repeat(64), imageFileName: 'map.pgm',
  imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-26T10:00:00Z',
}
const unassignedRobot = {
  id: 'robot-1', robotCode: 'amr_01', displayName: null, firstAcceptedSyncAt: '2026-10-27T10:00:00Z', firstAcceptedMapKey: null, firstAcceptedFrameId: null,
  connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-10-27T10:01:00Z', rowVersion: 'AAAAAAAAAAA=', configVersion: 1, assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null, latestDeployedMapKey: null, latestDeployedFrameId: null, latestDeploymentPassed: null,
  needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false,
  readiness: { state: 'NOT_SET_UP', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot amr_01 chưa được gán bản đồ.', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null, reportingOnAssignedMap: false },
}
const elsewhereRobot = {
  ...unassignedRobot, assignedMapVersionId: 'map-other', assignedAreaName: 'Tầng 6', assignedVersionNumber: 1, assignedMapKey: 'tang-6-cu-v1', assignedFrameId: 'map',
}
let currentRobots: Array<typeof unassignedRobot | typeof elsewhereRobot> = [unassignedRobot]
const revision = { id: 'revision-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'tang-6-v1', name: 'test', purpose: 'Sảnh', description: null, x: 1, y: 2, yaw: 0, cameraPreset: 'FRONT', createdAt: '2026-10-27T10:00:00Z', isSubmitted: true, submittedAt: '2026-10-27T10:01:00Z', navigationStatus: 'NOT_CHECKED' }
const route = { routeId: 'route-1', revisionId: 'rev-1', revisionNumber: 1, name: 'Tuyến tầng 6', mapVersionId: 'map-v1', mapKey: 'tang-6-v1', stops: [{}, {}], dwellDurationSeconds: 60, expectedDurationSeconds: 300, verificationStatus: 'NOT_TESTED', isSubmitted: true, testRuns: [], effectiveTestRunId: null, revisionHistory: [] }
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

function api(url: URL) {
  if (url.pathname.match(/\/api\/technical\/poi-revisions\/[^/]+\/check-runs$/)) {
    return ok({
      poiRevisionId: 'rev-1', canStart: false, blockerCode: 'NO_READY_ROBOT', blockerMessage: null,
      mapAreaName: 'Tầng 6', mapVersionNumber: 1, readyRobotId: null, readyRobotCode: null, readyRobotDisplayName: null, runs: [],
    })
  }
  // The robot route test refuses to start without a ready robot; the route opens in its own view.
  if (url.pathname.match(/\/api\/technical\/route-revisions\/[^/]+\/test-runs$/)) {
    return ok({
      routeRevisionId: 'rev-1', canStart: false, blockerCode: 'NO_READY_ROBOT', blockerMessage: null, unverifiedPois: [],
      readyRobotId: null, readyRobotCode: null, readyRobotDisplayName: null, mapAreaName: 'Tầng 6', mapVersionNumber: 1, runs: [],
    })
  }
  if (url.pathname.endsWith('/leg-evidence')) return ok({ routeRevisionId: 'rev-1', legs: [] })
  switch (url.pathname) {
    case '/api/routes/route-1/revisions': return ok(route)
    case '/api/maps/versions': return ok([
      { map, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [] },
      { map: otherTang6, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [] },
    ])
    case '/api/technical/map-areas': return ok([{ areaKey: 'tang-6', displayName: 'Tầng 6' }, { areaKey: 'tang-6-cu', displayName: 'Tầng 6' }])
    case '/api/technical/physical-robots': return ok(currentRobots)
    case '/api/technical/poi-verifications': return ok([{ proposalId: 'proposal-1', currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision }])
    case '/api/technical/poi-proposals': return ok([])
    case '/api/technical/route-verifications/queue': return ok([route])
    case '/api/technical/route-verifications/participants': return ok([])
    case '/api/routes': return ok([])
    case '/api/robots/amr_01/credential': return ok({ robotCode: 'amr_01', status: 'NOT_ISSUED', issuedAt: null, issuedByUserId: null, issuedByName: null, hint: null, revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [] })
    default: return ok([])
  }
}

function Where() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}{location.search}</output>
}

function renderAt(path: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>
    <Where />
    <Routes>
      <Route path="/technical/pois" element={<TechnicalPoisPage />} />
      <Route path="/technical/route-tests" element={<TechnicalRouteTestsPage />} />
      <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>)
}

async function expectAssignmentOpen() {
  expect(screen.getByTestId('location')).toHaveTextContent('/technical/robots?robot=robot-1&map=map-v1')
  const assignment = within(await screen.findByRole('dialog', { name: 'Bản đồ của amr_01' }))
  // 11/12 (scene S3): the suggested version is the one the version select shows.
  expect(await assignment.findByRole('combobox', { name: 'Phiên bản bản đồ' })).toHaveDisplayValue(/^Phiên bản 1/)
}

describe('assigning a robot from a POI check or route test form', () => {
  beforeEach(() => {
    currentRobots = [unassignedRobot]
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => api(new URL(String(input), 'http://localhost'))))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  it('links from the POI check to the Robot page with returnTo when no robot is ready', async () => {
    renderAt('/technical/pois')
    await screen.findByRole('region', { name: /^Kiểm chứng / })
    const link = await screen.findByRole('link', { name: 'Mở trang Robot' })
    expect(link).toHaveAttribute('href', `/technical/robots?returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`)
    expect(screen.queryByRole('button', { name: 'Gán robot cho bản đồ này' })).not.toBeInTheDocument()
    fireEvent.click(link)
    expect(screen.getByTestId('location')).toHaveTextContent(`/technical/robots?returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`)
  })

  it('shows map name and version with link to Robot page when another robot runs a different map', async () => {
    currentRobots = [elsewhereRobot]
    renderAt('/technical/pois')
    await screen.findByRole('region', { name: /^Kiểm chứng / })
    expect(await screen.findByText(/Chưa có robot sẵn sàng trên Tầng 6 · v1/)).toBeInTheDocument()
    const link = await screen.findByRole('link', { name: 'Mở trang Robot' })
    expect(link).toHaveAttribute('href', `/technical/robots?returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`)
    fireEvent.click(link)
    expect(screen.getByTestId('location')).toHaveTextContent(`/technical/robots?returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`)
  })

  it('links from the route test to the Robot page with returnTo (and robot/map when suggested)', async () => {
    renderAt('/technical/route-tests')
    fireEvent.click(await screen.findByRole('button', { name: /^Chờ chạy thử:/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy thử Tuyến tầng 6' }))
    expect(await screen.findByText('Chưa có robot sẵn sàng trên Tầng 6 · v1.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy thử tuyến' })).toBeDisabled()
    const link = await screen.findByRole('link', { name: 'Gán bản đồ trong trang Robot' })
    expect(link).toHaveAttribute('href', `/technical/robots?returnTo=${encodeURIComponent('/technical/route-tests?route=rev-1')}`)
    expect(screen.queryByRole('button', { name: 'Gán robot cho bản đồ này' })).not.toBeInTheDocument()
  })

  it('links from the route test straight to the suggested robot map dialog', async () => {
    currentRobots = [elsewhereRobot]
    renderAt('/technical/route-tests')
    fireEvent.click(await screen.findByRole('button', { name: /^Chờ chạy thử:/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy thử Tuyến tầng 6' }))
    const link = await screen.findByRole('link', { name: 'Gán bản đồ trong trang Robot' })
    expect(link).toHaveAttribute('href', `/technical/robots?robot=robot-1&map=map-v1&returnTo=${encodeURIComponent('/technical/route-tests?route=rev-1')}`)
    fireEvent.click(link)
    await expectAssignmentOpen()
  })
})
