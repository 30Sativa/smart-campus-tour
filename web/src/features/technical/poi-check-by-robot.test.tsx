import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TechnicalPoisPage from '../../routes/technical/TechnicalPoisPage'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import type { PhysicalRobotOption, PoiCheckRunView, PoiRevisionCheckRunsView, RobotCredentialView } from './api/technical'

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

const conflict = (code: string, message: string) =>
  new Response(JSON.stringify({ success: false, message, data: null, errors: { code } }), {
    status: 409,
    headers: { 'Content-Type': 'application/json' },
  })

const baseMap = {
  id: 'map-v1',
  areaKey: 'library',
  areaName: 'Library',
  versionNumber: 1,
  mapKey: 'library-v1',
  packageFileName: 'library-v1.zip',
  packageSha256: 'a'.repeat(64),
  imageFileName: 'library-v1.pgm',
  imageWidth: 100,
  imageHeight: 100,
  resolution: 0.05,
  originX: 0,
  originY: 0,
  originYaw: 0,
  negate: false,
  occupiedThreshold: 0.65,
  freeThreshold: 0.25,
  frameId: 'map',
  validationStatus: 'VALID',
  uploadedAt: '2026-10-27T10:00:00Z',
  status: 'ACTIVE',
}

const makeRobot = (overrides: Partial<PhysicalRobotOption> = {}): PhysicalRobotOption => ({
  id: 'robot-1',
  robotCode: 'amr-01',
  displayName: 'AMR 01',
  firstAcceptedSyncAt: '2026-10-27T10:00:00Z',
  firstAcceptedMapKey: 'library-v1',
  firstAcceptedFrameId: 'map',
  connectionStatus: 'CONNECTED',
  lastSyncReceivedAt: '2026-10-27T10:01:00Z',
  rowVersion: 'AAAAAAAAAAA=',
  assignedMapVersionId: 'map-v1',
  assignedAreaName: 'Library',
  assignedVersionNumber: 1,
  assignedMapKey: 'library-v1',
  assignedFrameId: 'map',
  mapAssignedAt: '2026-10-27T10:00:00Z',
  mapAssignedByName: 'Technical',
  latestDeployedMapKey: 'library-v1',
  latestDeployedFrameId: 'map',
  latestDeploymentPassed: true,
  needsInspection: false,
  currentTourId: null,
  currentTourName: null,
  currentTourState: null,
  isDispatchEnabled: false,
  navActive: false,
  navChangedAt: null,
  openNavCommandKind: null,
  lastNavErrorCode: null,
  lastNavErrorMessage: null,
  lastNavErrorAt: null,
  navStartGate: { allowed: true, reasonCode: null },
  readiness: {
    state: 'READY',
    reasonCode: null,
    reason: null,
    mapVersionId: 'map-v1',
    mapLabel: 'Library · v1',
    deploymentCheckedAt: '2026-10-27T10:00:00Z',
    reportingOnAssignedMap: true,
    nextStep: null,
  },
  ...overrides,
})

const revision = {
  id: 'revision-1',
  revisionNumber: 1,
  mapVersionId: 'map-v1',
  mapKey: 'library-v1',
  name: 'Cổng thư viện',
  purpose: 'Giới thiệu',
  description: null,
  x: 1,
  y: 2,
  yaw: 0,
  cameraPreset: 'FRONT',
  createdAt: '2026-10-27T10:00:00Z',
  isSubmitted: true,
  submittedAt: '2026-10-27T10:05:00Z',
  navigationStatus: 'NOT_CHECKED',
  verificationSourceRevisionId: null,
}

