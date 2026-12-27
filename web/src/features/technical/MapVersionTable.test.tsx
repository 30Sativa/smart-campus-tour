import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MapVersionTable } from './MapVersionTable'
import type { PhysicalRobotOption, RobotReadiness } from '../robots/api/robots'
import type { MapRunningRobot, MapVersionItem } from '../maps/api/maps'

const raster = vi.hoisted(() => ({ state: { map: null as { imageUrl: string; width: number; height: number } | null, error: null as string | null, retry: vi.fn() } }))
vi.mock('../maps/raster/use-map-raster', () => ({ useMapRaster: () => raster.state }))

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
/** The one status badge of an area row. */
const status = (area: HTMLElement) => area.querySelector('span.rounded-full.whitespace-nowrap')?.textContent ?? null
/** The "N phiên bản cũ" toggle of an area row. */
const olderToggle = (area: HTMLElement) => within(area).getByRole('button', { name: /phiên bản cũ$/ })
/** The older versions of an area row, newest first, after opening its toggle. */
const olderRows = (area: HTMLElement) => {
  const toggle = olderToggle(area)
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
  return within(within(area).getByRole('list', { name: /^Phiên bản cũ của/ })).getAllByRole('listitem')
}
/** Opens an area row's "..." menu. */
const openMenu = (area: HTMLElement) => {
  fireEvent.click(within(area).getByRole('button', { name: /^Thao tác khác cho/ }))
  return screen.getByRole('menu')
}

