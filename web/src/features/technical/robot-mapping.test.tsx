import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalMappingSessionPage from '../../routes/technical/TechnicalMappingSessionPage'
import TechnicalDashboardPage from '../../routes/technical/TechnicalDashboardPage'
import { useAuthStore } from '../../stores/auth-store'
import type { MappingSessionView } from './api/mapping-sessions'
import type { TechnicalDashboard } from './api/diagnostics-api'
import { setupText } from './robot-text'
import { formatTime } from '../../components/ui/date-time'
import type { PhysicalRobotOption, RobotCredentialView } from '../robots/api/robots'
import type { MapAreaOption } from '../maps/api/maps'
import { mapText } from './map-text'
import { mappingStartBlockText, mappingText } from './mapping-text'

const rasterCalls = vi.hoisted(() => [] as Array<string | null | undefined>)
vi.mock('../maps/raster/use-map-raster', () => ({
  useMapRaster: (mapVersionId: string | null | undefined) => {
    rasterCalls.push(mapVersionId)
    return mapVersionId
      ? { map: { imageUrl: `data:image/png;base64,${mapVersionId}`, width: 400, height: 240 }, error: null, retry: vi.fn() }
      : { map: null, error: null, retry: vi.fn() }
  },
}))

/** The map assignment picks area and version with a select; each option line carries what its card used to show. */
const assignOptionIn = (select: HTMLElement, name: RegExp) => within(select).getByRole('option', { name }) as HTMLOptionElement
const chooseAssignIn = (scope: ReturnType<typeof within>, label: string, name: RegExp) => {
  const select = scope.getByRole('combobox', { name: label })
  fireEvent.change(select, { target: { value: assignOptionIn(select, name).value } })
}

// ADR-0092 (09/12): scanning an area with a robot from the web.
const connected: PhysicalRobotOption = {
  id: 'robot-5', robotCode: 'amr_05', displayName: 'Robot 5', firstAcceptedSyncAt: '2026-12-09T01:00:00Z', firstAcceptedMapKey: null, firstAcceptedFrameId: null,
  connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-12-09T02:00:00Z', rowVersion: 'AAAAAAAAAAA=', configVersion: 1, credentialStatus: 'ACTIVE',
  assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null,
  latestDeployedMapKey: null, latestDeployedFrameId: null, latestDeploymentPassed: null,
  needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false, activeMappingSession: null,
  readiness: { state: 'NOT_SET_UP', reasonCode: 'ROBOT_MAP_NOT_ASSIGNED', reason: 'Robot amr_05 chưa được gán bản đồ.', detail: null, nextStep: 'ASSIGN_MAP', mapVersionId: null, mapLabel: null, deploymentCheckedAt: null, reportingOnAssignedMap: false },
}
const assigned: PhysicalRobotOption = { ...connected, id: 'robot-6', robotCode: 'amr_06', displayName: 'Robot 6', assignedMapVersionId: 'map-a', assignedAreaName: 'Sảnh A', assignedVersionNumber: 1, assignedMapKey: 'sanh-a-v1', assignedFrameId: 'map' }
const neverConnected: PhysicalRobotOption = { ...connected, id: 'robot-7', robotCode: 'amr_07', displayName: 'Robot 7', firstAcceptedSyncAt: null }
const inTour: PhysicalRobotOption = { ...connected, id: 'robot-8', robotCode: 'amr_08', displayName: 'Robot 8', currentTourId: 'tour-1', currentTourName: 'Tour 1', currentTourState: 'RUNNING' }
// Offline while holding a map: refused for a new assignment. A robot WITHOUT a map that stopped reporting is only waiting
// for one (ADR-0090 AWAITING_MAP) and stays assignable (amr_02, 20/12/2026).
const offlineWithMap: PhysicalRobotOption = { ...connected, id: 'robot-3', robotCode: 'amr_03', displayName: 'Robot 3', connectionStatus: 'DISCONNECTED',
  lastSyncReceivedAt: '2026-12-13T02:30:00Z', assignedMapVersionId: 'map-x', assignedAreaName: 'Khu X', assignedVersionNumber: 1, assignedMapKey: 'khu-x-v1', assignedFrameId: 'map' }
