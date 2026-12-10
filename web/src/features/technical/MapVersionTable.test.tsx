import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MapVersionTable } from './MapVersionTable'
import type { MapRunningRobot, MapVersionItem, RobotReadiness } from './api/technical'

const raster = vi.hoisted(() => ({ state: { map: null as { imageUrl: string; width: number; height: number } | null, error: null as string | null, retry: vi.fn() } }))
vi.mock('../administration/pois/map/use-map-raster', () => ({ useMapRaster: () => raster.state }))

const version = (areaKey: string, areaName: string, versionNumber: number, overrides: Partial<MapVersionItem> = {}) => ({
  map: { id: `${areaKey}-${versionNumber}`, areaKey, areaName, versionNumber, packageFileName: `${areaKey}-v${versionNumber}.zip`, packageSha256: 'a'.repeat(64),
    imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-10-29T03:00:00Z' },
  latestDeployment: null, technicalCheckStatus: 'PENDING', canUseForPoiPreparation: false, preparationBlockReasonCode: 'NO_CHECK', preparationBlockReason: 'Chưa có kết quả kiểm tra kỹ thuật.',
  preparationEvidence: null, currentlyDeployedOn: [], runningRobot: null, ...overrides,
}) as unknown as MapVersionItem
const passed = { technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null,
  preparationEvidence: { robotCode: 'amr_01', checkedAt: '2026-10-30T08:14:00Z' } } as unknown as Partial<MapVersionItem>
const ready = (mapLabel: string): RobotReadiness => ({ state: 'READY', reasonCode: null, reason: null, mapVersionId: null, mapLabel, deploymentCheckedAt: '2026-10-30T08:14:00Z', reportingOnAssignedMap: true })
const running = (overrides: Partial<MapRunningRobot> = {}): { runningRobot: MapRunningRobot } => ({ runningRobot: { id: 'robot-1', robotCode: 'amr_01', displayName: null, readiness: ready('Tầng 6 · v1'), ...overrides } })
// "Robot đang chạy" comes from the server's runningRobot (spec W3); currentlyDeployedOn is no longer read.
const onRobot = running()
const show = (items: MapVersionItem[]) => {
  const onRescan = vi.fn()
  const onUpload = vi.fn()
  const onRetire = vi.fn()
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MapVersionTable items={items} onRescan={onRescan} onUpload={onUpload} onRetire={onRetire} /></MemoryRouter></QueryClientProvider>)
  return { onRescan, onUpload, onRetire }
}
/** One block per area, in list order. */
const areaBlocks = () => [...screen.getByRole('list', { name: 'Các khu vực' }).children] as HTMLElement[]
/** The version rows of one area block, newest first. */
const versionRows = (area: HTMLElement) => within(within(area).getByRole('list', { name: /^Phiên bản của/ })).getAllByRole('listitem')

