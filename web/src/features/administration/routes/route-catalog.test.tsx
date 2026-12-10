import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManageRouteCatalogPage from '../../../routes/staff/manage/StaffManageRouteCatalogPage'
import { catalogGroup } from './route-catalog'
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
const nativeShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const nativeClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
beforeEach(() => {
  routeRows = [makeRoute('a'), makeRoute('b'), makeRoute('c', { retiredPoiNames: ['Thư viện'] }), makeRoute('d', { verificationStatus: 'FAIL' })]
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://api.example.test')
    if (url.pathname === '/api/maps/versions') return json({ success: true, data: [] })
    if (url.pathname === '/api/routes') {
      const page = Number(url.searchParams.get('page'))
      const rows = url.searchParams.get('isActive') === 'false' ? [] : routeRows
      return json({ success: true, data: rows.slice((page - 1) * 100, page * 100), pagination: { page, pageSize: 100, totalItems: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / 100)) } })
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

describe('Metro route catalog', () => {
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

  it('keys each card by its route, keeps the metro line, and moves the markers to the chosen usage and figure', async () => {
    const { container } = show()
    await screen.findByRole('link', { name: 'Tuyến a' })
    const cardIds = () => Array.from(container.querySelectorAll<HTMLElement>('[data-catalog-card]'), card => card.dataset.catalogCard)
    expect(cardIds()).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd']))
    expect(screen.getAllByRole('group', { name: /Các điểm dừng của/ })).toHaveLength(4)

    const usage = screen.getByRole('group', { name: 'Lọc theo tình trạng sử dụng' })
    const pill = usage.querySelector<HTMLElement>('span[aria-hidden="true"]')
    expect(pill?.style.visibility).toBe('inherit')
    expect(within(usage).getByRole('button', { name: /Đang sử dụng/ })).toHaveAttribute('aria-pressed', 'true')

    const strip = screen.getByRole('region', { name: 'Tổng hợp tuyến' }).parentElement as HTMLElement
    const bar = strip.querySelector<HTMLElement>(':scope > span[aria-hidden="true"]')
    expect(bar?.style.visibility).toBe('inherit')
    fireEvent.click(screen.getByRole('button', { name: 'Cần xử lý: 2' }))
    expect(screen.getByRole('button', { name: 'Cần xử lý: 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(cardIds().sort()).toEqual(['c', 'd'])
    expect(bar?.style.visibility).toBe('inherit')
  })
})

describe('Catalog readiness presentation', () => {
  it.each([
    { isSubmitted: false }, { verificationStatus: 'FAIL' }, { verificationStatus: 'LEGS_INCOMPLETE' },
    { retiredPoiNames: ['Thư viện'] }, { scheduleFit: 'TOO_LONG_FOR_SHIFT' as const },
    { eligibilityIssues: ['POI_VERIFICATION_REQUIRED:poi-1'] }, { eligibilityIssues: ['UNRECOGNIZED_SERVER_BLOCKER'] }, { stops: [] },
  ])('does not label blocked routes ready: %j', changes => {
    expect(catalogGroup(makeRoute('a', { hasReadyRobot: true, ...changes }))).toBe('issues')
  })
  it('keeps a recommendation advisory, waits only on a known missing robot, and puts stopped routes apart', () => {
    expect(catalogGroup(makeRoute('a', { scheduleFit: 'OVER_RECOMMENDED' }))).toBe('ready')
    expect(catalogGroup(makeRoute('a'))).toBe('ready')
    expect(catalogGroup(makeRoute('a', { hasReadyRobot: false }))).toBe('waiting')
    expect(catalogGroup(makeRoute('a', { isActive: false, hasReadyRobot: true }))).toBe('stopped')
  })
})
