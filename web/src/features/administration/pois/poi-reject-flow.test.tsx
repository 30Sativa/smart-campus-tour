import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManagePoiFormPage from '../../../routes/staff/manage/StaffManagePoiFormPage'
import StaffManagePoisPage from '../../../routes/staff/manage/StaffManagePoisPage'
import { useAuthStore } from '../../../stores/auth-store'
import { installSvgLayout } from './map/picker-test-support'

vi.mock('./map/versioned-package', () => ({
  parseVersionedMapPackage: vi.fn(async () => ({ width: 2, height: 2, resolution: 0.5, origin: [10, 20, 0], frameId: 'map', imageSha256: 'b'.repeat(64), sourceYaml: 'image: map.pgm', pixels: new Uint8ClampedArray(16) })),
  rasterPngBlob: vi.fn(async () => new Blob(['preview'], { type: 'image/png' })),
}))
vi.mock('./map/load-map-image', () => ({ loadMapImage: vi.fn(async () => ({ pixels: null })) }))

const NativeURL = URL
const map = { id: 'map-v1', areaKey: 'library', areaName: 'Library', versionNumber: 1, mapKey: 'library-v1', packageFileName: 'library.zip', packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm', imageWidth: 2, imageHeight: 2, resolution: 0.5, originX: 10, originY: 20, originYaw: 0, negate: false, occupiedThreshold: 0.65, freeThreshold: 0.25, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-27T10:00:00Z' }
const ready = { id: 'robot-amr-01', robotCode: 'amr-01', displayName: null, readiness: { state: 'READY', reasonCode: null, reason: null, mapVersionId: 'map-v1', mapLabel: 'Library · v1', deploymentCheckedAt: null, reportingOnAssignedMap: true } }
const mapItem = { map, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null, preparationEvidence: null, currentlyDeployedOn: [], runningRobot: ready }
const base = { id: 'revision-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'library-v1', name: 'Library entry', purpose: 'Entrance', description: null, x: 10.25, y: 20.75, yaw: 0, cameraPreset: 'FRONT', navigationFingerprint: 'aa', createdAt: '2026-11-27T10:00:00Z', isSubmitted: true, submittedAt: '2026-11-27T10:01:00Z', navigationStatus: 'FAIL', verificationSourceRevisionId: 'revision-1', awaitingResult: false, previousResult: null }
const failRecord = { id: 'check-1', proposalId: 'proposal-1', proposalRevisionId: 'revision-1', revisionNumber: 1, mapVersionId: 'map-v1', mapKey: 'library-v1', robotCode: 'amr-01', resultCode: 'FAIL', reached: true, stopped: false, localizationPassed: false, cameraPresetConfirmed: true, reason: 'Robot mất định vị', evidenceNote: 'Ghi tại chỗ', checkedAt: '2026-11-28T03:00:00Z' }
const failed = { id: 'proposal-1', currentRevision: 1, rowVersion: 'AQIDBAUGBwg=', revision: base }
// What the server answers after "Gửi kiểm lại cùng vị trí": revision 2, a copy, submitted, still reading the earlier FAIL.
const resent = { ...failed, currentRevision: 2, rowVersion: 'CAcGBQQDAgE=', revision: { ...base, id: 'revision-2', revisionNumber: 2, verificationSourceRevisionId: 'revision-1', awaitingResult: true,
  previousResult: { recordedAt: '2026-11-28T03:00:00Z', reason: 'Robot mất định vị' } } }
const waitingText = 'Đang chờ Kỹ thuật kiểm tra lại. Lần trước không đạt ngày 28/11: Robot mất định vị.'
const response = (data: unknown, status = 200, code?: string) => new Response(JSON.stringify({ success: status < 400, message: status < 400 ? 'OK' : 'POI đã gửi chỉ được chỉnh sửa khi có kết quả kiểm chứng PASS hoặc FAIL.', data, errors: code ? { code } : null }), { status, headers: { 'Content-Type': 'application/json' } })

let requests: Array<{ url: URL; init?: RequestInit }> = []
let restoreLayout: () => void

function serve(current: object, extra: (url: URL, init?: RequestInit) => Response | null = () => null) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new NativeURL(String(input), 'http://localhost'); requests.push({ url, init })
    const answer = extra(url, init)
    if (answer) return answer
    if (url.pathname === '/api/maps/versions') return response([mapItem])
    if (url.pathname === '/api/maps/versions/map-v1/package') return new Response(new Blob(['zip']))
    if (url.pathname === '/api/staff/poi-proposals' && !init?.method) return response([current])
    if (url.pathname === '/api/staff/poi-proposals/proposal-1') return response(current)
    if (url.pathname === '/api/staff/poi-proposals/proposal-1/history') return response({ proposalId: 'proposal-1', revisions: [base], verificationRecords: [failRecord] })
    return response(null)
  }))
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/staff/manage/pois" element={<StaffManagePoisPage />} />
    <Route path="/staff/manage/pois/new" element={<StaffManagePoiFormPage />} />
    <Route path="/staff/manage/pois/:poiId" element={<StaffManagePoiFormPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
}

