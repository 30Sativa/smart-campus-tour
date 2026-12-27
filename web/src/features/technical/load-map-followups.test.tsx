import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import { mapLoadStatusText } from './technical-format'
import type { PhysicalRobotOption, RobotCredentialView, RobotMapLoadStatus } from '../robots/api/robots'

// 08/12 (amr_07, 16:11): step 2 was ticked as soon as a key was issued although the MiniPC had never connected.
const betea = {
  id: 'map-betea', areaKey: 'betea', areaName: 'Betea', versionNumber: 2, mapKey: 'betea-v2', packageFileName: 'betea.zip', packageSha256: 'a'.repeat(64),
  imageFileName: 'map.pgm', imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-12-01T08:00:00Z',
}
const mapItem = { map: betea, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [] }
const unconfirmed: PhysicalRobotOption = {
  id: 'robot-7', robotCode: 'amr_07', displayName: 'Robot 7', firstAcceptedSyncAt: null, firstAcceptedMapKey: null, firstAcceptedFrameId: null,
  connectionStatus: 'UNCONFIRMED', lastSyncReceivedAt: null, rowVersion: 'AAAAAAAAAAA=', configVersion: 1,
  assignedMapVersionId: 'map-betea', assignedAreaName: 'Betea', assignedVersionNumber: 2, assignedMapKey: 'betea-v2', assignedFrameId: 'map',
  mapAssignedAt: '2026-12-08T09:05:00Z', mapAssignedByName: 'technicalStaff',
  latestDeployedMapKey: null, latestDeployedFrameId: null, latestDeploymentPassed: null,
  needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false,
  readiness: { state: 'NOT_SET_UP', reasonCode: 'ROBOT_CONNECTION_UNCONFIRMED', reason: 'Robot amr_07 chưa xác nhận kết nối.', detail: null,
    nextStep: 'CONFIRM_CONNECTION', mapVersionId: 'map-betea', mapLabel: 'Betea · v2', deploymentCheckedAt: null, reportingOnAssignedMap: false },
  mapLoad: { state: 'LOADING', loadedMapVersionId: null, loadedPackageSha256: null, mapLoadedAt: null, openCommandId: 'cmd-1', openCommandState: 'PENDING',
    lastErrorCode: null, lastErrorAt: null, matchesAssignedMap: false, reportingAfterLoad: false, openCommandDeliveredAt: null },
}
const connected: PhysicalRobotOption = {
  ...unconfirmed, firstAcceptedSyncAt: '2026-12-08T09:12:00Z', firstAcceptedMapKey: 'betea-v2', firstAcceptedFrameId: 'map', connectionStatus: 'CONNECTED',
  lastSyncReceivedAt: '2026-12-08T09:12:00Z',
  readiness: { ...unconfirmed.readiness, state: 'NOT_READY', reasonCode: 'MAP_LOAD_PENDING', reason: 'Robot amr_07 đang nạp bản đồ.', nextStep: 'CONFIGURE_MINIPC' },
}
const active: RobotCredentialView = { robotCode: 'amr_07', status: 'ACTIVE', issuedAt: '2026-12-08T09:06:00Z', issuedByUserId: 'tech-1', issuedByName: 'Thành',
  hint: 'HoMc', revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [] }
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

let robots: PhysicalRobotOption[] = []
let credential: RobotCredentialView = active
let robotListCalls = 0

function api(url: URL) {
  switch (url.pathname) {
    case '/api/maps/versions': return ok([mapItem])
    case '/api/maps/areas': return ok([{ areaKey: 'betea', displayName: 'Betea' }])
    case '/api/technical/physical-robots': robotListCalls += 1; return ok(robots)
    case '/api/robots/amr_07/credential': return ok(credential)
    default: return ok([])
  }
}

function renderAt(path: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/technical/robots" element={<TechnicalRobotsPage />} /></Routes>
  </MemoryRouter></QueryClientProvider>)
}

const setupDialog = async () => within(await screen.findByRole('dialog', { name: 'Robot 7' }))
const setupStep = async (name: string) => {
  const step = (await setupDialog()).getByRole('region', { name })
  await waitFor(() => expect(screen.queryByText('Đang kiểm tra khóa…')).not.toBeInTheDocument())
  const open = within(step).queryByRole('button', { name: 'Xem / đổi' })
  if (open) fireEvent.click(open)
  return within(step)
}
const checklist = async () => within((await setupDialog()).getByRole('region', { name: 'Thiết lập robot' }))

