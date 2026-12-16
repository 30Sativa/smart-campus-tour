import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import { useAuthStore } from '../../stores/auth-store'
import { useToastStore } from '../../components/ui/toast-store'
import type { MapAreaOption, MapVersion, MapVersionItem } from './api/technical'
import { mapText } from './technical-format'
import { RetireMapAreaDialog } from './MapAreaDialogs'

// ADR-0097: "Ngừng sử dụng khu vực" asks once and shows why the server refused; "Xóa khu vực" shows only when the server
// says canDelete and needs the exact area key typed; the "Ngừng sử dụng" tab lists and counts areas.

const mapVersion = (areaKey: string, areaName: string, versionNumber: number, overrides: Partial<MapVersion> = {}): MapVersion => ({
  id: `${areaKey}-${versionNumber}`, areaKey, areaName, versionNumber, mapKey: `${areaKey}-v${versionNumber}`,
  packageFileName: `${areaKey}-v${versionNumber}.zip`, packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm',
  imageWidth: 100, imageHeight: 80, resolution: 0.05, originX: 0, originY: 0, originYaw: 0, negate: false,
  occupiedThreshold: 0.65, freeThreshold: 0.2, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-27T10:00:00Z',
  status: 'ACTIVE', retiredAt: null, retiredByName: null, retirementReason: null, rowVersion: 'YWN0aXZl', ...overrides,
})
const item = (map: MapVersion): MapVersionItem => ({
  map, latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false,
  preparationBlockReasonCode: 'TECHNICAL_CHECK_PENDING', preparationBlockReason: 'Chưa có kết quả kiểm tra.', preparationEvidence: null,
  currentlyDeployedOn: [], poiClearanceMeters: 0.3, routeMinStops: 2, routeMinStopSeparationMeters: 1,
} as unknown as MapVersionItem)
const retiredOn = (at: string, reason = 'Ngừng sử dụng cả khu vực'): Partial<MapVersion> =>
  ({ status: 'RETIRED', retiredAt: at, retiredByName: 'Kỹ thuật A', retirementReason: reason, rowVersion: 'cmV0aXJlZA==' })

const envelope = (data: unknown, status = 200, message = 'OK', errors: unknown = null) =>
  new Response(JSON.stringify({ success: status < 400, message, data, errors }), { status, headers: { 'Content-Type': 'application/json' } })

let maps: MapVersionItem[] = []
let areas: MapAreaOption[] = []
let retireAreaResponse: () => Response
let requests: Array<{ url: URL; init?: RequestInit }> = []

function renderPage() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TechnicalMapsPage /></MemoryRouter></QueryClientProvider>)
}

