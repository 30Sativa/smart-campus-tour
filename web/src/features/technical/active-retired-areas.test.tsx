import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalPoisPage from '../../routes/technical/TechnicalPoisPage'
import TechnicalRouteTestsPage from '../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../stores/auth-store'
import { DEFAULT_POI_MAP } from '../administration/pois/map/catalog'

vi.mock('../administration/pois/map/use-map-raster', () => ({
  useMapRaster: () => ({ map: { ...DEFAULT_POI_MAP, width: 40, height: 30, origin: [-1, -1, 0] }, error: null, retry: () => {} }),
}))
vi.mock('../administration/pois/map/load-map-image', () => ({ loadMapImage: vi.fn().mockResolvedValue({ pixels: null }) }))

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

type MapDef = { id: string; areaKey: string; areaName: string; versionNumber: number; mapKey: string; status: 'ACTIVE' | 'RETIRED' }
const toMapItem = (m: MapDef) => ({
  map: {
    id: m.id, areaKey: m.areaKey, areaName: m.areaName, versionNumber: m.versionNumber, mapKey: m.mapKey,
    frameId: 'map', status: m.status, retiredAt: m.status === 'RETIRED' ? '2026-12-13T08:00:00Z' : null,
    validationStatus: 'VALID', packageFileName: `${m.mapKey}.zip`, packageSha256: 'a'.repeat(64),
    imageWidth: 40, imageHeight: 30, resolution: 0.05, uploadedAt: '2026-12-10T08:00:00Z',
  },
  technicalCheckStatus: 'PASSED', canUseForPoiPreparation: m.status === 'ACTIVE', runningRobot: null, currentlyDeployedOn: [],
})

const poiRevision = (id: string, name: string, map: MapDef, navigationStatus = 'NOT_CHECKED') => ({
  id: `rev-${id}`, revisionNumber: 1, mapVersionId: map.id, mapKey: map.mapKey, name, purpose: 'Điểm dừng',
  description: null, x: 1, y: 1, yaw: 0, cameraPreset: 'FRONT', createdAt: '2026-12-10T08:00:00Z',
  isSubmitted: true, submittedAt: '2026-12-10T08:00:00Z', navigationStatus,
})

const makeRoute = (id: string, name: string, map: MapDef, verificationStatus: 'NOT_CHECKED' | 'PASS' = 'NOT_CHECKED') => ({
  routeId: `route-${id}`, revisionId: `rrev-${id}`, revisionNumber: 1, name,
  mapVersionId: map.id, mapKey: map.mapKey, stops: [{ id: 's1', name: 'A', stopOrder: 1 }],
  dwellDurationSeconds: 60, verificationStatus, isSubmitted: true, isActive: true, testRuns: [], revisionHistory: [],
})

let mapsState: MapDef[] = []
let poiQueue: unknown[] = []
let proposals: unknown[] = []
let routeQueue: unknown[] = []
let routeCatalog: unknown[] = []
let rerunQueue: unknown[] = []

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

