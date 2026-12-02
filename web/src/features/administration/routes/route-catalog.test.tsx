import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManageRouteCatalogPage from '../../../routes/staff/manage/StaffManageRouteCatalogPage'
import { catalogGroup, needsRobotCheck } from './route-catalog'
import type { VersionedRoute } from './versioned-api'

const makeRoute = (id: string, extra: Partial<VersionedRoute> = {}): VersionedRoute => ({
  routeId: id, revisionId: `rev-${id}`, revisionNumber: 1, name: `Tuyến ${id}`, description: null,
  mapVersionId: 'map-1', mapKey: 'campus', mapPackageSha256: '', startX: 0, startY: 0, startYaw: 0,
  endMode: 'LAST_POI', endX: null, endY: null, endYaw: null, configurationFingerprint: '', isSubmitted: true,
  verificationStatus: 'PASS', effectiveTestRunId: null, durationStatus: '', dwellDurationSeconds: 90,
  stops: ['Sảnh', 'Thư viện'].map((name, index) => ({ poiRevisionId: `poi-${index}`, sourcePoiVerificationRecordId: '', stopOrder: index + 1,
    dwellSeconds: 45, headSteps: [], name, x: index, y: 0, yaw: 0, cameraPreset: 'FRONT' })),
  isActive: true, rowVersion: '', scheduleFit: 'FITS', testRuns: [], revisionHistory: [], eligibilityIssues: [], ...extra,
})
let routeRows: VersionedRoute[]
let failedRobot = false
let listReads: number[]
let robotReads: string[]
const nativeShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const nativeClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
beforeEach(() => {
  failedRobot = false; listReads = []; robotReads = []
  routeRows = [makeRoute('a'), makeRoute('b'), makeRoute('c', { retiredPoiNames: ['Thư viện'] }), makeRoute('d', { verificationStatus: 'FAIL' })]
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://api.example.test')
    if (url.pathname === '/api/maps/versions') return json({ success: true, data: [] })
    if (url.pathname === '/api/routes') {
      const page = Number(url.searchParams.get('page'))
      listReads.push(page)
      const rows = url.searchParams.get('isActive') === 'false' ? [] : routeRows
      return json({ success: true, data: rows.slice((page - 1) * 100, page * 100), pagination: { page, pageSize: 100, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / 100)) } })
    }
    if (url.pathname === '/api/staff/manage/tours/robots') {
      const revision = url.searchParams.get('routeRevisionId')!
      robotReads.push(revision)
      if (failedRobot) return json({ message: 'Unavailable' }, 503)
      return json({ success: true, data: [{ robotCode: 'amr-01', displayName: 'Robot 01', usable: revision !== 'rev-b', blockReason: revision === 'rev-b' ? 'Chưa sẵn sàng' : null }] })
    }
    throw new Error(`Unexpected API: ${url.pathname}`)
  }))
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  if (nativeShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', nativeShowModal)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (nativeClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', nativeClose)
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter><StaffManageRouteCatalogPage /></MemoryRouter></QueryClientProvider>)
}
const summary = () => screen.getByRole('group', { name: 'Lọc nhanh theo điều kiện lập lịch' })
const kpi = (name: RegExp) => within(summary()).getByRole('button', { name }).querySelector('.tabular-nums')?.textContent

