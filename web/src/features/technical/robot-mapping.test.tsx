import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalMappingSessionPage from '../../routes/technical/TechnicalMappingSessionPage'
import TechnicalDashboardPage from '../../routes/technical/TechnicalDashboardPage'
import { useAuthStore } from '../../stores/auth-store'
import type { PhysicalRobotOption, RobotCredentialView } from './api/technical'
import type { MappingSessionView } from './api/mapping-sessions'
import type { TechnicalDashboard } from './api/diagnostics-api'
import { mappingText, setupText } from './technical-format'

// ADR-0092 (09/12): scanning an area with a robot from the web.
const connected: PhysicalRobotOption = {
  id: 'robot-5', robotCode: 'amr_05', displayName: 'Robot 5', firstAcceptedSyncAt: '2026-12-09T01:00:00Z', firstAcceptedMapKey: null, firstAcceptedFrameId: null,
  connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-12-09T02:00:00Z', rowVersion: 'AAAAAAAAAAA=', credentialStatus: 'ACTIVE',
  assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null,
  latestDeployedMapKey: null, latestDeployedFrameId: null, latestDeploymentPassed: null,
  needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false, activeMappingSession: null,
  readiness: { state: 'NOT_SET_UP', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot amr_05 chưa được gán bản đồ.', detail: null, nextStep: 'ASSIGN_MAP', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null, reportingOnAssignedMap: false },
}
const assigned: PhysicalRobotOption = { ...connected, id: 'robot-6', robotCode: 'amr_06', displayName: 'Robot 6', assignedMapVersionId: 'map-a', assignedAreaName: 'Sảnh A', assignedVersionNumber: 1, assignedMapKey: 'sanh-a-v1', assignedFrameId: 'map' }
const neverConnected: PhysicalRobotOption = { ...connected, id: 'robot-7', robotCode: 'amr_07', displayName: 'Robot 7', firstAcceptedSyncAt: null }
const inTour: PhysicalRobotOption = { ...connected, id: 'robot-8', robotCode: 'amr_08', displayName: 'Robot 8', currentTourId: 'tour-1', currentTourName: 'Tour 1', currentTourState: 'RUNNING' }
const scanning: PhysicalRobotOption = { ...connected, activeMappingSession: { id: 'scan-1', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', state: 'RUNNING', startedAt: '2026-12-09T03:00:00Z' } }
const activeKey: RobotCredentialView = { robotCode: 'amr_05', status: 'ACTIVE', issuedAt: '2026-12-09T00:50:00Z', issuedByUserId: 'tech-1', issuedByName: 'Thành',
  hint: 'ab12', revokedAt: null, revokedByUserId: null, revokedByName: null, rowVersion: 'AAAAAAAAAAA=', history: [] }
const session = (overrides: Partial<MappingSessionView> = {}): MappingSessionView => ({
  id: 'scan-1', robotId: 'robot-5', robotCode: 'amr_05', robotDisplayName: 'Robot 5', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', state: 'RUNNING', endReason: null,
  startedAt: new Date(Date.now() - 125_000).toISOString(), startedByUserId: 'tech-1', startedByName: 'Thành', endedAt: null, lastPreviewAt: '2026-12-09T03:01:02Z',
  endNote: null, resultMapVersionId: null, resultVersionNumber: null, robotMapRunning: true, rowVersion: 'AAAA', ...overrides,
})
const mapA = { map: { id: 'map-a', areaKey: 'sanh-a', areaName: 'Sảnh A', versionNumber: 1, mapKey: 'sanh-a-v1', packageFileName: 'a.zip', packageSha256: 'a'.repeat(64), imageWidth: 10, imageHeight: 10, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-12-01T00:00:00Z' },
  runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [] }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, message: 'OK', data, errors: null })
const refused = (status: number, code: string, message: string) => json({ success: false, message, data: null, errors: { code } }, status)

let robots: PhysicalRobotOption[] = []
let current: MappingSessionView = session()
let sessions: MappingSessionView[] = []
let posted: Array<{ path: string; body: unknown }> = []
let startReply: () => Response = () => ok(current)
let stopReply: () => Response = () => { current = { ...current, state: 'SAVING' }; return ok(current) }
let previewCalls = 0
let dashboard: TechnicalDashboard

function api(url: URL, init?: RequestInit): Response {
  const method = init?.method ?? 'GET'
  if (method === 'POST') posted.push({ path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
  if (method === 'POST' && url.pathname === '/api/technical/mapping-sessions') return startReply()
  if (method === 'POST' && url.pathname === `/api/technical/mapping-sessions/${current.id}/stop`) return stopReply()
  if (method === 'POST' && url.pathname === `/api/technical/mapping-sessions/${current.id}/cancel`) {
    const note = typeof init?.body === 'string' ? (JSON.parse(init.body) as { reason?: string }).reason ?? null : null
    current = { ...current, state: 'CANCELLED', endReason: 'CANCELLED_BY_STAFF', endNote: note, endedAt: new Date().toISOString() }
    return ok(current)
  }
  if (url.pathname === `/api/technical/mapping-sessions/${current.id}/preview`) {
    previewCalls += 1
    return new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), { status: 200, headers: { 'Content-Type': 'image/png' } })
  }
  switch (url.pathname) {
    case `/api/technical/mapping-sessions/${current.id}`: return ok(current)
    case '/api/technical/mapping-sessions': return ok(url.searchParams.get('active') ? sessions.filter(item => item.state === 'RUNNING' || item.state === 'SAVING') : sessions)
    case '/api/technical/physical-robots': return ok(robots)
    case '/api/technical/map-areas': return ok([{ areaKey: 'sanh-a', displayName: 'Sảnh A' }, { areaKey: 'tang-6-thu', displayName: 'Tầng 6 thử' }])
    case '/api/maps/versions': return ok([mapA])
    case '/api/robots/amr_05/credential': return ok(activeKey)
    case '/api/technical/dashboard': return ok(dashboard)
    default: return ok([])
  }
}

function Location() { return <p data-testid="location">{useLocation().pathname}{useLocation().search}</p> }

function renderAt(path: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MemoryRouter initialEntries={[path]}>
    <Location />
    <Routes>
      <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
      <Route path="/technical/maps" element={<TechnicalMapsPage />} />
      <Route path="/technical/maps/scans/:sessionId" element={<TechnicalMappingSessionPage />} />
      <Route path="/technical/dashboard" element={<TechnicalDashboardPage />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>)
}

describe('ADR-0092 robot mapping on the web', () => {
  beforeEach(() => {
    robots = [connected]
    current = session()
    sessions = []
    posted = []
    previewCalls = 0
    startReply = () => ok(current)
    stopReply = () => { current = { ...current, state: 'SAVING' }; return ok(current) }
    URL.createObjectURL = vi.fn(() => `blob:preview-${previewCalls}`)
    URL.revokeObjectURL = vi.fn()
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => api(new URL(String(input), 'http://localhost'), init)))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.getState().logout()
  })

  describe('Robot page: "Bản đồ của robot"', () => {
    it('says the robot is scanning, links to the session, and locks the map assignment with the reason', async () => {
      robots = [scanning]
      renderAt('/technical/robots?robot=robot-5')
      const dialog = within(await screen.findByRole('dialog', { name: 'Robot 5' }))
      const section = within(dialog.getByRole('region', { name: setupText.mapTitle }))
      expect(await section.findByText(/^Đang quét khu vực Tầng 6 thử từ \d\d:\d\d$/)).toBeInTheDocument()
      expect(section.getByRole('link', { name: mappingText.openSession })).toHaveAttribute('href', '/technical/maps/scans/scan-1')
      const assign = await within(section.getByRole('region', { name: 'Bản đồ' })).findByRole('button', { name: 'Gán bản đồ' })
      expect(assign).toBeDisabled()
      expect(section.getByText(mappingText.assignLocked)).toBeInTheDocument()
      // The setup itself is finished: connected without a map.
      expect(within(dialog.getByRole('region', { name: setupText.setupTitle })).getByText('Đã thiết lập xong (3/3)')).toBeInTheDocument()
      expect(dialog.getByRole('region', { name: 'Trạng thái sẵn sàng' })).toHaveTextContent(setupText.mainLine.scanning)
    })

    it('marks a scanning robot in the list', async () => {
      robots = [scanning]
      renderAt('/technical/robots')
      expect(await screen.findByRole('link', { name: 'Đang quét bản đồ Tầng 6 thử' })).toHaveAttribute('href', '/technical/maps/scans/scan-1')
    })
  })

  describe('Bản đồ page: "Quét bằng robot"', () => {
    const openDialog = async () => {
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.scanWithRobot }))
      return within(await screen.findByRole('dialog', { name: mappingText.startTitle }))
    }

    it('lists only robots that may scan, greys an assigned one with "Bỏ gán trước", and starts on an existing area', async () => {
      robots = [connected, assigned, neverConnected, inTour, { ...scanning, id: 'robot-9', robotCode: 'amr_09' }]
      const dialog = await openDialog()
      const radios = await dialog.findAllByRole('radio')
      expect(radios.map(radio => radio.closest('label')?.textContent)).toEqual(['Robot 5 amr_05', `Robot 6 amr_06${mappingText.unassignFirst}`])
      expect(dialog.getByRole('radio', { name: /amr_06/ })).toBeDisabled()
      expect(dialog.getByRole('button', { name: mappingText.start })).toBeDisabled()
      fireEvent.change(dialog.getByLabelText('Khu vực'), { target: { value: 'tang-6-thu' } })
      fireEvent.click(dialog.getByRole('radio', { name: /amr_05/ }))
      fireEvent.click(dialog.getByRole('button', { name: mappingText.start }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps/scans/scan-1'))
      expect(posted[0]).toEqual({ path: '/api/technical/mapping-sessions', body: { requestId: expect.any(String), robotId: 'robot-5', areaKey: 'tang-6-thu' } })
    })

    it('creates a new area with its key and name, and keeps the server refusal inside the form', async () => {
      startReply = () => refused(409, 'ROBOT_MAP_ASSIGNED', 'Bỏ gán bản đồ cho robot trước khi quét.')
      const dialog = await openDialog()
      fireEvent.change(await dialog.findByLabelText('Khu vực'), { target: { value: '__new__' } })
      fireEvent.change(dialog.getByLabelText('Tên khu vực'), { target: { value: 'Tầng 7 thư viện' } })
      expect(dialog.getByLabelText('Mã khu vực')).toHaveValue('tang-7-thu-vien')
      fireEvent.click(await dialog.findByRole('radio', { name: /amr_05/ }))
      fireEvent.click(dialog.getByRole('button', { name: mappingText.start }))
      expect(await dialog.findByRole('alert')).toHaveTextContent('Bỏ gán bản đồ cho robot trước khi quét.')
      expect(posted[0].body).toEqual({ requestId: expect.any(String), robotId: 'robot-5', newArea: { areaKey: 'tang-7-thu-vien', displayName: 'Tầng 7 thư viện' } })
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/technical\/maps$/)
    })

    it('opens prefilled from a failed scan\'s Thử lại link', async () => {
      renderAt('/technical/maps?scan=1&scanRobot=robot-5&scanArea=tang-6-thu')
      const dialog = within(await screen.findByRole('dialog', { name: mappingText.startTitle }))
      await waitFor(() => expect(dialog.getByLabelText('Khu vực')).toHaveValue('tang-6-thu'))
      expect(await dialog.findByRole('radio', { name: /amr_05/ })).toBeChecked()
      expect(dialog.getByRole('button', { name: mappingText.start })).toBeEnabled()
    })

    it('lists the scans still running with a link back to each', async () => {
      sessions = [session(), session({ id: 'scan-0', state: 'FAILED', endReason: 'SAVE_FAILED', endedAt: '2026-12-09T02:00:00Z' })]
      renderAt('/technical/maps')
      const active = within(await screen.findByRole('region', { name: mappingText.activeSessions }))
      expect(active.getAllByRole('link', { name: mappingText.openSession }).map(link => link.getAttribute('href'))).toEqual(['/technical/maps/scans/scan-1'])
    })
  })

  describe('the session screen', () => {
    it('shows the map being built through the signed-in client, the time spent, the robot, the area and the guide', async () => {
      renderAt('/technical/maps/scans/scan-1')
      const image = await screen.findByRole('img', { name: mappingText.previewAlt('Tầng 6 thử') })
      await waitFor(() => expect(image.getAttribute('src')).toMatch(/^blob:preview-/))
      expect(previewCalls).toBe(1)
      const panel = within(screen.getByRole('region', { name: 'Phiên quét' }))
      expect(panel.getByText('Robot 5 (amr_05)')).toBeInTheDocument()
      expect(panel.getByText(/^2 phút \d+ giây$/)).toBeInTheDocument()
      expect(panel.getByText(mappingText.guide)).toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Quét bản đồ Tầng 6 thử')
      // A new frame (the polled session names it) is fetched again and the old object URL is freed.
      current = session({ lastPreviewAt: '2026-12-09T03:01:05Z' })
      await waitFor(() => expect(previewCalls).toBe(2), { timeout: 5000 })
      await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled())
    }, 10_000)

    it('waits for the robot before Kết thúc can be pressed', async () => {
      current = session({ robotMapRunning: false, lastPreviewAt: null })
      renderAt('/technical/maps/scans/scan-1')
      expect(await screen.findByRole('button', { name: mappingText.finish })).toBeDisabled()
      expect(screen.getByText(mappingText.finishNeedsStart)).toBeInTheDocument()
    })

    it('Kết thúc sends the stop and shows "Đang lưu và tải lên", then the new version once done', async () => {
      renderAt('/technical/maps/scans/scan-1')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.finish }))
      // The badge and the line under the facts both say it.
      expect(await screen.findAllByText(mappingText.saving)).toHaveLength(2)
      expect(posted.map(item => item.path)).toEqual(['/api/technical/mapping-sessions/scan-1/stop'])
      current = session({ state: 'COMPLETED', endedAt: new Date().toISOString(), resultMapVersionId: 'map-new', resultVersionNumber: 2, robotMapRunning: false })
      expect(await screen.findByText('Xong: Tầng 6 thử · v2', undefined, { timeout: 5000 })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: mappingText.openVersion })).toHaveAttribute('href', '/technical/maps?map=map-new')
      expect(screen.queryByRole('button', { name: mappingText.finish })).not.toBeInTheDocument()
    }, 10_000)

    it('Hủy asks first, with a reason, then sends the cancel', async () => {
      renderAt('/technical/maps/scans/scan-1')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.cancel }))
      const confirm = within(screen.getByRole('dialog', { name: mappingText.cancelTitle('Tầng 6 thử') }))
      expect(confirm.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument()
      expect(posted).toEqual([])
      fireEvent.change(confirm.getByRole('textbox'), { target: { value: 'Lái sai đường' } })
      fireEvent.click(confirm.getByRole('button', { name: mappingText.cancel }))
      await waitFor(() => expect(posted).toEqual([{ path: '/api/technical/mapping-sessions/scan-1/cancel', body: { reason: 'Lái sai đường' } }]))
      expect(await screen.findByText(mappingText.cancelled)).toBeInTheDocument()
      // The server echoes the typed note as endNote.
      expect(screen.getByText('Lý do: Lái sai đường')).toBeInTheDocument()
    })

    it('shows a failed session\'s code and reason, and Thử lại opens a new scan on the same robot and area', async () => {
      current = session({ state: 'FAILED', endReason: 'UPLOAD_FAILED', endedAt: new Date().toISOString(), robotMapRunning: false })
      renderAt('/technical/maps/scans/scan-1')
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Mã lỗi: UPLOAD_FAILED. Robot không tải được gói bản đồ lên máy chủ.')
      expect(alert).toHaveTextContent(mappingText.noVersion)
      fireEvent.click(within(alert).getByRole('button', { name: mappingText.retry }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps?scan=1&scanRobot=robot-5&scanArea=tang-6-thu'))
    })

    it('shows a refused stop with its code, and Thử lại sends the stop again while the robot still scans', async () => {
      stopReply = () => refused(409, 'MAPPING_NOT_STARTED', 'Robot chưa bắt đầu quét.')
      renderAt('/technical/maps/scans/scan-1')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.finish }))
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Mã lỗi: MAPPING_NOT_STARTED')
      expect(alert).toHaveTextContent('Robot chưa bắt đầu quét.')
      stopReply = () => ok({ ...current, state: 'SAVING' })
      await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: mappingText.retry })) })
      await waitFor(() => expect(posted.filter(item => item.path.endsWith('/stop'))).toHaveLength(2))
    })
  })

  describe('Tổng quan: Việc cần xử lý', () => {
    beforeEach(() => {
      dashboard = { collectedAt: new Date().toISOString(), actionItems: [], robots: [],
        kpis: { totalRobots: 1, connectedRobots: 1, awaitingDataRobots: 0, disconnectedRobots: 0, unconfirmedRobots: 0, heldForInspectionCount: 0, pendingPoiVerificationsCount: 0, pendingRouteTestsCount: 0, activeMapVersionsCount: 1 } }
    })

    it('adds a running scan and one that failed lately, each opening its session; an old failure and a finished one stay out', async () => {
      sessions = [
        session(),
        session({ id: 'scan-2', areaName: 'Sảnh B', state: 'FAILED', endReason: 'ROBOT_LOST', endedAt: new Date(Date.now() - 3_600_000).toISOString() }),
        session({ id: 'scan-3', areaName: 'Cũ', state: 'FAILED', endReason: 'SAVE_FAILED', endedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }),
        session({ id: 'scan-4', areaName: 'Xong', state: 'COMPLETED', endedAt: new Date().toISOString() }),
      ]
      renderAt('/technical/dashboard')
      const running = await screen.findByText('Đang quét bản đồ Tầng 6 thử')
      const row = within(running.closest('li')!)
      expect(row.getByText(/^Robot amr_05, bắt đầu lúc \d\d:\d\d$/)).toBeInTheDocument()
      expect(row.getByRole('link', { name: 'Mở phiên quét Tầng 6 thử' })).toHaveAttribute('href', '/technical/maps/scans/scan-1')
      const failed = within(screen.getByText('Quét bản đồ Sảnh B bị lỗi').closest('li')!)
      expect(failed.getByText('Mã lỗi ROBOT_LOST: Mất liên lạc với robot trong lúc quét.')).toBeInTheDocument()
      expect(screen.queryByText(/Quét bản đồ Cũ/)).not.toBeInTheDocument()
      expect(screen.queryByText(/Xong/)).not.toBeInTheDocument()
      expect(screen.getByText('2 việc đang chờ')).toBeInTheDocument()
    })
  })
})