beforeEach(() => {
  mapsState = [
    { id: 'map-huong', areaKey: 'co-huong', areaName: 'Phòng Cô Hương', versionNumber: 1, mapKey: 'co-huong-v1', status: 'ACTIVE' },
    { id: 'map-empty', areaKey: 'khu-moi', areaName: 'Khu mới', versionNumber: 1, mapKey: 'khu-moi-v1', status: 'ACTIVE' },
    { id: 'map-old', areaKey: 'khu-cu', areaName: 'Khu cũ', versionNumber: 1, mapKey: 'khu-cu-v1', status: 'RETIRED' },
  ]
  poiQueue = [
    { proposalId: 'p-huong', currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision: poiRevision('p-huong', 'Bàn Cô Hương', mapsState[0]) },
    { proposalId: 'p-old', currentRevision: 1, rowVersion: 'BBBBBBBBBBB=', revision: poiRevision('p-old', 'Cửa khu cũ', mapsState[2]) },
  ]
  proposals = [
    { id: 'p-old-pass', currentRevision: 1, rowVersion: 'CCCCCCCCCCC=', revision: poiRevision('p-old-pass', 'Sảnh cũ đạt', mapsState[2], 'PASS') },
  ]
  routeQueue = [
    makeRoute('active-pending', 'Tuyến Cô Hương chờ', mapsState[0], 'NOT_CHECKED'),
    makeRoute('old-pending', 'Tuyến khu cũ chờ', mapsState[2], 'NOT_CHECKED'),
  ]
  routeCatalog = [
    makeRoute('active-pass', 'Tuyến Cô Hương đạt', mapsState[0], 'PASS'),
    makeRoute('old-pass', 'Tuyến khu cũ đạt', mapsState[2], 'PASS'),
  ]
  rerunQueue = [makeRoute('old-rerun', 'Tuyến cũ cần chạy lại', mapsState[2], 'PASS')]

  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/maps/versions') return ok(mapsState.map(toMapItem))
    if (url.pathname === '/api/technical/map-areas') {
      return ok(mapsState.map(m => ({ areaKey: m.areaKey, displayName: m.areaName, activeVersionCount: m.status === 'ACTIVE' ? 1 : 0, canDelete: false })))
    }
    if (url.pathname === '/api/technical/physical-robots') return ok([])
    if (url.pathname === '/api/technical/poi-verifications') return ok(poiQueue)
    if (url.pathname === '/api/staff/poi-proposals') return ok(proposals)
    if (url.pathname.match(/\/api\/technical\/poi-revisions\/[^/]+\/check-runs$/)) {
      return ok({ canStart: true, blockerCode: null, blockerMessage: null, readyRobotId: 'r-1', readyRobotCode: 'amr_01', readyRobotDisplayName: 'AMR 01', runs: [] })
    }
    if (url.pathname === '/api/technical/route-verifications/queue') return ok(routeQueue)
    if (url.pathname === '/api/technical/route-verifications/rerun-queue') return ok(rerunQueue)
    if (url.pathname === '/api/routes') return ok(routeCatalog)
    if (url.pathname.match(/\/api\/routes\/[^/]+\/revisions\/[^/]+$/)) {
      const revId = url.pathname.split('/').at(-1)
      const all = [...routeQueue, ...routeCatalog] as Array<{ revisionId: string }>
      return ok(all.find(r => r.revisionId === revId) ?? routeQueue[0])
    }
    if (url.pathname.match(/\/api\/technical\/route-revisions\/[^/]+\/test-runs$/)) {
      return ok({ canStart: true, blockerCode: null, blockerMessage: null, readyRobotId: 'r-1', readyRobotCode: 'amr_01', readyRobotDisplayName: 'AMR 01', unverifiedPois: [], runs: [] })
    }
    if (url.pathname.match(/\/api\/technical\/route-revisions\/[^/]+\/leg-evidence$/)) return ok({ legs: [] })
    if (url.pathname === '/api/technical/route-verifications/participants') return ok([])
    return ok(null)
  }))
})

afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('Active vs retired areas on Technical POI page', () => {
  it('lists only active areas by default, shows empty-area message, and shows retired areas read-only under "Đã ngừng"', async () => {
    render(<QueryClientProvider client={makeClient()}><MemoryRouter><TechnicalPoisPage /></MemoryRouter></QueryClientProvider>)

    const tabs = within(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }))
    await waitFor(() => expect(tabs.getByRole('option', { name: /^Phòng Cô Hương · v1/ })).toBeInTheDocument())
    expect(tabs.getByRole('option', { name: /^Khu mới · v1/ })).toBeInTheDocument()
    expect(tabs.queryByRole('option', { name: /^Khu cũ · v1/ })).not.toBeInTheDocument()

    // Active area with 0 POIs still has a tab and displays the Staff hint.
    fireEvent.change(screen.getByRole('combobox', { name: 'Bản đồ có POI' }), { target: { value: (tabs.getByRole('option', { name: /^Khu mới · v1/ }) as HTMLOptionElement).value } })
    expect(await screen.findByText('Chưa có POI, Staff tạo ở trang Staff')).toBeInTheDocument()

    // Retired area appears under "Đã ngừng" in read-only mode (no robot check controls).
    fireEvent.click(screen.getByRole('button', { name: 'Đã ngừng (1)' }))
    const retiredTabs = within(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }))
    expect(retiredTabs.getByRole('option', { name: /^Khu cũ · v1/ })).toBeInTheDocument()
    expect(retiredTabs.queryByRole('option', { name: /^Phòng Cô Hương · v1/ })).not.toBeInTheDocument()
    expect(screen.getByText('Khu vực đã ngừng sử dụng — chỉ đọc, không kiểm chứng POI.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Danh sách kiểm chứng POI' })).getByText('Cửa khu cũ')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Kiểm chứng bằng robot' })).not.toBeInTheDocument()
  })

  it('hides an area tab when retired and restores it when reopened', async () => {
    const client = makeClient()
    render(<QueryClientProvider client={client}><MemoryRouter><TechnicalPoisPage /></MemoryRouter></QueryClientProvider>)

    await screen.findByRole('option', { name: /^Phòng Cô Hương · v1/ })

    // Retire Phòng Cô Hương
    mapsState = mapsState.map(m => m.areaKey === 'co-huong' ? { ...m, status: 'RETIRED' } : m)
    await act(async () => { await client.invalidateQueries({ queryKey: ['technical', 'maps'] }) })
    await waitFor(() => expect(screen.queryByRole('option', { name: /^Phòng Cô Hương · v1/ })).not.toBeInTheDocument())

    // Restore Phòng Cô Hương
    mapsState = mapsState.map(m => m.areaKey === 'co-huong' ? { ...m, status: 'ACTIVE' } : m)
    await act(async () => { await client.invalidateQueries({ queryKey: ['technical', 'maps'] }) })
    expect(await screen.findByRole('option', { name: /^Phòng Cô Hương · v1/ })).toBeInTheDocument()
  })
})