describe('Staff POI after a Không đạt result', () => {
  beforeEach(() => {
    restoreLayout = installSvgLayout()
    requests = []
    useAuthStore.setState({ accessToken: 'staff-token', isAuthenticated: true, isAuthReady: true, user: { userId: 'staff-1', username: 'staff', role: 'Staff' } })
    class TestURL extends NativeURL {}
    Object.defineProperties(TestURL, { createObjectURL: { value: vi.fn(() => 'blob:map-preview') }, revokeObjectURL: { value: vi.fn() } })
    vi.stubGlobal('URL', TestURL)
  })
  afterEach(() => { restoreLayout(); vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  // A1: the server still reads FAIL for the fingerprint, but the revision itself is queued for Technical.
  it('shows a POI sent again at the same position as waiting, read-only, with the earlier FAIL', async () => {
    serve(resent)
    renderAt('/staff/manage/pois/proposal-1')
    expect(await screen.findAllByText(waitingText)).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'Tình trạng POI' })).toHaveTextContent('Kiểm chứng: Chờ kỹ thuật')
    expect(screen.queryByRole('region', { name: 'Kết quả kiểm chứng không đạt' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Kỹ thuật ghi không đạt\./)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Tên POI')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Bản đồ')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Lưu/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gửi kiểm lại cùng vị trí' })).not.toBeInTheDocument()
  })

  it('counts and lists that POI under "Chờ kỹ thuật", not "Không đạt"', async () => {
    serve(resent)
    renderAt('/staff/manage/pois')
    const filters = await screen.findByRole('group', { name: 'Lọc theo trạng thái' })
    await waitFor(() => expect(within(filters).getByRole('button', { name: /^Chờ kỹ thuật/ })).toHaveTextContent('Chờ kỹ thuật1'))
    expect(within(filters).getByRole('button', { name: /^Không đạt/ })).toHaveTextContent('Không đạt0')
    fireEvent.click(within(filters).getByRole('button', { name: /^Chờ kỹ thuật/ }))
    // The list is folded under the map until Staff opens it.
    fireEvent.click(screen.getByRole('button', { name: /^Danh sách/ }))
    const list = screen.getByRole('list', { name: 'Điểm tham quan' })
    expect(within(list).getByText('Kiểm chứng: Chờ kỹ thuật')).toBeInTheDocument()
    // Choosing it opens its card on the map, which says what it is waiting for.
    fireEvent.click(within(list).getByRole('button', { name: /^Chọn / }))
    expect(within(await screen.findByRole('region', { name: 'Điểm đang chọn' })).getByText(waitingText)).toBeInTheDocument()
  })

  it('words the server refusing an edit of a waiting POI', async () => {
    serve(failed, (url, init) => url.pathname.endsWith('/draft') && init?.method === 'PUT' ? response(null, 409, 'POI_AWAITING_RESULT') : null)
    renderAt('/staff/manage/pois/proposal-1')
    fireEvent.change(await screen.findByLabelText('Tên POI'), { target: { value: 'Library renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu, chưa gửi kiểm' }))
    expect(await screen.findByText('POI đang chờ Kỹ thuật kiểm tra nên chưa sửa được. Chờ có kết quả rồi sửa tiếp.')).toBeInTheDocument()
  })

  // A2: a FAIL blamed on the robot is sent again unchanged, after a confirmation.
  it('offers "Gửi kiểm lại cùng vị trí" on a Không đạt POI, confirms, sends once and then shows the POI waiting', async () => {
    serve(failed, url => url.pathname === '/api/staff/manage/pois/proposal-1/resubmit-same-pose' ? response(resent) : null)
    renderAt('/staff/manage/pois/proposal-1')
    expect(await screen.findByText('Kỹ thuật ghi không đạt. POI đặt sai: sửa vị trí, hướng hoặc góc camera rồi gửi lại. Lỗi do robot: khi Kỹ thuật báo đã sửa robot, bấm Gửi kiểm lại cùng vị trí.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Gửi kiểm lại cùng vị trí' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Chỉ dùng khi Kỹ thuật báo lỗi do robot và đã sửa robot. Nếu POI đặt sai, sửa vị trí, hướng hoặc góc camera rồi gửi lại.')
    expect(requests.some(r => r.url.pathname.endsWith('/resubmit-same-pose'))).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi kiểm lại' }))
    await waitFor(() => expect(screen.getAllByText(waitingText).length).toBeGreaterThan(0))
    const sent = requests.filter(r => r.url.pathname.endsWith('/resubmit-same-pose'))
    expect(sent).toHaveLength(1)
    expect(sent[0].init?.method).toBe('POST')
    expect(JSON.parse(String(sent[0].init?.body))).toEqual({ requestId: expect.any(String), expectedRevisionNumber: 1, expectedRowVersion: failed.rowVersion })
    // Nothing else was written: no draft copy from the browser, no separate submit.
    expect(requests.filter(r => r.init?.method === 'PUT' || r.url.pathname.endsWith('/submit'))).toHaveLength(0)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gửi kiểm lại cùng vị trí' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Tên POI')).toHaveAttribute('readonly')
  })

  it('cancelling the confirmation sends nothing', async () => {
    serve(failed)
    renderAt('/staff/manage/pois/proposal-1')
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi kiểm lại cùng vị trí' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Quay lại' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(requests.some(r => r.url.pathname.endsWith('/resubmit-same-pose'))).toBe(false)
  })

  it.each([
    ['a draft', { ...base, isSubmitted: false, submittedAt: null, navigationStatus: 'NOT_CHECKED', verificationSourceRevisionId: null }],
    ['a passed POI', { ...base, navigationStatus: 'PASS' }],
    ['a POI waiting for its check', { ...base, navigationStatus: 'NOT_CHECKED', awaitingResult: true }],
  ])('offers no "Gửi kiểm lại cùng vị trí" on %s', async (_, revision) => {
    serve({ ...failed, revision })
    renderAt('/staff/manage/pois/proposal-1')
    await screen.findByRole('region', { name: 'Tình trạng POI' })
    expect(screen.queryByRole('button', { name: 'Gửi kiểm lại cùng vị trí' })).not.toBeInTheDocument()
  })
})