describe('08/12 load-map follow-ups: step 2 by the current key, step 3 by the connection', () => {
  beforeEach(() => {
    robotListCalls = 0
    credential = active
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => api(new URL(String(input), 'http://localhost'))))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  it('without a key: step 2 says to issue one and run robot fleet setup, and is not ticked', async () => {
    credential = { ...active, status: 'NOT_ISSUED', issuedAt: null, issuedByName: null, hint: null }
    robots = [unconfirmed]
    renderAt('/technical/robots?robot=robot-7')
    const step2 = await setupStep('Danh tính MiniPC')
    expect(step2.getByText('Chưa cấp khóa. Bấm Cấp khóa, rồi chạy robot fleet setup trên MiniPC.')).toBeInTheDocument()
    expect((await checklist()).getByText('1/5 bước')).toBeInTheDocument()
  })

  it('a key issued but never used: step 3 waits for the MiniPC, with the refresh, and is not counted done', async () => {
    robots = [unconfirmed]
    renderAt('/technical/robots?robot=robot-7')
    const dialog = await setupDialog()
    const current = within(await dialog.findByRole('listitem', { current: 'step' }))
    const step3 = within(current.getByRole('region', { name: 'Kết nối' }))
    expect(step3.getByRole('status')).toHaveTextContent('Khóa …HoMc đã cấp lúc 16:06 bởi Thành. Đang chờ MiniPC kết nối bằng khóa này.')
    expect(step3.getByRole('button', { name: 'Cập nhật trạng thái' })).toBeInTheDocument()
    expect(step3.queryByText(/kết nối bằng khóa này lúc/)).not.toBeInTheDocument()
    // Step 2 (the key) is done; step 3 (the connection) is not. 11/12: the list has five steps, the map is step 4.
    expect((await checklist()).getByText('2/5 bước')).toBeInTheDocument()
    expect(dialog.getByText('Chờ MiniPC kết nối bằng khóa hiện tại')).toBeInTheDocument()
    // The map section: the map is assigned; its LoadMap waits for that connection, no red "no data" line.
    const mapStep = await setupStep('Bản đồ')
    expect(mapStep.getByText('Đã gán Betea · v2. Lệnh nạp sẽ được giao khi MiniPC kết nối bằng khóa hiện tại.')).toBeInTheDocument()
    expect(mapStep.queryByText(/Chưa nhận dữ liệu theo bản đồ này/)).not.toBeInTheDocument()
  })

  it('connected with the current key: step 3 is ticked with the time and counted; the map section shows the delivered load', async () => {
    robots = [{ ...connected, mapLoad: { ...connected.mapLoad!, openCommandState: 'DELIVERED', openCommandDeliveredAt: new Date(Date.now() - 60_000).toISOString() } }]
    renderAt('/technical/robots?robot=robot-7')
    const step3 = await setupStep('Kết nối')
    expect(step3.getByText('Khóa …HoMc · MiniPC đã kết nối bằng khóa này lúc 08/12/2026 16:12.')).toBeInTheDocument()
    // Steps 1 to 3 are done; step 4 (the map) waits for the load to finish, so three of five.
    expect((await checklist()).getByText('3/5 bước')).toBeInTheDocument()
    const mapStep = await setupStep('Bản đồ')
    expect(mapStep.getByText(/^Đang nạp bản đồ v2 \(giao lúc \d\d:\d\d\)$/)).toBeInTheDocument()
  })

  it('updates step 3 by itself when the MiniPC connects while the setup is open', async () => {
    robots = [unconfirmed]
    renderAt('/technical/robots?robot=robot-7')
    const step3 = await setupStep('Kết nối')
    expect(step3.getByText(/Đang chờ MiniPC kết nối bằng khóa này\./)).toBeInTheDocument()
    const before = robotListCalls
    robots = [connected]
    expect(await step3.findByText(/MiniPC đã kết nối bằng khóa này lúc/, undefined, { timeout: 7000 })).toBeInTheDocument()
    expect(robotListCalls).toBeGreaterThan(before)
  }, 10_000)

  it('says a delivered load is too slow after 10 minutes and makes Nạp lại the main button', async () => {
    const deliveredAt = new Date(Date.now() - 11 * 60_000).toISOString()
    robots = [{ ...connected, mapLoad: { ...connected.mapLoad!, openCommandState: 'DELIVERED', openCommandDeliveredAt: deliveredAt } }]
    renderAt('/technical/robots?robot=robot-7')
    const step3 = await setupStep('Bản đồ')
    expect(step3.getByText(/^Nạp quá lâu: bản đồ v2 giao lúc \d\d:\d\d\. Bấm Nạp lại\.$/)).toBeInTheDocument()
    expect(step3.getByRole('button', { name: 'Nạp lại' }).className).toContain('bg-[#2d719e]')
  })

  it('words the load by its delivery time', () => {
    const load: RobotMapLoadStatus = { ...connected.mapLoad!, openCommandDeliveredAt: '2026-12-08T09:20:00Z' }
    const at = (iso: string) => iso.slice(11, 16)
    const robot = { assignedMapVersionId: 'map-betea', assignedVersionNumber: 2, mapLoad: load }
    expect(mapLoadStatusText(robot, at, Date.parse('2026-12-08T09:25:00Z'))).toBe('Đang nạp bản đồ v2 (giao lúc 09:20)')
    expect(mapLoadStatusText(robot, at, Date.parse('2026-12-08T09:31:00Z'))).toBe('Nạp quá lâu: bản đồ v2 giao lúc 09:20. Bấm Nạp lại.')
    expect(mapLoadStatusText({ ...robot, mapLoad: { ...load, openCommandDeliveredAt: null } }, at, Date.parse('2026-12-08T12:00:00Z'))).toBe('Đang nạp bản đồ v2')
  })
})