describe('Active vs retired areas on Technical Route Tests page', () => {
  it('hides retired areas by default (table, counts, rerun queue) and shows them read-only under "Đã ngừng"', async () => {
    render(<QueryClientProvider client={makeClient()}><MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter></QueryClientProvider>)

    const areas = within(await screen.findByRole('combobox', { name: 'Khu vực' }))
    await waitFor(() => expect(areas.getByRole('option', { name: /^Phòng Cô Hương/ })).toBeInTheDocument())
    expect(areas.queryByRole('option', { name: /^Khu cũ/ })).not.toBeInTheDocument()
    expect(screen.getByText('Tuyến Cô Hương đạt')).toBeInTheDocument()
    expect(screen.queryByText('Tuyến khu cũ đạt')).not.toBeInTheDocument()
    expect(screen.queryByText('Tuyến cũ cần chạy lại')).not.toBeInTheDocument()

    // Switch to "Đã ngừng"
    fireEvent.click(screen.getByRole('button', { name: 'Đã ngừng (1)' }))
    expect(await screen.findByText('Khu vực đã ngừng sử dụng — chỉ đọc, không chạy thử tuyến.')).toBeInTheDocument()
    expect(screen.getByText('Tuyến khu cũ đạt')).toBeInTheDocument()
    expect(screen.queryByText('Tuyến Cô Hương đạt')).not.toBeInTheDocument()

    // Pending route in retired area only offers "Xem kết quả" (never "Chạy thử") and has no start button inside.
    fireEvent.click(screen.getByRole('button', { name: /Chờ chạy thử: 1/ }))
    expect(await screen.findByText('Tuyến khu cũ chờ')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chạy thử Tuyến khu cũ chờ' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Xem kết quả Tuyến khu cũ chờ' }))
    await screen.findByRole('region', { name: 'Kết quả Tuyến khu cũ chờ' })
    expect(screen.queryByRole('button', { name: 'Chạy thử tuyến' })).not.toBeInTheDocument()
  })

  // The areas used to be a tab strip that wrapped once a campus had a dozen of them; one list says the same in a line.
  it('narrows the routes to the area picked from the list, which carries each area\'s waiting count', async () => {
    render(<QueryClientProvider client={makeClient()}><MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter></QueryClientProvider>)

    const areas = await screen.findByRole('combobox', { name: 'Khu vực' })
    await waitFor(() => expect(within(areas).getByRole('option', { name: 'Phòng Cô Hương (1 chờ chạy thử)' })).toBeInTheDocument())
    expect(within(areas).getByRole('option', { name: 'Tất cả khu (1 chờ chạy thử)' })).toBeInTheDocument()
    // An area with nothing waiting carries no count at all.
    expect(within(areas).getByRole('option', { name: 'Khu mới' })).toBeInTheDocument()
    expect(screen.getByText('Tuyến Cô Hương đạt')).toBeInTheDocument()

    fireEvent.change(areas, { target: { value: 'khu-moi' } })
    await waitFor(() => expect(screen.queryByText('Tuyến Cô Hương đạt')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Chờ chạy thử: 0/ })).toBeInTheDocument()
  })

  it('hides an area option when retired and restores it when reopened', async () => {
    const client = makeClient()
    render(<QueryClientProvider client={client}><MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter></QueryClientProvider>)

    await screen.findByRole('option', { name: /^Phòng Cô Hương/ })

    // Retire Phòng Cô Hương
    mapsState = mapsState.map(m => m.areaKey === 'co-huong' ? { ...m, status: 'RETIRED' } : m)
    await act(async () => { await client.invalidateQueries({ queryKey: ['technical', 'maps'] }) })
    await waitFor(() => expect(screen.queryByRole('option', { name: /^Phòng Cô Hương/ })).not.toBeInTheDocument())

    // Restore Phòng Cô Hương
    mapsState = mapsState.map(m => m.areaKey === 'co-huong' ? { ...m, status: 'ACTIVE' } : m)
    await act(async () => { await client.invalidateQueries({ queryKey: ['technical', 'maps'] }) })
    expect(await screen.findByRole('option', { name: /^Phòng Cô Hương/ })).toBeInTheDocument()
  })
})
