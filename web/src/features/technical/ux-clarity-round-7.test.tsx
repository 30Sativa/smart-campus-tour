import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalDashboardPage from '../../routes/technical/TechnicalDashboardPage'
import TechnicalMonitoringPage from '../../routes/technical/TechnicalMonitoringPage'
import { useAuthStore } from '../../stores/auth-store'
import type { RobotDiagnosticsDetail, TechnicalActionItem, TechnicalDashboard, TechnicalRobotSummary } from './api/diagnostics-api'
import { TechnicalBell } from './TechnicalBell'
import { dispatchText, robotNameHint, setupText } from './robot-text'
import { RobotCredentialPanel } from '../../routes/technical/RobotCredentialPanel'
import { buttonClass } from '../../components/ui/ui-classes'
import type { PhysicalRobotOption, RobotCredentialView } from '../robots/api/robots'
import { connectionStatusLabel } from '../robots/robot-labels'
import { robotAdminApi } from './api/robot-admin'
import { mapText } from './map-text'
import { credentialText, scriptText } from './robot-key-text'

// Round 7 (27/11): a freshly registered robot walked through the setup by someone new to the Technical area.
const betea = {
  id: 'map-betea', areaKey: 'betea', areaName: 'Betea', versionNumber: 1, mapKey: 'betea-v1', packageFileName: 'betea-v1.zip', packageSha256: 'a'.repeat(64),
  imageFileName: 'map.pgm', imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-11-20T08:00:00Z',
}
const mapItem = (overrides: Record<string, unknown> = {}) => ({ map: betea, runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null,
  preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [], ...overrides })