describe('Metro route catalog', () => {
  it('separates passed routes by server robot usability and never checks blocked routes', async () => {
    show()
    await waitFor(() => expect(kpi(/Đủ điều kiện lập lịch/)).toBe('1'))
    expect(kpi(/Chờ robot sẵn sàng/)).toBe('1')
    expect(kpi(/Cần xử lý/)).toBe('2')
    expect(robotReads.sort()).toEqual(['rev-a', 'rev-b'])
    fireEvent.click(within(summary()).getByRole('button', { name: /Đủ điều kiện lập lịch/ }))
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Tuyến a' })).toBeInTheDocument()
    fireEvent.click(within(summary()).getByRole('button', { name: /Chờ robot sẵn sàng/ }))
    expect(screen.getByRole('link', { name: 'Tuyến b' })).toBeInTheDocument()
  })

  it('keeps failed robot reads unknown, and lets Staff retry without treating them as no robot', async () => {
    failedRobot = true
    show()
    await screen.findByText('Chưa kiểm tra được robot cho 2 tuyến.')
    expect(kpi(/Chờ robot sẵn sàng/)).toBe('0')
    expect(kpi(/Đủ điều kiện lập lịch/)).toBe('0')
    failedRobot = false
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(kpi(/Đủ điều kiện lập lịch/)).toBe('1'))
  })

  it('searches all API pages, sorts before UI pagination, and clears filters when switching availability', async () => {
    routeRows = Array.from({ length: 101 }, (_, index) => makeRoute(String(index).padStart(3, '0'), { isSubmitted: false }))
    routeRows[100].name = 'Tuyến cuối ở trang máy chủ thứ hai'
    routeRows[100].stops = Array.from({ length: 6 }, (_, index) => ({ ...routeRows[100].stops[0], poiRevisionId: `last-${index}`, stopOrder: index + 1 }))
    show()
    await screen.findByRole('link', { name: 'Tuyến 000' })
    expect(listReads).toEqual([1, 2])
    expect(screen.getAllByRole('article')).toHaveLength(12)
    fireEvent.change(screen.getByRole('combobox', { name: 'Sắp xếp tuyến' }), { target: { value: 'stops-desc' } })
    expect(within(screen.getAllByRole('article')[0]).getByRole('link', { name: 'Tuyến cuối ở trang máy chủ thứ hai' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm tuyến' }), { target: { value: 'máy chủ thứ hai' } })
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Tuyến cuối ở trang máy chủ thứ hai' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Sắp xếp tuyến' }), { target: { value: 'name' } })
    expect(within(screen.getAllByRole('article')[0]).getByRole('link', { name: 'Tuyến 000' })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Phân trang tuyến' })).getByRole('button', { name: 'Trang sau' }))
    expect(screen.getByRole('link', { name: 'Tuyến 012' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng sử dụng' }))
    expect(await screen.findByText('Không có tuyến ngừng sử dụng')).toBeInTheDocument()
  })

  it('opens the real selected POI, marks retired stops, and does not issue a mutation', async () => {
    show()
    const button = await screen.findByRole('button', { name: 'Điểm 2: Thư viện, POI ngừng dùng' })
    fireEvent.click(button)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Thư viện' })).toBeInTheDocument()
    expect(within(dialog).getByText(/POI đã ngừng dùng/)).toBeInTheDocument()
    expect(within(dialog).getByText(/45 giây/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
  })
})

describe('Catalog readiness presentation', () => {
  it.each([
    { isSubmitted: false }, { verificationStatus: 'FAIL' }, { verificationStatus: 'LEGS_INCOMPLETE' },
    { retiredPoiNames: ['Thư viện'] }, { scheduleFit: 'TOO_LONG_FOR_SHIFT' as const },
    { eligibilityIssues: ['POI_VERIFICATION_REQUIRED:poi-1'] }, { eligibilityIssues: ['UNRECOGNIZED_SERVER_BLOCKER'] }, { stops: [] },
  ])('does not label blocked routes ready: %j', changes => {
    expect(catalogGroup(makeRoute('a', changes), { state: 'success', usable: true })).toBe('issues')
  })
  it('keeps a recommendation advisory and excludes only stopped routes from availability', () => {
    expect(needsRobotCheck(makeRoute('a', { scheduleFit: 'OVER_RECOMMENDED' }))).toBe(true)
    expect(catalogGroup(makeRoute('a'), { state: 'pending' })).toBe('checking')
    expect(catalogGroup(makeRoute('a'), { state: 'error' })).toBe('unknown')
    expect(catalogGroup(makeRoute('a', { isActive: false }), { state: 'success', usable: true })).toBe('stopped')
  })
})