const makeRun = (overrides: Partial<PoiCheckRunView> = {}): PoiCheckRunView => ({
  id: 'run-1',
  poiRevisionId: 'revision-1',
  proposalId: 'proposal-1',
  mapVersionId: 'map-v1',
  physicalRobotId: 'robot-1',
  robotCode: 'amr-01',
  robotDisplayName: 'AMR 01',
  robotCommandId: 'cmd-1',
  startedByUserId: 'tech-1',
  startedAt: '2026-12-09T03:00:00Z',
  status: 'Queued',
  arrivedX: null,
  arrivedY: null,
  arrivedYawDeg: null,
  distanceErrorM: null,
  yawErrorDeg: null,
  failureCode: null,
  failureMessage: null,
  cameraConfirmedAt: null,
  cameraConfirmedByUserId: null,
  cameraNote: null,
  result: null,
  finishedAt: null,
  ...overrides,
})

const makeCheckRunsView = (overrides: Partial<PoiRevisionCheckRunsView> = {}): PoiRevisionCheckRunsView => ({
  poiRevisionId: 'revision-1',
  canStart: true,
  blockerCode: null,
  blockerMessage: null,
  mapAreaName: 'Library',
  mapVersionNumber: 1,
  readyRobotId: 'robot-1',
  readyRobotCode: 'amr-01',
  readyRobotDisplayName: 'AMR 01',
  runs: [],
  ...overrides,
})

let robots: PhysicalRobotOption[] = []
let checkRunsView: PoiRevisionCheckRunsView = makeCheckRunsView()
let navPostResponse: (() => Response) | null = null
let startRunResponse: (() => Response) | null = null
let poiQueue: unknown[] = []
let poiProposals: unknown[] = []
let poiHistory: unknown = { proposalId: 'proposal-1', revisions: [revision], verificationRecords: [] }
let requests: Array<{ path: string; method: string; body: unknown }> = []

const credential: RobotCredentialView = {
  robotCode: 'amr-01',
  status: 'ACTIVE',
  issuedAt: '2026-10-27T09:00:00Z',
  issuedByUserId: 'tech-1',
  issuedByName: 'Tech',
  hint: 'ab12',
  revokedAt: null,
  revokedByUserId: null,
  revokedByName: null,
  rowVersion: 'AAAAAAAAAAA=',
  history: [],
}

function renderApp(initialPath: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
          <Route path="/technical/pois" element={<TechnicalPoisPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  robots = [makeRobot()]
  checkRunsView = makeCheckRunsView()
  navPostResponse = null
  startRunResponse = null
  poiProposals = []
  poiQueue = [{ proposalId: 'proposal-1', currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision }]
  poiHistory = { proposalId: 'proposal-1', revisions: [revision], verificationRecords: [] }
  requests = []
  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    requests.push({ path: url.pathname, method, body })

    if (url.pathname === '/api/maps/versions') {
      return ok([{ map: baseMap, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [] }])
    }
    if (url.pathname === '/api/technical/map-areas') return ok([{ areaKey: 'library', displayName: 'Library' }])
    if (url.pathname === '/api/technical/physical-robots') return ok(robots)
    if (url.pathname === '/api/robots/amr-01/credential') return ok(credential)
    if (url.pathname === '/api/technical/physical-robots/robot-1/nav' && method === 'PUT') {
      if (navPostResponse) return navPostResponse()
      return ok({ commandId: 'nav-cmd-1', robotId: 'robot-1', kind: body.active ? 'StartNav' : 'StopNav', state: 'Queued' })
    }
    if (url.pathname === '/api/technical/poi-verifications') {
      return ok(poiQueue)
    }
    if (url.pathname === '/api/staff/poi-proposals') return ok(poiProposals)
    if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return ok(poiHistory)
    if (url.pathname === '/api/technical/poi-revisions/revision-1/check-runs' && method === 'GET') {
      return ok(checkRunsView)
    }
    if (url.pathname === '/api/technical/poi-revisions/revision-1/check-runs' && method === 'POST') {
      if (startRunResponse) return startRunResponse()
      return ok(makeRun())
    }
    if (url.pathname === '/api/technical/poi-check-runs/run-1/camera' && method === 'POST') {
      return ok(makeRun({
        status: 'Arrived',
        distanceErrorM: 0.12,
        yawErrorDeg: 4,
        cameraConfirmedAt: '2026-12-09T03:02:00Z',
        cameraNote: body.note,
        result: body.confirmed ? 'PASS' : 'FAIL',
        finishedAt: '2026-12-09T03:02:00Z',
      }))
    }
    if (url.pathname === '/api/technical/poi-check-runs/run-1/cancel' && method === 'POST') {
      return ok(makeRun({ status: 'Cancelled', finishedAt: '2026-12-09T03:01:30Z' }))
    }
    return ok([])
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
})

