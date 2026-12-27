import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import { ApiError } from '../../api/client'
import { mapUploadFieldErrors } from './technical-format'
import type { PhysicalRobotOption } from '../robots/api/robots'
import { areaLabel, duplicateAreaNames, mapLabel, mapShortLabel, mapVersionLabel, sameAreaName } from '../maps/map-labels'
import { areaHoldingName, freeAreaKeyFrom } from './map-area-names'

// Two areas named "Tầng 6" (spec technical-readiness W9): the live data that made the robot chip ambiguous.
const TWO_TANG_6 = [{ areaKey: 'tang-6', displayName: 'Tầng 6' }, { areaKey: 'test123', displayName: 'Tầng 6 ' }, { areaKey: 'betea', displayName: 'Betea' }]

describe('area names', () => {
  it('matches names the way the server does: trimmed, case ignored', () => {
    expect(sameAreaName('tầng 6 ', 'Tầng 6')).toBe(true)
    expect(sameAreaName('Tầng 6', 'Tầng 7')).toBe(false)
  })

  it('lets a new area take the name of an area retired as a whole, under a key of its own (ADR-0066)', () => {
    const areas = [
      { areaKey: 'tang-6', displayName: 'Tầng 6', versionCount: 2, activeVersionCount: 0 },
      { areaKey: 'tang-6-2', displayName: 'Tầng 6 cũ', versionCount: 1, activeVersionCount: 0 },
      { areaKey: 'betea', displayName: 'Betea', versionCount: 1, activeVersionCount: 1 },
      { areaKey: 'trong', displayName: 'Trống', versionCount: 0, activeVersionCount: 0 },
      { areaKey: 'cu', displayName: 'Cũ', activeVersionCount: 0 },
    ]
    expect(areaHoldingName(areas, ' tầng 6 ')).toBeUndefined()
    expect(freeAreaKeyFrom('Tầng 6', areas)).toBe('tang-6-3')
    // In use, with no map yet, or from a server without the counts: the name stays taken and the key is not moved.
    expect(areaHoldingName(areas, 'betea')?.areaKey).toBe('betea')
    expect(areaHoldingName(areas, 'Trống')?.areaKey).toBe('trong')
    expect(areaHoldingName(areas, 'Cũ')?.areaKey).toBe('cu')
    expect(freeAreaKeyFrom('Betea', areas)).toBe('betea')
    expect(freeAreaKeyFrom('Khu mới', areas)).toBe('khu-moi')
    expect(freeAreaKeyFrom('a'.repeat(90), [{ areaKey: 'a'.repeat(80), versionCount: 1, activeVersionCount: 0 }])).toBe(`${'a'.repeat(78)}-2`)
  })

  it('prints the area key only beside a name another area shares', () => {
    const duplicates = duplicateAreaNames(TWO_TANG_6.map(area => ({ areaKey: area.areaKey, name: area.displayName })))
    expect(mapShortLabel({ areaName: 'Tầng 6', areaKey: 'test123', versionNumber: 1 }, duplicates)).toBe('Tầng 6 · test123 · v1')
    expect(mapShortLabel({ areaName: 'Betea', areaKey: 'betea', versionNumber: 2 }, duplicates)).toBe('Betea · v2')
    expect(areaLabel('Betea', 'betea', duplicates)).toBe('Betea')
  })

  it('names a map version one way everywhere: "{area} · v{n}", the key only for a shared name (round 7, 2.6)', () => {
    const duplicates = duplicateAreaNames(TWO_TANG_6.map(area => ({ areaKey: area.areaKey, name: area.displayName })))
    expect(mapLabel({ areaName: 'Betea', areaKey: 'betea', versionNumber: 1 })).toBe('Betea · v1')
    expect(mapVersionLabel({ areaName: 'Betea', areaKey: 'betea', versionNumber: 1 }, duplicates)).toBe('Betea · v1')
    expect(mapLabel({ areaName: 'Tầng 6', areaKey: 'tang-6', versionNumber: 3 }, duplicates)).toBe('Tầng 6 · tang-6 · v3')
  })

  it("puts the server's MAP_AREA_NAME_TAKEN sentence beside the area name", () => {
    const body = JSON.stringify({ success: false, message: 'Đã có khu vực tên Tầng 6 (tang-6). Chọn Khu vực đã có hoặc đặt tên khác.', errors: { code: 'MAP_AREA_NAME_TAKEN' } })
    expect(mapUploadFieldErrors(new ApiError(409, body))).toEqual({ areaName: 'Đã có khu vực tên Tầng 6 (tang-6). Chọn Khu vực đã có hoặc đặt tên khác.' })
  })
})

const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })
const mapOf = (id: string, areaKey: string, areaName: string) => ({
  id, areaKey, areaName, versionNumber: 1, mapKey: `${areaKey}-v1`, packageFileName: `${areaKey}-v1.zip`, packageSha256: 'a'.repeat(64), imageFileName: 'map.pgm',
  imageWidth: 100, imageHeight: 80, resolution: 0.05, frameId: 'map', validationStatus: 'VALID', uploadedAt: '2026-11-20T10:00:00Z',
})
const itemOf = (map: ReturnType<typeof mapOf>) => ({ map, latestDeployment: null, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, preparationBlockReasonCode: null, preparationBlockReason: null,
  preparationEvidence: null, currentlyDeployedOn: [], runningRobot: null })
