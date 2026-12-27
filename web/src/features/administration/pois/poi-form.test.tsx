import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManagePoiFormPage from '../../../routes/staff/manage/StaffManagePoiFormPage'
import StaffManagePoisPage from '../../../routes/staff/manage/StaffManagePoisPage'
import { useAuthStore } from '../../../stores/auth-store'
import { useToastStore } from '../../../components/ui/toast-store'
import { clickAt, installSvgLayout } from '../../maps/raster/picker-test-support'
import { parseVersionedMapPackage } from '../../maps/raster/versioned-package'

const rasterPngBlob = vi.hoisted(() => vi.fn(async () => new Blob(['preview'], { type: 'image/png' })))
vi.mock('../../maps/raster/versioned-package', () => ({
  parseVersionedMapPackage: vi.fn(async () => ({ width: 2, height: 2, resolution: 0.5, origin: [10, 20, 0], frameId: 'map', imageSha256: 'b'.repeat(64), sourceYaml: 'image: map.pgm', pixels: new Uint8ClampedArray(16) })),
  rasterPngBlob,
}))
vi.mock('../../maps/raster/load-map-image', () => ({ loadMapImage: vi.fn(async () => ({ pixels: null })) }))

const map = { id: 'map-v1', areaKey: 'library', areaName: 'Library', versionNumber: 1, mapKey: 'library-v1', packageFileName: 'library.zip', packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm', imageWidth: 2, imageHeight: 2, resolution: 0.5, originX: 10, originY: 20, originYaw: 0, negate: false, occupiedThreshold: 0.65, freeThreshold: 0.25, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-27T10:00:00Z' }
// ADR-0066: the robot assigned to the map and its readiness there, which the form reads instead of currentlyDeployedOn.
function running(robotCode: string, state: 'READY' | 'NOT_READY') {
  return { id: `robot-${robotCode}`, robotCode, displayName: null, readiness: { state, reasonCode: state === 'READY' ? null : 'ROBOT_DEPLOYMENT_CHECK_REQUIRED', reason: null,
    mapVersionId: 'map-v1', mapLabel: 'Library · v1', deploymentCheckedAt: null, reportingOnAssignedMap: true } }
}
const eligibleMap = { map, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: { id: 'check-1', mapVersionId: map.id, robotCode: 'amr-01', packageSha256: map.packageSha256, localizationPassed: true, displayPassed: true, passed: true, evidenceNote: 'Simulated test evidence', checkedAt: '2026-10-27T10:00:00Z' }, currentlyDeployedOn: [{ robotCode: 'amr-01', checkedAt: '2026-10-27T10:00:00Z' }], runningRobot: running('amr-01', 'READY') }
const NativeURL = URL
const proposal = { id: 'proposal-1', currentRevision: 1, rowVersion: 'AQIDBAUGBwg=', revision: { id: 'revision-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'library-v1', name: 'Library entry', purpose: 'Entrance', description: null, x: 10.25, y: 20.75, yaw: 0, cameraPreset: 'FRONT', createdAt: '2026-10-27T10:00:00Z', isSubmitted: false, submittedAt: null, navigationStatus: 'NOT_CHECKED', verificationSourceRevisionId: null } }
const response = (data: unknown, status = 200) => new Response(JSON.stringify({ success: status < 400, message: 'OK', data, errors: null }), { status, headers: { 'Content-Type': 'application/json' } })
const noReadyRobot = 'Chưa có robot sẵn sàng trên bản đồ này. POI gửi đi sẽ chờ tới khi Kỹ thuật gán và kiểm tra robot.'
let requests: Array<{ url: URL; init?: RequestInit }> = []
let mapItem: object = eligibleMap
/** What GET /api/staff/poi-proposals lists: the points already placed, drawn on the form's map. */
let listed: unknown = null
let restoreLayout: () => void

/** ADR-0079: a new POI is saved with its narration, written in the inspector's "Thuyết minh" tab. */
const writeNarration = (text = 'Đây là thư viện.') => fireEvent.change(screen.getByLabelText('Lời thuyết minh'), { target: { value: text } })

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/staff/manage/pois" element={<StaffManagePoisPage />} />
    <Route path="/staff/manage/pois/new" element={<StaffManagePoiFormPage />} />
    <Route path="/staff/manage/pois/:poiId" element={<StaffManagePoiFormPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
}

async function openCamera() {
  fireEvent.click(await screen.findByRole('tab', { name: 'Camera' }))
  return screen.findByRole('radiogroup', { name: 'Hoạt động đầu camera VR khi robot tới điểm' })
}

describe('Staff versioned POI workflow', () => {
  beforeEach(() => {
    restoreLayout = installSvgLayout()
    requests = []
    mapItem = eligibleMap
    listed = null
    useAuthStore.setState({ accessToken: 'staff-token', isAuthenticated: true, isAuthReady: true, user: { userId: 'staff-1', username: 'staff', role: 'Staff' } })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([mapItem])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals' && init?.method === 'POST') return response(proposal)
      if (url.pathname === '/api/staff/poi-proposals') return response(listed)
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/submit') return response({ ...proposal, revision: { ...proposal.revision, isSubmitted: true, submittedAt: '2026-10-27T10:02:00Z' } })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, revision: { ...proposal.revision, isSubmitted: true, submittedAt: '2026-10-27T10:02:00Z', navigationStatus: 'FAIL' } })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [{ ...proposal.revision, navigationStatus: 'FAIL', isSubmitted: true }], verificationRecords: [{ id: 'check-1', proposalId: 'proposal-1', proposalRevisionId: 'revision-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'library-v1', robotCode: 'amr-01', resultCode: 'FAIL', reached: false, stopped: true, localizationPassed: true, cameraPresetConfirmed: true, reason: 'POI chưa tới được', evidenceNote: 'Backend simulated verification evidence', checkedAt: '2026-10-27T10:03:00Z' }] })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/draft' && init?.method === 'PUT') return response({ ...proposal, currentRevision: 2, rowVersion: 'CAcGBQQDAgE=', revision: { ...proposal.revision, id: 'revision-2', revisionNumber: 2, name: 'Library updated', navigationStatus: 'NOT_CHECKED' } })
      return response(null)
    }))
    class TestURL extends NativeURL {}
    Object.defineProperties(TestURL, { createObjectURL: { value: vi.fn(() => 'blob:map-preview') }, revokeObjectURL: { value: vi.fn() } })
    vi.stubGlobal('URL', TestURL)
  })
  afterEach(() => { restoreLayout(); vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  it('loads the selected map package, converts a picked cell to world coordinates and creates/submits a proposal', async () => {
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    expect(screen.getByText('Robot đang dùng: amr-01')).toBeInTheDocument()
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    clickAt(svg, 0.5, 0.5)
    clickAt(svg, 1.5, 0.5)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận vị trí' }))
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration('  Đây là lối vào thư viện.  ')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/submit')).toBe(true))
    const create = requests.find(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')!
    const body = JSON.parse(String(create.init?.body))
    expect(body.draft).toMatchObject({ mapVersionId: 'map-v1', x: 10.25, y: 20.75, yaw: 0, name: 'Library entry' })
    expect(body.draft).not.toHaveProperty('narrationText')
    expect(body.draft).not.toHaveProperty('fallbackVideoUrl')
    // ADR-0079: the narration goes beside the draft, trimmed, and becomes the POI's narration draft 1.
    expect(body.narration).toEqual({ narrationText: 'Đây là lối vào thư viện.' })
    expect(body.requestId).toBeTruthy()
    const submit = requests.find(r => r.url.pathname.endsWith('/submit'))!
    expect(JSON.parse(String(submit.init?.body))).toMatchObject({ expectedRevisionNumber: 1, expectedRowVersion: proposal.rowVersion })
    expect(requests.some(r => r.url.pathname === '/api/maps/versions/map-v1/package')).toBe(true)
  })

  it('does not save while a temporary point on the map is still unconfirmed', async () => {
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    clickAt(svg, 0.5, 0.5)
    clickAt(svg, 1.5, 0.5)
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration()
    // A typed pose is complete, so only the temporary point holds the save back.
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    expect(await screen.findByText('Còn điểm tạm trên bản đồ chưa xác nhận. Bấm "Xác nhận vị trí" hoặc "Bỏ điểm tạm" trước khi lưu.')).toBeInTheDocument()
    expect(requests.some(r => r.init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ điểm tạm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')).toBe(true))
  })

  it('draws the points already on the map, refuses a point inside its circle and warns before naming one twice', async () => {
    listed = [
      { ...proposal, id: 'poi-hall', revision: { ...proposal.revision, name: 'Library hall' } },
      { ...proposal, id: 'poi-desk', retiredAt: '2026-11-01T00:00:00Z', revision: { ...proposal.revision, name: 'Old desk', x: 10.75, y: 20.25 } },
      { ...proposal, id: 'poi-far', revision: { ...proposal.revision, mapVersionId: 'map-v2', mapKey: 'library-v2', name: 'Other map' } },
    ]
    mapItem = { ...eligibleMap, routeMinStopSeparationMeters: 1 }
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    // Numbered like the POI page; a retired point and another map's points are not in the way.
    expect(await screen.findByLabelText('1. Library hall')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Old desk/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Other map/)).not.toBeInTheDocument()
    expect(screen.getByText('Số: điểm đã có trên bản đồ, vòng nét đứt: cách tối thiểu 1 m')).toBeInTheDocument()

    // ADR-0084: a click on the existing point is refused and places nothing.
    clickAt(svg, 0.5, 0.5)
    expect(screen.getByRole('alert')).toHaveTextContent('Điểm quá gần POI "Library hall" (cách 0,00 m). Các POI trên cùng bản đồ phải cách nhau ít nhất 1,00 m.')
    expect(screen.getByText('Vị trí chưa đặt')).toBeInTheDocument()
    expect(screen.queryByText(/cùng tên/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: '  library HALL ' } })
    expect(screen.getByText('Bản đồ này đã có điểm 1 cùng tên. Đặt tên khác để dễ phân biệt.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library hall 2' } })
    expect(screen.queryByText(/cùng tên/)).not.toBeInTheDocument()
  })

  it('disables both saves while typed coordinates fall inside the circle of another POI, and sends nothing (ADR-0084)', async () => {
    listed = [{ ...proposal, id: 'poi-hall', revision: { ...proposal.revision, name: 'Library hall' } }]
    mapItem = { ...eligibleMap, routeMinStopSeparationMeters: 1 }
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    await screen.findByLabelText('1. Library hall')
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.75' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.25' } })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library desk' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Desk' } })
    writeNarration()

    expect(screen.getByText(/^Điểm quá gần POI "Library hall" \(cách 0,71 m\)\. Các POI trên cùng bản đồ phải cách nhau ít nhất 1,00 m\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toBeDisabled()
    expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')).toBe(false)
  })

  it('keeps the old note, not the block, when an edit keeps a position saved before the rule', async () => {
    listed = [proposal, { ...proposal, id: 'poi-hall', revision: { ...proposal.revision, name: 'Library hall', x: 10.75, y: 20.75 } }]
    mapItem = { ...eligibleMap, routeMinStopSeparationMeters: 1 }
    renderAt('/staff/manage/pois/proposal-1')
    fireEvent.change(await screen.findByLabelText('Mục đích'), { target: { value: 'Mục đích mới' } })
    expect(await screen.findByText(/^Gần điểm 2\. Library hall, cách 0,5 m/)).toBeInTheDocument()
    expect(screen.queryByText(/^Điểm quá gần POI/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled()
  })

  it('leaves the edited point itself out of the points it could collide with', async () => {
    listed = [proposal, { ...proposal, id: 'poi-hall', revision: { ...proposal.revision, name: 'Library hall', x: 10.75, y: 20.25 } }]
    mapItem = { ...eligibleMap, routeMinStopSeparationMeters: 0.1 }
    renderAt('/staff/manage/pois/proposal-1')
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    expect(await screen.findByLabelText('2. Library hall')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^1\. /)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Gần điểm/)).not.toBeInTheDocument()
  })

  it('does not warn that a POI just created is near itself while it is still being sent', async () => {
    mapItem = { ...eligibleMap, routeMinStopSeparationMeters: 1 }
    let releaseSubmit!: () => void
    const held = new Promise<void>(resolve => { releaseSubmit = resolve })
    const base = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost')
      // Once created, the list holds the new POI while the page is still on /new.
      if (url.pathname === '/api/staff/poi-proposals' && init?.method === 'POST') listed = [proposal]
      if (url.pathname.endsWith('/submit')) await held
      return base(input, init)
    }))
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    clickAt(svg, 0.5, 0.5)
    clickAt(svg, 1.5, 0.5)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận vị trí' }))
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' }))
    await waitFor(() => expect(requests.filter(r => r.url.pathname === '/api/staff/poi-proposals' && !r.init?.method).length).toBeGreaterThan(1))
    await screen.findByLabelText('1. Library entry').catch(() => null)
    expect(screen.queryByText(/^Gần điểm/)).not.toBeInTheDocument()
    expect(screen.queryByText('Lưu sẽ tạo phiên bản mới, chưa gửi kiểm.')).not.toBeInTheDocument()
    releaseSubmit()
    await waitFor(() => expect(requests.some(r => r.url.pathname.endsWith('/submit'))).toBe(true))
  })

  it('keeps the full selected map label available when its displayed name is shortened', async () => {
    const areaName = 'Khuôn viên chính Trường Đại học Công nghệ Thành phố Hồ Chí Minh'
    const mapKey = 'campus-main-v1-khu-vuc-thu-vien-va-phong-nghien-cuu'
    mapItem = { ...eligibleMap, map: { ...map, areaName, mapKey } }
    renderAt('/staff/manage/pois/new')
    const select = await screen.findByLabelText('Bản đồ')
    fireEvent.change(select, { target: { value: 'map-v1' } })
    expect(select).toHaveAttribute('title', `${areaName} · ${mapKey}`)
    expect(within(select).getByRole('option', { name: `${areaName} · ${mapKey}` })).toBeInTheDocument()
    fireEvent.change(select, { target: { value: '' } })
    expect(select).toHaveAttribute('title', 'Chọn bản đồ')
  })

  it('rounds a heading typed in degrees to the stored radian precision, so the POI saves', async () => {
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    clickAt(svg, 0.5, 0.5)
    clickAt(svg, 1.5, 0.5)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận vị trí' }))
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.123456' } })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '93' } })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')).toBe(true))
    const create = requests.find(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')!
    const { draft } = JSON.parse(String(create.init?.body))
    expect(draft.yaw).toBe(1.623156)
    expect(draft.x).toBe(10.1235)
  })

  it('keeps the map visible while switching the inspector and preserves both drafts', async () => {
    renderAt('/staff/manage/pois/new')
    await screen.findByLabelText('Bản đồ')
    const mapRegion = screen.getByRole('region', { name: 'Vị trí và hướng robot' })
    const content = screen.getByRole('complementary', { name: 'Nội dung điểm' })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Sảnh thư viện' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Giới thiệu khu tự học' } })
    const camera = await openCamera()
    expect(mapRegion).toBeVisible()
    expect(camera).toBeVisible()
    expect(mapRegion).not.toContainElement(camera)
    expect(content).not.toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: /Góc tùy chỉnh/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Trái 45°' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Thông tin điểm' }))
    expect(screen.getByLabelText('Tên POI')).toHaveValue('Sảnh thư viện')
    expect(screen.getByLabelText('Mục đích')).toHaveValue('Giới thiệu khu tự học')
    expect(content).toBeVisible()
    expect(content).not.toContainElement(camera)
    await openCamera()
    expect(screen.getByRole('spinbutton', { name: /^PAN/ })).toHaveValue(45)
    // Narration still has its own versioned section, not a field sent in this form.
    expect(screen.queryByLabelText('Nội dung thuyết minh')).not.toBeInTheDocument()
    expect(screen.queryByText(/Video dự phòng/)).not.toBeInTheDocument()
  })

  it('opens the camera inspector from its URL and supports keyboard tab navigation', async () => {
    renderAt('/staff/manage/pois/proposal-1?panel=camera')
    expect(await screen.findByRole('radiogroup', { name: 'Hoạt động đầu camera VR khi robot tới điểm' })).toBeVisible()
    const cameraTab = screen.getByRole('tab', { name: 'Camera' })
    expect(cameraTab).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(cameraTab, { key: 'ArrowLeft' })
    const infoTab = screen.getByRole('tab', { name: 'Thông tin điểm' })
    expect(infoTab).toHaveAttribute('aria-selected', 'true')
    expect(infoTab).toHaveFocus()
    expect(screen.getByLabelText('Tên POI')).toBeVisible()
  })

  it('reveals an invalid field in the hidden inspector before native form validation focuses it', async () => {
    renderAt('/staff/manage/pois/new?panel=camera')
    await screen.findByRole('radiogroup', { name: 'Hoạt động đầu camera VR khi robot tới điểm' })
    const name = screen.getByLabelText('Tên POI')
    expect(name).not.toBeVisible()
    fireEvent.invalid(name)
    await waitFor(() => expect(name).toBeVisible())
    await waitFor(() => expect(name).toHaveFocus())
    expect(requests.some(r => r.init?.method === 'POST')).toBe(false)
  })

  it('refuses a map click too close to the map edge, and shows the clearance message and keeps every save off for a typed one', async () => {
    mapItem = { ...eligibleMap, poiClearanceMeters: 0.3 }
    // Every cell free: only the 0,30 m reach past the 1 m map edge is in the way.
    vi.mocked(parseVersionedMapPackage).mockResolvedValueOnce({ width: 2, height: 2, resolution: 0.5, origin: [10, 20, 0], frameId: 'map',
      imageSha256: 'b'.repeat(64), sourceYaml: 'image: map.pgm', pixels: new Uint8ClampedArray(16).fill(255) } as never)
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    // The map refuses the click the server would refuse, so nothing is placed.
    clickAt(svg, 0.5, 0.5)
    expect(screen.getAllByRole('alert').map(alert => alert.textContent)).toContain('Điểm quá sát vật cản (cần trống bán kính 0,30 m).')
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    // Typed numbers still reach the form, which keeps the server's refusal on the saves.
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration()

    // The server refuses this pose, so the warning is a block: both saves stay off and point at it.
    expect(await screen.findByText(/^Điểm quá sát vật cản \(cần trống bán kính 0,30 m\)\. Chưa lưu được/, { selector: '#poi-too-close span' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toHaveAttribute('aria-describedby', 'poi-too-close')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' }))
    expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')).toBe(false)
  })

  it('keeps every save off while the pose sits on an occupied cell', async () => {
    // Every cell opaque black: occupied, which the server refuses for any POI position.
    vi.mocked(parseVersionedMapPackage).mockResolvedValueOnce({ width: 2, height: 2, resolution: 0.5, origin: [10, 20, 0], frameId: 'map',
      imageSha256: 'b'.repeat(64), sourceYaml: 'image: map.pgm', pixels: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]) } as never)
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
    clickAt(svg, 0.5, 0.5)
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    writeNarration()

    expect(await screen.findByText(/^Điểm nằm trên ô có vật cản\. Chưa lưu được/, { selector: '#poi-too-close span' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toBeDisabled()
  })

  it('lets a content edit through when the pose is kept from the current revision', async () => {
    mapItem = { ...eligibleMap, poiClearanceMeters: 0.3 }
    renderAt('/staff/manage/pois/proposal-1')
    fireEvent.change(await screen.findByLabelText('Mục đích'), { target: { value: 'Mục đích mới' } })
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))

    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/draft')).toBe(true))
  })

  it('asks Staff to choose again when a revision holds an older camera value', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new NativeURL(String(input), 'http://localhost')
      if (url.pathname === '/api/maps/versions') return response([eligibleMap])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, revision: { ...proposal.revision, cameraPreset: 'HEAD_LEFT' } })
      return response(null)
    }))
    renderAt('/staff/manage/pois/proposal-1')

    const camera = await openCamera()
    expect(screen.getByText('Hướng cũ HEAD_LEFT, cần chọn lại.')).toBeInTheDocument()
    expect(within(camera).getAllByRole('radio').some(radio => (radio as HTMLInputElement).checked)).toBe(false)
    expect(screen.getByText('Chọn lại hoạt động để xem mô phỏng.')).toBeInTheDocument()
  })

  it('shows a stored LEFT as the custom angle 90° left, and editing it saves a custom angle', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([eligibleMap])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, revision: { ...proposal.revision, cameraPreset: 'LEFT' } })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/draft') return response(proposal)
      return response(null)
    }))
    renderAt('/staff/manage/pois/proposal-1')

    await openCamera()
    expect(screen.getByRole('radio', { name: /Góc tùy chỉnh/ })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Trái 90°' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('spinbutton', { name: /^PAN/ })).toHaveValue(90)
    fireEvent.change(screen.getByRole('spinbutton', { name: /^PAN/ }), { target: { value: '60' } })
    expect(screen.getByRole('button', { name: 'Trái 90°' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/draft')).toBe(true))
    const save = requests.find(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/draft')!
    expect(JSON.parse(String(save.init?.body)).draft.cameraPreset).toBe('ANGLE:60,0')
  })

  it('blocks creating a POI from the list until a map has passed its technical check', async () => {
    const pendingMap = { ...eligibleMap, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new NativeURL(String(input), 'http://localhost')
      if (url.pathname === '/api/maps/versions') return response([pendingMap])
      if (url.pathname === '/api/staff/poi-proposals') return response([])
      return response(null)
    }))

    renderAt('/staff/manage/pois')
    expect(await screen.findByText('Chưa thể tạo điểm tham quan')).toBeInTheDocument()
    expect(screen.getByText('Library · library-v1')).toBeInTheDocument()
    expect(screen.getByText('Chưa kiểm tra triển khai')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tạo điểm tham quan' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Tạo điểm tham quan' })).toHaveAccessibleDescription('Chưa có bản đồ nào đạt kiểm tra kỹ thuật')
    expect(screen.getByText('Chưa có bản đồ nào đạt kiểm tra kỹ thuật')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Tạo điểm tham quan' })).not.toBeInTheDocument()
  })

  it('warns when no robot is currently on a passed map but keeps that map selectable', async () => {
    const passedMapWithoutCurrentRobot = { ...eligibleMap, currentlyDeployedOn: [], runningRobot: null }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([passedMapWithoutCurrentRobot])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      return response(null)
    }))

    renderAt('/staff/manage/pois/new')
    const picker = await screen.findByLabelText('Bản đồ') as HTMLSelectElement
    fireEvent.change(picker, { target: { value: 'map-v1' } })

    expect(await screen.findByText(noReadyRobot)).toBeInTheDocument()
    expect(picker.selectedOptions[0].disabled).toBe(false)
    writeNarration()
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled()
  })

  // Round 5 (W3): amr-01's newest PASS is on this map, but it has since been assigned another one.
  it('does not call a robot that moved to another map the one using this map', async () => {
    mapItem = { ...eligibleMap, runningRobot: null }
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })

    expect(await screen.findByText(noReadyRobot)).toBeInTheDocument()
    expect(screen.queryByText(/Robot đang dùng/)).not.toBeInTheDocument()
  })

  it('names a robot assigned here but not ready yet, and still warns', async () => {
    mapItem = { ...eligibleMap, runningRobot: running('amr-01', 'NOT_READY') }
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })

    expect(await screen.findByText('amr-01 đã gán bản đồ này, chưa sẵn sàng')).toBeInTheDocument()
    expect(screen.getByText(noReadyRobot)).toBeInTheDocument()
    expect(screen.queryByText(/Robot đang dùng/)).not.toBeInTheDocument()
  })

  it('revises with the current revision and rowversion and shows rejection reason/history', async () => {
    renderAt('/staff/manage/pois/proposal-1')
    expect((await screen.findAllByText(/Bản lưu \d\d\/\d\d \d\d:\d\d · Không đạt/)).length).toBeGreaterThan(0)
    // The reason shows in the FAIL banner above the tabs and in the history tab.
    expect((await screen.findAllByText(/Lý do: POI chưa tới được/)).length).toBe(2)
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname.endsWith('/draft') && r.init?.method === 'PUT')).toBe(true))
    const revise = requests.find(r => r.url.pathname.endsWith('/draft'))!
    expect(JSON.parse(String(revise.init?.body))).toMatchObject({ expectedCurrentRevision: 1, expectedRowVersion: proposal.rowVersion, draft: { mapVersionId: 'map-v1', name: 'Library updated' } })
  })

  it('shows ineligible maps disabled and preserves edits if eligibility changes on the server', async () => {
    const blockedMap = { ...eligibleMap, technicalCheckStatus: 'FAILED', canUseForPoiPreparation: false,
      preparationBlockReasonCode: 'TECHNICAL_CHECK_NOT_PASSED', preparationBlockReason: 'Không có robot nào có kết quả kiểm tra kỹ thuật mới nhất đạt cho phiên bản bản đồ này.', preparationEvidence: { ...eligibleMap.preparationEvidence, localizationPassed: false, passed: false } }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([blockedMap])
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response(proposal)
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [proposal.revision], verificationRecords: [] })
      if (url.pathname.endsWith('/draft') && init?.method === 'PUT') return response({ success: false, message: blockedMap.preparationBlockReason, data: null, errors: { code: blockedMap.preparationBlockReasonCode } }, 409)
      return response(null)
    }))
    renderAt('/staff/manage/pois/proposal-1')
    expect(await screen.findByText(/Bản đồ của điểm này hiện không đủ điều kiện/)).toBeInTheDocument()
    expect((screen.getByLabelText('Bản đồ') as HTMLSelectElement).selectedOptions[0].disabled).toBe(true)
    const name = screen.getByLabelText('Tên POI')
    fireEvent.change(name, { target: { value: 'Bản nháp người dùng giữ lại' } })
    // B3: a read-only POI offers no save, and its way out is back to the list.
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Về danh sách' })).toHaveAttribute('href', '/staff/manage/pois')
    expect(name).toHaveValue('Bản nháp người dùng giữ lại')
    expect(screen.getAllByText(/Không có robot nào có kết quả kiểm tra kỹ thuật mới nhất đạt/).length).toBeGreaterThan(0)
  })

  it('loads an exact historical map missing from the capped list and keeps its POI preview read-only', async () => {
    const blockedMap = { ...eligibleMap, technicalCheckStatus: 'FAILED', canUseForPoiPreparation: false,
      preparationBlockReasonCode: 'TECHNICAL_CHECK_NOT_PASSED', preparationBlockReason: 'Bản đồ cần được kiểm tra lại.', preparationEvidence: null }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([])
      if (url.pathname === '/api/maps/versions/map-v1') return response(blockedMap)
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response(proposal)
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [proposal.revision], verificationRecords: [] })
      return response(null)
    }))
    renderAt('/staff/manage/pois/proposal-1')
    expect(await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })).toBeInTheDocument()
    expect(requests.some(request => request.url.pathname === '/api/maps/versions/map-v1')).toBe(true)
    expect(screen.getByText(/Bản đồ của điểm này hiện không đủ điều kiện/)).toBeInTheDocument()
    expect(screen.getByLabelText('X (m)')).toBeDisabled()
    expect(screen.getByLabelText('Y (m)')).toBeDisabled()
    expect(screen.getByLabelText('Hướng (độ)')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /gửi kiểm/ })).not.toBeInTheDocument()
    expect(screen.getByText('Điểm này đang ở chế độ chỉ xem.', { selector: 'header p' })).toBeInTheDocument()
    expect(screen.getByLabelText('Tên POI')).toHaveValue('Library entry')
    expect(screen.getByLabelText('Bản đồ')).toHaveValue('map-v1')
  })

  it('keeps the typed POI draft visible when backend eligibility changes during entry', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([eligibleMap])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals' && init?.method === 'POST') return new Response(JSON.stringify({ success: false, message: 'Map vừa mất điều kiện kỹ thuật.', data: null, errors: { code: 'TECHNICAL_CHECK_NOT_PASSED' } }), { status: 409, headers: { 'Content-Type': 'application/json' } })
      return response(null)
    }))
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Draft to keep' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '0' } })
    writeNarration('Thuyết minh giữ lại.')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
    await waitFor(() => expect(requests.some(request => request.url.pathname === '/api/staff/poi-proposals' && request.init?.method === 'POST')).toBe(true))
    expect(screen.getAllByRole('alert').at(-1)).toHaveTextContent('Map vừa mất điều kiện kỹ thuật.')
    expect(screen.getByLabelText('Lời thuyết minh')).toHaveValue('Thuyết minh giữ lại.')
    expect(screen.getByLabelText('Tên POI')).toHaveValue('Draft to keep')
    expect(screen.getByLabelText('Mục đích')).toHaveValue('Entrance')
    expect(screen.getByLabelText('X (m)')).toHaveValue(10.25)
  })

  describe('ADR-0079: a new POI is written with its narration', () => {
    const placeAndName = async () => {
      renderAt('/staff/manage/pois/new')
      fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
      await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
      fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
      fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
      fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '0' } })
      fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Library entry' } })
      fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Entrance' } })
    }

    it('has three inspector tabs, the narration one between information and camera', async () => {
      renderAt('/staff/manage/pois/new')
      const tabs = within(await screen.findByRole('tablist', { name: 'Bảng chỉnh sửa POI' })).getAllByRole('tab')
      expect(tabs.map(tab => tab.textContent)).toEqual(['Thông tin điểm', 'Thuyết minh', 'Camera'])
      expect(screen.queryByText(/Thêm thuyết minh sau khi tạo POI/)).not.toBeInTheDocument()
      fireEvent.click(tabs[1])
      const narration = within(screen.getByRole('region', { name: 'Thuyết minh' }))
      expect(narration.getByLabelText('Lời thuyết minh')).toBeVisible()
      expect(narration.getByText('0/4000')).toBeInTheDocument()
      expect(narration.getByText('Lưu thành bản nháp. Cần một Staff khác duyệt thì POI mới dùng được trong tuyến.')).toBeInTheDocument()
      fireEvent.change(narration.getByLabelText('Lời thuyết minh'), { target: { value: 'a'.repeat(301) } })
      expect(narration.getByText('301/4000')).toBeInTheDocument()
      // ADR-0076: the same length estimate as the narration panel.
      expect(narration.getByText(/Thời lượng ước lượng khoảng 31 giây/)).toBeInTheDocument()
    })

    it('blocks both saves until the narration is written, and "thuyết minh" in the missing list opens its tab', async () => {
      await placeAndName()
      expect(screen.getByText(/Còn thiếu:/)).toHaveTextContent('Còn thiếu: thuyết minh.')
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toBeDisabled()
      expect(screen.getByText('Nội dung chưa đủ')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'thuyết minh' }))
      expect(screen.getByRole('tab', { name: 'Thuyết minh' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByLabelText('Lời thuyết minh')).toBeVisible()

      writeNarration('   ')
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
      writeNarration()
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' })).toBeEnabled()
      expect(screen.getByText('Nội dung đủ')).toBeInTheDocument()
      expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals' && r.init?.method === 'POST')).toBe(false)
    })

    it('says after saving that draft 1 waits for another Staff', async () => {
      useToastStore.setState({ toasts: [] })
      await placeAndName()
      writeNarration()
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
      await waitFor(() => expect(useToastStore.getState().toasts).toContainEqual(expect.objectContaining({
        title: 'Đã tạo POI “Library entry”', detail: expect.stringContaining('Thuyết minh bản 1 đang chờ một Staff khác duyệt.') })))
    })

    it('shows POI_NARRATION_REQUIRED under the narration box', async () => {
      const base = vi.mocked(fetch).getMockImplementation()!
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = new NativeURL(String(input), 'http://localhost')
        if (url.pathname === '/api/staff/poi-proposals' && init?.method === 'POST') {
          requests.push({ url, init })
          return new Response(JSON.stringify({ success: false, message: 'Cần viết thuyết minh để tạo POI.', data: null, errors: { code: 'POI_NARRATION_REQUIRED' } }), { status: 400, headers: { 'Content-Type': 'application/json' } })
        }
        return base(input, init)
      })
      await placeAndName()
      writeNarration()
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
      // The refusal opens the narration tab, so its region becomes visible.
      const narration = within(await screen.findByRole('region', { name: 'Thuyết minh' }))
      expect(await narration.findByRole('alert')).toHaveTextContent('Cần viết thuyết minh để tạo POI.')
      expect(screen.getByRole('tab', { name: 'Thuyết minh' })).toHaveAttribute('aria-selected', 'true')
    })

    it('keeps the edit page as it was: two inspector tabs and the narration in the page tab', async () => {
      renderAt('/staff/manage/pois/proposal-1')
      const tabs = within(await screen.findByRole('tablist', { name: 'Bảng chỉnh sửa POI' })).getAllByRole('tab')
      expect(tabs.map(tab => tab.textContent)).toEqual(['Thông tin điểm', 'Camera'])
      expect(screen.queryByLabelText('Lời thuyết minh')).not.toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Thuyết minh' })).toBeInTheDocument()
    })
  })

  describe('saving only what changed', () => {
    const serve = (revision: object, extra: object = {}) => vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([eligibleMap])
      if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, ...extra, revision: { ...proposal.revision, ...revision } })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/submit') return response({ ...proposal, revision: { ...proposal.revision, ...revision, isSubmitted: true } })
      return response(null)
    }))
    const writes = () => requests.filter(r => r.init?.method === 'PUT' || r.init?.method === 'POST').map(r => r.url.pathname)

    it('locks saving on an unchanged passed POI, offers no re-send and says why', async () => {
      serve({ isSubmitted: true, navigationStatus: 'PASS' }, { narration: { approved: { revisionNumber: 1, approvedByUserId: 'staff-2', approvedByName: 'Lan', approvedAt: '2026-11-15T03:00:00Z' }, draft: null } })
      renderAt('/staff/manage/pois/proposal-1')
      expect(await screen.findByText('Đã đạt, dùng được trong tuyến.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).toHaveAccessibleDescription('Đã đạt, dùng được trong tuyến.')
      expect(screen.queryByRole('button', { name: /gửi kiểm/ })).not.toBeInTheDocument()
    })

    // ADR-0060: a PASS alone no longer makes the POI usable in a route.
    it('says a passed POI still waits for an approved narration before a route can use it', async () => {
      serve({ isSubmitted: true, navigationStatus: 'PASS' }, { narration: { approved: null, draft: { revisionNumber: 1, lastEditedByUserId: 'staff-1', lastEditedByName: 'Tôi', lastEditedAt: '2026-11-15T03:00:00Z', rowVersion: 'n1' } } })
      renderAt('/staff/manage/pois/proposal-1')
      expect(await screen.findByText('Đã đạt kiểm chứng. Còn chờ duyệt thuyết minh trước khi dùng cho tuyến.')).toBeInTheDocument()
      expect(screen.queryByText('Đã đạt, dùng được trong tuyến.')).not.toBeInTheDocument()
    })

    // ADR-0061 investigation ("Test_1" renamed to "B" lost its PASS): values exactly as the API returns them
    // (X, Y decimal(10,4), Yaw decimal(9,6), canonical camera). Opening the form, pressing keys on the map and
    // focusing/leaving the pose fields must not touch them, and a rename must send them back unchanged.
    it.each(['FRONT', 'LEFT', 'RIGHT', 'NONE', 'SWEEP', 'SWEEP:60', 'ANGLE:30,-10', 'ANGLE:12.5,3.5'])(
      'a name-only edit of a passed POI sends its pose and camera %s unchanged and keeps the PASS', async camera => {
        const pose = { x: 10.2333, y: 20.7667, yaw: 0.785398, cameraPreset: camera }
        serve({ isSubmitted: true, navigationStatus: 'PASS', ...pose })
        renderAt('/staff/manage/pois/proposal-1')
        const name = await screen.findByLabelText('Tên POI')
        const map = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
        fireEvent.keyDown(map, { key: 'Escape' })
        for (const field of ['X (m)', 'Y (m)', 'Hướng (độ)']) { fireEvent.focus(screen.getByLabelText(field)); fireEvent.blur(screen.getByLabelText(field)) }
        expect(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).toBeDisabled()

        fireEvent.change(name, { target: { value: 'B' } })
        expect(screen.getByText('Lưu sẽ tạo bản mới và giữ kết quả đạt.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' }))
        await waitFor(() => expect(writes()).toContain('/api/staff/poi-proposals/proposal-1/draft'))
        const sent = JSON.parse(String(requests.find(r => r.url.pathname.endsWith('/draft'))!.init!.body)).draft
        expect(sent).toMatchObject({ name: 'B', ...pose })
      })

    // A revision that only renamed the POI keeps the PASS of its fingerprint without being submitted again.
    it('treats an unsubmitted revision that kept its PASS as passed, not as a draft', async () => {
      serve({ isSubmitted: false, navigationStatus: 'PASS', verificationSourceRevisionId: 'revision-0' })
      renderAt('/staff/manage/pois/proposal-1')
      // The status notice moved into the page header (owner's tab layout); it still says the PASS was kept.
      expect(within(await screen.findByRole('region', { name: 'Tình trạng POI' })).getByText('Đạt · giữ kết quả của bản lưu trước')).toBeInTheDocument()
      expect(screen.queryByText('Đã lưu, chưa gửi kiểm.')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).toBeDisabled()
      expect(screen.queryByRole('button', { name: /gửi kiểm/ })).not.toBeInTheDocument()
    })

    it('says a content edit keeps the PASS and a camera change needs a new check', async () => {
      serve({ isSubmitted: true, navigationStatus: 'PASS' })
      renderAt('/staff/manage/pois/proposal-1')
      fireEvent.change(await screen.findByLabelText('Mục đích'), { target: { value: 'Mục đích mới' } })
      expect(screen.getByText('Lưu sẽ tạo bản mới và giữ kết quả đạt.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: /gửi kiểm/ })).not.toBeInTheDocument()
      await openCamera()
      fireEvent.click(screen.getByRole('radio', { name: /Góc tùy chỉnh/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Trái 90°' }))
      expect(screen.getByRole('img', { name: 'Nhìn từ trên: PAN 90° trái' })).toBeInTheDocument()
      expect(screen.getByText('Lưu sẽ tạo bản mới và phải gửi kiểm chứng lại. Tuyến và Tour đang dùng bản cũ không bị ảnh hưởng.')).toBeInTheDocument()
      // A camera change on a POI sent before: save without sending, or send it again.
      expect(screen.queryByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Lưu và gửi kiểm lại' })).toBeEnabled()
    })

    it('saves the VR head behaviour chosen in Camera & tư liệu, with its own sweep amplitude, and refuses a bad angle', async () => {
      serve({})
      renderAt('/staff/manage/pois/proposal-1')
      await openCamera()
      fireEvent.click(screen.getByRole('radio', { name: /Góc tùy chỉnh/ }))
      fireEvent.change(screen.getByRole('spinbutton', { name: /^PAN/ }), { target: { value: '45' } })
      fireEvent.change(screen.getByRole('slider', { name: 'Thanh kéo TILT' }), { target: { value: '-10' } })
      expect(screen.getByRole('img', { name: 'Nhìn từ trên: PAN 45° trái' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Nhìn ngang: TILT 10° cúi' })).toBeInTheDocument()
      fireEvent.change(screen.getByRole('spinbutton', { name: /^PAN/ }), { target: { value: '200' } })
      expect(screen.getByText(/Góc PAN phải từ -160 đến 160 độ/)).toBeInTheDocument()
      expect(screen.getByText(/Còn thiếu: hoạt động đầu camera hợp lệ/)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('radio', { name: /Quét trái, phải/ }))
      expect(screen.getByText(/quay chậm sang trái, rồi sang phải, rồi về chỗ cũ/)).toBeInTheDocument()
      fireEvent.change(screen.getByRole('spinbutton', { name: /^Biên độ mỗi bên/ }), { target: { value: '90' } })
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }))
      await waitFor(() => expect(writes()).toContain('/api/staff/poi-proposals/proposal-1/draft'))
      const save = requests.find(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/draft')!
      expect(JSON.parse(String(save.init?.body)).draft.cameraPreset).toBe('SWEEP:90')
    })

    it('sends an unchanged draft for checking without saving a copy of it first', async () => {
      serve({})
      renderAt('/staff/manage/pois/proposal-1')
      expect(await screen.findByText('Đã lưu, chưa gửi kiểm.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled()
      fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi kiểm chứng' }))
      await waitFor(() => expect(writes()).toEqual(['/api/staff/poi-proposals/proposal-1/submit']))
    })

    it('locks the fields while a submitted revision waits for its check, and says why up front', async () => {
      serve({ isSubmitted: true, awaitingResult: true })
      renderAt('/staff/manage/pois/proposal-1')
      expect(await screen.findByText('Đang chờ kỹ thuật kiểm tra, chưa sửa được.')).toBeInTheDocument()
      expect(screen.getByText('Đang chờ Kỹ thuật kiểm tra trên robot. Chỉ xem được cho tới khi có kết quả.')).toBeInTheDocument()
      expect(screen.getByText(/nên chưa sửa được vị trí, camera hay nội dung/)).toBeInTheDocument()
      // Nothing to type into, so nothing typed is lost to a refused save.
      expect(screen.getByLabelText('Tên POI')).toHaveAttribute('readonly')
      expect(screen.getByLabelText('Mục đích')).toHaveAttribute('readonly')
      expect(screen.getByLabelText('X (m)')).toBeDisabled()
      expect(screen.getByLabelText('Hướng (độ)')).toBeDisabled()
      expect(screen.getByLabelText('Bản đồ')).toBeDisabled()
      await openCamera()
      for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
      // B3: no save button at all while waiting, and Cancel becomes the way back to the list.
      expect(screen.queryByRole('button', { name: 'Lưu nháp' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Lưu và gửi kiểm lại' })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Hủy bỏ' })).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Về danh sách' })).toHaveAttribute('href', '/staff/manage/pois')
      expect(screen.getByText('Kiểm chứng:').querySelector('span')).toHaveTextContent('Chờ kỹ thuật')
    })

    it('never says a retired POI waits for the technical check', async () => {
      serve({ isSubmitted: true }, { retiredAt: '2026-11-16T03:00:00Z', canReactivate: true })
      renderAt('/staff/manage/pois/proposal-1')
      const strip = await screen.findByRole('region', { name: 'Tình trạng POI' })
      expect(strip).toHaveTextContent('Kiểm chứng: Không kiểm vì đã ngưng dùng')
      expect(strip).not.toHaveTextContent('Chờ kỹ thuật')
      expect(screen.queryByText(/Đang chờ kỹ thuật kiểm tra/)).not.toBeInTheDocument()
    })
  })

  it('says what each save changed and which save each technical result belongs to', async () => {
    const first = { ...proposal.revision, navigationFingerprint: 'aa', navigationStatus: 'PASS', isSubmitted: true }
    const renamed = { ...first, id: 'revision-2', revisionNumber: 2, name: 'Library renamed', createdAt: '2026-10-28T10:00:00Z', verificationSourceRevisionId: 'revision-1' }
    const moved = { ...renamed, id: 'revision-3', revisionNumber: 3, x: 11.25, cameraPreset: 'LEFT', navigationFingerprint: 'bb', navigationStatus: 'FAIL', verificationSourceRevisionId: 'revision-3', createdAt: '2026-10-29T10:00:00Z' }
    const check = { proposalId: 'proposal-1', mapVersionId: 'map-v1', mapKey: 'library-v1', robotCode: 'amr-01', reason: null, evidenceNote: 'Ghi tại chỗ.', checkedByUserId: 'tech-1', sourceFileSha256: null }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([mapItem])
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, currentRevision: 3, revision: moved })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [moved, first, renamed], verificationRecords: [
        { ...check, id: 'check-1', proposalRevisionId: 'revision-1', revisionNumber: 1, resultCode: 'PASS', verificationMethod: 'POSE_CAPTURE', reached: null, stopped: null, localizationPassed: null, cameraPresetConfirmed: null, checkedAt: '2026-10-27T11:00:00Z' },
        { ...check, id: 'check-3', proposalRevisionId: 'revision-3', revisionNumber: 3, resultCode: 'FAIL', verificationMethod: 'MANUAL_CHECK', reached: true, stopped: true, localizationPassed: true, cameraPresetConfirmed: false, reason: 'Đầu không quay', checkedAt: '2026-10-29T11:00:00Z' },
      ] })
      return response(null)
    }))
    // The history now lives in its own tab, in groups that start closed, newest first (owner's tab layout).
    renderAt('/staff/manage/pois/proposal-1?tab=lich-su')
    const history = await screen.findByRole('region', { name: 'Lịch sử thay đổi' })
    const versions = await within(history).findByText('Phiên bản POI (3)')
    expect(versions.closest('details')).not.toHaveAttribute('open')
    for (const title of ['Phiên bản POI (3)', 'Kết quả kiểm chứng (2)', 'Lịch sử thuyết minh (0)']) fireEvent.click(within(history).getByText(title))
    const saves = await within(history).findAllByText(/^Bản lưu/)
    expect(saves).toHaveLength(3)
    expect(saves[0]).toHaveTextContent('Không đạt · so với bản trước: đổi phần cần kiểm lại: vị trí, camera')
    expect(saves[1]).toHaveTextContent(/Đạt · giữ kết quả của bản lưu \d\d\/\d\d \d\d:\d\d · so với bản trước: chỉ đổi nội dung \(tên\)/)
    expect(saves[2]).not.toHaveTextContent('so với bản trước')

    expect(within(history).getByText('Ghi pose trực tiếp trên robot')).toBeInTheDocument()
    const steps = within(history).getAllByRole('list', { name: 'Các bước kiểm' })
    expect(steps).toHaveLength(1)
    const items = within(steps[0]).getAllByRole('listitem')
    expect(items.map(item => item.textContent)).toEqual([
      'Robot tới đúng POI: Đạt', 'Robot dừng đúng vị trí: Đạt', 'Định vị đạt: Đạt', expect.stringMatching(/^Đầu camera làm đúng: .+: Không đạt$/)])
    expect(items[3]).toHaveAttribute('data-failed', 'true')
    expect(items[0]).not.toHaveAttribute('data-failed')
    expect(within(history).getAllByText(/^Kết quả cho bản lưu \d\d\/\d\d/)).toHaveLength(2)
  })

  it('keeps a retired POI read-only and offers "Dùng lại"', async () => {
    const retired = { ...proposal, retiredAt: '2026-11-15T05:00:00Z', canReactivate: true, canRetire: false, revision: { ...proposal.revision, navigationStatus: 'PASS', isSubmitted: true } }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return response([mapItem])
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/reactivate') return response({ ...retired, retiredAt: null, canReactivate: false, canRetire: true, rowVersion: 'CAcGBQQDAgE=' })
      if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response(retired)
      if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [retired.revision], verificationRecords: [] })
      return response(null)
    }))
    renderAt('/staff/manage/pois/proposal-1')
    expect(await screen.findByText(/POI này đã ngưng dùng\. Tuyến và Tour đã lưu vẫn giữ điểm này/)).toBeInTheDocument()
    expect(screen.getByLabelText('Tên POI')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('X (m)')).toBeDisabled()
    // A retired POI is read-only: no save button, only the way back to the list (B3).
    expect(screen.queryByRole('button', { name: 'Lưu (giữ kết quả Đạt)' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Về danh sách' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dùng lại' }))
    await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/reactivate')).toBe(true))
    const body = JSON.parse(String(requests.find(r => r.url.pathname.endsWith('/reactivate'))!.init?.body))
    expect(body).toEqual({ requestId: expect.any(String), expectedRowVersion: proposal.rowVersion })
    await waitFor(() => expect(screen.queryByText(/POI này đã ngưng dùng\./)).not.toBeInTheDocument())
    expect(screen.getByLabelText('Tên POI')).not.toHaveAttribute('readonly')
  })

  describe('save buttons, toasts and the FAIL banner follow the kind of change', () => {
    beforeEach(() => { useToastStore.setState({ toasts: [] }) })
    const historyGets = () => requests.filter(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/history' && !r.init?.method).length

    it('saves a content-only edit of a passed POI with one button, says the PASS is kept and refreshes the history', async () => {
      const passed = { ...proposal.revision, isSubmitted: true, submittedAt: '2026-10-27T10:02:00Z', navigationStatus: 'PASS' }
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
        if (url.pathname === '/api/maps/versions') return response([eligibleMap])
        if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
        if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response({ ...proposal, revision: passed })
        if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [passed], verificationRecords: [] })
        if (url.pathname === '/api/staff/poi-proposals/proposal-1/draft') return response({ ...proposal, currentRevision: 2, rowVersion: 'CAcGBQQDAgE=', revision: { ...passed, id: 'revision-2', revisionNumber: 2, purpose: 'Mục đích mới', isSubmitted: false, verificationSourceRevisionId: 'revision-1' } })
        return response(null)
      }))
      renderAt('/staff/manage/pois/proposal-1')
      fireEvent.change(await screen.findByLabelText('Mục đích'), { target: { value: 'Mục đích mới' } })
      await waitFor(() => expect(historyGets()).toBe(1))
      expect(screen.queryByRole('button', { name: /gửi kiểm/ })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Lưu (giữ kết quả Đạt)' }))

      await waitFor(() => expect(useToastStore.getState().toasts).toContainEqual(expect.objectContaining({ title: 'Đã lưu POI “Library entry”', detail: 'Vẫn đạt kiểm chứng, không cần kiểm lại.' })))
      expect(requests.some(r => r.url.pathname.endsWith('/submit'))).toBe(false)
      await waitFor(() => expect(historyGets()).toBe(2))
    })

    it('offers save-only or send again when the position of a POI sent before changes', async () => {
      renderAt('/staff/manage/pois/proposal-1')
      await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
      fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.5' } })
      expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeEnabled()
      expect(screen.queryByRole('button', { name: 'Lưu và gửi kiểm chứng' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi kiểm lại' }))
      await waitFor(() => expect(requests.some(r => r.url.pathname === '/api/staff/poi-proposals/proposal-1/submit')).toBe(true))
      expect(useToastStore.getState().toasts).toContainEqual(expect.objectContaining({ title: 'Đã gửi kiểm lại POI “Library entry”' }))
      expect(JSON.parse(String(requests.find(r => r.url.pathname.endsWith('/draft'))!.init!.body)).draft.x).toBe(10.5)
    })

    it('shows the FAIL in effect on every tab and "Sửa vị trí" opens the position tab', async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      renderAt('/staff/manage/pois/proposal-1?tab=lich-su')
      const banner = await screen.findByRole('region', { name: 'Kết quả kiểm chứng không đạt' })
      expect(screen.getByRole('tab', { name: 'Lịch sử' })).toHaveAttribute('aria-selected', 'true')
      expect(await within(banner).findByText('Lý do: POI chưa tới được')).toBeInTheDocument()
      expect(within(within(banner).getByRole('list', { name: 'Bước không đạt' })).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Robot tới đúng POI'])
      expect(within(banner).getByText(/^Robot amr-01 · ghi lúc \d\d\/\d\d \d\d:\d\d$/)).toBeInTheDocument()

      fireEvent.click(within(banner).getByRole('button', { name: 'Sửa vị trí' }))
      expect(screen.getByRole('tab', { name: 'Vị trí & camera' })).toHaveAttribute('aria-selected', 'true')
      expect(document.getElementById('poi-panel-vi-tri')).not.toHaveAttribute('hidden')
      expect(screen.getByRole('region', { name: 'Kết quả kiểm chứng không đạt' })).toBeInTheDocument()
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    })

    it('shows no FAIL banner for a POI that has not failed', async () => {
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = new NativeURL(String(input), 'http://localhost')
        if (url.pathname === '/api/maps/versions') return response([eligibleMap])
        if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response(proposal)
        return response(null)
      }))
      renderAt('/staff/manage/pois/proposal-1')
      expect(await screen.findByText('Đã lưu, chưa gửi kiểm.')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Kết quả kiểm chứng không đạt' })).not.toBeInTheDocument()
    })

    // B1: the radians moved out of the degree field into the map's folded "Chi tiết kỹ thuật".
    it('shows the heading in radians only under "Chi tiết kỹ thuật"', async () => {
      renderAt('/staff/manage/pois/new')
      fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
      await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
      const details = screen.getByTestId('pose-technical-details')
      expect(within(details).queryByText(/ rad$/)).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '93' } })
      expect(within(details).getByText('1.623156 rad')).toBeInTheDocument()
      expect(screen.getByLabelText('Hướng (độ)')).toHaveValue(93)
    })

    it('keeps a typed heading as typed, and puts it in (−180, 180] only on blur', async () => {
      renderAt('/staff/manage/pois/new')
      fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
      await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
      const field = screen.getByLabelText('Hướng (độ)')
      fireEvent.change(field, { target: { value: '93.25' } })
      const details = within(screen.getByTestId('pose-technical-details'))
      expect(field).toHaveValue(93.25)
      expect(details.getByText('1.627520 rad')).toBeInTheDocument()
      fireEvent.change(field, { target: { value: '270' } })
      expect(field).toHaveValue(270)
      expect(details.getByText('-1.570796 rad')).toBeInTheDocument()
      fireEvent.blur(field)
      expect(field).toHaveValue(-90)
      expect(details.getByText('-1.570796 rad')).toBeInTheDocument()
    })

    it('shows the heading the map sets', async () => {
      renderAt('/staff/manage/pois/new')
      fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
      const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
      fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '93.25' } })
      clickAt(svg, 0.5, 0.5)
      clickAt(svg, 1.5, 0.5)
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận vị trí' }))
      expect(screen.getByLabelText('Hướng (độ)')).toHaveValue(0)
    })
  })
})
