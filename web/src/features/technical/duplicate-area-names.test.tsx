import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalMapsPage from '../../routes/technical/TechnicalMapsPage'
import TechnicalRobotsPage from '../../routes/technical/TechnicalRobotsPage'
import { useAuthStore } from '../../stores/auth-store'
import type { PhysicalRobotOption } from './api/technical'
import { areaLabel, duplicateAreaNames, mapLabel, mapShortLabel, mapVersionLabel, sameAreaName } from './poi-labels'
import { ApiError } from '../../api/client'
import { mapUploadFieldErrors } from './technical-format'

// Two areas named "Tầng 6" (spec technical-readiness W9): the live data that made the robot chip ambiguous.
const TWO_TANG_6 = [{ areaKey: 'tang-6', displayName: 'Tầng 6' }, { areaKey: 'test123', displayName: 'Tầng 6 ' }, { areaKey: 'betea', displayName: 'Betea' }]

describe('area names', () => {
  it('matches names the way the server does: trimmed, case ignored', () => {
    expect(sameAreaName('tầng 6 ', 'Tầng 6')).toBe(true)
    expect(sameAreaName('Tầng 6', 'Tầng 7')).toBe(false)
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
  connectionStatus: 'CONNECTED', lastSyncReceivedAt: '2026-11-23T10:00:00Z', rowVersion: 'AAAAAAAAAAA=', assignedMapVersionId: 'map-test123', assignedAreaName: 'Tầng 6 ', assignedVersionNumber: 1,
  assignedMapKey: 'test123-v1', assignedFrameId: 'map', mapAssignedAt: '2026-11-20T10:00:00Z', mapAssignedByName: 'Technical', latestDeployedMapKey: 'test123-v1', latestDeployedFrameId: 'map',
  latestDeploymentPassed: true, needsInspection: false, currentTourId: null, currentTourName: null, currentTourState: null, isDispatchEnabled: false,
  readiness: { state: 'READY', reasonCode: null, reason: null, mapVersionId: 'map-test123', mapLabel: 'Tầng 6 · v1', deploymentCheckedAt: '2026-11-23T09:00:00Z', reportingOnAssignedMap: true },
  ...overrides,
})

let areas = TWO_TANG_6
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

  it('refuses a new area whose name another area has while it is typed, then accepts a new name', async () => {
    stubApi()
    renderPage(<TechnicalMapsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Quét bằng robot' }))
    const panel = within(screen.getByRole('dialog', { name: 'Quét bằng robot' }))
    await waitFor(() => expect(panel.queryByText('Đang tải danh sách khu vực…')).not.toBeInTheDocument())
    // Rule C1: typing the exact name of an existing area selects it in the combobox for rescan.
    fireEvent.change(panel.getByLabelText('Khu vực'), { target: { value: 'Betea' } })
    expect(panel.getByText('Khu vực có sẵn (quét lại).')).toBeInTheDocument()
    expect(panel.getByLabelText('Mã khu vực')).toHaveValue('betea')

    // A different display name that collides on the auto-generated key still raises the alert.
    fireEvent.change(panel.getByLabelText('Khu vực'), { target: { value: 'Betea!' } })
    expect(panel.getByRole('alert')).toHaveTextContent('Mã betea đã thuộc khu vực Betea.')
    expect(panel.getByLabelText('Khu vực')).toHaveAttribute('aria-invalid', 'true')
    expect(panel.getByRole('button', { name: 'Bắt đầu' })).toBeDisabled()

    fireEvent.change(panel.getByLabelText('Khu vực'), { target: { value: 'Betea tầng 2' } })
    expect(panel.queryByRole('alert')).not.toBeInTheDocument()
    expect(panel.getByLabelText('Khu vực')).toHaveAttribute('aria-invalid', 'false')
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