describe('MapVersionTable', () => {
  // "Gán cho robot…" lists the registered robots.
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }))) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('stacks each area with its versions under it and keeps the file facts for the detail', () => {
    show([version('tang-6', 'Tầng 6', 1, { ...passed, ...onRobot })])
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const [area] = areaBlocks()
    expect(area).toHaveTextContent('Tầng 6')
    expect(area).toHaveTextContent('1 phiên bản')
    const [row] = versionRows(area)
    expect(row).toHaveTextContent('Phiên bản 1 · mới nhất')
    expect(row).toHaveTextContent('Tải lên 29/10/2026 10:00')
    expect(row).toHaveTextContent('amr_01 đang dùng')
    // The pill shows the deployment check status ("Đã kiểm · <robot>" or "Chưa kiểm").
    expect(within(row).getByText('Đã kiểm · amr_01')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Ghi kết quả kiểm tra' })).not.toBeInTheDocument()
    expect(within(area).queryByText('tang-6')).not.toBeInTheDocument()
    expect(screen.queryByText('tang-6-v1.zip')).not.toBeInTheDocument()
  })

  it('opens the left-out facts from the eye, and acts on that version from there', async () => {
    const later = version('a', 'A', 2, passed)
    const { onUpload } = show([later, version('a', 'A', 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    const detail = screen.getByRole('dialog', { name: 'A · v2' })
    expect(detail).toHaveTextContent('Dùng được để soạn POI')
    expect(detail).toHaveTextContent('a-v2.zip')
    expect(detail).toHaveTextContent('a'.repeat(64))
    // One-way rule: Maps never assigns robots or records deployment checks.
    expect(within(detail).queryByRole('button', { name: 'Ghi kết quả kiểm tra' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Gán cho robot…' })).not.toBeInTheDocument()
    expect(detail).toHaveTextContent('Chưa robot nào dùng bản đồ này. Gán trong trang Robot → Thiết lập → Bản đồ của robot.')
    expect(within(detail).getByRole('link', { name: 'Mở trang Robot' })).toHaveAttribute('href', '/technical/robots')
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    expect(screen.getByRole('dialog', { name: 'A · v1' })).toHaveTextContent('phiên bản cũ, mới nhất là phiên bản 2')
    fireEvent.click(screen.getByRole('button', { name: 'Tải phiên bản mới' }))
    expect(onUpload).toHaveBeenCalledWith({ areaKey: 'a', displayName: 'A' })
  })

  it('puts "Tải xuống .zip" on every version, whatever its source, and saves the package fetched by its id', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:map')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
    vi.mocked(fetch).mockImplementation(async input => String(input).includes('/package')
      ? new Response(new Blob(['zip']), { status: 200, headers: { 'Content-Type': 'application/zip' } })
      : new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }))
    const scanned = version('a', 'A', 3, { map: { ...version('a', 'A', 3).map, source: 'ROBOT_SCAN', scannedByRobotCode: 'amr_01' } } as Partial<MapVersionItem>)
    show([scanned, version('a', 'A', 2), version('a', 'A', 1)])
    const [newest, second, oldest] = versionRows(areaBlocks()[0])
    expect(within(newest).getByRole('button', { name: 'Tải xuống .zip A · v3' })).toBeInTheDocument()
    expect(within(second).getByRole('button', { name: 'Tải xuống .zip A · v2' })).toBeInTheDocument()
    fireEvent.click(within(oldest).getByRole('button', { name: 'Tải xuống .zip A · v1' }))
    await waitFor(() => expect(saved).toEqual(['a-v1.zip']))
    const [input, init] = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/package'))!
    expect(String(input)).toMatch(/\/api\/maps\/versions\/a-1\/package$/)
    expect(init?.method ?? 'GET').toBe('GET')
    // No review state: the pills stay "Chưa kiểm" / "Đã kiểm".
    expect(within(newest).getByText('Chưa kiểm')).toBeInTheDocument()
    click.mockRestore()
  })

  it('says which robot runs the area, read-only, and links to that robot to change it', () => {
    show([version('a', 'A', 2, passed), version('a', 'A', 1, { ...passed, ...running({ id: 'robot-7', robotCode: 'amr_07', displayName: 'AMR 07', readiness: ready('A · v1') }) })])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    const newest = screen.getByRole('dialog', { name: 'A · v2' })
    expect(newest).toHaveTextContent('AMR 07 đang chạy phiên bản 1.')
    expect(newest).toHaveTextContent('Chưa robot nào dùng bản đồ này. Gán trong trang Robot → Thiết lập → Bản đồ của robot.')
    expect(within(newest).getByRole('link', { name: 'Mở trang Robot' })).toHaveAttribute('href', '/technical/robots')
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Robot đang dùng: AMR 07 (amr_07)')
    expect(within(detail).getByRole('link', { name: 'Mở thiết lập robot' })).toHaveAttribute('href', '/technical/robots?robot=robot-7')
    expect(detail).toHaveTextContent('Sẵn sàng · A · v1')
    expect(within(detail).queryByRole('button', { name: /Gán bản đồ|Đổi bản đồ|Gán cho robot/ })).not.toBeInTheDocument()
  })

  it('keeps the checks that once passed as read-only history, apart from the running robot', () => {
    show([version('a', 'A', 1, passed)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Chưa robot nào dùng bản đồ này. Gán trong trang Robot → Thiết lập → Bản đồ của robot.')
    expect(detail).toHaveTextContent(/Đã từng kiểm tra đạtamr_01 · /)
  })

  it('offers to retire the version shown in the detail', () => {
    const older = version('a', 'A', 1)
    const { onRetire } = show([version('a', 'A', 2, passed), older])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng sử dụng phiên bản này' }))
    expect(onRetire).toHaveBeenCalledWith(older)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says when no robot holds the area', () => {
    show([version('a', 'A', 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Chưa robot nào dùng bản đồ này. Gán trong trang Robot → Thiết lập → Bản đồ của robot.')
    expect(within(detail).getByRole('link', { name: 'Mở trang Robot' })).toHaveAttribute('href', '/technical/robots')
  })

  it('shows the uploaded floor plan in the detail, and says so when it cannot load', () => {
    raster.state = { map: { imageUrl: 'data:image/png;base64,AA==', width: 100, height: 80 }, error: null, retry: vi.fn() }
    show([version('tang-6', 'Tầng 6', 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết Tầng 6 · v1' }))
    expect(screen.getByRole('img', { name: 'Bản đồ Tầng 6 · v1' })).toHaveAttribute('src', 'data:image/png;base64,AA==')
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    const retry = vi.fn()
    raster.state = { map: null, error: 'Máy chủ không trả về được bản đồ này.', retry }
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết Tầng 6 · v1' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Máy chủ không trả về được bản đồ này.')
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại bản đồ' }))
    expect(retry).toHaveBeenCalled()
    raster.state = { map: null, error: null, retry: vi.fn() }
  })

  it('computes check status pill from deployment check data: Chưa kiểm when no PASS (including FAIL-only), Đã kiểm · <robot> for latest PASS, and Tệp không hợp lệ for invalid files', () => {
    const multiplePasses: Partial<MapVersionItem> = {
      technicalCheckStatus: 'PASSED',
      canUseForPoiPreparation: true,
      preparationBlockReasonCode: null,
      preparationBlockReason: null,
      preparationEvidence: { id: 'chk-1', mapVersionId: 'e-1', robotCode: 'amr_01', packageSha256: 'a'.repeat(64), localizationPassed: true, displayPassed: true, passed: true, evidenceNote: 'OK', checkedAt: '2026-10-30T08:14:00Z' },
      latestDeployment: { id: 'chk-2', mapVersionId: 'e-1', robotCode: 'amr_05', packageSha256: 'a'.repeat(64), localizationPassed: true, displayPassed: true, passed: true, evidenceNote: 'OK', checkedAt: '2026-12-09T09:00:00Z' },
    }
    const failOnly: Partial<MapVersionItem> = {
      technicalCheckStatus: 'FAILED',
      latestDeployment: { id: 'chk-fail', mapVersionId: 'b-2', robotCode: 'amr_02', packageSha256: 'a'.repeat(64), localizationPassed: false, displayPassed: false, passed: false, evidenceNote: 'Drift', checkedAt: '2026-12-08T09:00:00Z' },
      preparationEvidence: null,
    }
    show([
      version('a', 'A', 3),
      version('b', 'B', 2, failOnly),
      version('c', 'C', 1, { map: { ...version('c', 'C', 1).map, validationStatus: 'INVALID' } as MapVersionItem['map'] }),
      version('d', 'D', 1, passed),
      version('e', 'E', 1, multiplePasses),
    ])
    const pill = (area: HTMLElement) => versionRows(area)[0].querySelector('span.rounded-full.whitespace-nowrap')?.textContent ?? null
    expect(areaBlocks().map(pill)).toEqual(['Chưa kiểm', 'Chưa kiểm', 'Tệp không hợp lệ', 'Đã kiểm · amr_01', 'Đã kiểm · amr_05'])
    expect(versionRows(areaBlocks()[3])[0]).toHaveTextContent('Dùng được để soạn POI')
  })

  it('finds an area by name or key', () => {
    show([version('thu-vien', 'Thư viện', 1), version('tang-6', 'Tầng 6', 1)])
    fireEvent.change(screen.getByLabelText('Tìm khu vực'), { target: { value: 'TANG-6' } })
    expect(areaBlocks()).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Tìm khu vực'), { target: { value: 'không có' } })
    expect(screen.getByText('Không có khu vực nào phù hợp')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
    expect(areaBlocks()).toHaveLength(2)
  })

  it('keeps the areas in the order the API lists them', () => {
    show([version('b', 'Tầng 10', 1, passed), version('a', 'Tầng 2', 3), version('c', 'Áo', 2, { ...passed, ...onRobot })])
    expect(areaBlocks().map(area => area.getAttribute('aria-label'))).toEqual(['Tầng 10 b', 'Tầng 2 a', 'Áo c'])
  })

  it('goes back to the first page when the search changes', () => {
    show(Array.from({ length: 12 }, (_, index) => version(`area-${index}`, `Khu ${index}`, 1)))
    const pages = () => screen.getByRole('navigation', { name: 'Phân trang danh sách bản đồ' })
    fireEvent.click(within(pages()).getByRole('button', { name: /sau/i }))
    expect(pages()).toHaveTextContent('11-12 trên 12')
    fireEvent.change(screen.getByLabelText('Tìm khu vực'), { target: { value: 'khu' } })
    expect(pages()).toHaveTextContent('1-10 trên 12')
  })

  it('shows the newest version in full, folds older ones to one grey line each, and keeps the history in the detail', () => {
    show([version('tang-6', 'Tầng 6', 1, { ...passed, ...onRobot }), version('tang-6', 'Tầng 6', 3), version('tang-6', 'Tầng 6', 2), version('test123', 'Tầng 6', 1)])
    const [tang6, test123] = areaBlocks()
    expect(areaBlocks()).toHaveLength(2)
    expect(tang6).toHaveTextContent('3 phiên bản')
    const [newest, v2, v1] = versionRows(tang6)
    expect(newest).toHaveTextContent('Phiên bản 3 · mới nhất')
    expect(newest).toHaveTextContent('Chưa kiểm')
    expect(newest).not.toHaveTextContent('đang dùng')
    // The grey line itself; "Tải xuống .zip" sits beside it.
    const line = (row: HTMLElement) => within(row).getByRole('button', { name: /^Xem chi tiết/ })
    expect(line(v2)).toHaveTextContent(/^v2 · 29\/10 · Tải lên · chưa kiểm$/)
    // "<robot> đang dùng" only on the version a robot is assigned to, on the line of its check label.
    expect(line(v1)).toHaveTextContent(/^v1 · 29\/10 · Tải lên · đã kiểm · amr_01 · amr_01 đang dùng$/)
    expect(versionRows(test123)).toHaveLength(1)
    // A grey line opens that version's detail.
    fireEvent.click(within(v2).getByRole('button', { name: 'Xem chi tiết Tầng 6 · tang-6 · v2' }))
    expect(screen.getByRole('dialog', { name: 'Tầng 6 · tang-6 · v2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(within(tang6).getByRole('button', { name: 'Xem chi tiết Tầng 6 · tang-6 · v3' }))
    const history = within(screen.getByRole('dialog', { name: 'Tầng 6 · tang-6 · v3' })).getByRole('region', { name: 'Lịch sử phiên bản' })
    expect(within(history).getAllByRole('listitem').map(item => item.textContent?.slice(0, 11))).toEqual(['Phiên bản 3', 'Phiên bản 2', 'Phiên bản 1'])
  })

  it('shows three versions of a long history and the rest on request', () => {
    show(Array.from({ length: 6 }, (_, index) => version('a', 'A', 6 - index)))
    const [area] = areaBlocks()
    expect(versionRows(area)).toHaveLength(3)
    fireEvent.click(within(area).getByRole('button', { name: 'Hiện thêm 3 phiên bản cũ' }))
    expect(versionRows(area)).toHaveLength(6)
    expect(within(area).queryByRole('button', { name: /Hiện thêm/ })).not.toBeInTheDocument()
  })

  it('keeps only the versions a filter counts, and marks the newest only when it is one of them', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MapVersionTable items={[version('a', 'A', 2), version('a', 'A', 1, passed), version('b', 'B', 1)]} filter={item => item.canUseForPoiPreparation} onUpload={vi.fn()} onRetire={vi.fn()} /></MemoryRouter></QueryClientProvider>)
    const [area] = areaBlocks()
    expect(areaBlocks()).toHaveLength(1)
    expect(area).toHaveTextContent('2 phiên bản')
    expect(versionRows(area)).toHaveLength(1)
    expect(versionRows(area)[0]).toHaveTextContent(/^v1 · /)
    expect(versionRows(area)[0]).not.toHaveTextContent('mới nhất')
  })

  it('pages ten versions at a time', () => {
    show(Array.from({ length: 12 }, (_, index) => version(`area-${index}`, `Khu ${index}`, 1)))
    expect(areaBlocks()).toHaveLength(10)
    expect(screen.getByRole('navigation', { name: 'Phân trang danh sách bản đồ' })).toHaveTextContent('1-10 trên 12')
  })

  it('names the robot running a version by name, and only that robot', () => {
    show([version('a', 'A', 1, { ...passed, ...running({ displayName: 'AMR 01', readiness: ready('A · v1') }) }), version('b', 'B', 1, { ...passed, currentlyDeployedOn: [{ robotCode: 'amr_09', checkedAt: '2026-10-30T08:14:00Z' }] })])
    const [ran, notYet] = areaBlocks()
    expect(versionRows(ran)[0]).toHaveTextContent('AMR 01 đang dùng')
    // currentlyDeployedOn ("last check passed here") no longer means running here.
    expect(versionRows(notYet)[0]).not.toHaveTextContent('amr_09')
    expect(versionRows(notYet)[0]).not.toHaveTextContent('đang dùng')
  })

  describe('the area title badge, from the version in use', () => {
    const header = (area: HTMLElement) => area.firstElementChild as HTMLElement

    it('reads "Đã gán · <robot> · đã kiểm" when the assigned robot passed on that version, even if it is not the newest', () => {
      show([version('a', 'A', 2), version('a', 'A', 1, { ...passed, ...onRobot })])
      expect(within(header(areaBlocks()[0])).getByText('Đã gán · amr_01 · đã kiểm')).toBeInTheDocument()
    })

    it('reads "Đã gán · <robot> · chưa kiểm" when the assigned version has no passed check', () => {
      show([version('a', 'A', 2, onRobot), version('a', 'A', 1, passed)])
      const title = header(areaBlocks()[0])
      expect(within(title).getByText('Đã gán · amr_01 · chưa kiểm')).toBeInTheDocument()
      expect(within(title).queryByText(/đã kiểm/)).not.toBeInTheDocument()
    })

    it('reads "chưa kiểm" when only another robot passed on the assigned version (latestPassedDeployment)', () => {
      show([version('a', 'A', 1, { ...onRobot, latestPassedDeployment: { robotId: 'robot-9', robotCode: 'amr_09', recordedAt: '2026-12-08T09:00:00Z', packageSha256: 'a'.repeat(64) } })])
      expect(within(header(areaBlocks()[0])).getByText('Đã gán · amr_01 · chưa kiểm')).toBeInTheDocument()
    })

    it('names the robot from assignedRobots (not runningRobot) and checks it against latestPassedDeployment', () => {
      const pass = { robotId: 'robot-5', robotCode: 'amr_05', recordedAt: '2026-12-08T09:00:00Z', packageSha256: 'a'.repeat(64) }
      show([
        version('a', 'A', 1, { ...onRobot, assignedRobots: [{ robotId: 'robot-5', robotCode: 'amr_05' }], latestPassedDeployment: pass }),
        version('b', 'B', 1, { assignedRobots: [{ robotId: 'robot-6', robotCode: 'amr_06' }], latestPassedDeployment: null }),
        // runningRobot alone no longer means assigned once the server sends assignedRobots.
        version('c', 'C', 1, { ...onRobot, assignedRobots: [], latestPassedDeployment: null }),
      ])
      const [a, b, c] = areaBlocks().map(header)
      expect(within(a).getByText('Đã gán · amr_05 · đã kiểm')).toBeInTheDocument()
      expect(within(b).getByText('Đã gán · amr_06 · chưa kiểm')).toBeInTheDocument()
      expect(within(c).getByText('Chưa có robot')).toBeInTheDocument()
    })

    it('reads "Chưa có robot" when no robot is assigned to any version, whatever was checked', () => {
      show([version('a', 'A', 2, passed), version('a', 'A', 1)])
      const title = header(areaBlocks()[0])
      expect(title).toHaveTextContent(/^AChưa có robot2 phiên bảnQuét lạiTải phiên bản mới$/)
    })

    it('takes the newest assigned version when more than one robot holds a version of the area', () => {
      show([version('a', 'A', 3), version('a', 'A', 2, running({ id: 'robot-2', robotCode: 'amr_02' })), version('a', 'A', 1, { ...passed, ...onRobot })])
      const title = header(areaBlocks()[0])
      expect(within(title).getByText('Đã gán · amr_02 · chưa kiểm')).toBeInTheDocument()
    })

    it('puts "Quét lại" and "Tải phiên bản mới" on each area, opening rescan or upload for that area only', () => {
      const { onRescan, onUpload } = show([version('a', 'A', 1), version('b', 'B', 1)])
      const rescanA = within(header(areaBlocks()[0])).getByRole('button', { name: 'Quét lại cho A a' })
      const uploadB = within(header(areaBlocks()[1])).getByRole('button', { name: 'Tải phiên bản mới cho B b' })
      expect(rescanA).toBeEnabled()
      expect(rescanA).not.toHaveClass('border')
      expect(uploadB).toHaveClass('border')
      fireEvent.click(rescanA)
      expect(onRescan).toHaveBeenCalledWith({ areaKey: 'a', displayName: 'A' })
      fireEvent.click(uploadB)
      expect(onUpload).toHaveBeenCalledWith({ areaKey: 'b', displayName: 'B' })
    })

    it('disables "Quét lại" with the assigned robot code when any version holds a robot, and leaves unassigned areas enabled', () => {
      const { onRescan } = show([
        version('a', 'A', 2),
        version('a', 'A', 1, { ...passed, ...onRobot }),
        version('b', 'B', 1, { assignedRobots: [{ robotId: 'robot-2', robotCode: 'amr_02' }], runningRobot: null }),
        version('c', 'C', 1, { assignedRobots: [], runningRobot: null }),
      ])
      const [areaA, areaB, areaC] = areaBlocks()
      const rescanA = within(header(areaA)).getByRole('button', { name: 'Quét lại cho A a' })
      const rescanB = within(header(areaB)).getByRole('button', { name: 'Quét lại cho B b' })
      const rescanC = within(header(areaC)).getByRole('button', { name: 'Quét lại cho C c' })
      expect(rescanA).toBeDisabled()
      expect(rescanA).toHaveAttribute('title', 'Bỏ gán amr_01 trước khi quét lại')
      expect(rescanA).toHaveAccessibleDescription('Bỏ gán amr_01 trước khi quét lại')
      expect(within(areaA).getByText('Bỏ gán amr_01 trước khi quét lại')).toBeInTheDocument()
      fireEvent.click(rescanA)
      expect(onRescan).not.toHaveBeenCalled()

      expect(rescanB).toBeDisabled()
      expect(rescanB).toHaveAttribute('title', 'Bỏ gán amr_02 trước khi quét lại')
      expect(within(areaB).getByText('Bỏ gán amr_02 trước khi quét lại')).toBeInTheDocument()

      expect(rescanC).toBeEnabled()
      expect(rescanC).not.toHaveAttribute('title')
      expect(within(areaC).queryByText(/trước khi quét lại/)).not.toBeInTheDocument()
      fireEvent.click(rescanC)
      expect(onRescan).toHaveBeenCalledWith({ areaKey: 'c', displayName: 'C' })
    })
  })

  describe('ADR-0092: where a version came from', () => {
    const withSource = (item: MapVersionItem, source: Partial<MapVersionItem['map']>) => ({ ...item, map: { ...item.map, ...source } }) as MapVersionItem
    const scanned = { source: 'ROBOT_SCAN', scannedByRobotCode: 'amr_05', scanEndedAt: '2026-12-09T03:40:00Z' } as const
    const edited = { source: 'EDITED', sourceMapVersionId: 'c-1', sourceVersionNumber: 1 } as const

    it('prints where each version came from in its row, and in the history', () => {
      show([withSource(version('a', 'A', 1), { source: 'UPLOAD' }), withSource(version('b', 'B', 1), scanned), withSource(version('c', 'C', 2), edited), withSource(version('c', 'C', 1), scanned), version('d', 'D', 1)])
      const origins = areaBlocks().map(area => versionRows(area).map(row => row.textContent ?? ''))
      expect(origins[0][0]).toContain('Tải lên')
      expect(origins[1][0]).toContain('Robot quét · amr_05 · 09/12')
      expect(origins[2][0]).toContain('Tải lên · chỉnh từ v1')
      expect(origins[3][0]).toContain('Tải lên')
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết C · v2' }))
      const history = within(screen.getByRole('dialog', { name: 'C · v2' })).getByRole('region', { name: 'Lịch sử phiên bản' })
      expect(within(history).getAllByRole('listitem').map(item => item.textContent)).toEqual([expect.stringContaining('Tải lên · chỉnh từ v1'), expect.stringContaining('Robot quét · amr_05 · 09/12')])
    })

    it('offers Tải xuống .zip without Tải bản chỉnh or its hint on scanned, edited, and uploaded versions', () => {
      show([withSource(version('b', 'B', 2), edited), withSource(version('b', 'B', 1), scanned), withSource(version('a', 'A', 1), { source: 'UPLOAD' })])
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết B · v2' }))
      let detail = within(screen.getByRole('dialog', { name: 'B · v2' }))
      expect(detail.getByRole('button', { name: 'Tải xuống .zip' })).toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải về' })).not.toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Ngừng sử dụng phiên bản này' })).toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Tải phiên bản mới' })).toBeInTheDocument()

      fireEvent.click(detail.getByRole('button', { name: 'Xem phiên bản 1' }))
      detail = within(screen.getByRole('dialog', { name: 'B · v1' }))
      expect(detail.getByRole('button', { name: 'Tải xuống .zip' })).toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()

      fireEvent.click(detail.getByRole('button', { name: 'Đóng' }))
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
      detail = within(screen.getByRole('dialog', { name: 'A · v1' }))
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Tải xuống .zip' })).toBeInTheDocument()
    })

    it('offers "Gán cho robot để kiểm" and "Tải xuống .zip" on an unchecked valid version, opening the assignment modal preselected with that version and policy note', async () => {
      const uncheckedScanned = withSource(version('b', 'B', 2), { ...scanned, scannedByRobotId: 'robot-5', mapKey: 'b-v2' })
      const checkedPrev = withSource(version('b', 'B', 1, passed), { source: 'UPLOAD', mapKey: 'b-v1' })
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost')
        if (url.pathname === '/api/technical/physical-robots') {
          return new Response(JSON.stringify({
            success: true,
            data: [{
              id: 'robot-5', robotCode: 'amr_05', displayName: 'Robot 5', firstAcceptedSyncAt: '2026-12-09T01:00:00Z',
              firstAcceptedMapKey: null, firstAcceptedFrameId: null, connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-12-09T02:00:00Z',
              rowVersion: 'AAAA', credentialStatus: 'ACTIVE', assignedMapVersionId: null, assignedAreaName: null, assignedVersionNumber: null,
              assignedMapKey: null, assignedFrameId: null, mapAssignedAt: null, mapAssignedByName: null, latestDeployedMapKey: null,
              latestDeployedFrameId: null, latestDeploymentPassed: null, needsInspection: false, currentTourId: null, currentTourName: null,
              currentTourState: null, isDispatchEnabled: false, activeMappingSession: null,
            }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        if (url.pathname === '/api/technical/map-areas') {
          return new Response(JSON.stringify({ success: true, data: [{ areaKey: 'b', displayName: 'B' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        if (url.pathname === '/api/maps/versions') {
          return new Response(JSON.stringify({ success: true, data: [uncheckedScanned, checkedPrev] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        return new Response(JSON.stringify({ success: true, data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }))

      show([uncheckedScanned, checkedPrev])
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết B · v2' }))
      const detail = within(screen.getByRole('dialog', { name: 'B · v2' }))
      expect(detail.getByRole('button', { name: 'Tải xuống .zip' })).toBeInTheDocument()
      const assignBtn = detail.getByRole('button', { name: 'Gán cho robot để kiểm' })
      expect(assignBtn).toBeInTheDocument()

      fireEvent.click(assignBtn)
      const modal = within(await screen.findByRole('dialog', { name: 'Bản đồ của amr_05' }))
      expect(modal.getByText(/Có thể gán trước khi bản đồ có kiểm tra triển khai đạt, nhưng robot chỉ sẵn sàng nhận Tour khi đã kiểm tra triển khai đạt trên đúng phiên bản này\./)).toBeInTheDocument()
      await waitFor(() => expect(modal.getByLabelText('Phiên bản bản đồ')).toHaveValue('b-2'))
      expect(modal.getByRole('option', { name: /Phiên bản 2 \(mới nhất\) .* \(chưa kiểm\)/ })).toBeInTheDocument()
      expect(modal.getByRole('option', { name: /Phiên bản 1 .* \(đã kiểm · amr_01\)/ })).toBeInTheDocument()
    })

    it('uses latestPassedDeployment for "Đã kiểm · robot" even after a later FAIL, and shows "Chưa kiểm" when null', () => {
      const passThenFail = version('c', 'C', 2, {
        technicalCheckStatus: 'FAILED',
        canUseForPoiPreparation: false,
        latestDeployment: { id: 'fail-2', mapVersionId: 'c-2', robotCode: 'amr_02', packageSha256: 'a'.repeat(64), localizationPassed: false, displayPassed: false, passed: false, evidenceNote: 'Fail', checkedAt: '2026-12-09T09:00:00Z' },
        latestPassedDeployment: { robotCode: 'amr_01', recordedAt: '2026-12-08T09:00:00Z', packageSha256: 'a'.repeat(64) },
      })
      const neverPassed = version('c', 'C', 1, {
        latestPassedDeployment: null,
        latestDeployment: null,
      })
      show([passThenFail, neverPassed])
      const [area] = areaBlocks()
      const [row2, row1] = versionRows(area)
      expect(within(row2).getByText('Đã kiểm · amr_01')).toBeInTheDocument()
      expect(row1).toHaveTextContent('v1 · 29/10 · Tải lên · chưa kiểm')
    })
  })
})