describe('Robot StartNav / StopNav UI', () => {
  const findMapSection = async () => within(await screen.findByRole('region', { name: 'Bản đồ của robot' }))

  it('renders all nav status lines (Tắt, Đang bật..., Đang tắt..., Đang chạy từ HH:mm, and Bật thất bại with log tail)', async () => {
    robots = [makeRobot({ navActive: false })]
    const view = renderApp('/technical/robots?robot=robot-1')
    expect(await (await findMapSection()).findByText('Tắt')).toBeInTheDocument()
    view.unmount()

    robots = [makeRobot({ openNavCommandKind: 'StartNav' })]
    const v2 = renderApp('/technical/robots?robot=robot-1')
    const s2 = await findMapSection()
    expect(await s2.findByText('Đang bật...')).toBeInTheDocument()
    expect(s2.getByRole('button', { name: 'Bật dẫn đường' })).toBeDisabled()
    v2.unmount()

    robots = [makeRobot({ navActive: true, openNavCommandKind: 'StopNav' })]
    const v3 = renderApp('/technical/robots?robot=robot-1')
    const s3 = await findMapSection()
    expect(await s3.findByText('Đang tắt...')).toBeInTheDocument()
    expect(s3.getByRole('button', { name: 'Tắt dẫn đường' })).toBeDisabled()
    v3.unmount()

    // 2026-12-09T03:15:00Z -> 10:15 in Asia/Ho_Chi_Minh (UTC+7)
    robots = [makeRobot({ navActive: true, navChangedAt: '2026-12-09T03:15:00Z' })]
    const v4 = renderApp('/technical/robots?robot=robot-1')
    expect(await (await findMapSection()).findByText('Đang chạy từ 10:15')).toBeInTheDocument()
    v4.unmount()

    robots = [makeRobot({
      navActive: false,
      navChangedAt: '2026-12-09T02:00:00Z',
      lastNavErrorCode: 'NAV_START_FAILED',
      lastNavErrorAt: '2026-12-09T03:20:00Z',
      lastNavErrorMessage: 'Nav2 lifecycle failed\n[amcl] timeout waiting for transform',
    })]
    renderApp('/technical/robots?robot=robot-1')
    const s5 = await findMapSection()
    expect(await s5.findByText('Bật thất bại: Nav2 lifecycle failed')).toBeInTheDocument()
    expect(s5.getByText('Xem chi tiết lỗi')).toBeInTheDocument()
    expect(s5.getByText(/\[amcl\] timeout waiting for transform/)).toBeInTheDocument()
  })

  it('starts nav on click and requires ConfirmationDialog with Quay lại to stop nav', async () => {
    robots = [makeRobot({ navActive: false })]
    const view = renderApp('/technical/robots?robot=robot-1')
    const s1 = await findMapSection()
    fireEvent.click(await s1.findByRole('button', { name: 'Bật dẫn đường' }))
    await waitFor(() => expect(requests.some(r => r.path === '/api/technical/physical-robots/robot-1/nav' && r.method === 'PUT' && (r.body as { active: boolean }).active === true)).toBe(true))
    view.unmount()

    robots = [makeRobot({ navActive: true, navChangedAt: '2026-12-09T03:15:00Z' })]
    renderApp('/technical/robots?robot=robot-1')
    const s2 = await findMapSection()
    fireEvent.click(await s2.findByRole('button', { name: 'Tắt dẫn đường' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Tắt dẫn đường amr-01?' }))
    expect(dialog.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Tắt dẫn đường' }))
    await waitFor(() => expect(requests.some(r => r.path === '/api/technical/physical-robots/robot-1/nav' && r.method === 'PUT' && (r.body as { active: boolean }).active === false)).toBe(true))
  })

  it('dims Bật dẫn đường with reason for NAV_NO_MAP, NAV_MAPPING, NAV_BUSY and on 409', async () => {
    for (const [code, text] of [
      ['NAV_NO_MAP', 'Robot chưa được gán bản đồ.'],
      ['NAV_MAPPING', 'Robot đang quét bản đồ, chưa bật dẫn đường được.'],
      ['NAV_BUSY', 'Robot đang bận, chưa bật dẫn đường được.'],
    ] as const) {
      robots = [makeRobot({ navActive: false, navStartGate: { allowed: false, reasonCode: code } })]
      const view = renderApp('/technical/robots?robot=robot-1')
      const mapSection = await findMapSection()
      expect(await mapSection.findByRole('button', { name: 'Bật dẫn đường' })).toBeDisabled()
      expect(mapSection.getByText(text)).toBeInTheDocument()
      view.unmount()
    }

    robots = [makeRobot({ navActive: false, navStartGate: { allowed: true, reasonCode: null } })]
    navPostResponse = () => conflict('NAV_BUSY', 'Robot busy')
    renderApp('/technical/robots?robot=robot-1')
    const mapSection = await findMapSection()
    fireEvent.click(await mapSection.findByRole('button', { name: 'Bật dẫn đường' }))
    expect(await mapSection.findByText('Robot đang bận, chưa bật dẫn đường được.')).toBeInTheDocument()
    expect(mapSection.getByRole('button', { name: 'Bật dẫn đường' })).toBeDisabled()
  })
})

describe('POI check by real robot UI', () => {
  const findRunBox = async () => within(await screen.findByRole('region', { name: 'Lần chạy' }))

  it('shows blocker reasons and robot links for NAV_OFF, NO_READY_ROBOT, ROBOT_BUSY, POI_NOT_PENDING, and 409', async () => {
    checkRunsView = makeCheckRunsView({ canStart: false, blockerCode: 'NAV_OFF', readyRobotId: 'robot-1' })
    const v1 = renderApp('/technical/pois')
    expect(await screen.findByRole('button', { name: 'Chạy tới điểm' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Mở trang Robot để bật dẫn đường' })).toHaveAttribute(
      'href',
      `/technical/robots?robot=robot-1&returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`,
    )
    v1.unmount()

    checkRunsView = makeCheckRunsView({ canStart: false, blockerCode: 'NO_READY_ROBOT', readyRobotId: null, readyRobotCode: null, readyRobotDisplayName: null })
    const v2 = renderApp('/technical/pois')
    expect(await screen.findByText(/Chưa có robot sẵn sàng trên Library · v1/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy tới điểm' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Mở trang Robot' })).toHaveAttribute(
      'href',
      `/technical/robots?returnTo=${encodeURIComponent('/technical/pois?poi=proposal-1')}`,
    )
    v2.unmount()

    checkRunsView = makeCheckRunsView({ canStart: false, blockerCode: 'ROBOT_BUSY' })
    const v3 = renderApp('/technical/pois')
    expect(await screen.findByText('Robot đang bận chạy lệnh khác.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy tới điểm' })).toBeDisabled()
    v3.unmount()

    checkRunsView = makeCheckRunsView({ canStart: false, blockerCode: 'POI_NOT_PENDING' })
    const v4 = renderApp('/technical/pois')
    expect(await screen.findByText('POI không còn ở trạng thái chờ kiểm chứng.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy tới điểm' })).toBeDisabled()
    v4.unmount()

    checkRunsView = makeCheckRunsView({ canStart: true })
    startRunResponse = () => conflict('NAV_OFF', 'Robot chưa bật dẫn đường.')
    renderApp('/technical/pois')
    fireEvent.click(await screen.findByRole('button', { name: 'Chạy tới điểm' }))
    expect(await screen.findByText('Robot chưa bật dẫn đường.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy tới điểm' })).toBeDisabled()
  })

  it('renders Queued, Running (with ConfirmationDialog cancel), Arrived (camera confirm/reject), and PASS evidence', async () => {
    checkRunsView = makeCheckRunsView({ runs: [makeRun({ status: 'Queued' })] })
    const v1 = renderApp('/technical/pois')
    expect(await (await findRunBox()).findByText('Đang chờ robot nhận lệnh')).toBeInTheDocument()
    v1.unmount()

    checkRunsView = makeCheckRunsView({ runs: [makeRun({ status: 'Running' })] })
    const v2 = renderApp('/technical/pois')
    const r2 = await findRunBox()
    expect(await r2.findByText('Đang đi')).toBeInTheDocument()
    fireEvent.click(r2.getByRole('button', { name: 'Hủy' }))
    const cancelDialog = within(await screen.findByRole('dialog', { name: 'Hủy lần chạy tới Cổng thư viện?' }))
    expect(cancelDialog.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument()
    fireEvent.click(cancelDialog.getByRole('button', { name: 'Hủy lần chạy' }))
    await waitFor(() => expect(requests.some(r => r.path === '/api/technical/poi-check-runs/run-1/cancel' && r.method === 'POST')).toBe(true))
    v2.unmount()

    // Arrived within 0.5 m / 20° tolerance
    checkRunsView = makeCheckRunsView({
      runs: [makeRun({ status: 'Arrived', arrivedX: 1.1, arrivedY: 2.05, arrivedYawDeg: 4, distanceErrorM: 0.12, yawErrorDeg: 4 })],
    })
    const v3 = renderApp('/technical/pois')
    const r3 = await findRunBox()
    expect(await r3.findByText('Đã tới · lệch 0,12 m · 4°')).toBeInTheDocument()
    const confirmBtn = r3.getByRole('button', { name: 'Xác nhận' })
    expect(confirmBtn).toBeDisabled()
    expect(r3.getByRole('button', { name: 'Không đạt' })).toBeEnabled()
    fireEvent.click(r3.getByLabelText('Hình camera đúng góc đã đặt'))
    fireEvent.change(r3.getByLabelText('Ghi chú (tùy chọn)'), { target: { value: 'Góc nhìn rõ cửa.' } })
    expect(confirmBtn).toBeEnabled()
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(requests.some(r => r.path === '/api/technical/poi-check-runs/run-1/camera' && (r.body as { confirmed: boolean; note: string }).confirmed === true)).toBe(true))
    v3.unmount()

    checkRunsView = makeCheckRunsView({
      runs: [makeRun({
        status: 'Arrived',
        distanceErrorM: 0.12,
        yawErrorDeg: 4,
        cameraConfirmedAt: '2026-12-09T03:02:00Z',
        result: 'PASS',
        finishedAt: '2026-12-09T03:02:00Z',
      })],
    })
    renderApp('/technical/pois')
    const r4 = await findRunBox()
    expect(await r4.findByText('Đã kiểm')).toBeInTheDocument()
    expect(r4.getByText(/lệch 0,12 m · 4°/)).toBeInTheDocument()
  })

  it('renders the server reason of a Deviated run, measured error first', async () => {
    checkRunsView = makeCheckRunsView({ runs: [makeRun({ id: 'run-d', status: 'Deviated', distanceErrorM: 0.62, yawErrorDeg: 37,
      failureMessage: 'Lệch 0,62 m / 37° (ngưỡng 0,50 m)', startedAt: '2026-12-09T03:20:00Z', finishedAt: '2026-12-09T03:21:00Z' })] })
    renderApp('/technical/pois')
    expect(await screen.findByText('Lệch 0,62 m / 37° (ngưỡng 0,50 m)')).toBeInTheDocument()
  })

  it('renders Deviated (> 0.5 m / 20°), Failed, TimedOut, Cancelled with Chạy lại and run history table', async () => {
    const runs: PoiCheckRunView[] = [
      makeRun({ id: 'run-4', status: 'Deviated', distanceErrorM: 0.58, yawErrorDeg: 24, startedAt: '2026-12-09T03:20:00Z', finishedAt: '2026-12-09T03:21:00Z' }),
      makeRun({ id: 'run-3', status: 'Failed', failureMessage: 'Mất định vị', startedAt: '2026-12-09T03:15:00Z', finishedAt: '2026-12-09T03:16:00Z' }),
      makeRun({ id: 'run-2', status: 'TimedOut', startedAt: '2026-12-09T03:10:00Z', finishedAt: '2026-12-09T03:12:00Z' }),
      makeRun({ id: 'run-1', status: 'Cancelled', startedAt: '2026-12-09T03:05:00Z', finishedAt: '2026-12-09T03:06:00Z' }),
    ]

    checkRunsView = makeCheckRunsView({ runs })
    const v1 = renderApp('/technical/pois')
    expect(await screen.findByText('Lệch 0,58 m / 24°')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeEnabled()

    const historySection = within(screen.getByRole('region', { name: 'Lịch sử các lần chạy' }))
    expect(historySection.getAllByRole('row')).toHaveLength(5) // header + 4 runs
    expect(historySection.getByText('0,58 m · 24°')).toBeInTheDocument()
    v1.unmount()

    checkRunsView = makeCheckRunsView({ runs: [runs[1]] })
    const v2 = renderApp('/technical/pois')
    expect(await screen.findByText('Thất bại: Mất định vị')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeInTheDocument()
    v2.unmount()

    checkRunsView = makeCheckRunsView({ runs: [runs[2]] })
    const v3 = renderApp('/technical/pois')
    expect(await (await findRunBox()).findByText('Quá giờ')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeInTheDocument()
    v3.unmount()

    checkRunsView = makeCheckRunsView({ runs: [runs[3]] })
    renderApp('/technical/pois')
    expect(await (await findRunBox()).findByText('Đã hủy')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chạy lại' })).toBeInTheDocument()
  })

  it('keeps historical MANUAL_CHECK and POSE_CAPTURE display working in PoiResultModal', async () => {
    const passedRevision = { ...revision, navigationStatus: 'PASS', verificationSourceRevisionId: 'revision-1', verificationMethod: 'ROBOT_RUN' as const }
    poiQueue = []
    poiProposals = [{ id: 'proposal-1', currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision: passedRevision }]
    poiHistory = {
      proposalId: 'proposal-1',
      revisions: [passedRevision],
      verificationRecords: [
        {
          id: 'v1', proposalId: 'proposal-1', proposalRevisionId: 'revision-0', revisionNumber: 1, mapKey: 'library-v1',
          robotCode: 'amr-01', resultCode: 'FAIL', reached: true, stopped: false, localizationPassed: true, cameraPresetConfirmed: true,
          reason: 'Lệch.', evidenceNote: 'Thủ công.', checkedByUserId: 'tech-1', checkedAt: '2026-10-27T10:00:00Z',
          verificationMethod: 'MANUAL_CHECK', sourceFileSha256: null,
        },
        {
          id: 'v2', proposalId: 'proposal-1', proposalRevisionId: 'revision-0b', revisionNumber: 1, mapKey: 'library-v1',
          robotCode: 'amr-01', resultCode: 'PASS', reached: null, stopped: null, localizationPassed: null, cameraPresetConfirmed: null,
          reason: null, evidenceNote: 'Từ file.', checkedByUserId: 'tech-1', checkedAt: '2026-10-28T10:00:00Z',
          verificationMethod: 'POSE_CAPTURE', sourceFileSha256: 'deadbeef',
        },
      ],
    }

    renderApp('/technical/pois')
    fireEvent.click(await screen.findByRole('button', { name: /Đã đạt: 1/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Xem kết quả' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(await dialog.findByText('Chưa đạt: Robot dừng đúng vị trí')).toBeInTheDocument()
    expect(dialog.getByText(/Pose được ghi từ robot khi đang ở đúng điểm/)).toBeInTheDocument()
    expect(dialog.getByText(/SHA-256 deadbeef/)).toBeInTheDocument()
  })
})