const fresh: PhysicalRobotOption = {
  id: 'robot-1', robotCode: 'amr_09', displayName: 'Robot mới', firstAcceptedSyncAt: null, firstAcceptedMapKey: null, firstAcceptedFrameId: null,
  connectionStatus: 'UNCONFIRMED', lastSyncReceivedAt: null, rowVersion: 'AAAAAAAAAAA=', configVersion: 1,
  assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null,
  latestDeployedMapKey: null, latestDeployedFrameId: null, latestDeploymentPassed: null,
  needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false,
  readiness: { state: 'NOT_SET_UP', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot amr_09 chưa được gán bản đồ.', detail: null, nextStep: 'ASSIGN_MAP', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null, reportingOnAssignedMap: false },
}
// ADR-0092: connected with its key (the first poll confirms it), no map yet.
const connectedNoMap: PhysicalRobotOption = { ...fresh, firstAcceptedSyncAt: '2026-11-27T01:00:00Z', connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-11-27T02:00:00Z' }
// Assigned, reporting, waiting for its deployment check.
const assigned: PhysicalRobotOption = {
  ...fresh, firstAcceptedSyncAt: '2026-11-27T01:00:00Z', firstAcceptedMapKey: 'betea-v1', firstAcceptedFrameId: 'map', connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-11-27T02:00:00Z',
  assignedMapVersionId: 'map-betea', assignedAreaName: 'Betea', assignedVersionNumber: 1, assignedMapKey: 'betea-v1', assignedFrameId: 'map', mapAssignedAt: '2026-11-27T00:30:00Z', mapAssignedByName: 'tech',
  readiness: { state: 'NOT_READY', reasonCode: 'ROBOT_DEPLOYMENT_CHECK_REQUIRED', reason: 'Robot amr_09 chưa kiểm tra triển khai trên Betea · v1.', detail: null, nextStep: 'DEPLOYMENT_CHECK',
    mapVersionId: 'map-betea', mapLabel: 'Betea · v1', deploymentCheckedAt: null, reportingOnAssignedMap: true },
}
const ready: PhysicalRobotOption = { ...assigned, latestDeployedMapKey: 'betea-v1', latestDeployedFrameId: 'map', latestDeploymentPassed: true,
  readiness: { ...assigned.readiness, state: 'READY', reasonCode: null, reason: null, nextStep: null, deploymentCheckedAt: '2026-11-27T01:30:00Z' } }
const credential = (status: RobotCredentialView['status']): RobotCredentialView => ({ robotCode: 'amr_09', status, issuedAt: null, issuedByUserId: null, issuedByName: null,
  hint: status === 'ACTIVE' ? 'ab12' : null, revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [] })

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

let robots: PhysicalRobotOption[] = []
let maps = [mapItem()]
let key: RobotCredentialView['status'] | 'loading' = 'NOT_ISSUED'
let dashboard: TechnicalDashboard
let detail: RobotDiagnosticsDetail
let requested: string[] = []

function api(url: URL, init?: RequestInit): Response | Promise<Response> {
  requested.push(`${init?.method ?? 'GET'} ${url.pathname}`)
  if (url.pathname === '/api/technical/robots/amr_09/credential' && init?.method === 'POST') return ok({ secret: 'not-for-the-minipc-block', hint: 'cd34', issuedAt: '2026-11-27T03:00:00Z' })
  if (url.pathname === '/api/technical/robots/amr_09/credential/rotate' && init?.method === 'POST') return ok({ secret: 'rotated-key-once', hint: 'ef56', issuedAt: '2026-11-27T03:00:00Z' })
  if (url.pathname === '/api/maps/versions/map-betea/package') return new Response(new Blob(['zip']), { status: 200, headers: { 'Content-Type': 'application/zip' } })
  switch (url.pathname) {
    case '/api/maps/versions': return ok(maps)
    case '/api/technical/map-areas': return ok([{ areaKey: 'betea', displayName: 'Betea' }])
    case '/api/technical/physical-robots': return ok(robots)
    case '/api/robots/amr_09/credential': return key === 'loading' ? new Promise<Response>(() => {}) : ok(credential(key))
    case '/api/technical/dashboard': return ok(dashboard)
    case '/api/technical/robots/amr_09/diagnostics': return ok(detail)
    default: return ok([])
  }
}

function renderAt(path: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/technical/robots" element={<TechnicalRobotsPage />} />
      <Route path="/technical/maps" element={<TechnicalMapsPage />} />
      <Route path="/technical" element={<><TechnicalBell /><TechnicalDashboardPage /></>} />
      <Route path="/technical/monitoring" element={<TechnicalMonitoringPage />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>)
}

const setupDialog = async () => within(await screen.findByRole('dialog', { name: 'Robot mới' }))
const readinessBlock = async () => within((await setupDialog()).getByRole('region', { name: 'Trạng thái sẵn sàng' }))
/** One step of the setup list, opened ("Xem / đổi" on a done step), once the key status has loaded. */
// 11/12 (scene S5): dispatch, usage and navigation sit on the "Vận hành" tab of the robot dialog.
const openOpsTab = async () => fireEvent.click(await screen.findByRole('tab', { name: /^Vận hành/ }))
const setupStep = async (name: string) => {
  const step = (await setupDialog()).getByRole('region', { name })
  await waitFor(() => expect(screen.queryByText(setupText.keyChecking)).not.toBeInTheDocument())
  const open = within(step).queryByRole('button', { name: 'Xem / đổi' })
  if (open) fireEvent.click(open)
  return within(step)
}

const summary = (overrides: Partial<TechnicalRobotSummary> = {}): TechnicalRobotSummary => ({
  id: 'robot-1', robotCode: 'amr_09', displayName: 'Robot mới', connectionStatus: 'CONNECTED', syncFresh: true, lastSeenAt: '2026-11-27T02:00:00Z', batteryPercent: 80,
  assignedMapKey: 'betea-v1', assignedFrameId: 'map', latestDeployedMapKey: 'betea-v1', latestDeployedFrameId: 'map', latestDeploymentPassed: true, contextMismatch: false,
  localized: true, motionReady: true, needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, rowVersion: 'AAAA', configVersion: 1,
  hasDiagnostics: false, diagnosticsFresh: false, cpuPercent: null, cpuTemperatureCelsius: null, lidarStatus: null, imuStatus: null, ...overrides,
})
const dashboardOf = (rows: TechnicalRobotSummary[], actionItems: TechnicalActionItem[] = []): TechnicalDashboard => ({
  collectedAt: '2026-11-27T02:00:05Z', actionItems, robots: rows,
  kpis: { totalRobots: rows.length, connectedRobots: rows.length, awaitingDataRobots: 0, disconnectedRobots: 0, unconfirmedRobots: 0, heldForInspectionCount: 0, pendingPoiVerificationsCount: 0, pendingRouteTestsCount: 0, activeMapVersionsCount: 1 },
})
const detailOf = (overrides: Partial<RobotDiagnosticsDetail> = {}): RobotDiagnosticsDetail => ({
  robotCode: 'amr_09', displayName: 'Robot mới', connectionStatus: 'CONNECTED', assignedMapKey: 'betea-v1', assignedFrameId: 'map', assignedAreaName: 'Betea', assignedVersionNumber: 1,
  latestDeployedMapKey: 'betea-v1', latestDeployedFrameId: 'map', latestDeploymentPassed: true, needsInspection: false, currentTourName: null, currentTourState: null,
  lastSeenAt: '2026-11-27T02:00:00Z', telemetryFresh: true, pose: null, batteryPercent: 80, operationalStatus: 'IDLE', localized: true, motionReady: true, faultCode: null,
  lastDiagnosticsReceivedAt: null, diagnosticsFresh: false, miniPc: null, ros2: null, sensors: null, ...overrides,
})

describe('round 7: the Technical area for someone new', () => {
  beforeEach(() => {
    robots = [fresh]
    maps = [mapItem()]
    key = 'NOT_ISSUED'
    requested = []
    dashboard = dashboardOf([])
    detail = detailOf()
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => api(new URL(String(input), 'http://localhost'), init)))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
  })

  describe('1.1 the main line is the next step', () => {
    // 05/12: MiniPC identity no longer needs a map, so a new robot without a key starts at Danh tính MiniPC,
    // and can issue its key immediately (showing the 3 identity values without MapKey/FrameId).
    it('suggests Danh tính MiniPC first for a new robot without a key or map, issues the key with 3 values, and does not lock step 3', async () => {
      renderAt('/technical/robots')
      const row = (await screen.findByText('amr_09')).closest('tr')!
      expect(await within(row).findByText(setupText.mainLine.key)).toBeInTheDocument()
      expect(within(row).queryByText(setupText.mainLine.map)).not.toBeInTheDocument()
      // The list keeps one chip and the step to do; the server's reason is the cell's tooltip.
      expect(within(row).getByTestId('readiness-cell')).toHaveAttribute('title', 'Robot amr_09 chưa được gán bản đồ.')

      fireEvent.click(screen.getByRole('button', { name: 'Thiết lập · Bản đồ amr_09' }))
      const block = await readinessBlock()
      expect(await block.findByText(setupText.mainLine.key)).toBeInTheDocument()
      expect(block.getByText('Robot amr_09 chưa được gán bản đồ.')).toHaveClass('text-xs')
      const dialog = await setupDialog()
      const current = within(await dialog.findByRole('listitem', { current: 'step' }))
      expect(current.getByRole('region', { name: 'Danh tính MiniPC' })).toBeInTheDocument()
      // Step 3 (Bản đồ) is NOT locked when step 2 is not done.
      const mapStep = dialog.getByRole('region', { name: 'Bản đồ' })
      expect(mapStep).not.toHaveTextContent('Làm sau bước 2')
      expect(within(mapStep).getByRole('button', { name: 'Xem / đổi' })).toBeInTheDocument()

      // Issuing a key works without a map and shows the 2 identity values + the closing sentence.
      fireEvent.click(current.getByRole('button', { name: setupText.issueKey }))
      const install = within(await screen.findByRole('region', { name: scriptText.title }))
      const values = within(install.getByRole('list', { name: 'Giá trị cho script' })).getAllByRole('listitem')
      expect(values.map(item => [...item.querySelectorAll('.font-mono')].map(node => node.textContent))).toEqual([
        ['RobotCode', 'amr_09'],
        ['Robot credential', 'not-for-the-minipc-block'],
      ])
      expect(install.getByText(scriptText.closing)).toBeInTheDocument()
      expect(install.queryByText(/Fleet Sync URL/)).not.toBeInTheDocument()
      expect(install.queryByText(/MapKey|FrameId/)).not.toBeInTheDocument()
    })

    it('says "Gán bản đồ cho robot" once the key is active and the MiniPC connected, with the map picker button', async () => {
      key = 'ACTIVE'
      robots = [connectedNoMap]
      renderAt('/technical/robots?robot=robot-1')
      const block = await readinessBlock()
      expect(await block.findByText(setupText.mainLine.map)).toBeInTheDocument()
      expect(block.queryByText(setupText.mainLine.key)).not.toBeInTheDocument()
      const current = within(await (await setupDialog()).findByRole('listitem', { current: 'step' }))
      expect(current.getByRole('region', { name: 'Bản đồ' })).toBeInTheDocument()
      expect(current.getByRole('button', { name: 'Gán bản đồ' })).toBeInTheDocument()
      // The map is step 4 of the one setup list, so three of five are done.
      expect(within((await setupDialog()).getByRole('region', { name: setupText.setupTitle })).getByText('3/5 bước')).toBeInTheDocument()
    })

    it('waits for the connection before the map when the key is active but the MiniPC has not connected', async () => {
      key = 'ACTIVE'
      renderAt('/technical/robots?robot=robot-1')
      expect(await (await readinessBlock()).findByText(setupText.mainLine.connect)).toBeInTheDocument()
      const current = within(await (await setupDialog()).findByRole('listitem', { current: 'step' }))
      expect(current.getByRole('region', { name: 'Kết nối' })).toBeInTheDocument()
      expect(within((await setupDialog()).getByRole('region', { name: setupText.setupTitle })).getByText('2/5 bước')).toBeInTheDocument()
    })

    it('guides to /technical/maps in the map section when no usable map version exists', async () => {
      key = 'ACTIVE'
      robots = [connectedNoMap]
      maps = []
      renderAt('/technical/robots?robot=robot-1')
      const current = within(await (await setupDialog()).findByRole('listitem', { current: 'step' }))
      const mapRegion = current.getByRole('region', { name: 'Bản đồ' })
      expect(await within(mapRegion).findByText(setupText.noMapsAvailable)).toBeInTheDocument()
      expect(within(mapRegion).getByRole('link', { name: setupText.openMapsPage })).toHaveAttribute('href', '/technical/maps')
      expect(within(mapRegion).queryByRole('button', { name: 'Gán bản đồ' })).not.toBeInTheDocument()
    })

    // 01/12: amr_02 (key and map, not connected) had only the red server reason while amr-04 (no key) had a title.
    // Every step to do now has one title, with the server reason grey underneath; READY has none.
    const reason = (text: string) => ({ state: 'NOT_READY' as const, reasonCode: 'X', reason: text, detail: null, mapVersionId: 'map-betea', mapLabel: 'Betea · v1', deploymentCheckedAt: null })
    const unconnected: PhysicalRobotOption = { ...assigned, firstAcceptedSyncAt: null, connectionStatus: 'UNCONFIRMED', readiness: { ...reason('Robot amr_09 chưa xác nhận kết nối.'), state: 'NOT_SET_UP', nextStep: 'CONFIRM_CONNECTION', reportingOnAssignedMap: false } }
    const cases: Array<[string, PhysicalRobotOption, RobotCredentialView['status'], string | null]> = [
      ['no key and no map', fresh, 'NOT_ISSUED', setupText.mainLine.key],
      ['no map', connectedNoMap, 'ACTIVE', setupText.mainLine.map],
      ['no map, not connected', fresh, 'ACTIVE', setupText.mainLine.connect],
      ['a map and no key', unconnected, 'NOT_ISSUED', setupText.mainLine.key],
      ['not connected', unconnected, 'ACTIVE', setupText.mainLine.connect],
      ['CONFIGURE_MINIPC', { ...assigned, readiness: { ...reason('Robot amr_09 chưa báo về theo Betea · v1.'), nextStep: 'CONFIGURE_MINIPC', reportingOnAssignedMap: false } }, 'ACTIVE', setupText.mainLine.minipc],
      ['no deployment check', assigned, 'ACTIVE', 'Kiểm tra triển khai trên Betea · v1'],
      ['held for inspection', { ...ready, needsInspection: true }, 'ACTIVE', 'Kiểm tra tại chỗ rồi trả robot'],
      ['ready', ready, 'ACTIVE', null],
    ]
    it.each(cases)('titles the "Sẵn sàng" cell of a robot with %s', async (_, robot, status, title) => {
      robots = [robot]
      key = status
      renderAt('/technical/robots')
      const row = (await screen.findByText('amr_09')).closest('tr')!
      const cell = within(row).getAllByRole('cell')[2]
      await waitFor(() => expect(within(cell).queryAllByTestId('readiness-next').map(line => line.textContent)).toEqual(title ? [title] : []))
      // The step is one grey line under the chip, as in the demo; the server's reason is the tooltip, so the column reads calm.
      if (title) expect(within(cell).getByTestId('readiness-next')).toHaveClass('text-[#5b6b7f]')
      const reasonText = robot.readiness?.state !== 'READY' ? robot.readiness?.reason : null
      if (reasonText) {
        expect(within(cell).getByTestId('readiness-cell')).toHaveAttribute('title', reasonText)
        expect(within(cell).queryByText(reasonText)).not.toBeInTheDocument()
      }
    })

    it('titles the step to do once in the setup dialog: the open step starts with its instruction', async () => {
      key = 'ACTIVE'
      robots = [assigned]
      renderAt('/technical/robots?robot=robot-1')
      const block = await readinessBlock()
      expect(await block.findByText('Kiểm tra triển khai trên Betea · v1')).toHaveClass('font-semibold')
      expect(block.getByText('Robot amr_09 chưa kiểm tra triển khai trên Betea · v1.')).toHaveClass('text-xs')
      const current = await (await setupDialog()).findByRole('listitem', { current: 'step' })
      // The step keeps its name for screen readers, but shows the instruction rather than a second title.
      expect(within(current).getByText('Kiểm tra triển khai', { selector: 'p' })).toHaveClass('sr-only')
      expect(within(current).getByText(setupText.deployHint)).toBeVisible()
    })
  })

  // 01/12: "trên có gán bản đồ rồi dưới lại gán bản đồ nữa". Each job is now one step of one list, with its content inside.
  it('1.2 numbers the setup once: each job is one step of one list, with no group below repeating it', async () => {
    key = 'ACTIVE'
    robots = [assigned]
    renderAt('/technical/robots?robot=robot-1')
    const dialog = await setupDialog()
    const checklist = within(dialog.getByRole('region', { name: 'Thiết lập robot' }))
    // 11/12 (scene S5): one list of five steps, the map and the deployment check are steps 4 and 5 of it, with no second section.
    expect([...checklist.getAllByRole('listitem')].map(item => item.querySelector('section')?.getAttribute('aria-label'))).toEqual(['Đăng ký robot', 'Danh tính MiniPC', 'Kết nối', 'Bản đồ', 'Kiểm tra triển khai'])
    for (const name of ['Bản đồ của robot', 'Kết nối & khóa', 'Chọn bản đồ', 'Cấu hình MiniPC', 'Kiểm tra tại robot', 'Khóa kết nối MiniPC', 'Khóa kết nối MiniPC · amr_09']) expect(dialog.queryByRole('region', { name })).not.toBeInTheDocument()
    expect(checklist.getByText('4/5 bước')).toBeInTheDocument()
    await waitFor(() => expect(checklist.getByRole('listitem', { current: 'step' })).toHaveTextContent(setupText.deployHint))
    // The map step is done: one line, and its button only once opened.
    expect(checklist.getByRole('region', { name: 'Bản đồ' })).toHaveTextContent(/Betea · v1, gán lúc /)
    expect(dialog.queryByRole('button', { name: 'Đổi bản đồ' })).not.toBeInTheDocument()
    expect((await setupStep('Bản đồ')).getByRole('button', { name: 'Đổi bản đồ' })).toBeInTheDocument()
    expect(dialog.getAllByRole('button', { name: /bản đồ$/ }).map(button => button.textContent)).toEqual(['Đổi bản đồ'])
  })

  // 08/12: step 2 is done only once the MiniPC connected with the current key; until then it is the step to do.
  it('1.2b opens step 3 for an assigned robot that has not connected yet; the map step says the load waits for the key', async () => {
    key = 'ACTIVE'
    robots = [{ ...assigned, firstAcceptedSyncAt: null, firstAcceptedMapKey: null, firstAcceptedFrameId: null, connectionStatus: 'UNCONFIRMED', lastSyncReceivedAt: null,
      readiness: { ...assigned.readiness, state: 'NOT_SET_UP', reasonCode: 'ROBOT_CONNECTION_UNCONFIRMED', reason: 'Robot amr_09 chưa xác nhận kết nối.', nextStep: 'CONFIRM_CONNECTION', reportingOnAssignedMap: false } }]
    renderAt('/technical/robots?robot=robot-1')
    const dialog = await setupDialog()
    const current = within(await dialog.findByRole('listitem', { current: 'step' }))
    const connect = within(current.getByRole('region', { name: 'Kết nối' }))
    expect(connect.getByText(/^Khóa …\S+ đã cấp.*\. Đang chờ MiniPC kết nối bằng khóa này\.$/)).toBeInTheDocument()
    expect(connect.getByRole('button', { name: 'Cập nhật trạng thái' })).toBeInTheDocument()
    expect(within(dialog.getByRole('region', { name: 'Kết nối' })).queryByText('đã xong')).not.toBeInTheDocument()
    const step3 = await setupStep('Bản đồ')
    expect(step3.getByText(/^Đã gán .*\. Lệnh nạp sẽ được giao khi MiniPC kết nối bằng khóa hiện tại\.$/)).toBeInTheDocument()
    expect(step3.queryByText(/Chưa nhận dữ liệu theo bản đồ này/)).not.toBeInTheDocument()
    expect(step3.getByRole('button', { name: 'Sao chép MapKey' })).toBeInTheDocument()
    expect(step3.getByText('Chi tiết kết nối')).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'Kiểm tra triển khai' })).not.toBeInTheDocument()
    expect(dialog.getByRole('region', { name: 'Kiểm tra triển khai' })).toHaveTextContent('Làm sau bước 4')
  })

  it('1.3 shows automatic map self-load status and reload button in step 3 without manual robot map use commands', async () => {
    key = 'ACTIVE'
    robots = [{
      ...assigned,
      mapLoad: {
        state: 'LOADING',
        loadedMapVersionId: null,
        loadedPackageSha256: null,
        mapLoadedAt: null,
        openCommandId: 'cmd-1',
        openCommandState: 'PENDING',
        lastErrorCode: null,
        lastErrorAt: null,
        matchesAssignedMap: false,
        reportingAfterLoad: false,
      },
    }]
    maps = [mapItem({ map: { ...betea, packageSha256: 'AB'.repeat(32) } })]
    renderAt('/technical/robots?robot=robot-1')
    const step3 = await setupStep('Bản đồ')
    expect(step3.getByText('Đang nạp bản đồ v1')).toBeInTheDocument()
    expect(step3.getByRole('button', { name: 'Nạp lại' })).toBeInTheDocument()
    expect(step3.queryByText(/robot map use|sed -i|sha256sum|robot fleet (re)?start|chmod|0600/)).not.toBeInTheDocument()
  })

  describe('1.4 the key dialog, for a lost key or a new MiniPC', () => {
    const openKeyDialog = async () => {
      key = 'ACTIVE'
      robots = [assigned]
      renderAt('/technical/robots?robot=robot-1')
      fireEvent.click((await setupStep('Danh tính MiniPC')).getByRole('button', { name: setupText.lostKey }))
      return within(await screen.findByRole('dialog', { name: credentialText.title('amr_09') }))
    }

    it('says what it is for in plain words, and keeps Thu hồi apart from Cấp lại khóa', async () => {
      const dialog = await openKeyDialog()
      expect(await dialog.findByText('Khóa đang dùng (kết thúc bằng …ab12)')).toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: credentialText.title('amr_09') })).toHaveTextContent(credentialText.description)
      expect(screen.getByRole('dialog', { name: credentialText.title('amr_09') })).not.toHaveTextContent(/phản hồi cấp hoặc cấp lại|Đang hoạt động|cấp qua CLI/)
      expect(dialog.getByRole('button', { name: 'Cấp lại khóa' })).toBeInTheDocument()
      expect(dialog.getByRole('button', { name: 'Thu hồi' }).parentElement).toHaveClass('border-t')
      fireEvent.click(dialog.getByRole('button', { name: 'Cấp lại khóa' }))
      expect(screen.getByRole('dialog', { name: 'Cấp lại khóa của amr_09?' })).toHaveTextContent('MiniPC đang dùng khóa cũ sẽ mất kết nối cho tới khi nhập khóa mới.')
    })

    it('after a new key shows only the install and one button, then clears the key and closes', async () => {
      const dialog = await openKeyDialog()
      fireEvent.click(await dialog.findByRole('button', { name: 'Cấp lại khóa' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Cấp lại khóa của amr_09?' })).getByRole('button', { name: 'Cấp lại khóa' }))
      const install = within(await dialog.findByRole('region', { name: scriptText.title }))
      expect(await install.findByText('rotated-key-once')).toBeInTheDocument()
      expect(install.getByText(scriptText.closing)).toBeInTheDocument()
      expect(dialog.queryByRole('button', { name: /^Cấp lại/ })).not.toBeInTheDocument()
      expect(dialog.queryByRole('button', { name: 'Thu hồi' })).not.toBeInTheDocument()
      expect(dialog.queryByRole('button', { name: 'Đã lưu, xóa khỏi màn hình' })).not.toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: credentialText.title('amr_09') })).not.toHaveTextContent(/chmod|phản hồi cấp hoặc cấp lại/)
      fireEvent.click(install.getByRole('button', { name: scriptText.done }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: credentialText.title('amr_09') })).not.toBeInTheDocument())
      expect(screen.queryByText('rotated-key-once')).not.toBeInTheDocument()
      expect(await setupDialog()).toBeTruthy()
    })

    it('allows issuing a key even when the robot has no map assigned yet', async () => {
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RobotCredentialPanel robotCode="amr_09" onClose={() => {}} />
      </QueryClientProvider>)
      expect(await screen.findByRole('button', { name: credentialText.issue })).toBeInTheDocument()
    })
  })

  describe('1.5 while the key loads', () => {
    it('says "Đang kiểm tra khóa…" in step 2 while the key loads, and keeps the map step openable', async () => {
      key = 'loading'
      renderAt('/technical/robots?robot=robot-1')
      const block = await readinessBlock()
      const dialog = await setupDialog()
      const checklist = within(dialog.getByRole('region', { name: 'Thiết lập robot' }))
      expect(checklist.getByText(setupText.keyChecking)).toBeInTheDocument()
      expect(checklist.getByText('Danh tính MiniPC')).toHaveTextContent('đang kiểm tra')
      expect(dialog.queryByRole('button', { name: /Cấp khóa/ })).not.toBeInTheDocument()
      expect(checklist.queryByText(/bước tiếp theo/)).not.toBeInTheDocument()
      expect(block.queryByText(setupText.mainLine.key)).not.toBeInTheDocument()
      expect(within(dialog.getByRole('region', { name: 'Bản đồ' })).getByRole('button', { name: 'Xem / đổi' })).toBeInTheDocument()
    })

    it('says "Đang kiểm tra khóa…" in step 2 of an assigned robot: not done, not next, no Cấp khóa button', async () => {
      key = 'loading'
      robots = [{ ...assigned, firstAcceptedSyncAt: null, connectionStatus: 'UNCONFIRMED', readiness: { ...assigned.readiness, state: 'NOT_SET_UP', nextStep: 'CONFIRM_CONNECTION', reportingOnAssignedMap: false } }]
      renderAt('/technical/robots?robot=robot-1')
      const block = await readinessBlock()
      const dialog = await setupDialog()
      const checklist = within(dialog.getByRole('region', { name: 'Thiết lập robot' }))
      expect(checklist.getByText(setupText.keyChecking)).toBeInTheDocument()
      expect(checklist.getByText('Danh tính MiniPC')).toHaveTextContent('đang kiểm tra')
      expect(dialog.queryByRole('button', { name: /Cấp khóa/ })).not.toBeInTheDocument()
      expect(checklist.queryByText(/bước tiếp theo/)).not.toBeInTheDocument()
      expect(block.queryByText(setupText.mainLine.key)).not.toBeInTheDocument()
    })
  })

  // 05/12: step 2 issues the key and installs identity (3 values); step 3 handles map assignment + robot map use.
  describe('1.9 the MiniPC identity and map steps', () => {
    const noKeyYet = (): PhysicalRobotOption => ({ ...assigned, firstAcceptedSyncAt: null, connectionStatus: 'UNCONFIRMED', lastSyncReceivedAt: null,
      readiness: { ...assigned.readiness, state: 'NOT_SET_UP', reasonCode: 'ROBOT_CONNECTION_UNCONFIRMED', reason: 'Robot amr_09 chưa xác nhận kết nối.', nextStep: 'CONFIRM_CONNECTION', reportingOnAssignedMap: false } })

    it('issues the key from step 2 and shows the two values in order, then drops the key once it is typed in', async () => {
      robots = [noKeyYet()]
      renderAt('/technical/robots?robot=robot-1')
      const current = within(await (await setupDialog()).findByRole('listitem', { current: 'step' }))
      expect(current.getByRole('region', { name: 'Danh tính MiniPC' })).toHaveTextContent(setupText.identityNoKey)
      fireEvent.click(current.getByRole('button', { name: setupText.issueKey }))
      const install = within(await screen.findByRole('region', { name: scriptText.title }))
      await waitFor(() => expect(requested).toContain('POST /api/technical/robots/amr_09/credential'))
      // The identity only: two answers, no URL, MapKey or FrameId in the script's list.
      const values = within(install.getByRole('list', { name: 'Giá trị cho script' })).getAllByRole('listitem')
      expect(values.map(item => [...item.querySelectorAll('.font-mono')].map(node => node.textContent))).toEqual([
        ['RobotCode', 'amr_09'],
        ['Robot credential', 'not-for-the-minipc-block'],
      ])
      expect(install.queryByText(/Configured MapKey|Configured FrameId|Map package/)).not.toBeInTheDocument()
      expect(install.getByText(scriptText.command)).toBeInTheDocument()
      // The command, the two answers and one closing sentence: no URL, OVERWRITE or probe notes.
      expect(install.getByText('Nhập xong là xong. Dịch vụ Fleet tự kết nối ở bước 3 và tự nạp bản đồ đã gán.')).toBeInTheDocument()
      expect(install.queryByText(/Fleet Sync URL|OVERWRITE|probe/)).not.toBeInTheDocument()
      expect(screen.getByRole('region', { name: scriptText.title }).querySelector('ul')).toBeNull()
      fireEvent.click(install.getByRole('button', { name: scriptText.done }))
      expect(screen.queryByText('not-for-the-minipc-block')).not.toBeInTheDocument()
    })

    it('asks before the setup closes with the key on screen', async () => {
      robots = [noKeyYet()]
      renderAt('/technical/robots?robot=robot-1')
      fireEvent.click(await (await setupDialog()).findByRole('button', { name: setupText.issueKey }))
      await screen.findByText('not-for-the-minipc-block')
      fireEvent.click((await setupDialog()).getAllByRole('button', { name: 'Đóng' }).at(-1)!)
      expect(screen.getByRole('dialog', { name: credentialText.leaveTitle })).toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: 'Robot mới' })).toBeInTheDocument()
      fireEvent.click(within(screen.getByRole('dialog', { name: credentialText.leaveTitle })).getByRole('button', { name: credentialText.leaveConfirm }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Robot mới' })).not.toBeInTheDocument())
    })

    // The web knows a key was issued, not that it reached the MiniPC; a robot that never connected may still need it.
    it('offers a new key in step 3 for a robot with a key that never connected, and the install in step 2', async () => {
      key = 'ACTIVE'
      robots = [noKeyYet()]
      renderAt('/technical/robots?robot=robot-1')
      const dialog = await setupDialog()
      const current = within(await dialog.findByRole('listitem', { current: 'step' }))
      const step3 = within(current.getByRole('region', { name: 'Kết nối' }))
      expect(step3.getByText(/Đang chờ MiniPC kết nối bằng khóa này\.$/)).toBeInTheDocument()
      expect(step3.getByText(setupText.neverConnected)).toBeInTheDocument()
      // One place to click (09/12): the single "Cấp lại khóa"; the key-dialog link is not offered anywhere in the setup.
      const rotate = step3.getByRole('button', { name: 'Cấp lại khóa' })
      expect(dialog.getAllByRole('button', { name: 'Cấp lại khóa' })).toHaveLength(1)
      expect(dialog.queryByRole('button', { name: setupText.lostKey })).not.toBeInTheDocument()
      expect(dialog.queryByRole('button', { name: /hiện lệnh cài/ })).not.toBeInTheDocument()
      expect(rotate).toHaveClass(...buttonClass('secondary', 'sm').split(' '))

      fireEvent.click(rotate)
      const confirm = within(await screen.findByRole('dialog', { name: 'Cấp lại khóa của amr_09?' }))
      expect(requested).not.toContain('POST /api/technical/robots/amr_09/credential/rotate')
      expect(screen.getByRole('dialog', { name: 'Cấp lại khóa của amr_09?' })).toHaveTextContent(credentialText.rotateWarning)
      fireEvent.click(confirm.getByRole('button', { name: 'Cấp lại khóa' }))

      // The install opens in step 2 itself, as for a first key, not in a dialog on top.
      const install = within(await within(screen.getByRole('region', { name: 'Danh tính MiniPC' })).findByRole('region', { name: scriptText.title }))
      expect(await install.findByText('rotated-key-once')).toBeInTheDocument()
      expect(requested).toContain('POST /api/technical/robots/amr_09/credential/rotate')
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
      expect(screen.queryByText(setupText.neverConnected)).not.toBeInTheDocument()
      fireEvent.click(install.getByRole('button', { name: scriptText.done }))
      expect(screen.queryByText('rotated-key-once')).not.toBeInTheDocument()
    })

    it('keeps step 2 without the never-connected notice for a robot that has connected before', async () => {
      key = 'ACTIVE'
      robots = [{ ...assigned, connectionStatus: 'DISCONNECTED', readiness: { ...assigned.readiness, state: 'NOT_READY', nextStep: 'CONFIGURE_MINIPC', reportingOnAssignedMap: false } }]
      renderAt('/technical/robots?robot=robot-1')
      const step3 = await setupStep('Bản đồ')
      expect(step3.getByRole('button', { name: 'Nạp lại' })).toBeInTheDocument()
      const step2 = await setupStep('Danh tính MiniPC')
      expect(step2.queryByText(setupText.neverConnected)).not.toBeInTheDocument()
      expect(step2.queryByRole('button', { name: setupText.rotateKey })).not.toBeInTheDocument()
      expect(step2.getByRole('button', { name: setupText.lostKey })).toBeInTheDocument()
    })

    it('after a map change keeps steps 2 and 3 done (connected with this key) and opens the map step with self-load status', async () => {
      key = 'ACTIVE'
      robots = [{
        ...assigned,
        readiness: { ...assigned.readiness, state: 'NOT_READY', nextStep: 'CONFIGURE_MINIPC', reportingOnAssignedMap: false },
        mapLoad: {
          state: 'LOADING',
          loadedMapVersionId: null,
          loadedPackageSha256: null,
          mapLoadedAt: null,
          openCommandId: 'cmd-1',
          openCommandState: 'PENDING',
          lastErrorCode: null,
          lastErrorAt: null,
          matchesAssignedMap: false,
          reportingAfterLoad: false,
        },
      }]
      renderAt('/technical/robots?robot=robot-1')
      const dialog = await setupDialog()
      expect(dialog.getByRole('region', { name: 'Danh tính MiniPC' })).toHaveTextContent('đã xong')
      const connect = dialog.getByRole('region', { name: 'Kết nối' })
      expect(connect).toHaveTextContent('đã xong')
      expect(within(connect).getByText(/^Khóa …\S+ · MiniPC đã kết nối bằng khóa này lúc .+\.$/)).toBeInTheDocument()
      expect(within(connect).getByRole('button', { name: 'Xem / đổi' })).toHaveAttribute('aria-expanded', 'false')

      const current = within(await dialog.findByRole('listitem', { current: 'step' }))
      const step3 = within(current.getByRole('region', { name: 'Bản đồ' }))
      expect(step3.getByText('Đang nạp bản đồ v1')).toBeVisible()
      expect(step3.queryByText(/robot map use|sed -i|printf/)).not.toBeInTheDocument()
      expect(screen.queryByText(scriptText.command)).not.toBeInTheDocument()
    })
  })

  describe('1.6 dispatch', () => {
    it('cannot be allowed before the robot is ready, and says why', async () => {
      key = 'ACTIVE'
      robots = [assigned]
      renderAt('/technical/robots?robot=robot-1')
      await openOpsTab()
      const section = within((await setupDialog()).getByRole('region', { name: 'Điều phối Tour' }))
      expect(section.getByText(dispatchText.offHint)).toBeInTheDocument()
      expect(section.getByRole('button', { name: 'Cho phép điều phối' })).toBeDisabled()
      expect(section.getByText(dispatchText.notReady)).toBeInTheDocument()
    })

    it('can always be turned off, ready or not', async () => {
      key = 'ACTIVE'
      robots = [{ ...assigned, isDispatchEnabled: true }]
      renderAt('/technical/robots?robot=robot-1')
      await openOpsTab()
      const section = within((await setupDialog()).getByRole('region', { name: 'Điều phối Tour' }))
      expect(section.getByRole('button', { name: 'Tắt điều phối' })).toBeEnabled()
    })

    it('asks for supervised test-run evidence (GATE A) on a ready robot', async () => {
      key = 'ACTIVE'
      robots = [ready]
      renderAt('/technical/robots?robot=robot-1')
      await openOpsTab()
      const section = within((await setupDialog()).getByRole('region', { name: 'Điều phối Tour' }))
      fireEvent.click(section.getByRole('button', { name: 'Cho phép điều phối' }))
      const confirm = within(await screen.findByRole('dialog', { name: 'Cho phép điều phối amr_09?' }))
      expect(confirm.getByLabelText('Bằng chứng chạy thử có giám sát (GATE A, bắt buộc)')).toHaveAttribute('placeholder', 'Ví dụ: Đã chạy thử có người giám sát, khu vực thông thoáng')
    })
  })

  it('1.8 tells what to name a robot when registering, and that the name can change later (ADR-0085)', async () => {
    renderAt('/technical/robots')
    fireEvent.click(await screen.findByRole('button', { name: 'Đăng ký robot' }))
    expect(screen.getByLabelText('Tên robot')).toHaveAccessibleDescription(robotNameHint)
    expect(robotNameHint).toContain('không theo tầng hay bản đồ')
    expect(robotNameHint).toContain('Tên sửa được sau khi đăng ký.')
    expect(robotNameHint).not.toContain('chưa sửa được')
  })

  it('2.5 calls a confirmed, reporting robot "Trực tuyến"', async () => {
    robots = [ready]
    renderAt('/technical/robots')
    const row = (await screen.findByText('amr_09')).closest('tr')!
    expect(within(row).getByText('Trực tuyến')).toBeInTheDocument()
    expect(connectionStatusLabel('CONNECTED')).toBe('Trực tuyến')
  })

  describe('Maps', () => {
    it('1.7 downloads the ZIP under its own name and links to the Robot page instead of opening a picker', async () => {
      const created: string[] = []
      URL.createObjectURL = vi.fn(() => 'blob:map')
      URL.revokeObjectURL = vi.fn()
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { created.push(this.download) })
      renderAt('/technical/maps')
      expect(await screen.findByText('Tạo khu vực rồi nhập gói ROS có sẵn hoặc quét bằng robot. Bản đồ mới cần gán robot và kiểm tra triển khai đạt trước khi dùng cho POI và Tour.')).toBeInTheDocument()
      fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Betea · v1' }))
      const detailDialog = within(await screen.findByRole('dialog', { name: 'Betea · v1' }))
      expect(detailDialog.getByText(mapText.checksumHint)).toBeInTheDocument()
      fireEvent.click(detailDialog.getByRole('button', { name: mapText.downloadToEdit }))
      await waitFor(() => expect(created).toEqual(['betea-v1.zip']))
      expect(requested).toContain('GET /api/maps/versions/map-betea/package')
      click.mockRestore()

      expect(detailDialog.queryByRole('button', { name: 'Gán cho robot…' })).not.toBeInTheDocument()
      expect(detailDialog.getByText(mapText.noRobotUsingMap)).toBeInTheDocument()
      expect(detailDialog.getByRole('button', { name: mapText.downloadToEdit })).toBeInTheDocument()
    })

    it('1.9 opens the version a "bản đồ chưa có robot" item links to', async () => {
      renderAt('/technical/maps?map=map-betea')
      expect(await screen.findByRole('dialog', { name: 'Betea · v1' })).toBeInTheDocument()
    })

    it('2.8 counts versions never checked, and the usable ones no robot holds', async () => {
      maps = [mapItem(), mapItem({ map: { ...betea, id: 'map-betea-2', versionNumber: 2 }, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false })]
      renderAt('/technical/maps')
      expect(await screen.findByRole('button', { name: 'Chưa kiểm triển khai: 1' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cần gán robot: 0' })).toBeInTheDocument()
    })
  })

  describe('Dashboard and bell', () => {
    it('1.9 lists the new ROBOT_NOT_READY and MAP_WITHOUT_ROBOT items like the others', async () => {
      dashboard = dashboardOf([], [
        { type: 'ROBOT_NOT_READY', severity: 'WARNING', title: 'amr_09 chưa sẵn sàng', description: 'Robot amr_09 chưa kiểm tra triển khai trên Betea · v1.', targetId: 'robot-1', linkUrl: '/technical/robots?robot=robot-1' },
        { type: 'MAP_WITHOUT_ROBOT', severity: 'INFO', title: 'Betea · v1 chưa có robot', description: 'Chưa robot nào gán bản đồ này.', targetId: 'map-betea', linkUrl: '/technical/maps' },
      ])
      renderAt('/technical')
      const list = within(await screen.findByRole('region', { name: 'Việc cần xử lý' }))
      expect(await list.findByText('amr_09 chưa sẵn sàng')).toBeInTheDocument()
      expect(list.getByText('Betea · v1 chưa có robot')).toBeInTheDocument()
      // A warning reads from its place in the list; only a serious item carries a chip.
      expect(list.queryByText('Cảnh báo')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Thông báo, 2 việc đang chờ' }))
      const bell = within(screen.getByRole('region', { name: 'Bảng thông báo' }))
      expect(bell.getByText('amr_09 chưa sẵn sàng')).toBeInTheDocument()
      expect(bell.getByText('Chưa robot nào gán bản đồ này.')).toBeInTheDocument()
    })

    const item = (n: number, severity: TechnicalActionItem['severity'] = 'WARNING'): TechnicalActionItem =>
      ({ type: 'ROBOT_NOT_READY', severity, title: `Việc số ${n}`, description: `Mô tả ${n}`, targetId: `robot-${n}`, linkUrl: '/technical/robots' })

    it('shows three items of work, then "Xem thêm" opens the rest and "Thu gọn" folds them back', async () => {
      dashboard = dashboardOf([], [1, 2, 3, 4, 5].map(n => item(n)))
      renderAt('/technical')
      const list = within(await screen.findByRole('region', { name: 'Việc cần xử lý' }))
      expect(await list.findByText('Việc số 3')).toBeInTheDocument()
      expect(list.queryByText('Việc số 4')).not.toBeInTheDocument()

      const more = list.getByRole('button', { name: 'Xem thêm 2 việc' })
      expect(more).toHaveAttribute('aria-expanded', 'false')
      fireEvent.click(more)
      expect(list.getByText('Việc số 5')).toBeInTheDocument()
      const fold = list.getByRole('button', { name: 'Thu gọn' })
      expect(fold).toHaveAttribute('aria-expanded', 'true')
      fireEvent.click(fold)
      expect(list.queryByText('Việc số 4')).not.toBeInTheDocument()
    })

    it('never hides a serious item behind "Xem thêm", and has no button when everything fits', async () => {
      dashboard = dashboardOf([], [item(1), item(2, 'DANGER'), item(3, 'DANGER'), item(4, 'DANGER'), item(5, 'DANGER')])
      renderAt('/technical')
      const list = within(await screen.findByRole('region', { name: 'Việc cần xử lý' }))
      for (const n of [2, 3, 4, 5]) expect(await list.findByText(`Việc số ${n}`)).toBeInTheDocument()
      expect(list.queryByText('Việc số 1')).not.toBeInTheDocument()
      expect(list.getByRole('button', { name: 'Xem thêm 1 việc' })).toBeInTheDocument()
    })

    it('puts the fleet split under the robot cards and the queue under the work, so the two columns end level', async () => {
      dashboard = dashboardOf([summary()], [item(1), item(2)])
      renderAt('/technical')
      const queue = await screen.findByRole('region', { name: 'Hàng chờ kỹ thuật' })
      const fleet = screen.getByRole('region', { name: 'Tình trạng robot' })
      expect(fleet.parentElement).toBe(screen.getByRole('region', { name: 'Robot và Mini PC' }).parentElement)
      expect(queue.parentElement).toBe(screen.getByRole('region', { name: 'Việc cần xử lý' }).parentElement)
      expect(within(screen.getByRole('region', { name: 'Việc cần xử lý' })).queryByRole('button', { name: /Xem thêm/ })).not.toBeInTheDocument()
    })

    it('2.2 puts the readiness chip on the card and the map beside Trực tuyến, and 2.7 says when a ready robot cannot drive yet', async () => {
      robots = [ready, { ...assigned, id: 'robot-2', robotCode: 'amr_10', displayName: 'Robot hai' }]
      dashboard = dashboardOf([summary({ localized: false }), summary({ id: 'robot-2', robotCode: 'amr_10', displayName: 'Robot hai' })])
      renderAt('/technical')
      const table = within(await screen.findByRole('region', { name: 'Robot và Mini PC' }))
      const first = within((await table.findByText('amr_09')).closest('li')!)
      // The chip says the readiness only; the map sits once, on the connection line beside Trực tuyến.
      expect(await first.findByText('Sẵn sàng')).toBeInTheDocument()
      expect(first.getByText('Trực tuyến').parentElement).toHaveTextContent(/^Trực tuyến · Betea · v1/)
      // The sentence waits behind "Chi tiết", which counts it so a folded card still says there is something to read.
      const toggle = first.getByRole('button', { name: /^Chi tiết/ })
      expect(toggle).toHaveTextContent('1 lưu ý')
      expect(first.queryByText(setupText.readyNotDriving)).not.toBeInTheDocument()
      fireEvent.click(toggle)
      expect(first.getByText(setupText.readyNotDriving)).toBeInTheDocument()
      const second = within(table.getByText('amr_10').closest('li')!)
      expect(await second.findByText('Chưa sẵn sàng')).toBeInTheDocument()
      fireEvent.click(second.getByRole('button', { name: /^Chi tiết/ }))
      expect(second.queryByText(setupText.readyNotDriving)).not.toBeInTheDocument()
    })
  })

  describe('2.1 Monitoring', () => {
    it('adds Sẵn sàng with the reason, and says a pass from before the assignment needs redoing, not in green', async () => {
      robots = [assigned]
      dashboard = dashboardOf([summary()])
      detail = detailOf()
      renderAt('/technical/monitoring?robot=amr_09')
      const panel = within(await screen.findByRole('region', { name: 'Kết nối và vận hành' }))
      expect(await panel.findByText('Chưa sẵn sàng')).toBeInTheDocument()
      expect(panel.getByText('Robot amr_09 chưa kiểm tra triển khai trên Betea · v1.')).toBeInTheDocument()
      const warning = panel.getByText('Đạt, trước lần gán 27/11/2026 07:30. Cần kiểm lại.')
      expect(warning).toHaveClass('text-amber-800')
      expect(panel.queryByText('Đạt', { selector: 'span.rounded-full' })).not.toBeInTheDocument()
      // 2.6: the map by name; MapKey and FrameId stay beside it for the MiniPC. The deployment check names it too.
      expect(panel.getAllByText('Betea · v1')).toHaveLength(2)
      expect(panel.getByText('MapKey betea-v1 · FrameId map')).toBeInTheDocument()
    })

    it('2.7 keeps READY but says the robot reports it cannot drive yet', async () => {
      robots = [ready]
      dashboard = dashboardOf([summary()])
      detail = detailOf({ motionReady: false })
      renderAt('/technical/monitoring?robot=amr_09')
      const panel = within(await screen.findByRole('region', { name: 'Kết nối và vận hành' }))
      expect(await panel.findByText('Sẵn sàng · Betea · v1')).toBeInTheDocument()
      expect(panel.getByText(setupText.readyNotDriving)).toBeInTheDocument()
    })
  })

  describe('round 7 follow-up (27/11 15:50)', () => {
    const other = { ...betea, id: 'map-other', areaKey: 'betea-2', mapKey: 'betea-2-v1', frameId: 'map_b', packageFileName: 'betea-2-v1.zip' }

    it('3 names the robot map by area and version on Tổng quan, with the area key when names clash and MapKey kept small', async () => {
      maps = [mapItem(), mapItem({ map: other })]
      robots = [ready]
      dashboard = dashboardOf([summary(), summary({ id: 'robot-2', robotCode: 'amr_10', assignedMapKey: 'betea-2-v1' }), summary({ id: 'robot-3', robotCode: 'amr_11', assignedMapKey: 'unknown-v9' })])
      renderAt('/technical')
      const table = within(await screen.findByRole('region', { name: 'Robot và Mini PC' }))
      const first = within(table.getByText('amr_09').closest('li')!)
      const label = await first.findByText('Betea · betea · v1')
      // As in the demo the card names the map only; the MapKey for the MiniPC is its tooltip.
      expect(label).toHaveAttribute('title', 'MapKey betea-v1')
      expect(first.queryByText('betea-v1')).not.toBeInTheDocument()
      expect(await within(table.getByText('amr_10').closest('li')!).findByText('Betea · betea-2 · v1')).toBeInTheDocument()
      // A key the map list does not know stays as it is.
      expect(within(table.getByText('amr_11').closest('li')!).getByText('unknown-v9')).toBeInTheDocument()
    })

    it('3 names the last deployment check by its map on Giám sát, and gives the FrameId only when it differs', async () => {
      maps = [mapItem(), mapItem({ map: other })]
      robots = [ready]
      dashboard = dashboardOf([summary()])
      detail = detailOf({ latestDeployedMapKey: 'betea-2-v1', latestDeployedFrameId: 'map_b', latestDeploymentPassed: false })
      renderAt('/technical/monitoring?robot=amr_09')
      const panel = within(await screen.findByRole('region', { name: 'Kết nối và vận hành' }))
      const check = await panel.findByTitle('MapKey betea-2-v1')
      await waitFor(() => expect(check).toHaveTextContent('Betea · betea-2 · v1 · FrameId map_b'))
      expect(panel.queryByText('betea-2-v1 · map_b')).not.toBeInTheDocument()
    })

    it('3 leaves the FrameId out when the check used the assigned one, and keeps an unknown MapKey', async () => {
      robots = [ready]
      dashboard = dashboardOf([summary()])
      detail = detailOf({ latestDeployedMapKey: 'gone-v3', latestDeployedFrameId: 'map' })
      renderAt('/technical/monitoring?robot=amr_09')
      const panel = within(await screen.findByRole('region', { name: 'Kết nối và vận hành' }))
      const check = await panel.findByTitle('MapKey gone-v3')
      expect(check).toHaveTextContent(/^gone-v3$/)
    })

    it('4 offers Nạp lại when map self-load failed without requiring manual ZIP download', async () => {
      const reloadRobotMap = vi.spyOn(robotAdminApi, 'reloadRobotMap').mockResolvedValue({ commandId: 'cmd-reload-1' })
      key = 'ACTIVE'
      robots = [{
        ...assigned,
        mapLoad: {
          state: 'FAILED',
          loadedMapVersionId: null,
          loadedPackageSha256: null,
          mapLoadedAt: null,
          openCommandId: null,
          openCommandState: null,
          lastErrorCode: 'CHECKSUM_MISMATCH',
          lastErrorAt: '2026-12-07T08:00:00Z',
          matchesAssignedMap: false,
          reportingAfterLoad: false,
        },
      }]
      renderAt('/technical/robots?robot=robot-1')
      const step3 = await setupStep('Bản đồ')
      expect(step3.getByText('Nạp thất bại: Checksum gói bản đồ không khớp')).toBeInTheDocument()
      fireEvent.click(step3.getByRole('button', { name: 'Nạp lại' }))
      await waitFor(() => expect(reloadRobotMap).toHaveBeenCalledWith('robot-1'))
      reloadRobotMap.mockRestore()
    })
  })
})