async function openDetail(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Xem chi tiết ${label}` }))
  return screen.findByRole('dialog', { name: label })
}

describe('Map area retire and delete', () => {
  beforeEach(() => {
    requests = []
    maps = [item(mapVersion('kho', 'Kho', 1)), item(mapVersion('tang-6', 'Tầng 6', 2)), item(mapVersion('tang-6', 'Tầng 6', 1))]
    areas = [{ areaKey: 'kho', displayName: 'Kho', activeVersionCount: 1, canDelete: true }, { areaKey: 'tang-6', displayName: 'Tầng 6', activeVersionCount: 2, canDelete: false }]
    retireAreaResponse = () => envelope({ areaKey: 'tang-6', displayName: 'Tầng 6', retiredVersionCount: 2 })
    useToastStore.setState({ toasts: [] })
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      requests.push({ url, init })
      if (url.pathname === '/api/maps/versions') return envelope(maps)
      if (url.pathname === '/api/technical/map-areas') return envelope(areas)
      if (url.pathname.endsWith('/retire') && init?.method === 'PUT') return retireAreaResponse()
      if (url.pathname.endsWith('/restore') && init?.method === 'PUT') return envelope({ areaKey: 'thu-vien', displayName: 'Thư viện', restoredVersion: { ...mapVersion('thu-vien', 'Thư viện', 3) } })
      if (url.pathname.startsWith('/api/technical/map-areas/') && init?.method === 'DELETE') return envelope({ areaKey: 'kho', displayName: 'Kho', deletedVersionCount: 1, deletedMappingSessionCount: 0 })
      if (url.pathname === '/api/technical/physical-robots') return envelope([])
      return envelope(null)
    }))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); useAuthStore.getState().logout() })

  it('shows "Xóa khu vực" only for an area the server marks canDelete, and the "already has data" line otherwise', async () => {
    renderPage()
    const kho = await openDetail('Kho · v1')
    const khoActions = await within(kho).findByRole('region', { name: 'Thao tác với khu vực' })
    expect(await within(khoActions).findByRole('button', { name: 'Xóa khu vực' })).toBeInTheDocument()
    expect(khoActions).not.toHaveTextContent('Khu vực đã có dữ liệu, chỉ ngừng sử dụng được')
    fireEvent.click(within(kho).getByRole('button', { name: 'Đóng' }))

    const tang6 = await openDetail('Tầng 6 · v2')
    const tang6Actions = within(tang6).getByRole('region', { name: 'Thao tác với khu vực' })
    expect(await within(tang6Actions).findByText('Khu vực đã có dữ liệu, chỉ ngừng sử dụng được')).toBeInTheDocument()
    expect(within(tang6Actions).queryByRole('button', { name: 'Xóa khu vực' })).not.toBeInTheDocument()
    expect(within(tang6Actions).getByRole('button', { name: 'Ngừng sử dụng khu vực' })).toBeInTheDocument()
  })

  it('deletes only after the exact area key is typed', async () => {
    renderPage()
    const kho = await openDetail('Kho · v1')
    fireEvent.click(await within(kho).findByRole('button', { name: 'Xóa khu vực' }))
    const dialog = await screen.findByRole('dialog', { name: 'Xóa khu vực Kho?' })
    const confirm = within(dialog).getByRole('button', { name: 'Xóa khu vực' })
    const field = within(dialog).getByLabelText(/Gõ mã khu vực/)
    expect(confirm).toBeDisabled()
    fireEvent.change(field, { target: { value: 'Kho' } })
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByText('Mã chưa khớp.')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'kh' } })
    expect(confirm).toBeDisabled()
    expect(requests.some(request => request.init?.method === 'DELETE')).toBe(false)
    fireEvent.change(field, { target: { value: 'kho' } })
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(requests.find(request => request.init?.method === 'DELETE')?.url.pathname).toBe('/api/technical/map-areas/kho')
    expect(useToastStore.getState().toasts[0]?.title).toBe('Đã xóa khu vực Kho')
  })

  it('names exactly what keeps an area, in its detail and under the disabled "Xóa khu vực" of its row menu', async () => {
    areas = [areas[0], { ...areas[1], deleteBlockedBy: [{ code: 'MAP_ASSIGNMENT', count: 1 }, { code: 'POI', count: 2 }, { code: 'ROUTE', count: 1 }] }]
    const sentence = 'Đã có 1 lần gán robot, 2 POI, 1 tuyến, chỉ ngừng sử dụng được.'
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Thao tác khác cho Tầng 6 · v2' }))
    const entry = await screen.findByRole('menuitem', { name: 'Xóa khu vực' })
    expect(entry).toBeDisabled()
    expect(screen.getByText(sentence)).toBeInTheDocument()
    fireEvent.keyDown(entry, { key: 'Escape' })

    const tang6 = await openDetail('Tầng 6 · v2')
    expect(await within(within(tang6).getByRole('region', { name: 'Thao tác với khu vực' })).findByText(sentence)).toBeInTheDocument()
  })

  it('lists an area with no version once in the unified list as "Chưa có bản đồ", offers only Quét bằng robot and Xóa, and deletes it from its row', async () => {
    areas = [...areas, { areaKey: 'chua-co', displayName: 'Khu chưa có bản đồ', activeVersionCount: 0, versionCount: 0, canDelete: true, deleteBlockedBy: [] }]
    renderPage()
    const rows = await screen.findAllByRole('listitem', { name: 'Khu chưa có bản đồ chua-co' })
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(screen.queryByRole('region', { name: 'Khu vực chưa có bản đồ' })).not.toBeInTheDocument()
    expect(within(row).getByText('Chưa có bản đồ')).toBeInTheDocument()
    expect(within(row).getByText('Chưa có bản đồ. Quét bằng robot để tạo phiên bản 1.')).toBeInTheDocument()
    expect(within(row).getAllByRole('button')).toHaveLength(2)
    expect(within(row).getByRole('button', { name: 'Quét bằng robot' })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Xóa khu vực Khu chưa có bản đồ' })).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /Nhập bản đồ|Tải phiên bản mới|Quét lại/ })).not.toBeInTheDocument()
    fireEvent.click(within(row).getByRole('button', { name: 'Xóa khu vực Khu chưa có bản đồ' }))
    const dialog = await screen.findByRole('dialog', { name: 'Xóa khu vực Khu chưa có bản đồ?' })
    fireEvent.change(within(dialog).getByLabelText(/Gõ mã khu vực/), { target: { value: 'chua-co' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa khu vực' }))
    await waitFor(() => expect(requests.find(request => request.init?.method === 'DELETE')?.url.pathname).toBe('/api/technical/map-areas/chua-co'))
  })

  // 11/12 (scene S2): the backend takes an optional { reason } (ADR-0097); the dialog asks for it but never requires it.
  it('retires the whole area after one confirmation, with no reason required', async () => {
    renderPage()
    const tang6 = await openDetail('Tầng 6 · v2')
    fireEvent.click(within(tang6).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ngừng sử dụng khu vực Tầng 6?' })
    expect(within(dialog).getByRole('textbox', { name: /Lý do/ })).toHaveValue('')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const put = requests.find(request => request.url.pathname === '/api/technical/map-areas/tang-6/retire')!
    expect(put.init?.method).toBe('PUT')
    expect(JSON.parse(String(put.init?.body ?? '{}'))).toEqual({})
    expect(useToastStore.getState().toasts[0]?.title).toBe('Đã ngừng sử dụng khu vực Tầng 6')
  })

  it('sends the reason typed when retiring the whole area', async () => {
    renderPage()
    const tang6 = await openDetail('Tầng 6 · v2')
    fireEvent.click(within(tang6).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ngừng sử dụng khu vực Tầng 6?' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Lý do/ }), { target: { value: 'Khu vực đang sửa chữa' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const put = requests.find(request => request.url.pathname === '/api/technical/map-areas/tang-6/retire')!
    expect(JSON.parse(String(put.init?.body))).toEqual({ reason: 'Khu vực đang sửa chữa' })
  })

  it('keeps the dialog open with the server reason and the robots and Tours when the area is in use', async () => {
    retireAreaResponse = () => envelope(null, 409, 'Chưa ngừng được Tầng 6: robot amr_07 đang gán phiên bản của khu.', {
      code: 'AREA_IN_USE', blockers: [{ code: 'ROBOT', message: 'amr_07' }, { code: 'TOUR', message: 'Tour sáng' }],
    })
    renderPage()
    const tang6 = await openDetail('Tầng 6 · v2')
    fireEvent.click(within(tang6).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ngừng sử dụng khu vực Tầng 6?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng sử dụng khu vực' }))

    expect(await within(dialog).findByText('Chưa ngừng được Tầng 6: robot amr_07 đang gán phiên bản của khu.')).toBeInTheDocument()
    const reasons = within(dialog).getByRole('list', { name: 'Lý do chưa thực hiện được' })
    expect(reasons).toHaveTextContent('Robot amr_07')
    expect(reasons).toHaveTextContent('Tour Tour sáng')
  })

  it('lists retired areas, counts areas on the tab, and restores an area', async () => {
    maps = [...maps,
      item(mapVersion('thu-vien', 'Thư viện', 3, retiredOn('2026-11-10T03:00:00Z'))),
      item(mapVersion('thu-vien', 'Thư viện', 2, retiredOn('2026-11-09T03:00:00Z', 'Quét lại')))]
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng sử dụng (1)' }))
    const region = screen.getByRole('region', { name: 'Khu vực ngừng sử dụng' })
    const area = within(region).getByRole('listitem', { name: 'Khu vực Thư viện' })
    expect(area).toHaveTextContent('2 phiên bản đã ngừng')
    expect(within(area).getByRole('button', { name: 'Mở lại Thư viện · v2' })).toBeInTheDocument()
    fireEvent.click(within(area).getByRole('button', { name: 'Khôi phục khu vực Thư viện' }))

    await waitFor(() => expect(requests.some(request => request.url.pathname === '/api/technical/map-areas/thu-vien/restore')).toBe(true))
    expect(requests.find(request => request.url.pathname === '/api/technical/map-areas/thu-vien/restore')?.init?.method).toBe('PUT')
  })

  it('blocks retiring an area upfront when a robot is assigned and explains it in both detail and dialog', async () => {
    maps = [
      item(mapVersion('kho', 'Kho', 1)),
      {
        ...item(mapVersion('tang-6', 'Tầng 6', 2)),
        runningRobot: { id: 'robot-7', robotCode: 'amr_07', displayName: 'Robot tham quan 2', readiness: { state: 'READY', reason: null, checks: [] } } as unknown as MapVersionItem['runningRobot'],
        assignedRobots: [{ robotId: 'robot-7', robotCode: 'amr_07' }],
      },
      item(mapVersion('tang-6', 'Tầng 6', 1)),
    ]
    renderPage()
    const tang6 = await openDetail('Tầng 6 · v2')
    const tang6Actions = within(tang6).getByRole('region', { name: 'Thao tác với khu vực' })
    // 11/12: the maps page no longer unassigns; it names the robot and sends the user to the Robot page.
    expect(await within(tang6Actions).findByText(mapText.areaHeldByRobot('Robot tham quan 2'))).toBeInTheDocument()
    expect(within(tang6Actions).queryByRole('button', { name: 'Xóa khu vực' })).not.toBeInTheDocument()
    // 11/12 (scene S2): known up front, the retire button is not offered at all, and the row menu shows it disabled
    // with the same reason; the dialog's own alert stays for a robot assigned after the page loaded (next test).
    expect(within(tang6Actions).queryByRole('button', { name: 'Ngừng sử dụng khu vực' })).not.toBeInTheDocument()
    fireEvent.click(within(tang6).getByRole('button', { name: 'Đóng bảng chi tiết' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Thao tác khác cho Tầng 6 · v2' }))
    const entry = await screen.findByRole('menuitem', { name: 'Ngừng cả khu vực' })
    expect(entry).toBeDisabled()
    expect(entry).toHaveAttribute('title', mapText.areaHeldByRobot('amr_07'))
    expect(requests.some(request => request.url.pathname.endsWith('/retire'))).toBe(false)
  })

  it('names the robot with a link to the Robot page and keeps confirm off when the dialog opens on a held area', async () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <RetireMapAreaDialog area={{ areaKey: 'tang-6', displayName: 'Tầng 6' } as MapAreaOption} title="Tầng 6"
        assignedRobots={[{ robotId: 'robot-7', robotCode: 'amr_07', displayName: 'Robot tham quan 2' }]} onClose={() => {}} />
    </MemoryRouter></QueryClientProvider>)
    const dialog = await screen.findByRole('dialog', { name: 'Ngừng sử dụng khu vực Tầng 6?' })
    const alert = within(dialog).getByRole('alert', { name: 'Chưa ngừng được' })
    expect(alert).toHaveTextContent('Robot đang giữ bản đồ của khu vực này. Gỡ gán bản đồ cho robot trong trang Robot trước, rồi quay lại đây:')
    expect(within(alert).getByRole('link', { name: 'Robot tham quan 2 (amr_07)' })).toHaveAttribute('href', '/technical/robots?robot=robot-7')
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Ngừng sử dụng khu vực' })).toBeDisabled()
  })
})