const scanning: PhysicalRobotOption = { ...connected, activeMappingSession: { id: 'scan-1', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', state: 'RUNNING', startedAt: '2026-12-09T03:00:00Z' } }
const activeKey: RobotCredentialView = { robotCode: 'amr_05', status: 'ACTIVE', issuedAt: '2026-12-09T00:50:00Z', issuedByUserId: 'tech-1', issuedByName: 'Thành',
  hint: 'ab12', revokedAt: null, revokedByUserId: null, revokedByName: null, configVersion: 1, history: [] }
const session = (overrides: Partial<MappingSessionView> = {}): MappingSessionView => ({
  id: 'scan-1', robotId: 'robot-5', robotCode: 'amr_05', robotDisplayName: 'Robot 5', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', state: 'RUNNING', endReason: null,
  startedAt: new Date(Date.now() - 125_000).toISOString(), startedByUserId: 'tech-1', startedByName: 'Thành', endedAt: null, lastPreviewAt: '2026-12-09T03:01:02Z', firstPreviewAt: new Date(Date.now() - 125_000).toISOString(),
  endNote: null, resultMapVersionId: null, resultVersionNumber: null, robotMapRunning: true, rowVersion: 'AAAA', ...overrides,
})
const mapA = { map: { id: 'map-a', areaKey: 'sanh-a', areaName: 'Sảnh A', versionNumber: 1, mapKey: 'sanh-a-v1', packageFileName: 'a.zip', packageSha256: 'a'.repeat(64), imageWidth: 10, imageHeight: 10, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-12-01T00:00:00Z' },
  runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null,
  preparationEvidence: { id: 'chk-a', mapVersionId: 'map-a', robotCode: 'amr_01', passed: true, checkedAt: '2026-12-02T00:00:00Z' }, currentlyDeployedOn: [] }
const mapScanUnchecked = { map: { id: 'map-new', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', versionNumber: 2, mapKey: 'tang-6-thu-v2', packageFileName: 'tang-6-v2.zip', packageSha256: 'b'.repeat(64), imageWidth: 10, imageHeight: 10, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-12-09T03:05:00Z', source: 'ROBOT_SCAN', scannedByRobotId: 'robot-5', scannedByRobotCode: 'amr_05', scanEndedAt: '2026-12-09T03:05:00Z' },
  runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false, preparationBlockReasonCode: 'NO_CHECK', preparationBlockReason: 'Chưa có kết quả kiểm tra triển khai.',
  preparationEvidence: null, currentlyDeployedOn: [] }
const mapScanOldChecked = { map: { id: 'map-old', areaKey: 'tang-6-thu', areaName: 'Tầng 6 thử', versionNumber: 1, mapKey: 'tang-6-thu-v1', packageFileName: 'tang-6-v1.zip', packageSha256: 'c'.repeat(64), imageWidth: 10, imageHeight: 10, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-12-01T00:00:00Z', source: 'UPLOAD' },
  runningRobot: null, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null,
  preparationEvidence: { id: 'chk-old', mapVersionId: 'map-old', robotCode: 'amr_03', passed: true, checkedAt: '2026-12-02T00:00:00Z' }, currentlyDeployedOn: [] }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const ok = (data: unknown) => json({ success: true, message: 'OK', data, errors: null })
const refused = (status: number, code: string, message: string) => json({ success: false, message, data: null, errors: { code } }, status)

let robots: PhysicalRobotOption[] = []
let mapVersions: unknown[] = [mapA]
let mapAreas: MapAreaOption[] = [
  { areaKey: 'sanh-a', displayName: 'Sảnh A', activeVersionCount: 1 },
  { areaKey: 'tang-6-thu', displayName: 'Tầng 6 thử', activeVersionCount: 2 },
  { areaKey: 'kho-c', displayName: 'Kho C', activeVersionCount: 4 },
]
let current: MappingSessionView = session()
let sessions: MappingSessionView[] = []
let posted: Array<{ method: string; path: string; body: unknown }> = []
let startReply: () => Response = () => ok(current)
let stopReply: () => Response = () => { current = { ...current, state: 'SAVING' }; return ok(current) }
let uploadReply: () => Response = () => ok(mapScanUnchecked.map)
let previewCalls = 0
let previewMissing = false
let dashboard: TechnicalDashboard

function api(url: URL, init?: RequestInit): Response {
  const method = init?.method ?? 'GET'
  if (method === 'POST' || method === 'DELETE' || method === 'PUT') {
    posted.push({ method, path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
  }
  if (method === 'POST' && url.pathname === '/api/technical/mapping-sessions') return startReply()
  if (method === 'POST' && url.pathname === `/api/technical/mapping-sessions/${current.id}/stop`) return stopReply()
  if (method === 'POST' && url.pathname === `/api/technical/mapping-sessions/${current.id}/cancel`) {
    const note = typeof init?.body === 'string' ? (JSON.parse(init.body) as { reason?: string }).reason ?? null : null
    current = { ...current, state: 'CANCELLED', endReason: 'CANCELLED_BY_STAFF', endNote: note, endedAt: new Date().toISOString() }
    return ok(current)
  }
  if (method === 'DELETE' && url.pathname.endsWith('/map-assignment')) {
    const id = url.pathname.split('/')[4]
    const target = robots.find(item => item.id === id)
    robots = robots.map(item => item.id === id
      ? { ...item, assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null, assignedMapKey: null, assignedFrameId: null, rowVersion: 'BBBBBBBBBBB=', configVersion: item.configVersion + 1 }
      : item)
    return ok(robots.find(item => item.id === id) ?? target)
  }
  if (method === 'PUT' && url.pathname.endsWith('/map-assignment')) {
    const id = url.pathname.split('/')[4]
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { mapVersionId: string } : { mapVersionId: '' }
    robots = robots.map(item => item.id === id ? { ...item, assignedMapVersionId: body.mapVersionId, rowVersion: 'BBBBBBBBBBB=', configVersion: item.configVersion + 1 } : item)
    return ok(robots.find(item => item.id === id))
  }
  if (method === 'POST' && url.pathname === '/api/technical/map-versions') return uploadReply()
  if (url.pathname === `/api/technical/mapping-sessions/${current.id}/preview`) {
    previewCalls += 1
    if (previewMissing) return refused(404, 'NO_PREVIEW', 'Chưa có ảnh.')
    return new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), { status: 200, headers: { 'Content-Type': 'image/png' } })
  }
  switch (url.pathname) {
    case `/api/technical/mapping-sessions/${current.id}`: return ok(current)
    case '/api/technical/mapping-sessions': return ok(url.searchParams.get('active') ? sessions.filter(item => item.state === 'RUNNING' || item.state === 'SAVING') : sessions)
    case '/api/technical/physical-robots': return ok(robots)
    case '/api/technical/map-areas': return ok(mapAreas)
    case '/api/maps/versions': return ok(mapVersions)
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
    mapVersions = [mapA]
    mapAreas = [
      { areaKey: 'sanh-a', displayName: 'Sảnh A', activeVersionCount: 1 },
      { areaKey: 'tang-6-thu', displayName: 'Tầng 6 thử', activeVersionCount: 2 },
      { areaKey: 'kho-c', displayName: 'Kho C', activeVersionCount: 4 },
    ]
    current = session()
    sessions = []
    posted = []
    previewCalls = 0
    previewMissing = false
    rasterCalls.length = 0
    startReply = () => ok(current)
    uploadReply = () => ok(mapScanUnchecked.map)
    stopReply = () => { current = { ...current, state: 'SAVING' }; return ok(current) }
    URL.createObjectURL = vi.fn(() => `blob:preview-${previewCalls}`)
    URL.revokeObjectURL = vi.fn()
    // jsdom decodes no pictures: the frame reports the session's 100×50 size and its pixels stay unread (uncropped).
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 100, height: 50, close() {} })))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => api(new URL(String(input), 'http://localhost'), init)))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    useAuthStore.getState().logout()
  })

  describe('Robot page: "Bản đồ của robot"', () => {
    it('says the robot is scanning, links to the session, and locks the map assignment with the reason', async () => {
      robots = [scanning]
      renderAt('/technical/robots?robot=robot-5')
      const dialog = within(await screen.findByRole('dialog', { name: 'Robot 5' }))
      // 11/12 (scene S5): the scan note sits on the one setup list, above its five steps.
      const section = within(dialog.getByRole('region', { name: setupText.setupTitle }))
      expect(await section.findByText(/^Đang quét khu vực Tầng 6 thử từ \d\d:\d\d$/)).toBeInTheDocument()
      expect(section.getByRole('link', { name: mappingText.openSession })).toHaveAttribute('href', '/technical/maps/scans/scan-1')
      const assign = await within(section.getByRole('region', { name: 'Bản đồ' })).findByRole('button', { name: 'Gán bản đồ' })
      expect(assign).toBeDisabled()
      expect(section.getByText(mappingText.assignLocked)).toBeInTheDocument()
      // Connected without a map: steps 1 to 3 are done, the map (step 4) waits for the scan.
      expect(section.getByText('3/5 bước')).toBeInTheDocument()
      expect(dialog.getByRole('region', { name: 'Trạng thái sẵn sàng' })).toHaveTextContent(setupText.mainLine.scanning)
    })

    it('marks a scanning robot in the list', async () => {
      robots = [scanning]
      renderAt('/technical/robots')
      expect(await screen.findByRole('link', { name: 'Đang quét bản đồ Tầng 6 thử' })).toHaveAttribute('href', '/technical/maps/scans/scan-1')
    })

    it('keeps the policy sentence and shows (chưa kiểm) / (đã kiểm · <robot>) in the robot map assignment modal', async () => {
      mapVersions = [mapScanUnchecked, mapScanOldChecked]
      robots = [connected]
      renderAt('/technical/robots?robot=robot-5')
      const dialog = within(await screen.findByRole('dialog', { name: 'Robot 5' }))
      fireEvent.click(await within(dialog.getByRole('region', { name: 'Bản đồ' })).findByRole('button', { name: 'Gán bản đồ' }))
      const assignModal = within(await screen.findByRole('dialog', { name: 'Bản đồ của amr_05' }))
      expect(assignModal.getByText(/Có thể gán trước khi bản đồ có kiểm tra triển khai đạt, nhưng robot chỉ sẵn sàng nhận Tour khi đã kiểm tra triển khai đạt trên đúng phiên bản này\./)).toBeInTheDocument()
      // 11/12 (scene S3): area and version are selects; each version option carries its check status.
      await waitFor(() => assignOptionIn(assignModal.getByRole('combobox', { name: 'Khu vực' }), /^Tầng 6 thử/))
      chooseAssignIn(assignModal, 'Khu vực', /^Tầng 6 thử/)
      const versions = assignModal.getByRole('combobox', { name: 'Phiên bản bản đồ' })
      expect(assignOptionIn(versions, /^Phiên bản 2.*mới nhất.*chưa kiểm/i)).toBeInTheDocument()
      expect(assignOptionIn(versions, /^Phiên bản 1.*đã kiểm · amr_03/i)).toBeInTheDocument()
    })
  })

  describe('Bản đồ page: "Quét bằng robot", "Quét lại", "Tải phiên bản mới" và thẻ số', () => {
    const scanDialog = () => screen.queryByRole('dialog', { name: mappingText.scanTitle })
    const rescanDialog = () => screen.queryByRole('dialog', { name: mappingText.rescanTitle })
    const openScan = async (path = '/technical/maps', areaName = 'Khu Mới 1') => {
      renderAt(path)
      fireEvent.click(await screen.findByRole('button', { name: 'Tạo khu vực mới' }))
      fireEvent.change(await screen.findByLabelText('Tên khu vực'), { target: { value: areaName } })
      fireEvent.click(screen.getByRole('button', { name: 'Quét bằng robot' }))
      return within(screen.getByRole('dialog', { name: mappingText.scanTitle }))
    }
    /** Opens an area row's "..." menu and presses one of its entries. */
    const fromMenu = async (areaName: string, areaKey: string, entry: string) => {
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Thao tác khác cho ${areaName}( · ${areaKey})? · v\\d+$`) }))
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: entry }))
    }
    const openRescan = async (areaName = 'Sảnh A', areaKey = 'sanh-a') => {
      renderAt('/technical/maps')
      await fromMenu(areaName, areaKey, 'Quét lại')
      return within(screen.getByRole('dialog', { name: mappingText.rescanTitle }))
    }
    const polled = (ms = 2_000) => new Date(Date.now() - ms).toISOString()
    const live = (robot: PhysicalRobotOption, ms = 2_000): PhysicalRobotOption => ({ ...robot, lastPollAt: polled(ms), mappingStart: { allowed: true, reasonCode: null } })
    /** One robot's row in the picker: its radio, name, connection or reason, and "Bỏ gán" when it holds a map. */
    const robotRow = (panel: ReturnType<typeof within>, code: RegExp) => panel.getByRole('radio', { name: code }).closest('div') as HTMLElement
    const robotReads = () => vi.mocked(fetch).mock.calls.filter(([input, init]) => String(input).endsWith('/api/technical/physical-robots') && !init?.method).length

    it('starts with new area name and offers import or scan; the scan branch has no existing-area picker', async () => {
      renderAt('/technical/maps')
      await screen.findByRole('region', { name: 'Danh sách bản đồ theo khu vực' })
      expect(screen.queryByRole('button', { name: 'Thêm bản đồ' })).not.toBeInTheDocument()
      expect(scanDialog()).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Tạo khu vực mới' }))
      const create = within(screen.getByRole('dialog', { name: 'Tạo khu vực mới' }))
      expect(create.getByLabelText('Tên khu vực')).toBeInTheDocument()
      expect(create.getByRole('button', { name: 'Nhập bản đồ có sẵn (.zip)' })).toBeDisabled()
      expect(create.getByRole('button', { name: 'Quét bằng robot' })).toBeDisabled()
      fireEvent.change(create.getByLabelText('Tên khu vực'), { target: { value: 'Khu Mới' } })
      fireEvent.click(create.getByRole('button', { name: 'Quét bằng robot' }))
      const panel = within(scanDialog()!)
      expect(panel.queryByRole('combobox', { name: 'Khu vực' })).not.toBeInTheDocument()
      expect(panel.getByLabelText('Khu vực')).toHaveValue('Khu Mới')
      expect(panel.getByLabelText('Mã khu vực')).toHaveValue('khu-moi')
      expect(panel.getByText(mappingText.scanGuide)).toBeInTheDocument()
      fireEvent.click(panel.getByRole('button', { name: 'Quay lại' }))
      expect(scanDialog()).not.toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Thêm bản đồ' })).not.toBeInTheDocument()
    })

    it('imports an external ROS package through the new-area path and shows the saved unchecked v1', async () => {
      const imported = {
        ...mapScanUnchecked,
        map: { ...mapScanUnchecked.map, id: 'map-imported', areaKey: 'phong-moi', areaName: 'Phòng mới', versionNumber: 1, source: 'UPLOAD' },
      }
      uploadReply = () => { mapVersions = [mapA, imported]; return ok(imported.map) }
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: 'Tạo khu vực mới' }))
      const create = within(await screen.findByRole('dialog', { name: 'Tạo khu vực mới' }))
      fireEvent.change(create.getByLabelText('Tên khu vực'), { target: { value: 'Phòng mới' } })
      fireEvent.click(create.getByRole('button', { name: 'Nhập bản đồ có sẵn (.zip)' }))

      const dialog = within(await screen.findByRole('dialog', { name: mappingText.importNewMapTitle }))
      expect(dialog.getByLabelText('Tên khu vực')).toHaveValue('Phòng mới')
      expect(dialog.getByLabelText('Tên khu vực')).toHaveAttribute('readonly')
      expect(dialog.getByLabelText('Mã khu vực')).toHaveValue('phong-moi')
      fireEvent.change(dialog.getByLabelText('Gói bản đồ ROS (.zip)'), { target: { files: [new File(['ros map'], 'map.zip', { type: 'application/zip' })] } })
      const importButton = dialog.getByRole('button', { name: mappingText.importExistingMap })
      await waitFor(() => expect(importButton).toBeEnabled())
      fireEvent.click(importButton)

      await waitFor(() => expect(posted.some(item => item.path === '/api/technical/map-versions')).toBe(true))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: mappingText.importNewMapTitle })).not.toBeInTheDocument())
      const call = posted.find(item => item.path === '/api/technical/map-versions')!
      const body = call.body as FormData
      expect(body.get('areaKey')).toBe('phong-moi')
      expect(body.get('areaName')).toBe('Phòng mới')
      expect(body.get('createFirstVersion')).toBe('true')
      expect(body.get('package')).toBeInstanceOf(File)
      const row = await screen.findByRole('listitem', { name: /Phòng mới/ })
      expect(row).toHaveTextContent('Phiên bản 1')
      expect(row).toHaveTextContent('Chưa kiểm triển khai')
      expect(within(row).getAllByRole('button', { name: 'Gán robot' })).toHaveLength(1)
    })

    it('keeps an empty persisted area visible once in the unified list and lets its first scan lock the existing key', async () => {
      mapAreas = [...mapAreas, { areaKey: 'empty-area', displayName: 'Khu trống', activeVersionCount: 0, versionCount: 0, canDelete: true, deleteBlockedBy: [] }]
      robots = [live(connected)]
      renderAt('/technical/maps')
      const rows = await screen.findAllByRole('listitem', { name: /Khu trống/ })
      expect(rows).toHaveLength(1)
      const row = rows[0]
      expect(screen.queryByRole('region', { name: 'Khu vực chưa có bản đồ' })).not.toBeInTheDocument()
      expect(row).toHaveTextContent('Chưa có bản đồ')
      expect(row).toHaveTextContent('Chưa có bản đồ. Quét bằng robot để tạo phiên bản 1.')
      fireEvent.click(within(row).getByRole('button', { name: 'Quét bằng robot' }))
      const dialog = within(await screen.findByRole('dialog', { name: mappingText.scanTitle }))
      expect(dialog.getByLabelText('Khu vực')).toHaveValue('Khu trống')
      expect(dialog.getByLabelText('Khu vực')).toHaveAttribute('readonly')
      expect(dialog.getByLabelText('Phiên bản hiện tại của dòng')).toHaveValue('Chưa có bản đồ')
      expect(dialog.queryByRole('combobox', { name: 'Khu vực' })).not.toBeInTheDocument()
      fireEvent.click(await dialog.findByRole('radio', { name: /amr_05/ }))
      fireEvent.click(dialog.getByRole('button', { name: mappingText.start }))
      await waitFor(() => expect(posted.find(item => item.path === '/api/technical/mapping-sessions')?.body).toEqual({ requestId: expect.any(String), robotId: 'robot-5', areaKey: 'empty-area' }))
    })

    it('renders an empty area with only Quét bằng robot and Xóa (no file import, upload or rescan)', async () => {
      const emptyArea = { areaKey: 'stored-area-key', displayName: 'Tên đã lưu', activeVersionCount: 0, versionCount: 0, canDelete: true, deleteBlockedBy: [] }
      mapAreas = [...mapAreas, emptyArea]
      renderAt('/technical/maps')
      const row = await screen.findByRole('listitem', { name: /Tên đã lưu/ })
      expect(within(row).getAllByRole('button')).toHaveLength(2)
      expect(within(row).getByRole('button', { name: 'Quét bằng robot' })).toBeInTheDocument()
      expect(within(row).getByRole('button', { name: 'Xóa khu vực Tên đã lưu' })).toBeInTheDocument()
      expect(within(row).queryByRole('button', { name: /Nhập bản đồ|Tải phiên bản mới|Quét lại/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Khu vực chưa có bản đồ' })).not.toBeInTheDocument()
    })

    it('shows the filter chips "Tất cả phiên bản" (counting scans too) and "Chưa kiểm"', async () => {
      mapVersions = [mapA, mapScanUnchecked]
      renderAt('/technical/maps')
      const figures = within(await screen.findByRole('group', { name: 'Tình trạng bản đồ' }))
      expect(screen.getByRole('button', { name: 'Có bản đồ: 2' })).toBeInTheDocument()
      expect(figures.getByRole('button', { name: 'Chưa kiểm triển khai: 1' })).toBeInTheDocument()
    })

    it('checks duplicate area name/key before letting a new area branch into scanning', async () => {
      mapVersions = [mapA, mapScanUnchecked, mapScanOldChecked]
      robots = [live(connected)]
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: 'Tạo khu vực mới' }))
      const dialog = within(await screen.findByRole('dialog', { name: 'Tạo khu vực mới' }))
      const key = dialog.getByLabelText('Mã khu vực')
      fireEvent.change(dialog.getByLabelText('Tên khu vực'), { target: { value: 'Khu Mới 1' } })
      expect(key).toHaveValue('khu-moi-1')
      expect(dialog.getByRole('button', { name: 'Quét bằng robot' })).toBeEnabled()

      fireEvent.change(dialog.getByLabelText('Tên khu vực'), { target: { value: 'Sảnh A' } })
      expect(dialog.getByRole('alert')).toHaveTextContent('Đã có khu vực tên Sảnh A')
      expect(dialog.getByRole('button', { name: 'Quét bằng robot' })).toBeDisabled()
      fireEvent.change(dialog.getByLabelText('Tên khu vực'), { target: { value: 'Kho C.' } })
      expect(dialog.getByRole('alert')).toHaveTextContent('Mã kho-c đã thuộc khu vực Kho C.')
      fireEvent.change(dialog.getByLabelText('Tên khu vực'), { target: { value: 'Khu Mới 1' } })
      fireEvent.click(dialog.getByRole('button', { name: 'Quét bằng robot' }))
      const scan = within(screen.getByRole('dialog', { name: mappingText.scanTitle }))
      fireEvent.click(await scan.findByRole('radio', { name: /amr_05/ }))
      expect(scan.getByRole('button', { name: mappingText.start })).toBeEnabled()
    })

    it('disables "Quét lại" with the assigned robot code on the area row while allowing unassigned areas to open the popup', async () => {
      mapVersions = [
        { ...mapA, assignedRobots: [{ robotId: 'robot-1', robotCode: 'amr_01' }] },
        mapScanUnchecked,
      ]
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: /^Thao tác khác cho Sảnh A( · sanh-a)? · v\d+$/ }))
      const blocked = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Quét lại' })
      expect(blocked).toBeDisabled()
      expect(blocked).toHaveAttribute('title', 'đang gán bản đã kiểm, gỡ gán trước')
      expect(screen.getByText('đang gán bản đã kiểm, gỡ gán trước')).toBeInTheDocument()
      fireEvent.click(blocked)
      expect(rescanDialog()).not.toBeInTheDocument()
      fireEvent.keyDown(blocked, { key: 'Escape' })

      fireEvent.click(screen.getByRole('button', { name: /^Thao tác khác cho Tầng 6 thử( · tang-6-thu)? · v\d+$/ }))
      const allowed = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Quét lại' })
      expect(allowed).toBeEnabled()
      fireEvent.click(allowed)
      expect(rescanDialog()).toBeInTheDocument()
    })

    it('opens a row rescan with the exact area and row version fixed', async () => {
      mapVersions = [mapScanUnchecked, mapScanOldChecked]
      robots = [live(connected)]
      renderAt('/technical/maps')
      await fromMenu('Tầng 6 thử', 'tang-6-thu', 'Quét lại')
      const dialog = within(await screen.findByRole('dialog', { name: mappingText.rescanTitle }))
      expect(dialog.getByLabelText('Khu vực')).toHaveValue('Tầng 6 thử')
      expect(dialog.getByLabelText('Khu vực')).toHaveAttribute('readonly')
      expect(dialog.getByLabelText('Khu vực')).toHaveAttribute('tabindex', '-1')
      expect(dialog.getByLabelText('Phiên bản hiện tại của dòng')).toHaveValue('v2')
      expect(dialog.getByLabelText('Phiên bản hiện tại của dòng')).toHaveAttribute('readonly')
      expect(dialog.getByLabelText('Phiên bản hiện tại của dòng')).toHaveAttribute('tabindex', '-1')
      expect(dialog.queryByRole('combobox', { name: 'Khu vực' })).not.toBeInTheDocument()
      fireEvent.click(await dialog.findByRole('radio', { name: /amr_05/ }))
      fireEvent.click(dialog.getByRole('button', { name: mappingText.start }))
      await waitFor(() => expect(posted.find(item => item.path === '/api/technical/mapping-sessions')?.body).toEqual({ requestId: expect.any(String), robotId: 'robot-5', areaKey: 'tang-6-thu' }))
    })

    it('assigns the older version opened from the version detail and sends that exact id on confirmation', async () => {
      const pendingV1 = { ...mapScanUnchecked, map: { ...mapScanUnchecked.map, id: 'map-pending-v1', versionNumber: 1 } }
      const currentV2 = { ...mapScanOldChecked, map: { ...mapScanOldChecked.map, id: 'map-checked-v2', versionNumber: 2 } }
      mapVersions = [pendingV1, currentV2]
      robots = [live(connected)]
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết Tầng 6 thử · v2' }))
      const detail = within(screen.getByRole('dialog', { name: 'Tầng 6 thử · v2' }))
      fireEvent.click(detail.getByRole('button', { name: 'Xem phiên bản 1' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Tầng 6 thử · v1' })).getByRole('button', { name: mapText.assignToCheck }))

      const assign = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
      await waitFor(() => expect(assign.getByLabelText('Khu vực')).toHaveValue('Tầng 6 thử'))
      expect(assign.getByLabelText('Khu vực')).toBeDisabled()
      expect(assign.getByLabelText('Phiên bản bản đồ')).toHaveValue('v1')
      expect(assign.getByLabelText('Phiên bản bản đồ')).toBeDisabled()
      expect(assign.queryByRole('combobox', { name: 'Khu vực' })).not.toBeInTheDocument()
      expect(assign.queryByRole('combobox', { name: 'Phiên bản bản đồ' })).not.toBeInTheDocument()
      fireEvent.click(await assign.findByRole('radio', { name: /amr_05/ }))
      fireEvent.click(assign.getByRole('button', { name: 'Lưu bản đồ' }))
      const confirmation = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho amr_05?' }))
      expect(confirmation.getAllByText(/Tầng 6 thử · v1/).length).toBeGreaterThan(0)
      fireEvent.click(confirmation.getByRole('button', { name: 'Gán bản đồ' }))
      await waitFor(() => expect(posted.find(item => item.method === 'PUT' && item.path.endsWith('/map-assignment'))?.body).toMatchObject({ mapVersionId: 'map-pending-v1' }))
    })

    it('uses the newly opened row context after closing an assignment dialog', async () => {
      mapVersions = [mapScanUnchecked, mapA]
      robots = [live(connected)]
      renderAt('/technical/maps')
      const first = within(await screen.findByRole('listitem', { name: /Tầng 6 thử/ }))
      fireEvent.click(first.getAllByRole('button', { name: 'Gán robot' })[0])
      const firstDialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
      await waitFor(() => expect(firstDialog.getByLabelText('Khu vực')).toHaveValue('Tầng 6 thử'))
      expect(firstDialog.getByLabelText('Khu vực')).toHaveValue('Tầng 6 thử')
      expect(firstDialog.getByLabelText('Phiên bản bản đồ')).toHaveValue('v2')
      fireEvent.click(firstDialog.getAllByRole('button', { name: 'Đóng' })[0])

      const second = within(screen.getByRole('listitem', { name: /Sảnh A/ }))
      fireEvent.click(second.getAllByRole('button', { name: 'Gán robot' })[0])
      const secondDialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
      await waitFor(() => expect(secondDialog.getByLabelText('Khu vực')).toHaveValue('Sảnh A'))
      expect(secondDialog.getByLabelText('Khu vực')).toHaveValue('Sảnh A')
      expect(secondDialog.getByLabelText('Phiên bản bản đồ')).toHaveValue('v1')
    })

    it('shows offline and unkeyed robots greyed with their reasons instead of hiding them, and refuses assigning to offline robots', async () => {
      mapVersions = [mapScanUnchecked, mapA]
      robots = [
        live(connected),
        live(offlineWithMap),
        { ...live(connected), id: 'robot-2', robotCode: 'amr_02', displayName: 'Robot 2', credentialStatus: 'NOT_ISSUED', connectionStatus: 'UNCONFIRMED', firstAcceptedSyncAt: null, lastSyncReceivedAt: null, lastPollAt: null },
        live({ ...scanning, id: 'robot-9', robotCode: 'amr_09', displayName: 'Robot 9' }),
        live(inTour),
      ]
      renderAt('/technical/maps')
      const row = within(await screen.findByRole('listitem', { name: /Tầng 6 thử/ }))
      fireEvent.click(row.getAllByRole('button', { name: 'Gán robot' })[0])
      const dialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))

      expect(await dialog.findByRole('radio', { name: /amr_05/ })).toBeEnabled()
      expect(dialog.queryByText(/Đã ẩn/)).not.toBeInTheDocument()
      expect(dialog.queryByText('Chưa có robot nào đang kết nối để gán.')).not.toBeInTheDocument()

      const offlineCard = dialog.getByRole('radio', { name: /amr_03/ })
      expect(offlineCard).toBeDisabled()
      expect(offlineCard).toHaveTextContent(/mất kết nối từ \d\d:\d\d/)

      const unkeyedCard = dialog.getByRole('radio', { name: /amr_02/ })
      expect(unkeyedCard).toBeDisabled()
      expect(unkeyedCard).toHaveTextContent('chưa cấp khóa · chưa kết nối lần nào')

      const scanningCard = dialog.getByRole('radio', { name: /amr_09/ })
      expect(scanningCard).toBeDisabled()
      expect(scanningCard).toHaveTextContent(mappingText.assignLocked)

      const tourCard = dialog.getByRole('radio', { name: /amr_08/ })
      expect(tourCard).toBeDisabled()
      expect(tourCard).toHaveTextContent(/Robot đang chạy Tour/)
    })

    it('shows the no-connected-robot notice and keeps Lưu bản đồ disabled when all robots are offline or unkeyed', async () => {
      mapVersions = [mapScanUnchecked]
      robots = [
        live(offlineWithMap),
        { ...live(connected), id: 'robot-2', robotCode: 'amr_02', displayName: 'Robot 2', credentialStatus: 'NOT_ISSUED', connectionStatus: 'UNCONFIRMED', firstAcceptedSyncAt: null, lastSyncReceivedAt: null, lastPollAt: null },
      ]
      renderAt('/technical/maps')
      const row = within(await screen.findByRole('listitem', { name: /Tầng 6 thử/ }))
      fireEvent.click(row.getAllByRole('button', { name: 'Gán robot' })[0])
      const dialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))

      expect(await dialog.findByText('Chưa có robot nào đang kết nối để gán.')).toBeInTheDocument()
      expect(dialog.getByRole('radio', { name: /amr_03/ })).toBeDisabled()
      expect(dialog.getByRole('radio', { name: /amr_02/ })).toBeDisabled()
      expect(dialog.getByRole('button', { name: 'Lưu bản đồ' })).toBeDisabled()
    })

    it('keeps Lưu bản đồ disabled when opening map assignment for a fixed offline robot', async () => {
      mapVersions = [mapScanUnchecked]
      robots = [live(offlineWithMap)]
      renderAt('/technical/robots?robot=robot-3&map=map-v2')
      const dialog = within(await screen.findByRole('dialog', { name: 'Bản đồ của amr_03' }))
      expect(await dialog.findByText(/mất kết nối từ \d\d:\d\d/)).toBeInTheDocument()
      expect(dialog.getByRole('button', { name: 'Lưu bản đồ' })).toBeDisabled()
    })

    // amr_02, 20/12/2026: after "Gỡ gán" the robot sends no telemetry (ADR-0090 AWAITING_MAP), so it read "Mất kết nối"
    // and Lưu bản đồ stayed disabled: no map could be assigned again. Its MiniPC still polls and takes the LoadMap.
    it('lets a robot without a map be assigned while it sends no telemetry, shown as waiting for its map', async () => {
      mapVersions = [mapScanUnchecked]
      robots = [live({ ...connected, id: 'robot-3', robotCode: 'amr_03', displayName: 'Robot 3', connectionStatus: 'DISCONNECTED', lastSyncReceivedAt: '2026-12-13T02:30:00Z' })]
      renderAt('/technical/maps')
      const row = within(await screen.findByRole('listitem', { name: /Tầng 6 thử/ }))
      fireEvent.click(row.getAllByRole('button', { name: 'Gán robot' })[0])
      const dialog = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
      const radio = await dialog.findByRole('radio', { name: /amr_03/ })
      expect(radio).toBeEnabled()
      expect(radio).toHaveTextContent('Đã xác nhận · Chờ gán bản đồ')
      expect(dialog.queryByText(/mất kết nối từ/)).not.toBeInTheDocument()
      fireEvent.click(radio)
      fireEvent.click(dialog.getByRole('button', { name: 'Lưu bản đồ' }))
      const confirmation = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho amr_03?' }))
      fireEvent.click(confirmation.getByRole('button', { name: 'Gán bản đồ' }))
      await waitFor(() => expect(posted.find(item => item.method === 'PUT' && item.path.endsWith('/map-assignment'))?.body).toMatchObject({ mapVersionId: 'map-new' }))
    })

    it('lists every connected robot: the ones that can scan with "online N giây trước", the others greyed with the reason beside the name; robots not connected are hidden', async () => {
      const offlineSince = polled(120_000)
      robots = [
        live(connected),
        live({ ...connected, id: 'robot-2', robotCode: 'amr_02', displayName: 'Robot 2', credentialStatus: 'NOT_ISSUED', firstAcceptedSyncAt: null }),
        live(neverConnected),
        { ...live(connected), id: 'robot-3', robotCode: 'amr_03', displayName: 'Robot 3', lastPollAt: offlineSince },
        live(assigned),
        live(inTour),
        live({ ...scanning, id: 'robot-9', robotCode: 'amr_09', displayName: 'Robot 9' }),
      ]
      const panel = await openScan()
      expect(await panel.findByRole('radio', { name: /amr_05/ })).toBeEnabled()
      expect(robotRow(panel, /amr_05/)).toHaveTextContent(/online [2-3] giây trước/)
      const greyed: Array<[RegExp, string]> = [
        [/amr_02/, 'chưa cấp khóa'],
        [/amr_06/, 'đang gán bản đồ Sảnh A · v1'],
        [/amr_08/, 'đang trong Tour'],
        [/amr_09/, 'đang quét'],
      ]
      for (const [code, reason] of greyed) {
        expect(panel.getByRole('radio', { name: code })).toBeDisabled()
        expect(robotRow(panel, code)).toHaveTextContent(reason)
        expect(robotRow(panel, code)).not.toHaveTextContent('online')
      }
      expect(within(robotRow(panel, /amr_06/)).getByRole('button', { name: 'Bỏ gán amr_06' })).toBeInTheDocument()
      expect(panel.queryByRole('radio', { name: /amr_07/ })).not.toBeInTheDocument()
      expect(panel.queryByRole('radio', { name: /amr_03/ })).not.toBeInTheDocument()
      expect(panel.getByText('Đã ẩn 2 robot chưa kết nối.')).toBeInTheDocument()
    })

    it('lists every reason a robot cannot scan, joined with " · " in order, with Bỏ gán right after the map', async () => {
      robots = [
        live(connected),
        { ...live(assigned), credentialStatus: 'NOT_ISSUED', currentTourId: 'tour-1', currentTourName: 'Tour 1', currentTourState: 'RUNNING' },
      ]
      const panel = await openScan()
      expect(await panel.findByRole('radio', { name: /amr_06/ })).toBeDisabled()
      const row = robotRow(panel, /amr_06/)
      expect(row).toHaveTextContent(`chưa cấp khóa · đang gán bản đồ Sảnh A · v1${mappingText.unassign} · đang trong Tour`)
      expect(within(row).getByRole('button', { name: 'Bỏ gán amr_06' })).toBeInTheDocument()
    })

    it('reads the robots again every 5 s while the popup is open, so a robot back online appears by itself', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        robots = [{ ...live(connected), lastPollAt: polled(120_000) }]
        const panel = await openRescan()
        expect(await panel.findByText('Đã ẩn 1 robot chưa kết nối.')).toBeInTheDocument()
        expect(panel.queryByRole('radio', { name: /amr_05/ })).not.toBeInTheDocument()
        const before = robotReads()
        robots = [live(connected)]
        act(() => { vi.advanceTimersByTime(5_100) })
        await waitFor(() => expect(robotReads()).toBeGreaterThan(before))
        await waitFor(() => expect(panel.getByRole('radio', { name: /amr_05/ })).toBeEnabled())
        expect(panel.queryByText(/robot chưa kết nối\./)).not.toBeInTheDocument()
        expect(robotRow(panel, /amr_05/)).toHaveTextContent(/online \d+ giây trước/)
      } finally {
        vi.useRealTimers()
      }
    })

    it('hides an offline robot that holds a map, so neither it nor its Bỏ gán can be picked by mistake', async () => {
      robots = [{ ...live(assigned), lastPollAt: polled(120_000) }]
      const panel = await openRescan()
      expect(await panel.findByText('Đã ẩn 1 robot chưa kết nối.')).toBeInTheDocument()
      expect(panel.queryByRole('radio', { name: /amr_06/ })).not.toBeInTheDocument()
      expect(panel.queryByRole('button', { name: 'Bỏ gán amr_06' })).not.toBeInTheDocument()
    })

    it('hides a robot once its last poll is older than 30 s, re-reading the clock every second', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        const lastPollAt = polled(5_000)
        robots = [{ ...live(connected), lastPollAt }]
        const panel = await openRescan()
        fireEvent.click(await panel.findByRole('radio', { name: /amr_05/ }))
        expect(robotRow(panel, /amr_05/)).toHaveTextContent(/online [5-6] giây trước/)
        expect(panel.getByRole('button', { name: mappingText.start })).toBeEnabled()

        act(() => { vi.advanceTimersByTime(27_000) })
        await waitFor(() => expect(panel.queryByRole('radio', { name: /amr_05/ })).not.toBeInTheDocument())
        expect(panel.getByText('Đã ẩn 1 robot chưa kết nối.')).toBeInTheDocument()
        expect(panel.getByRole('button', { name: mappingText.start })).toBeDisabled()
      } finally {
        vi.useRealTimers()
      }
    })

    it.each([
      ['ROBOT_CREDENTIAL_NOT_CONFIRMED', 'MiniPC chưa kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC.'],
      ['ROBOT_OFFLINE', 'Robot mất kết nối (lần cuối 2 giây trước). Kiểm robot fleet status trên MiniPC.'],
      ['ROBOT_MAP_ASSIGNED', 'Bỏ gán bản đồ cho robot trước khi quét.'],
      ['ROBOT_DEACTIVATED', 'Robot đã ngừng dùng.'],
      ['ROBOT_MAPPING', 'Robot đang quét khu vực khác.'],
      ['ROBOT_IN_TOUR', 'Robot đang hoặc sắp chạy Tour.'],
      ['ROBOT_RESERVED', 'Robot đang hoặc sắp chạy Tour.'],
      ['ROBOT_COMMAND_OPEN', 'Robot đang làm lệnh khác. Đợi lệnh đó xong rồi thử lại.'],
      ['SOMETHING_NEW', 'Chưa bắt đầu quét được với robot này. Mã lỗi: SOMETHING_NEW.'],
    ])('greys the robot for mappingStart %s with its #700 sentence beside the name', async (reasonCode, text) => {
      robots = [{ ...connected, lastPollAt: polled(2_000), mappingStart: { allowed: false, reasonCode } }]
      const panel = await openRescan()
      const radio = await panel.findByRole('radio', { name: /amr_05/ })
      expect(radio).toBeDisabled()
      expect(robotRow(panel, /amr_05/)).toHaveTextContent(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('2 giây', '\\d giây')))
      expect(panel.getByRole('button', { name: mappingText.start })).toBeDisabled()
      expect(posted).toEqual([])
    })

    it('says "chưa kết nối lần nào" when a robot has never polled instead of untimed "mất kết nối"', () => {
      expect(mappingText.scanReason.offline(null)).toBe('chưa kết nối lần nào')
      expect(mappingText.scanReason.offline('09:30')).toBe('mất kết nối từ 09:30')
      expect(mappingStartBlockText('ROBOT_OFFLINE', null)).toBe('Robot chưa kết nối lần nào. Kiểm robot fleet status trên MiniPC.')
      expect(mappingStartBlockText('ROBOT_OFFLINE', '2 phút trước')).toBe('Robot mất kết nối (lần cuối 2 phút trước). Kiểm robot fleet status trên MiniPC.')
    })

    it('supports inline Bỏ gán without closing the box, and "Quét lại" on an area asks only for the robot and opens the scan screen', async () => {
      robots = [live(assigned)]
      const panel = await openRescan()
      expect(panel.getByText('Sảnh A')).toBeInTheDocument()
      expect(panel.getByLabelText('Khu vực')).toHaveValue('Sảnh A')
      expect(panel.getByLabelText('Khu vực')).toHaveAttribute('readonly')
      expect(panel.getByLabelText('Phiên bản hiện tại của dòng')).toHaveValue('v1')
      fireEvent.click(await panel.findByRole('button', { name: 'Bỏ gán amr_06' }))
      const confirm = within(await screen.findByRole('dialog', { name: 'Bỏ gán Sảnh A · v1 khỏi amr_06?' }))
      expect(confirm.getByText('Robot sẽ không nhận Tour cho tới khi gán và kiểm lại.')).toBeInTheDocument()
      fireEvent.click(confirm.getByRole('button', { name: mappingText.unassign }))
      await waitFor(() => expect(posted.some(item => item.method === 'DELETE' && item.path === '/api/technical/physical-robots/robot-6/map-assignment')).toBe(true))
      expect(rescanDialog()).toBeInTheDocument()
      await waitFor(() => expect(panel.getByRole('radio', { name: /amr_06/ })).toBeEnabled())

      expect(panel.getByRole('button', { name: mappingText.start })).toBeDisabled()
      fireEvent.click(panel.getByRole('radio', { name: /amr_06/ }))
      fireEvent.click(panel.getByRole('button', { name: mappingText.start }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps/scans/scan-1'))
      expect(rescanDialog()).not.toBeInTheDocument()
      expect(posted.find(item => item.path === '/api/technical/mapping-sessions')).toEqual({
        method: 'POST',
        path: '/api/technical/mapping-sessions',
        body: { requestId: expect.any(String), robotId: 'robot-6', areaKey: 'sanh-a' },
      })
    })

    // ADR-0104: while Nav2 runs, telemetry rewrites the robot row every few seconds, so its rowVersion keeps changing.
    // "Bỏ gán" sends the configVersion the box opened with, which only a configuration change moves.
    const telemetryWhileOpen = (configVersion: number) => {
      let reads = 0
      const base = vi.mocked(fetch).getMockImplementation()!
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = new URL(String(input), 'http://localhost')
        const method = init?.method ?? 'GET'
        if (method === 'GET' && url.pathname === '/api/technical/physical-robots') {
          reads += 1
          robots = robots.map(item => ({ ...item, navActive: true, lastPollAt: polled(1_000), rowVersion: btoa(`nav-${String(reads).padStart(3, '0')}`) }))
        }
        if (method === 'DELETE' && url.pathname.endsWith('/map-assignment')) {
          const body = JSON.parse(String(init?.body)) as { expectedConfigVersion?: number }
          const robot = robots.find(item => item.id === url.pathname.split('/')[4])!
          if (body.expectedConfigVersion !== robot.configVersion) {
            posted.push({ method, path: url.pathname, body })
            return refused(409, 'ROBOT_MAP_ASSIGNMENT_STALE', 'Robot or assignment changed since it was loaded. Refresh and try again.')
          }
        }
        return base(input, init)
      })
      robots = robots.map(item => ({ ...item, configVersion }))
      return { rowVersionsSeen: () => reads }
    }

    it('unassigns from the scan box 30 s after it opened while Nav2 reports, sending the unchanged config version', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        robots = [{ ...live(assigned), navActive: true }]
        const telemetry = telemetryWhileOpen(3)
        const panel = await openScan('/technical/maps', 'Tầng 7 thư viện')
        await panel.findByRole('button', { name: 'Bỏ gán amr_06' })
        const readsAtOpen = telemetry.rowVersionsSeen()
        for (let second = 0; second < 30; second += 5) {
          act(() => { vi.advanceTimersByTime(5_100) })
          await waitFor(() => expect(telemetry.rowVersionsSeen()).toBeGreaterThan(readsAtOpen + second / 5))
        }
        fireEvent.click(panel.getByRole('button', { name: 'Bỏ gán amr_06' }))
        const confirm = within(await screen.findByRole('dialog', { name: 'Bỏ gán Sảnh A · v1 khỏi amr_06?' }))
        // The row keeps moving while the person reads the confirmation.
        const readsAtConfirm = telemetry.rowVersionsSeen()
        act(() => { vi.advanceTimersByTime(5_100) })
        await waitFor(() => expect(telemetry.rowVersionsSeen()).toBeGreaterThan(readsAtConfirm))
        fireEvent.click(confirm.getByRole('button', { name: mappingText.unassign }))

        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Bỏ gán Sảnh A · v1 khỏi amr_06?' })).not.toBeInTheDocument())
        const deletes = posted.filter(item => item.method === 'DELETE' && item.path === '/api/technical/physical-robots/robot-6/map-assignment')
        expect(deletes).toEqual([{ method: 'DELETE', path: '/api/technical/physical-robots/robot-6/map-assignment', body: { requestId: expect.any(String), expectedConfigVersion: 3 } }])
        expect(robots[0].assignedMapVersionId).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('refuses Bỏ gán when someone else changed the robot meanwhile, says so and reads the robot again', async () => {
      robots = [live(assigned)]
      telemetryWhileOpen(3)
      const panel = await openScan('/technical/maps', 'Tầng 7 thư viện')
      fireEvent.click(await panel.findByRole('button', { name: 'Bỏ gán amr_06' }))
      const confirm = within(await screen.findByRole('dialog', { name: 'Bỏ gán Sảnh A · v1 khỏi amr_06?' }))
      // Another Technical Staff unassigned and assigned again: a configuration change, so the version moved.
      robots = robots.map(item => ({ ...item, configVersion: 5 }))
      const before = robotReads()
      fireEvent.click(confirm.getByRole('button', { name: mappingText.unassign }))
      expect(await confirm.findByRole('alert')).toBeInTheDocument()
      await waitFor(() => expect(robotReads()).toBeGreaterThan(before))
      expect(robots[0].assignedMapVersionId).toBe('map-a')
    })

    it('starts a new area with the generated key, and keeps a 409 beside the button inside the box', async () => {
      robots = [live(connected)]
      startReply = () => refused(409, 'ROBOT_MAP_ASSIGNED', 'Robot đang gán bản đồ.')
      const panel = await openScan('/technical/maps', 'Tầng 7 thư viện')
      fireEvent.click(await panel.findByRole('radio', { name: /amr_05/ }))
      fireEvent.click(panel.getByRole('button', { name: mappingText.start }))
      const start = panel.getByRole('button', { name: mappingText.start })
      expect(await within(start.parentElement!).findByRole('alert')).toHaveTextContent('Bỏ gán bản đồ cho robot trước khi quét.')
      expect(posted[0].body).toEqual({ requestId: expect.any(String), robotId: 'robot-5', newArea: { areaKey: 'tang-7-thu-vien', displayName: 'Tầng 7 thư viện' } })
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/technical\/maps$/)
      expect(scanDialog()).toBeInTheDocument()
    })

    it('shows the same reason beside the button and reads the robots again when the start races a 409', async () => {
      robots = [live(connected)]
      startReply = () => refused(409, 'ROBOT_CREDENTIAL_NOT_CONFIRMED', 'MiniPC chưa xác nhận khóa.')
      const panel = await openRescan()
      fireEvent.click(await panel.findByRole('radio', { name: /amr_05/ }))
      const before = robotReads()
      fireEvent.click(panel.getByRole('button', { name: mappingText.start }))
      const start = panel.getByRole('button', { name: mappingText.start })
      expect(await within(start.parentElement!).findByRole('alert')).toHaveTextContent('MiniPC chưa kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC.')
      expect(panel.getAllByRole('alert')).toHaveLength(1)
      await waitFor(() => expect(robotReads()).toBeGreaterThan(before))
    })

    it('shows AREA_MAPPING (an area already being scanned) beside the button after the press, without reading the robots again', async () => {
      robots = [live(connected)]
      startReply = () => refused(409, 'AREA_MAPPING', 'Khu vực đang có phiên quét.')
      const panel = await openRescan()
      fireEvent.click(await panel.findByRole('radio', { name: /amr_05/ }))
      const before = robotReads()
      fireEvent.click(panel.getByRole('button', { name: mappingText.start }))
      const start = panel.getByRole('button', { name: mappingText.start })
      expect(await within(start.parentElement!).findByRole('alert')).toHaveTextContent('Khu vực này đang có phiên quét khác. Chọn khu vực khác hoặc đợi phiên đó xong.')
      expect(panel.getAllByRole('alert')).toHaveLength(1)
      expect(robotReads()).toBe(before)
    })

    it('keeps the old behaviour when the server sends neither lastPollAt nor mappingStart', async () => {
      robots = [connected, assigned]
      const panel = await openRescan()
      fireEvent.click(await panel.findByRole('radio', { name: /amr_05/ }))
      expect(robotRow(panel, /amr_05/)).not.toHaveTextContent(/online|mất kết nối/)
      expect(panel.getByRole('button', { name: mappingText.start })).toBeEnabled()
      expect(panel.queryByRole('alert')).not.toBeInTheDocument()
      // A robot holding a map stays greyed with Bỏ gán, as before.
      expect(panel.getByRole('radio', { name: /amr_06/ })).toBeDisabled()
      expect(panel.getByRole('button', { name: 'Bỏ gán amr_06' })).toBeInTheDocument()
    })

    it('opens the rescan dialog prefilled from a failed scan\'s Thử lại link', async () => {
      robots = [live(connected)]
      renderAt('/technical/maps?scan=1&scanRobot=robot-5&scanArea=tang-6-thu')
      const panel = within(await screen.findByRole('dialog', { name: mappingText.rescanTitle }))
      expect(await panel.findByText('Tầng 6 thử')).toBeInTheDocument()
      expect(await panel.findByRole('radio', { name: /amr_05/ })).toBeChecked()
      expect(panel.getByRole('button', { name: mappingText.start })).toBeEnabled()
    })

    it('disables "Quét lại" with the assigned robot code on the area row while allowing unassigned areas to open the popup', async () => {
      mapVersions = [
        { ...mapA, assignedRobots: [{ robotId: 'robot-1', robotCode: 'amr_01' }] },
        mapScanUnchecked,
      ]
      renderAt('/technical/maps')
      fireEvent.click(await screen.findByRole('button', { name: /^Thao tác khác cho Sảnh A( · sanh-a)? · v\d+$/ }))
      const blocked = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Quét lại' })
      expect(blocked).toBeDisabled()
      expect(blocked).toHaveAttribute('title', 'đang gán bản đã kiểm, gỡ gán trước')
      expect(screen.getByText('đang gán bản đã kiểm, gỡ gán trước')).toBeInTheDocument()
      fireEvent.click(blocked)
      expect(rescanDialog()).not.toBeInTheDocument()
      fireEvent.keyDown(blocked, { key: 'Escape' })

      fireEvent.click(screen.getByRole('button', { name: /^Thao tác khác cho Tầng 6 thử( · tang-6-thu)? · v\d+$/ }))
      const allowed = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Quét lại' })
      expect(allowed).toBeEnabled()
      fireEvent.click(allowed)
      expect(rescanDialog()).toBeInTheDocument()
    })

    describe('"Tải phiên bản mới" on an area', () => {
      const openUpload = async () => {
        renderAt('/technical/maps')
        await fromMenu('Sảnh A', 'sanh-a', 'Tải lên phiên bản đã sửa')
        return within(screen.getByRole('dialog', { name: mappingText.uploadVersionTitle }))
      }
      const pick = (panel: ReturnType<typeof within>) =>
        fireEvent.change(panel.getByLabelText('Tệp bản đồ (.zip)'), { target: { files: [new File(['zip'], 'map.zip', { type: 'application/zip' })] } })

      it('asks only for the .zip, with the note, and saves it as that area\'s next version', async () => {
        const panel = await openUpload()
        expect(panel.getByText('Sảnh A')).toBeInTheDocument()
        expect(panel.getByText('Bản đã chỉnh sửa từ phiên bản trước; thành phiên bản mới của khu vực này')).toBeInTheDocument()
        expect(panel.queryByLabelText('Khu vực')).not.toBeInTheDocument()
        expect(panel.queryByLabelText('Tên khu vực')).not.toBeInTheDocument()
        expect(panel.queryByRole('radio')).not.toBeInTheDocument()
        expect(panel.getByRole('button', { name: mappingText.uploadAction })).toBeDisabled()
        pick(panel)
        expect(panel.getByRole('button', { name: mappingText.uploadAction })).toBeEnabled()
        fireEvent.submit(document.getElementById('upload-version-form')!)
        await waitFor(() => expect(screen.queryByRole('dialog', { name: mappingText.uploadVersionTitle })).not.toBeInTheDocument())
        const call = posted.find(item => item.path === '/api/technical/map-versions')!
        const form = call.body as FormData
        expect(form.get('areaKey')).toBe('sanh-a')
        expect(form.get('areaName')).toBe('Sảnh A')
      })

      it('keeps the server\'s sentence for a package another area already has, under the file, without closing', async () => {
        uploadReply = () => refused(409, 'MAP_PACKAGE_DUPLICATE', 'Gói này trùng checksum với Kho C · v2.')
        const panel = await openUpload()
        pick(panel)
        expect(panel.getByRole('button', { name: mappingText.uploadAction })).toBeEnabled()
        fireEvent.submit(document.getElementById('upload-version-form')!)
        expect(await panel.findByRole('alert')).toHaveTextContent('Gói này trùng checksum với Kho C · v2.')
        expect(screen.getByRole('dialog', { name: mappingText.uploadVersionTitle })).toBeInTheDocument()
      })

      it('shows red error under file box and keeps dialog open for PACKAGE_FROM_OTHER_AREA (409)', async () => {
        uploadReply = () => refused(409, 'PACKAGE_FROM_OTHER_AREA', 'Gói này tải xuống từ khu vực khác, không tải lên khu vực này được.')
        const panel = await openUpload()
        pick(panel)
        fireEvent.submit(document.getElementById('upload-version-form')!)
        const alert = await panel.findByRole('alert')
        expect(alert).toHaveTextContent('Gói này tải xuống từ khu vực khác, không tải lên khu vực này được.')
        expect(alert).toHaveClass('text-[#b23e31]')
        expect(screen.getByRole('dialog', { name: mappingText.uploadVersionTitle })).toBeInTheDocument()
      })

      it('shows red error under file box and keeps dialog open for PACKAGE_NOT_FROM_SYSTEM (409)', async () => {
        uploadReply = () => refused(409, 'PACKAGE_NOT_FROM_SYSTEM', 'Gói không tải xuống từ hệ thống. Khu vực mới thì quét bằng robot.')
        const panel = await openUpload()
        pick(panel)
        fireEvent.submit(document.getElementById('upload-version-form')!)
        const alert = await panel.findByRole('alert')
        expect(alert).toHaveTextContent('Gói không tải xuống từ hệ thống. Khu vực mới thì quét bằng robot.')
        expect(alert).toHaveClass('text-[#b23e31]')
        expect(screen.getByRole('dialog', { name: mappingText.uploadVersionTitle })).toBeInTheDocument()
      })

      it('shows yellow warning with confirmation checkbox for PACKAGE_DIMENSION_MISMATCH (409), disables submit until ticked, and sends confirmDimensionMismatch', async () => {
        uploadReply = () => refused(409, 'PACKAGE_DIMENSION_MISMATCH', 'Khác kích thước phiên bản trước. Đúng khu vực?')
        const panel = await openUpload()
        pick(panel)
        fireEvent.submit(document.getElementById('upload-version-form')!)
        const alert = await panel.findByRole('alert')
        expect(alert).toHaveTextContent('Khác kích thước phiên bản trước. Đúng khu vực?')
        expect(alert).toHaveClass('bg-[#fff8e6]') // the warn tone of Notice
        const checkbox = within(alert).getByRole('checkbox', { name: 'Đúng khu vực, vẫn tải lên' })
        expect(checkbox).not.toBeChecked()
        const submitButton = panel.getByRole('button', { name: mappingText.uploadAction })
        expect(submitButton).toBeDisabled()

        fireEvent.click(checkbox)
        expect(checkbox).toBeChecked()
        expect(submitButton).toBeEnabled()

        uploadReply = () => ok(mapScanUnchecked.map)
        fireEvent.submit(document.getElementById('upload-version-form')!)
        await waitFor(() => expect(screen.queryByRole('dialog', { name: mappingText.uploadVersionTitle })).not.toBeInTheDocument())
        const uploadCalls = posted.filter(item => item.path === '/api/technical/map-versions')
        expect(uploadCalls).toHaveLength(2)
        expect((uploadCalls[1].body as FormData).get('confirmDimensionMismatch')).toBe('true')
      })
    })

    it('lists the scans still running with a link back to each', async () => {
      sessions = [session(), session({ id: 'scan-0', state: 'FAILED', endReason: 'SAVE_FAILED', endedAt: '2026-12-09T02:00:00Z' })]
      renderAt('/technical/maps')
      const active = within(await screen.findByRole('region', { name: mappingText.activeSessions }))
      expect(active.getAllByRole('link', { name: mappingText.openSession }).map(link => link.getAttribute('href'))).toEqual(['/technical/maps/scans/scan-1'])
    })
  })

  describe('the session screen', () => {
    it('shows the map being built through the signed-in client, the time spent, the robot, the area and the exact guide', async () => {
      renderAt('/technical/maps/scans/scan-1')
      const map = await screen.findByRole('img', { name: mappingText.previewAlt('Tầng 6 thử') })
      const image = map.querySelector('image') as SVGImageElement
      await waitFor(() => expect(image.getAttribute('href')).toMatch(/^blob:preview-/))
      expect(previewCalls).toBe(1)
      const panel = within(screen.getByRole('region', { name: 'Phiên quét' }))
      expect(panel.getByText(/^2 phút \d+ giây$/)).toBeInTheDocument()
      expect(panel.getByText('Lái robot bằng teleop trên MiniPC. Bấm Kết thúc khi đã đi hết khu vực.')).toBeInTheDocument()
      // "Đang quét · ảnh mới … trước" already dates the picture, so the clock time under the panel is not printed twice.
      expect(panel.getByText(/^Đang quét · ảnh mới /)).toBeInTheDocument()
      expect(panel.queryByText(/Ảnh mới nhất lúc/)).not.toBeInTheDocument()
      // The robot's grey picture is repainted in the page's colours by the panel's own SVG filter.
      expect(image).toHaveStyle({ filter: 'url(#scan-map-palette)' })
      expect(document.getElementById('scan-map-palette')?.tagName.toLowerCase()).toBe('filter')
      const title = screen.getByRole('heading', { level: 1 })
      expect(title).toHaveTextContent('Quét bản đồ Tầng 6 thử')
      // Robot, area and who started it, each named once under the title (no "Robot Robot 5").
      const header = title.closest('header') as HTMLElement
      expect(header.querySelector('[data-meta="Robot"]')).toHaveTextContent(/^Robot 5amr_05$/)
      expect(header.querySelector('[data-meta="Khu vực"]')).toHaveTextContent(/^Khu vực Tầng 6 thửtang-6-thu$/)
      expect(header.querySelector('[data-meta="Bắt đầu"]')).toHaveTextContent(/ bởi Thành$/)
      expect(header).not.toHaveTextContent(/Robot Robot/)
      // A new frame (the polled session names it) is fetched again and the old object URL is freed.
      current = session({ lastPreviewAt: '2026-12-09T03:01:05Z' })
      await waitFor(() => expect(previewCalls).toBe(2), { timeout: 5000 })
      await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled())
    }, 10_000)

    const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
    const sessionPanel = () => within(screen.getByRole('region', { name: 'Phiên quét' }))
    /** Each scan stage's state in the right-hand column, in order. */
    const stepStates = async () => within(await screen.findByRole('list', { name: 'Các bước quét' })).getAllByRole('listitem').map(item => item.getAttribute('data-step'))
    /** The value printed beside a fact label in the session panel. */
    const fact = (label: string) => sessionPanel().getByText(label).nextElementSibling as HTMLElement

    it('counts "Đang chờ robot" from the start before the first picture, without a warning under a minute', async () => {
      previewMissing = true
      current = session({ robotMapRunning: false, lastPreviewAt: null, firstPreviewAt: null, startedAt: ago(20_000) })
      renderAt('/technical/maps/scans/scan-1')
      expect(await screen.findByRole('button', { name: mappingText.finish })).toBeDisabled()
      expect(screen.getByText(mappingText.finishNeedsStart)).toBeInTheDocument()
      expect(screen.getByText(mappingText.guide)).toBeInTheDocument()
      const waited = fact(mappingText.waitingForRobot)
      expect(waited).toHaveTextContent(/^2\d giây$/)
      // An old DTO with none of the new fields still gets a status line, the earlier way (never an empty line).
      expect(fact('Trạng thái')).toHaveTextContent(/^Đang chờ robot \(2\d giây\)$/)
      expect(waited).not.toHaveClass('text-amber-800')
      expect(sessionPanel().queryByText(mappingText.scanTime)).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      // The picture area is a short note saying it waits for the first picture, with no picture time beside it.
      expect(await screen.findAllByText(mappingText.waitingFirstImage)).toHaveLength(1)
      expect(screen.getByText(mappingText.waitingFirstImageDetail)).toBeInTheDocument()
      expect(screen.queryByRole('img', { name: mappingText.previewAlt('Tầng 6 thử') })).not.toBeInTheDocument()
      expect(screen.queryByText(/Ảnh mới nhất lúc/)).not.toBeInTheDocument()
      // The stage column: the robot has not taken the command yet, so the first stage spins and the rest wait.
      expect(await stepStates()).toEqual(['run', 'wait', 'wait', 'wait'])
    })

    it('turns the wait to the warning colour after a minute, with the one hint naming robot fleet status as code', async () => {
      previewMissing = true
      current = session({ robotMapRunning: true, lastPreviewAt: null, firstPreviewAt: null, startedAt: ago(61_000) })
      renderAt('/technical/maps/scans/scan-1')
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Chưa nhận ảnh từ robot sau 1 phút. Kiểm robot fleet status trên MiniPC hoặc Hủy phiên.')
      expect(within(alert).getByText('robot fleet status').tagName).toBe('CODE')
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      const waited = fact(mappingText.waitingForRobot)
      expect(waited).toHaveTextContent(/^1 phút( \d+ giây)?/)
      expect(waited).toHaveClass('text-amber-800')
    })

    it('counts "Thời gian đã quét" from the first picture and shows no waiting line once it came', async () => {
      current = session({ robotMapRunning: true, startedAt: ago(300_000), firstPreviewAt: ago(90_000) })
      renderAt('/technical/maps/scans/scan-1')
      expect(await screen.findByRole('img', { name: mappingText.previewAlt('Tầng 6 thử') })).toBeInTheDocument()
      expect(fact(mappingText.scanTime)).toHaveTextContent(/^1 phút 3\d giây$/)
      expect(sessionPanel().queryByText(mappingText.waitingForRobot)).not.toBeInTheDocument()
      expect(screen.queryByText(mappingText.waitingFirstImage)).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('reads a session without firstPreviewAt (server not updated yet) as still waiting, even with a lastPreviewAt', async () => {
      const { firstPreviewAt: _omitted, ...legacy } = session({ startedAt: ago(30_000) })
      void _omitted
      current = legacy
      renderAt('/technical/maps/scans/scan-1')
      expect(await screen.findByText(mappingText.waitingForRobot)).toBeInTheDocument()
      expect(fact(mappingText.waitingForRobot)).toHaveTextContent(/^3\d giây$/)
      expect(sessionPanel().queryByText(mappingText.scanTime)).not.toBeInTheDocument()
    })

    it('replaces the wait warning with one status line: "Chờ MiniPC nhận lệnh (N giây)", turning to a warning with the command after 60 s', async () => {
      previewMissing = true
      current = session({ robotMapRunning: false, lastPreviewAt: null, firstPreviewAt: null, startedAt: ago(75_000), lastPollAt: ago(2_000),
        startCommand: { status: 'PENDING', failureReason: null, updatedAt: ago(75_000) }, stopCommand: null })
      renderAt('/technical/maps/scans/scan-1')
      const status = await waitFor(() => fact('Trạng thái'))
      expect(status).toHaveTextContent(/^Chờ MiniPC nhận lệnh \(7\d giây\)/)
      const alert = within(status).getByRole('alert')
      expect(alert).toHaveTextContent('Kiểm robot fleet status trên MiniPC.')
      expect(within(alert).getByText('robot fleet status').tagName).toBe('CODE')
      // One hint only: the older "after a minute" box stays away when the status line speaks.
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(fact(mappingText.waitingForRobot)).toHaveTextContent(/^1 phút 1\d giây$/)
    })

    it('prints the picture\'s clock time when the status line says something other than "Đang quét"', async () => {
      current = session({ startedAt: ago(300_000), firstPreviewAt: ago(120_000), lastPreviewAt: '2026-12-09T03:01:02Z', lastMapChangeAt: ago(45_000), lastPollAt: ago(1_000),
        startCommand: { status: 'ACCEPTED', failureReason: null, updatedAt: ago(290_000) }, stopCommand: null })
      renderAt('/technical/maps/scans/scan-1')
      const panel = within(await screen.findByRole('region', { name: 'Phiên quét' }))
      expect(await panel.findByText(/^Robot đứng yên quá 30 giây/)).toBeInTheDocument()
      expect(await panel.findByText(mappingText.lastPreview(formatTime('2026-12-09T03:01:02Z')))).toBeInTheDocument()
    })

    it('reads "Đang quét · ảnh mới … · đã quét X m²" and draws the robot on the picture from robotPose', async () => {
      current = session({ startedAt: ago(300_000), firstPreviewAt: ago(90_000), lastPreviewAt: ago(3_000), lastMapChangeAt: ago(2_000), lastPollAt: ago(1_000),
        startCommand: { status: 'ACCEPTED', failureReason: null, updatedAt: ago(290_000) }, stopCommand: null, knownCells: 40_000, resolution: 0.05,
        robotPose: { x: 1, y: 1, yaw: Math.PI / 2 }, previewImage: { width: 100, height: 50, capturedAt: ago(3_000), gridWidth: 100, gridHeight: 50, originX: 0, originY: 0, cellsPerPixel: 1 } })
      renderAt('/technical/maps/scans/scan-1')
      const status = await waitFor(() => fact('Trạng thái'))
      expect(status).toHaveTextContent(/^Đang quét · ảnh mới [3-4] giây trước · đã quét 100 m²$/)
      expect(fact(mappingText.scanTime)).toHaveTextContent(/^1 phút 3\d giây$/)
      // x 1 m, y 1 m at 5 cm a pixel on a 50 px tall picture: 20 px right, 30 px down (picture y points down).
      const marker = within(await screen.findByTestId('robot-pose')).getByTestId('robot-mark')
      expect(marker).toHaveAttribute('transform', 'translate(20 30)')
      expect(marker.querySelector('g')).toHaveAttribute('transform', 'rotate(-90)')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      // Command taken and first picture in (3 min 30 s after the start), the scan itself is the running stage.
      expect(await stepStates()).toEqual(['done', 'done', 'run', 'wait'])
      expect(within(screen.getByRole('list', { name: 'Các bước quét' })).getAllByRole('listitem')[1]).toHaveTextContent(/sau 3 phút 30 giây$/)
    })

    it('opens the Robot page Bản đồ dialog from ?robot=<code>&mapVersion=<id>, listing every area and warning on a same-area change', async () => {
      mapVersions = [mapA, mapScanUnchecked, mapScanOldChecked]
      robots = [{ ...assigned, lastPollAt: new Date().toISOString(), mappingStart: { allowed: true, reasonCode: null }, assignedMapVersionId: 'map-old', assignedAreaName: 'Tầng 6 thử', assignedVersionNumber: 1, assignedMapKey: 'tang-6-thu-v1' }]
      renderAt('/technical/robots?robot=amr_06&mapVersion=map-new')
      const modal = within(await screen.findByRole('dialog', { name: 'Bản đồ của amr_06' }))
      await waitFor(() => expect(modal.getByRole('combobox', { name: 'Phiên bản bản đồ' })).toHaveDisplayValue(/^Phiên bản 2/))
      expect(assignOptionIn(modal.getByRole('combobox', { name: 'Phiên bản bản đồ' }), /^Phiên bản 1.*đang gán/)).toBeInTheDocument()
      expect(modal.getByRole('combobox', { name: 'Khu vực' })).toHaveDisplayValue(/^Tầng 6 thử/)
      expect(assignOptionIn(modal.getByRole('combobox', { name: 'Khu vực' }), /^Sảnh A/)).toBeEnabled()
      expect(modal.getByText('POI và tuyến trên v1 sẽ cần xem lại.')).toBeInTheDocument()
      chooseAssignIn(modal, 'Phiên bản bản đồ', /^Phiên bản 1/)
      expect(modal.queryByText('POI và tuyến trên v1 sẽ cần xem lại.')).not.toBeInTheDocument()
    })

    it('Kết thúc sends stop, shows saving, then shows the new version (chưa kiểm) with Gán robot, Xem phiên bản and Về Bản đồ', async () => {
      mapVersions = [mapScanUnchecked, mapScanOldChecked]
      renderAt('/technical/maps/scans/scan-1')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.finish }))
      // The badge and the label over the dimmed map both say it; the bar under the map says what the robot does.
      expect(await screen.findAllByText(mappingText.saving)).toHaveLength(2)
      expect(screen.getByText(mappingText.savingDetail)).toBeInTheDocument()
      expect(screen.queryByTestId('robot-pose')).not.toBeInTheDocument()
      expect(posted.map(item => item.path)).toEqual(['/api/technical/mapping-sessions/scan-1/stop'])
      current = session({ state: 'COMPLETED', endedAt: new Date().toISOString(), resultMapVersionId: 'map-new', resultVersionNumber: 2, robotMapRunning: false })
      const result = within(await screen.findByRole('region', { name: 'Kết quả phiên quét' }, { timeout: 5000 }))
      expect(result.getByRole('heading', { level: 2 })).toHaveTextContent('Đã tạo phiên bản v2 cho Tầng 6 thử')
      expect(result.getByText(mappingText.doneNext)).toBeInTheDocument()
      expect(result.getByText(mappingText.versionFact).nextElementSibling).toHaveTextContent('v2 · chưa kiểm')
      // "Xem phiên bản v2" used to leave for /technical/maps?map=map-new; it now opens the version over this page so the
      // scan's flow does not jump to another screen (owner's request), with the map, its facts and the next steps.
      expect(result.queryByRole('link', { name: 'Xem phiên bản v2' })).not.toBeInTheDocument()
      fireEvent.click(result.getByRole('button', { name: 'Xem phiên bản v2' }))
      const version = within(screen.getByRole('dialog', { name: 'Xem phiên bản v2' }))
      expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps/scans/scan-1')
      expect(version.getByRole('img', { name: 'Bản đồ Tầng 6 thử · v2 (phóng to)' })).toHaveAttribute('src', 'data:image/png;base64,map-new')
      expect(await version.findByText('tang-6-v2.zip')).toBeInTheDocument()
      expect(version.getByText('Chưa kiểm triển khai')).toBeInTheDocument()
      expect(version.getByText('10×10 · 0.05 m/ô')).toBeInTheDocument()
      expect(version.getByRole('button', { name: mapText.downloadToEdit })).toBeInTheDocument()
      fireEvent.click(version.getAllByRole('button', { name: 'Đóng' }).at(-1)!)
      expect(screen.queryByRole('dialog', { name: 'Xem phiên bản v2' })).not.toBeInTheDocument()
      expect(result.getByRole('link', { name: mappingText.backToMaps })).toHaveAttribute('href', '/technical/maps')
      expect(screen.queryByRole('region', { name: 'Phiên quét' })).not.toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Bản đồ đã lưu' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Bản đồ Tầng 6 thử · v2' })).toHaveAttribute('src', 'data:image/png;base64,map-new')
      expect(screen.queryByText(mappingText.noImageAfterEnd)).not.toBeInTheDocument()
      expect(screen.queryByText(/Ảnh mới nhất lúc/)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: mappingText.finish })).not.toBeInTheDocument()

      // Rule C3: "Gán robot" opens the RobotMapAssignmentModal in-place without changing URL.
      fireEvent.click(screen.getByRole('button', { name: 'Gán robot' }))
      const modal = within(await screen.findByRole('dialog', { name: 'Gán bản đồ cho robot' }))
      expect(modal.getByText(/Có thể gán trước khi bản đồ có kiểm tra triển khai đạt, nhưng robot chỉ sẵn sàng nhận Tour khi đã kiểm tra triển khai đạt trên đúng phiên bản này\./)).toBeInTheDocument()
      await waitFor(() => expect(modal.getByRole('combobox', { name: 'Phiên bản bản đồ' })).toHaveDisplayValue(/^Phiên bản 2.*mới nhất.*chưa kiểm/i))
      expect(assignOptionIn(modal.getByRole('combobox', { name: 'Phiên bản bản đồ' }), /^Phiên bản 1.*đã kiểm · amr_03/i)).toBeInTheDocument()
    }, 10_000)

    it('shows "Bản đồ đã lưu" with the saved version image when opening a COMPLETED session even if /preview returns 404', async () => {
      previewMissing = true
      current = session({ state: 'COMPLETED', endedAt: new Date().toISOString(), resultMapVersionId: 'map-new', resultVersionNumber: 2, robotMapRunning: false })
      renderAt('/technical/maps/scans/scan-1')
      expect(await screen.findByRole('heading', { level: 2, name: 'Đã tạo phiên bản v2 cho Tầng 6 thử' })).toBeInTheDocument()
      expect(screen.getByRole('region', { name: 'Bản đồ đã lưu' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Bản đồ đang dựng' })).not.toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Bản đồ Tầng 6 thử · v2' })).toHaveAttribute('src', 'data:image/png;base64,map-new')
      expect(screen.queryByText(mappingText.noPreview)).not.toBeInTheDocument()
      expect(screen.queryByText(mappingText.noImageAfterEnd)).not.toBeInTheDocument()
      expect(previewCalls).toBe(0)
      expect(rasterCalls).toContain('map-new')
      // The stage column keeps its place and only completes, with the saved version on its last stage.
      expect(await stepStates()).toEqual(['done', 'done', 'done', 'done'])
      expect(within(screen.getByRole('list', { name: 'Các bước quét' })).getAllByRole('listitem')[3]).toHaveTextContent(/v2$/)
    })

    it('when the new version replaced an unchecked one the robot already loads, the next step is its deployment check, also from the version popup', async () => {
      mapVersions = [mapScanUnchecked]
      current = session({ state: 'COMPLETED', endedAt: new Date().toISOString(), resultMapVersionId: 'map-new', resultVersionNumber: 2, robotMapRunning: false,
        reassignRobotAfterSave: true, reassignedRobotCode: 'amr_05', replacedVersionNumber: 1 })
      renderAt('/technical/maps/scans/scan-1')
      const result = within(await screen.findByRole('region', { name: 'Kết quả phiên quét' }))
      expect(result.getByText('v2 đã thay v1 (chưa kiểm). amr_05 đang nạp v2.')).toBeInTheDocument()
      expect(result.queryByRole('button', { name: 'Gán robot' })).not.toBeInTheDocument()
      fireEvent.click(result.getByRole('button', { name: 'Xem phiên bản v2' }))
      const version = within(screen.getByRole('dialog', { name: 'Xem phiên bản v2' }))
      fireEvent.click(version.getByRole('button', { name: 'Kiểm tra triển khai' }))
      expect(screen.queryByRole('dialog', { name: 'Xem phiên bản v2' })).not.toBeInTheDocument()
      expect(await screen.findByRole('dialog', { name: 'Kiểm tra triển khai · amr_05' })).toBeInTheDocument()
      expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps/scans/scan-1')
    })

    it('when the scanning robot took its own new scan (nothing replaced), says so and leads to its deployment check', async () => {
      current = session({ state: 'COMPLETED', endedAt: new Date().toISOString(), resultMapVersionId: 'map-new', resultVersionNumber: 1, robotMapRunning: false,
        reassignRobotAfterSave: true, reassignedRobotCode: 'amr_05', replacedVersionNumber: null })
      renderAt('/technical/maps/scans/scan-1')
      const result = within(await screen.findByRole('region', { name: 'Kết quả phiên quét' }))
      expect(result.getByText('Đã gán v1 cho amr_05, robot đang nạp bản đồ. Kiểm tra triển khai trước khi dùng.')).toBeInTheDocument()
      expect(result.queryByRole('button', { name: 'Gán robot' })).not.toBeInTheDocument()
      fireEvent.click(result.getByRole('button', { name: 'Kiểm tra triển khai' }))
      expect(await screen.findByRole('dialog', { name: 'Kiểm tra triển khai · amr_05' })).toBeInTheDocument()
    })

    it('Hủy asks first, with a reason, then sends the cancel', async () => {
      renderAt('/technical/maps/scans/scan-1')
      fireEvent.click(await screen.findByRole('button', { name: mappingText.cancel }))
      const confirm = within(screen.getByRole('dialog', { name: mappingText.cancelTitle('Tầng 6 thử') }))
      expect(confirm.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument()
      expect(posted).toEqual([])
      fireEvent.change(confirm.getByRole('textbox'), { target: { value: 'Lái sai đường' } })
      fireEvent.click(confirm.getByRole('button', { name: mappingText.cancel }))
      await waitFor(() => expect(posted).toEqual([{ method: 'POST', path: '/api/technical/mapping-sessions/scan-1/cancel', body: { reason: 'Lái sai đường' } }]))
      const result = within(await screen.findByRole('region', { name: 'Kết quả phiên quét' }))
      expect(result.getByRole('heading', { level: 2 })).toHaveTextContent(mappingText.cancelled)
      // The server echoes the typed note as endNote.
      expect(result.getByText(/^Lý do: “Lái sai đường”\./)).toHaveTextContent(mappingText.noVersion)
      expect(result.getByText(mappingText.versionFact).nextElementSibling).toHaveTextContent(mappingText.versionNone)
      expect(result.getByRole('link', { name: mappingText.backToMaps })).toHaveAttribute('href', '/technical/maps')
      // Quét lại opens a new scan with the same robot and area.
      fireEvent.click(result.getByRole('button', { name: 'Quét lại khu vực Tầng 6 thử' }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/technical/maps?scan=1&scanRobot=robot-5&scanArea=tang-6-thu'))
    })

    it('shows a failed session\'s code and reason, and Quét lại opens a new scan on the same robot and area', async () => {
      current = session({ state: 'FAILED', endReason: 'UPLOAD_FAILED', endedAt: new Date().toISOString(), robotMapRunning: false })
      renderAt('/technical/maps/scans/scan-1')
      const alert = await screen.findByRole('alert')
      expect(within(alert).getByRole('heading', { level: 2 })).toHaveTextContent(mappingText.failed)
      expect(alert).toHaveTextContent('Robot không tải được gói bản đồ lên máy chủ.')
      expect(alert).toHaveTextContent(mappingText.noVersion)
      expect(alert).toHaveTextContent('Mã lỗi: UPLOAD_FAILED')
      expect(within(alert).getByText('UPLOAD_FAILED')).toHaveClass('font-mono')
      // The stage column stops where the scan ended: the pictures came, the scan never got saved.
      expect(await stepStates()).toEqual(['done', 'done', 'stopped', 'wait'])
      // A finished session never asks for its picture (the server dropped it) and prints no picture time.
      expect(previewCalls).toBe(0)
      expect(screen.queryByText(/Ảnh mới nhất lúc/)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Quét lại khu vực Tầng 6 thử' }))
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