describe('MapVersionTable', () => {
  // "Gán cho robot…" lists the registered robots.
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }))) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('puts each area on one row with its newest version and separate map and robot status', () => {
    show([version('tang-6', 'Tầng 6', 1, { ...passed, ...onRobot })])
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const [area] = areaBlocks()
    expect(within(area).getByRole('button', { name: 'Xem chi tiết Tầng 6 · v1' })).toHaveTextContent(/^Tầng 6$/)
    expect(area).toHaveTextContent('Phiên bản 1 · Tải lên 29/10/2026 10:00')
    expect(status(area)).toBe('Đã kiểm tra')
    expect(area.querySelectorAll('span.rounded-full.whitespace-nowrap')).toHaveLength(1)
    expect(area).toHaveTextContent('Đang gán: amr_01')
    expect(area).toHaveTextContent('Sẵn sàng tại khu vực')
    expect(within(area).queryByRole('button', { name: /phiên bản cũ$/ })).not.toBeInTheDocument()
    expect(within(area).queryByRole('button', { name: 'Ghi kết quả kiểm tra' })).not.toBeInTheDocument()
    expect(within(area).queryByText('tang-6')).not.toBeInTheDocument()
    expect(screen.queryByText('tang-6-v1.zip')).not.toBeInTheDocument()
  })

  it('opens the left-out facts from the eye, and acts on that version from there', async () => {
    const later = version('a', 'A', 2, passed)
    const { onUpload } = show([later, version('a', 'A', 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    const detail = screen.getByRole('dialog', { name: 'A · v2' })
    // The detail opens as a popup centred over the list, not a panel pinned to the right edge.
    expect(detail.parentElement).toHaveClass('grid', 'place-items-center')
    expect(detail).not.toHaveClass('right-0')
    expect(detail).toHaveTextContent('Dùng được để soạn POI')
    expect(detail).toHaveTextContent('a-v2.zip')
    expect(detail).toHaveTextContent('a'.repeat(64))
    // One-way rule: Maps never assigns robots or records deployment checks.
    expect(within(detail).queryByRole('button', { name: 'Ghi kết quả kiểm tra' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Gán cho robot…' })).not.toBeInTheDocument()
    expect(detail).toHaveTextContent('Chưa robot nào dùng phiên bản này.')
    expect(within(detail).queryByRole('link', { name: 'Mở trang Robot' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    expect(screen.getByRole('dialog', { name: 'A · v1' })).toHaveTextContent('phiên bản cũ, mới nhất là phiên bản 2')
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên phiên bản đã sửa (.zip)' }))
    expect(onUpload).toHaveBeenCalledWith({ areaKey: 'a', displayName: 'A' })
  })

  it('puts "Tải xuống .zip" on every version (the menu for the newest, an icon for older ones) and saves the package fetched by its id', async () => {
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:map')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
    vi.mocked(fetch).mockImplementation(async input => String(input).includes('/package')
      ? new Response(new Blob(['zip']), { status: 200, headers: { 'Content-Type': 'application/zip' } })
      : new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }))
    const scanned = version('a', 'A', 3, { map: { ...version('a', 'A', 3).map, source: 'ROBOT_SCAN', scannedByRobotCode: 'amr_01' } } as Partial<MapVersionItem>)
    show([scanned, version('a', 'A', 2), version('a', 'A', 1)])
    const [area] = areaBlocks()
    const [second, oldest] = olderRows(area)
    expect(within(second).getByRole('button', { name: 'Tải xuống .zip A · v2' })).toBeInTheDocument()
    fireEvent.click(within(oldest).getByRole('button', { name: 'Tải xuống .zip A · v1' }))
    await waitFor(() => expect(saved).toEqual(['a-v1.zip']))
    const [input, init] = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/package'))!
    expect(String(input)).toMatch(/\/api\/maps\/versions\/a-1\/package$/)
    expect(init?.method ?? 'GET').toBe('GET')
    fireEvent.click(within(openMenu(area)).getByRole('menuitem', { name: 'Tải .zip về sửa' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    await waitFor(() => expect(saved).toEqual(['a-v1.zip', 'a-v3.zip']))
    // No review state: the status stays "Chưa kiểm triển khai" / "Đã kiểm".
    expect(status(area)).toBe('Chưa kiểm triển khai')
    click.mockRestore()
  })

  it('says which robot runs the area, read-only, and links to that robot to change it', () => {
    show([version('a', 'A', 2, passed), version('a', 'A', 1, { ...passed, ...running({ id: 'robot-7', robotCode: 'amr_07', displayName: 'AMR 07', readiness: ready('A · v1') }) })])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    const newest = screen.getByRole('dialog', { name: 'A · v2' })
    expect(newest).toHaveTextContent('AMR 07 đang chạy phiên bản 1.')
    expect(newest).toHaveTextContent('Chưa robot nào dùng phiên bản này.')
    expect(within(newest).queryByRole('link', { name: 'Mở thiết lập robot' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Robot đang dùng: AMR 07 (amr_07)')
    // The robot's setup is opened from the Robot page, not from the map.
    expect(within(detail).queryByRole('button', { name: 'Mở thiết lập robot' })).not.toBeInTheDocument()
    expect(detail).toHaveTextContent('Sẵn sàng · A · v1')
    expect(within(detail).queryByRole('button', { name: /Gán bản đồ|Đổi bản đồ|Gán cho robot/ })).not.toBeInTheDocument()
  })

  it('keeps the checks that once passed as read-only history, apart from the running robot', () => {
    show([version('a', 'A', 1, passed)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Chưa robot nào dùng phiên bản này.')
    expect(detail).toHaveTextContent(/Đã từng kiểm tra đạtamr_01 · /)
  })

  it('offers to retire the version shown in the detail', () => {
    const older = version('a', 'A', 1)
    const { onRetire } = show([version('a', 'A', 2, passed), older])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiên bản 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng phiên bản v1' }))
    expect(onRetire).toHaveBeenCalledWith(older)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says when no robot holds the area', () => {
    show([version('a', 'A', 1)])
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
    const detail = screen.getByRole('dialog', { name: 'A · v1' })
    expect(detail).toHaveTextContent('Chưa robot nào dùng phiên bản này.')
    expect(within(detail).queryByRole('link', { name: 'Mở trang Robot' })).not.toBeInTheDocument()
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

  it('computes the row status from deployment check data: Chưa kiểm when no PASS (including FAIL-only), the latest PASS robot, and Tệp không hợp lệ for invalid files', () => {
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
    expect(areaBlocks().map(status)).toEqual(['Chưa kiểm triển khai', 'Chưa kiểm triển khai', 'Tệp không hợp lệ', 'Đã kiểm tra', 'Đã kiểm tra'])
    expect(areaBlocks()[3]).toHaveTextContent('Từng kiểm đạt (amr_01) · hiện chưa gán robot')
    expect(areaBlocks()[4]).toHaveTextContent('Từng kiểm đạt (amr_05) · hiện chưa gán robot')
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

  it('shows the newest version on the row, folds older ones to one grey line each, and keeps the history in the detail', () => {
    show([version('tang-6', 'Tầng 6', 1, { ...passed, ...onRobot }), version('tang-6', 'Tầng 6', 3), version('tang-6', 'Tầng 6', 2), version('test123', 'Tầng 6', 1)])
    const [tang6, test123] = areaBlocks()
    expect(areaBlocks()).toHaveLength(2)
    // Two areas share the name, so the row title carries the key.
    expect(within(tang6).getByRole('button', { name: 'Xem chi tiết Tầng 6 · tang-6 · v3' })).toHaveTextContent('Tầng 6 · tang-6')
    expect(tang6).toHaveTextContent('Phiên bản 3 · ')
    expect(status(tang6)).toBe('Chưa kiểm triển khai')
    expect(tang6).toHaveTextContent('amr_01 đang chạy v1')
    expect(olderToggle(tang6)).toHaveTextContent('2 phiên bản cũ')
    const [v2, v1] = olderRows(tang6)
    // The grey line itself; "Tải xuống .zip" sits beside it.
    const line = (row: HTMLElement) => within(row).getByRole('button', { name: /^Xem chi tiết/ })
    expect(line(v2)).toHaveTextContent(/^v2 · 29\/10 · Tải lên · chưa kiểm triển khai$/)
    // "<robot> đang dùng" only on the version a robot is assigned to, on the line of its check label.
    expect(line(v1)).toHaveTextContent(/^v1 · 29\/10 · Tải lên · đã kiểm · amr_01 · amr_01 đang dùng$/)
    expect(within(test123).queryByRole('button', { name: /phiên bản cũ$/ })).not.toBeInTheDocument()
    // A grey line opens that version's detail.
    fireEvent.click(line(v2))
    expect(screen.getByRole('dialog', { name: 'Tầng 6 · tang-6 · v2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(within(tang6).getByRole('button', { name: 'Xem chi tiết Tầng 6 · tang-6 · v3' }))
    const history = within(screen.getByRole('dialog', { name: 'Tầng 6 · tang-6 · v3' })).getByRole('region', { name: 'Lịch sử phiên bản' })
    expect(within(history).getAllByRole('listitem').map(item => item.textContent?.slice(0, 11))).toEqual(['Phiên bản 3', 'Phiên bản 2', 'Phiên bản 1'])
  })

  it('folds every older version under one "N phiên bản cũ" toggle that opens and closes', () => {
    show(Array.from({ length: 6 }, (_, index) => version('a', 'A', 6 - index)))
    const [area] = areaBlocks()
    const toggle = olderToggle(area)
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(toggle).toHaveTextContent('5 phiên bản cũ')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // Closed, the lines stay in the page for the slide but out of reach.
    expect(body).toHaveAttribute('inert')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(body).not.toHaveAttribute('inert')
    expect(olderRows(area).map(row => row.textContent?.slice(0, 2))).toEqual(['v5', 'v4', 'v3', 'v2', 'v1'])
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(body).toHaveAttribute('inert')
  })

  it('filters the newest version and does not present an older passed version as current', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MapVersionTable items={[version('a', 'A', 2), version('a', 'A', 1, passed), version('b', 'B', 1, passed)]} filter={item => item.canUseForPoiPreparation} onUpload={vi.fn()} onRetire={vi.fn()} /></MemoryRouter></QueryClientProvider>)
    const [area] = areaBlocks()
    expect(areaBlocks()).toHaveLength(1)
    expect(within(area).getByRole('button', { name: 'Xem chi tiết B · v1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xem chi tiết A · v1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xem chi tiết A · v2' })).not.toBeInTheDocument()
    expect(status(area)).toBe('Đã kiểm tra')
  })

  it('pages ten versions at a time', () => {
    show(Array.from({ length: 12 }, (_, index) => version(`area-${index}`, `Khu ${index}`, 1)))
    expect(areaBlocks()).toHaveLength(10)
    expect(screen.getByRole('navigation', { name: 'Phân trang danh sách bản đồ' })).toHaveTextContent('1-10 trên 12')
  })

  it('names the robot running a version by name, and only that robot', () => {
    show([version('a', 'A', 1, { ...passed, ...running({ displayName: 'AMR 01', readiness: ready('A · v1') }) }), version('b', 'B', 1, { ...passed, currentlyDeployedOn: [{ robotCode: 'amr_09', checkedAt: '2026-10-30T08:14:00Z' }] })])
    const [ran, notYet] = areaBlocks()
    expect(ran).toHaveTextContent('Đang gán: amr_01')
    // currentlyDeployedOn ("last check passed here") no longer means running here.
    expect(notYet).not.toHaveTextContent('amr_09')
    expect(notYet).toHaveTextContent('Từng kiểm đạt (amr_01) · hiện chưa gán robot')
  })

  describe('one status and one next step per row, from the version it shows', () => {
    const nextSetup = (area: HTMLElement) => within(area).queryAllByRole('button', { name: 'Mở thiết lập robot' })
    const assignButton = (area: HTMLElement) => within(area).queryAllByRole('button', { name: /^Gán cho robot để kiểm/ })

    it('shows a checked map and offers "Kiểm POI" when its assigned robot passed on it', () => {
      show([version('a', 'A', 1, { ...passed, ...onRobot })])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Đã kiểm tra')
      expect(area).toHaveTextContent('Đang gán: amr_01')
      expect(within(area).getAllByRole('link', { name: 'Kiểm POI' })[0]).toHaveAttribute('href', '/technical/pois?area=a')
      expect(nextSetup(area)).toHaveLength(0)
      expect(assignButton(area)).toHaveLength(0)
    })

    it('offers "Kiểm POI" while that checked robot is online even if not yet ready', () => {
      show([version('a', 'A', 1, { ...passed, ...running({ readiness: { ...ready('A · v1'), state: 'NOT_READY' } as RobotReadiness }) })])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Đã kiểm tra')
      expect(area).toHaveTextContent('Chưa sẵn sàng')
      expect(area).not.toHaveTextContent('Sẵn sàng tại khu vực')
      expect(area).toHaveTextContent('Đang gán: amr_01')
      expect(within(area).getAllByRole('link', { name: 'Kiểm POI' })[0]).toHaveAttribute('href', '/technical/pois?area=a')
      expect(nextSetup(area)).toHaveLength(0)
    })

    it('shows an unchecked map and offers "Kiểm tra triển khai" when the assigned version has no passed check', () => {
      show([version('a', 'A', 2, onRobot), version('a', 'A', 1, passed)])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Chưa kiểm triển khai')
      expect(area).toHaveTextContent('Đã gán cho amr_01')
      expect(within(area).getAllByRole('button', { name: 'Kiểm tra triển khai' })[0]).toBeInTheDocument()
      expect(nextSetup(area)).toHaveLength(0)
      expect(assignButton(area)).toHaveLength(0)
    })

    it('keeps a historical passed map separate from the check required for its current robot', () => {
      show([version('a', 'A', 1, { ...onRobot, latestPassedDeployment: { robotId: 'robot-9', robotCode: 'amr_09', recordedAt: '2026-12-08T09:00:00Z', packageSha256: 'a'.repeat(64) } })])
      expect(status(areaBlocks()[0])).toBe('Đã kiểm tra')
      expect(within(areaBlocks()[0]).getByRole('button', { name: 'Kiểm tra triển khai' })).toBeInTheDocument()
      expect(within(areaBlocks()[0]).queryByRole('link', { name: 'Kiểm POI' })).not.toBeInTheDocument()
    })

    it('names the robot from assignedRobots (not runningRobot) and checks it against latestPassedDeployment', () => {
      const pass = { robotId: 'robot-5', robotCode: 'amr_05', recordedAt: '2026-12-08T09:00:00Z', packageSha256: 'a'.repeat(64) }
      show([
        version('a', 'A', 1, { ...onRobot, assignedRobots: [{ robotId: 'robot-5', robotCode: 'amr_05' }], latestPassedDeployment: pass }),
        version('b', 'B', 1, { assignedRobots: [{ robotId: 'robot-6', robotCode: 'amr_06' }], latestPassedDeployment: null }),
        // runningRobot alone no longer means assigned once the server sends assignedRobots.
        version('c', 'C', 1, { ...onRobot, assignedRobots: [], latestPassedDeployment: null }),
      ])
      const [a, b, c] = areaBlocks()
      expect(status(a)).toBe('Đã kiểm tra')
      expect(a).toHaveTextContent('Đang gán: amr_05')
      expect(status(b)).toBe('Chưa kiểm triển khai')
      expect(within(b).getAllByRole('button', { name: 'Kiểm tra triển khai' })[0]).toBeInTheDocument()
      expect(status(c)).toBe('Chưa kiểm triển khai')
      expect(c).toHaveTextContent('Chưa có robot')
    })

    it('reads "Chưa kiểm triển khai" and offers "Gán robot" button when nothing holds or checked the version', () => {
      show([version('a', 'A', 1)])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Chưa kiểm triển khai')
      expect(area).toHaveTextContent('Chưa có robot')
      expect(within(area).getAllByRole('button', { name: 'Gán robot' })[0]).toBeInTheDocument()
      expect(assignButton(area)).toHaveLength(0)
    })

    it('reads "Dùng được để soạn POI" with former check text when no robot holds a checked version', () => {
      show([version('a', 'A', 2, passed), version('a', 'A', 1)])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Đã kiểm tra')
      expect(area).toHaveTextContent('Từng kiểm đạt (amr_01) · hiện chưa gán robot')
      expect(nextSetup(area)).toHaveLength(0)
      expect(assignButton(area)).toHaveLength(0)
    })

    it('says which version another robot runs when the shown one has none', () => {
      show([version('a', 'A', 3), version('a', 'A', 2, running({ id: 'robot-2', robotCode: 'amr_02' })), version('a', 'A', 1, { ...passed, ...onRobot })])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Chưa kiểm triển khai')
      expect(area).toHaveTextContent('amr_02 đang chạy v2')
    })

    it('offers "Tải phiên bản mới" for an invalid file', () => {
      const { onUpload } = show([version('c', 'C', 1, { map: { ...version('c', 'C', 1).map, validationStatus: 'INVALID' } as MapVersionItem['map'] })])
      const [area] = areaBlocks()
      expect(status(area)).toBe('Tệp không hợp lệ')
      fireEvent.click(within(area).getAllByRole('button', { name: 'Tải phiên bản mới' })[0])
      expect(onUpload).toHaveBeenCalledWith({ areaKey: 'c', displayName: 'C' })
    })
  })

  describe('the row\'s "..." menu', () => {
    it('holds detail, download, "Quét lại", "Tải lên phiên bản đã sửa", "Ngừng cả khu vực" and "Mở trang Robot", acting on that area only', () => {
      const b1 = version('b', 'B', 1)
      const onRetireArea = vi.fn()
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MapVersionTable items={[version('a', 'A', 1), b1]} onRescan={vi.fn()} onUpload={vi.fn()} onRetire={vi.fn()} onRetireArea={onRetireArea} /></MemoryRouter></QueryClientProvider>)
      const [a, b] = areaBlocks()
      const trigger = within(a).getByRole('button', { name: 'Thao tác khác cho A · v1' })
      expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
      let menu = openMenu(a)
      expect(trigger).toHaveAttribute('aria-expanded', 'true')
      expect(menu).toHaveTextContent(/^APhiên bản 1 · mới nhất/)
      expect(within(menu).getAllByRole('menuitem').map(item => item.getAttribute('aria-label'))).toEqual([
        'Xem chi tiết',
        'Tải .zip về sửa',
        'Quét lại',
        'Tải lên phiên bản đã sửa',
        'Ngừng cả khu vực',
        'Mở trang Robot',
      ])
      expect(within(menu).getAllByRole('menuitem')[0]).toHaveFocus()
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Quét lại' }))
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
      menu = openMenu(b)
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Ngừng cả khu vực' }))
      expect(onRetireArea).toHaveBeenCalledWith({ areaKey: 'b', displayName: 'B' }, 'B')
      fireEvent.click(within(openMenu(a)).getByRole('menuitem', { name: 'Xem chi tiết' }))
      expect(screen.getByRole('dialog', { name: 'A · v1' })).toBeInTheDocument()
    })

    it('leaves "Quét lại" out when the page offers no rescan', () => {
      render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MapVersionTable items={[version('a', 'A', 1)]} onUpload={vi.fn()} onRetire={vi.fn()} /></MemoryRouter></QueryClientProvider>)
      expect(within(openMenu(areaBlocks()[0])).queryByRole('menuitem', { name: 'Quét lại' })).not.toBeInTheDocument()
    })

    it('opens from the keyboard, moves with the arrows, Home and End, and closes on Escape or a press outside', () => {
      show([version('a', 'A', 1)])
      const trigger = within(areaBlocks()[0]).getByRole('button', { name: /^Thao tác khác cho/ })
      fireEvent.keyDown(trigger, { key: 'ArrowUp' })
      const items = within(screen.getByRole('menu')).getAllByRole('menuitem')
      expect(items.at(-1)).toHaveFocus()
      fireEvent.keyDown(items.at(-1)!, { key: 'ArrowDown' })
      expect(items[0]).toHaveFocus()
      fireEvent.keyDown(items[0], { key: 'End' })
      expect(items.at(-1)).toHaveFocus()
      fireEvent.keyDown(items.at(-1)!, { key: 'Home' })
      expect(items[0]).toHaveFocus()
      fireEvent.keyDown(items[0], { key: 'ArrowDown' })
      expect(items[1]).toHaveFocus()
      fireEvent.keyDown(items[1], { key: 'Escape' })
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
      fireEvent.keyDown(trigger, { key: 'ArrowDown' })
      expect(within(screen.getByRole('menu')).getAllByRole('menuitem')[0]).toHaveFocus()
      fireEvent.pointerDown(document.body)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })

    it('disables "Quét lại" ONLY when the assigned version is checked, leaving unchecked and unassigned areas enabled', () => {
      const { onRescan } = show([
        version('a', 'A', 2),
        version('a', 'A', 1, { ...passed, ...onRobot }),
        version('b', 'B', 1, { assignedRobots: [{ robotId: 'robot-2', robotCode: 'amr_02' }], runningRobot: null }),
        version('c', 'C', 1, { assignedRobots: [], runningRobot: null }),
      ])
      const [areaA, areaB, areaC] = areaBlocks()
      const rescanA = within(openMenu(areaA)).getByRole('menuitem', { name: 'Quét lại' })
      expect(rescanA).toBeDisabled()
      expect(rescanA).toHaveAttribute('title', 'đang gán bản đã kiểm, gỡ gán trước')
      fireEvent.click(rescanA)
      expect(onRescan).not.toHaveBeenCalled()
      fireEvent.keyDown(rescanA, { key: 'Escape' })

      const rescanB = within(openMenu(areaB)).getByRole('menuitem', { name: 'Quét lại' })
      expect(rescanB).toBeEnabled()
      fireEvent.click(rescanB)
      expect(onRescan).toHaveBeenCalledWith({ areaKey: 'b', displayName: 'B' }, 1)

      const rescanC = within(openMenu(areaC)).getByRole('menuitem', { name: 'Quét lại' })
      expect(rescanC).toBeEnabled()
      fireEvent.click(rescanC)
      expect(onRescan).toHaveBeenCalledWith({ areaKey: 'c', displayName: 'C' }, 1)
    })
  })

  describe('ADR-0092: where a version came from', () => {
    const withSource = (item: MapVersionItem, source: Partial<MapVersionItem['map']>) => ({ ...item, map: { ...item.map, ...source } }) as MapVersionItem
    const scanned = { source: 'ROBOT_SCAN', scannedByRobotCode: 'amr_05', scanEndedAt: '2026-12-09T03:40:00Z' } as const
    const edited = { source: 'EDITED', sourceMapVersionId: 'c-1', sourceVersionNumber: 1 } as const

    it('prints where each version came from in its row, and in the history', () => {
      show([withSource(version('a', 'A', 1), { source: 'UPLOAD' }), withSource(version('b', 'B', 1), scanned), withSource(version('c', 'C', 2), edited), withSource(version('c', 'C', 1), scanned), version('d', 'D', 1)])
      const origins = areaBlocks().map(area => area.querySelector('p')?.textContent ?? '')
      expect(origins[0]).toContain('Phiên bản 1 · Tải lên')
      expect(origins[1]).toContain('Robot quét · amr_05 · 09/12')
      expect(origins[2]).toContain('Tải lên · chỉnh từ v1')
      expect(origins[3]).toContain('Tải lên')
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết C · v2' }))
      const history = within(screen.getByRole('dialog', { name: 'C · v2' })).getByRole('region', { name: 'Lịch sử phiên bản' })
      expect(within(history).getAllByRole('listitem').map(item => item.textContent)).toEqual([expect.stringContaining('Tải lên · chỉnh từ v1'), expect.stringContaining('Robot quét · amr_05 · 09/12')])
    })

    it('offers "Tải .zip về sửa" without Tải bản chỉnh or its hint on scanned, edited, and uploaded versions', () => {
      show([withSource(version('b', 'B', 2), edited), withSource(version('b', 'B', 1), scanned), withSource(version('a', 'A', 1), { source: 'UPLOAD' })])
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết B · v2' }))
      let detail = within(screen.getByRole('dialog', { name: 'B · v2' }))
      expect(detail.getByRole('button', { name: 'Tải .zip về sửa' })).toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải về' })).not.toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Ngừng phiên bản v2' })).toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Tải lên phiên bản đã sửa (.zip)' })).toBeInTheDocument()

      fireEvent.click(detail.getByRole('button', { name: 'Xem phiên bản 1' }))
      detail = within(screen.getByRole('dialog', { name: 'B · v1' }))
      expect(detail.getByRole('button', { name: 'Tải .zip về sửa' })).toBeInTheDocument()
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()

      fireEvent.click(detail.getByRole('button', { name: 'Đóng' }))
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
      detail = within(screen.getByRole('dialog', { name: 'A · v1' }))
      expect(detail.queryByRole('button', { name: 'Tải bản chỉnh' })).not.toBeInTheDocument()
      expect(detail.queryByText(/Bản chỉnh sẽ thành phiên bản kế tiếp/)).not.toBeInTheDocument()
      expect(detail.getByRole('button', { name: 'Tải .zip về sửa' })).toBeInTheDocument()
    })

    it('offers "Tải .zip về sửa" and "Gán robot để kiểm" button on an unchecked valid version', () => {
      const uncheckedScanned = withSource(version('b', 'B', 2), { ...scanned, scannedByRobotId: 'robot-5', mapKey: 'b-v2' })
      const checkedPrev = withSource(version('b', 'B', 1, passed), { source: 'UPLOAD', mapKey: 'b-v1' })
      const onAssignMap = vi.fn()
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MapVersionTable items={[uncheckedScanned, checkedPrev]} onUpload={vi.fn()} onRetire={vi.fn()} onAssignMap={onAssignMap} /></MemoryRouter></QueryClientProvider>)
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết B · v2' }))
      const detail = within(screen.getByRole('dialog', { name: 'B · v2' }))
      expect(detail.getByRole('button', { name: 'Tải .zip về sửa' })).toBeInTheDocument()
      fireEvent.click(detail.getByRole('button', { name: 'Gán robot để kiểm' }))
      expect(onAssignMap).toHaveBeenCalledWith('b-2')
      expect(detail.getByText(/Chưa robot nào dùng phiên bản này\./)).toBeInTheDocument()
    })


    it('uses latestPassedDeployment for "Đã kiểm · robot" even after a later FAIL, and shows "Chưa kiểm triển khai" when null', () => {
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
      expect(status(area)).toBe('Đã kiểm tra')
      expect(olderRows(area)[0]).toHaveTextContent('v1 · 29/10 · Tải lên · chưa kiểm triển khai')
    })
  })

  describe('in-place map actions (B2/B3/B4)', () => {
    it('holds the area while a robot keeps its map and disables "Ngừng cả khu vực"', () => {
      const held = [version('a', 'A', 1, { ...passed, ...running({ id: 'robot-1', robotCode: 'amr_01', displayName: 'Robot 1', readiness: ready('A · v1') }) })]
      render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MapVersionTable items={held} onRescan={vi.fn()} onUpload={vi.fn()} onRetire={vi.fn()} onRetireArea={vi.fn()} onDeleteArea={vi.fn()} /></MemoryRouter></QueryClientProvider>)
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
      const detail = screen.getByRole('dialog', { name: 'A · v1' })
      expect(detail).toHaveTextContent('Robot 1 đang giữ bản đồ của khu vực này. Gỡ gán trước khi ngừng sử dụng hoặc xóa khu vực.')
      expect(within(detail).queryByRole('button', { name: 'Ngừng sử dụng khu vực' })).not.toBeInTheDocument()
      fireEvent.click(within(detail).getByRole('button', { name: 'Đóng bảng chi tiết' }))
      const menu = openMenu(areaBlocks()[0])
      expect(within(menu).queryByRole('menuitem', { name: /Gỡ gán/ })).not.toBeInTheDocument()
      const retire = within(menu).getByRole('menuitem', { name: 'Ngừng cả khu vực' })
      expect(retire).toBeDisabled()
      expect(retire).toHaveAttribute('title', expect.stringContaining('amr_01 đang giữ bản đồ'))
    })

    it('offers "Gỡ robot khỏi bản đồ" in the row menu for the robot holding the area, so it can go to another map', () => {
      const robot = { id: 'robot-1', robotCode: 'amr_01' } as unknown as PhysicalRobotOption
      const onUnassignRobot = vi.fn()
      render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MapVersionTable
        items={[version('a', 'A', 1, { ...passed, ...onRobot }), version('b', 'B', 1)]}
        robots={[robot]} onUpload={vi.fn()} onRetire={vi.fn()} onUnassignRobot={onUnassignRobot} /></MemoryRouter></QueryClientProvider>)
      const [a, b] = areaBlocks()
      expect(within(openMenu(b)).queryByRole('menuitem', { name: 'Gỡ robot khỏi bản đồ' })).not.toBeInTheDocument()
      fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Escape' })
      fireEvent.click(within(openMenu(a)).getByRole('menuitem', { name: 'Gỡ robot khỏi bản đồ' }))
      expect(onUnassignRobot).toHaveBeenCalledWith(robot)
    })

    it('opens the assign popup in place for an unchecked version with no robot', () => {
      const onAssignMap = vi.fn()
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MapVersionTable items={[version('b', 'B', 1)]} onUpload={vi.fn()} onRetire={vi.fn()} onAssignMap={onAssignMap} /></MemoryRouter></QueryClientProvider>)
      const [area] = areaBlocks()
      fireEvent.click(within(area).getAllByRole('button', { name: 'Gán robot' })[0])
      expect(onAssignMap).toHaveBeenCalledWith('b-1')
    })

    it('steps to the next and previous area with J, K and the arrows, marking the row it shows', () => {
      show([version('a', 'A', 1), version('b', 'B', 1), version('c', 'C', 1)])
      fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết A · v1' }))
      let detail = screen.getByRole('dialog', { name: 'A · v1' })
      expect(detail).toHaveTextContent('1 / 3')
      expect(within(detail).getByRole('button', { name: 'Khu vực trước' })).toBeDisabled()
      expect(areaBlocks()[0]).toHaveAttribute('aria-current', 'true')
      fireEvent.keyDown(detail, { key: 'j' })
      detail = screen.getByRole('dialog', { name: 'B · v1' })
      expect(detail).toHaveTextContent('2 / 3')
      expect(areaBlocks()[1]).toHaveAttribute('aria-current', 'true')
      expect(areaBlocks()[0]).not.toHaveAttribute('aria-current')
      fireEvent.click(within(detail).getByRole('button', { name: 'Khu vực sau' }))
      detail = screen.getByRole('dialog', { name: 'C · v1' })
      expect(within(detail).getByRole('button', { name: 'Khu vực sau' })).toBeDisabled()
      fireEvent.keyDown(detail, { key: 'K' })
      expect(screen.getByRole('dialog', { name: 'B · v1' })).toBeInTheDocument()
      // A modifier means a browser shortcut, not a step.
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'j', ctrlKey: true })
      expect(screen.getByRole('dialog', { name: 'B · v1' })).toBeInTheDocument()
    })

    it('calls onDeployCheck in place from the map row instead of navigating away', () => {
      const onDeployCheck = vi.fn()
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><MapVersionTable items={[version('a', 'A', 1, onRobot)]} onUpload={vi.fn()} onRetire={vi.fn()} onDeployCheck={onDeployCheck} /></MemoryRouter></QueryClientProvider>)
      const [area] = areaBlocks()
      fireEvent.click(within(area).getAllByRole('button', { name: 'Kiểm tra triển khai' })[0])
      expect(onDeployCheck).toHaveBeenCalledWith('amr_01', 'a-1')
    })
  })
})