const robot = (overrides: Partial<PhysicalRobotOption>): PhysicalRobotOption => ({
  id: 'robot-1', robotCode: 'amr_01', displayName: 'AMR 01', firstAcceptedSyncAt: '2026-11-20T10:00:00Z', firstAcceptedMapKey: 'test123-v1', firstAcceptedFrameId: 'map',
  connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-11-23T10:00:00Z', rowVersion: 'AAAAAAAAAAA=', configVersion: 1, assignedMapVersionId: 'map-test123', assignedAreaName: 'Tầng 6 ', assignedVersionNumber: 1,
  assignedMapKey: 'test123-v1', assignedFrameId: 'map', mapAssignedAt: '2026-11-20T10:00:00Z', mapAssignedByName: 'Technical', latestDeployedMapKey: 'test123-v1', latestDeployedFrameId: 'map',
  latestDeploymentPassed: true, needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false,
  readiness: { state: 'READY', reasonCode: null, reason: null, mapVersionId: 'map-test123', mapLabel: 'Tầng 6 · v1', deploymentCheckedAt: '2026-11-23T09:00:00Z', reportingOnAssignedMap: true },
  ...overrides,
})

let areas: Array<{ areaKey: string; displayName: string; versionCount?: number; activeVersionCount?: number }> = TWO_TANG_6
function stubApi(robots: PhysicalRobotOption[] = []) {
  // A map version belongs to an area of the list, so the versions follow it.
  const maps = [itemOf(mapOf('map-tang-6', 'tang-6', 'Tầng 6')), itemOf(mapOf('map-test123', 'test123', 'Tầng 6 ')), itemOf(mapOf('map-betea', 'betea', 'Betea'))]
    .filter(item => areas.some(area => area.areaKey === item.map.areaKey))
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/technical/map-areas') return envelope(areas)
    if (url.pathname === '/api/maps/versions') return envelope(maps)
    if (url.pathname === '/api/technical/physical-robots') return envelope(robots)
    return envelope(null)
  }))
}
const renderPage = (page: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>)

describe('shared area names on Technical screens', () => {
  beforeEach(() => {
    areas = TWO_TANG_6
    useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  })
  afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  it('refuses a new area name/key collision before offering its import and scan paths', async () => {
    stubApi()
    renderPage(<TechnicalMapsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo khu vực mới' }))
    const panel = within(screen.getByRole('dialog', { name: 'Tạo khu vực mới' }))
    await waitFor(() => expect(panel.queryByText('Đang tải danh sách khu vực…')).not.toBeInTheDocument())
    fireEvent.change(panel.getByLabelText('Tên khu vực'), { target: { value: 'Betea' } })
    expect(panel.getByRole('alert')).toHaveTextContent('Đã có khu vực tên Betea')
    expect(panel.getByLabelText('Mã khu vực')).toHaveValue('betea')

    // A different display name that collides on the auto-generated key still raises the alert.
    fireEvent.change(panel.getByLabelText('Tên khu vực'), { target: { value: 'Betea!' } })
    expect(panel.getByRole('alert')).toHaveTextContent('Mã betea đã thuộc khu vực Betea.')
    expect(panel.getByRole('button', { name: 'Quét bằng robot' })).toBeDisabled()

    fireEvent.change(panel.getByLabelText('Tên khu vực'), { target: { value: 'Betea tầng 2' } })
    expect(panel.queryByRole('alert')).not.toBeInTheDocument()
    expect(panel.getByRole('button', { name: 'Quét bằng robot' })).toBeEnabled()
  })

  it('offers a new area the name of an area retired as a whole, under the next free key', async () => {
    areas = [...TWO_TANG_6, { areaKey: 'kho', displayName: 'Kho', versionCount: 1, activeVersionCount: 0 }]
    stubApi()
    renderPage(<TechnicalMapsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo khu vực mới' }))
    const panel = within(screen.getByRole('dialog', { name: 'Tạo khu vực mới' }))
    await waitFor(() => expect(panel.queryByText('Đang tải danh sách khu vực…')).not.toBeInTheDocument())
    fireEvent.change(panel.getByLabelText('Tên khu vực'), { target: { value: 'kho' } })
    expect(panel.queryByRole('alert')).not.toBeInTheDocument()
    expect(panel.getByLabelText('Mã khu vực')).toHaveValue('kho-2')
    expect(panel.getByRole('button', { name: 'Quét bằng robot' })).toBeEnabled()
  })

  it('names the area key in the robot map line when the area name is shared, and not otherwise', async () => {
    stubApi([robot({})])
    renderPage(<TechnicalRobotsPage />)
    // One chip on one line, the map in it, as in the demo.
    expect(await screen.findByText('Sẵn sàng · Tầng 6 · test123 · v1', { selector: 'span.rounded-full' })).toBeInTheDocument()
  })

  it('keeps the server label when no other area has the name', async () => {
    areas = [{ areaKey: 'test123', displayName: 'Tầng 6 ' }]
    stubApi([robot({})])
    renderPage(<TechnicalRobotsPage />)
    await waitFor(() => expect(screen.getByText(/^Sẵn sàng · Tầng 6 · /)).toHaveTextContent(/^Sẵn sàng · Tầng 6 · v1$/))
  })
})