describe('Staff POI form wording', () => {
  beforeEach(() => {
    restoreLayout = installSvgLayout()
    requests = []
    useAuthStore.setState({ accessToken: 'staff-token', isAuthenticated: true, isAuthReady: true, user: { userId: 'staff-1', username: 'staff', role: 'Staff' } })
    class TestURL extends NativeURL {}
    Object.defineProperties(TestURL, { createObjectURL: { value: vi.fn(() => 'blob:map-preview') }, revokeObjectURL: { value: vi.fn() } })
    vi.stubGlobal('URL', TestURL)
  })
  afterEach(() => { restoreLayout(); vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  // B1: ROS coordinates and radians only inside "Chi tiết kỹ thuật".
  it('keeps "rad" and the ROS yaw rule inside "Chi tiết kỹ thuật"', async () => {
    serve(failed)
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '90' } })
    const copy = document.body.cloneNode(true) as HTMLElement
    copy.querySelectorAll('[data-testid="pose-technical-details"]').forEach(node => node.remove())
    expect(copy.textContent).not.toMatch(/\brad\b/)
    expect(copy.textContent).not.toMatch(/Yaw 0 = \+X/)
    expect(copy.textContent).not.toMatch(/nhập yaw/)
    expect(within(screen.getByTestId('pose-technical-details')).getByText(/Yaw 0 = \+X, chiều dương quay về \+Y/)).toBeInTheDocument()
    expect(screen.getByText('Bấm vào bản đồ để đặt vị trí, rồi chọn hướng robot nhìn tới.')).toBeInTheDocument()
    expect(screen.getByText('Nhập tọa độ chính xác (không bắt buộc)').closest('details')).not.toHaveAttribute('open')
  })

  // B2: the save line says what sending means, once, for a new POI.
  it('tells a new POI what sending for a check means, without the old footnote', async () => {
    serve(failed)
    renderAt('/staff/manage/pois/new')
    fireEvent.change(await screen.findByLabelText('Bản đồ'), { target: { value: 'map-v1' } })
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    fireEvent.change(screen.getByLabelText('X (m)'), { target: { value: '10.25' } })
    fireEvent.change(screen.getByLabelText('Y (m)'), { target: { value: '20.75' } })
    fireEvent.change(screen.getByLabelText('Hướng (độ)'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Tên POI'), { target: { value: 'Sảnh' } })
    fireEvent.change(screen.getByLabelText('Mục đích'), { target: { value: 'Giới thiệu' } })
    fireEvent.change(screen.getByLabelText('Lời thuyết minh'), { target: { value: 'Đây là sảnh.' } })
    expect(screen.getByText('Lưu xong có thể gửi kiểm chứng. Gửi kiểm chứng là chờ Kỹ thuật kiểm tra trên robot, chưa phải Đạt.')).toBeInTheDocument()
    expect(screen.queryByText('Lưu tạo bản mới. Gửi kiểm chưa phải Đạt.')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hủy bỏ' })).toBeInTheDocument()
  })

  // B4: the same note as the route and Tour forms.
  it('notes an unchecked map (not selectable) and a map without a ready robot (selectable)', async () => {
    const unchecked = { ...mapItem, map: { ...map, id: 'map-v2', areaKey: 'hall', areaName: 'Hall', mapKey: 'hall-v1' }, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false }
    const noRobot = { ...mapItem, map: { ...map, id: 'map-v3', areaKey: 'yard', areaName: 'Yard', mapKey: 'yard-v1' }, runningRobot: null }
    serve(failed, url => url.pathname === '/api/maps/versions' ? response([mapItem, unchecked, noRobot]) : null)
    renderAt('/staff/manage/pois/new')
    const select = await screen.findByLabelText('Bản đồ')
    expect(within(select).getByRole('option', { name: 'Library · library-v1' })).toBeEnabled()
    expect(within(select).getByRole('option', { name: 'Hall · hall-v1 (chưa đạt kiểm tra kỹ thuật)' })).toBeDisabled()
    expect(within(select).getByRole('option', { name: 'Yard · yard-v1 (chưa có robot sẵn sàng)' })).toBeEnabled()
    expect(within(select).queryByRole('option', { name: /triển khai/ })).not.toBeInTheDocument()
  })
})
