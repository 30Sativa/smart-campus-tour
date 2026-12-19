import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalRouteTestsPage from '../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../stores/auth-store'

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

const map = (id: string, areaName: string, versionNumber: number, retired = false) => ({
  map: {
    id, areaKey: id, areaName, versionNumber, mapKey: `${id}-key`, frameId: 'map', status: retired ? 'RETIRED' : 'ACTIVE',
    retiredAt: retired ? '2026-12-13T08:00:00Z' : null, validationStatus: 'VALID', packageFileName: `${id}.zip`, packageSha256: 'a'.repeat(64),
    imageWidth: 40, imageHeight: 30, resolution: 0.05, uploadedAt: '2026-12-10T08:00:00Z',
  },
  technicalCheckStatus: 'PASSED', canUseForPoiPreparation: !retired, runningRobot: null, currentlyDeployedOn: [],
})
const stop = (stopOrder: number) =>
  ({ id: `stop-${stopOrder}`, poiRevisionId: `poi-rev-${stopOrder}`, sourcePoiVerificationRecordId: `rec-${stopOrder}`, stopOrder, dwellSeconds: 60, headSteps: [], name: `POI ${stopOrder}`, x: stopOrder, y: 1, yaw: 0, cameraPreset: 'FRONT' })
const route = (id: string, name: string, mapVersionId: string, verificationStatus: string) => ({
  routeId: `route-${id}`, revisionId: `rev-${id}`, revisionNumber: 5, name, mapVersionId, mapKey: `${mapVersionId}-key`,
  configurationFingerprint: `fp-${id}`, isSubmitted: true, isActive: true, verificationStatus, viewerChoosesNextStop: false,
  dwellDurationSeconds: 90, stops: [stop(1), stop(2), stop(3)], effectiveTestRunId: null, revisionHistory: [], legCoverage: null, testRuns: [],
})

const waiting = [route('wait', 'Tuyến chờ', 'hall', 'NOT_TESTED')]
const recorded = [
  route('pass', 'Tuyến đạt', 'hall', 'PASS'), route('fail', 'Tuyến lỗi', 'hall', 'FAIL'), route('back', 'Tuyến trả lại', 'hall', 'RETURNED'),
  route('old', 'Tuyến khu cũ', 'old', 'PASS'), route('unknown', 'Tuyến chưa rõ bản đồ', 'gone', 'PASS'),
]

describe('the note under a route name', () => {
  beforeEach(() => {
    useAuthStore.getState().setAuth('fresh', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input), 'http://localhost')
      if (pathname === '/api/maps/versions') return ok([map('hall', 'Hội trường A', 2), map('old', 'Khu cũ', 1, true)])
      if (pathname === '/api/routes') return ok(recorded)
      if (pathname === '/api/technical/route-verifications/queue') return ok(waiting)
      const detail = recorded.find(item => pathname === `/api/routes/${item.routeId}/revisions`)
      return ok(detail ?? [])
    }))
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter>
      </QueryClientProvider>,
    )
  })
  afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  const note = async (name: string) => (await screen.findByText(name)).closest('p')!.nextElementSibling

  it('prints only the area and the number of stops, on every filter and for retired areas', async () => {
    await screen.findByRole('button', { name: 'Đã đạt: 2' })
    expect(await note('Tuyến đạt')).toHaveTextContent(/^Hội trường A · 3 điểm$/)
    // Its map is not in the list, so the map's own name stands in for the area.
    expect(await note('Tuyến chưa rõ bản đồ')).toHaveTextContent(/^gone-key · 3 điểm$/)
    for (const [tab, name] of [['Chờ chạy thử', 'Tuyến chờ'], ['Không đạt', 'Tuyến lỗi'], ['Bị trả lại', 'Tuyến trả lại']]) {
      fireEvent.click(screen.getByRole('button', { name: `${tab}: 1` }))
      expect(await note(name)).toHaveTextContent(/^Hội trường A · 3 điểm$/)
    }
    fireEvent.click(screen.getByRole('button', { name: /^Đã ngừng/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Đã đạt: 1' }))
    expect(await note('Tuyến khu cũ')).toHaveTextContent(/^Khu cũ · 3 điểm$/)
  })

  it.each([['Đã đạt: 2', 'Tuyến đạt'], ['Không đạt: 1', 'Tuyến lỗi'], ['Bị trả lại: 1', 'Tuyến trả lại']])('keeps what the note left out in the result view (%s)', async (tab, name) => {
    fireEvent.click(await screen.findByRole('button', { name: tab }))
    fireEvent.click(await screen.findByRole('button', { name: `Xem kết quả ${name}` }))
    const view = within(await screen.findByRole('region', { name: `Kết quả ${name}` }))
    expect(view.getByText('Phiên bản 5')).toBeInTheDocument()
    expect(view.getByText('Hội trường A · v2')).toBeInTheDocument()
    expect(view.getByText(/^3 điểm · dừng 1 phút 30 giây/)).toBeInTheDocument()
    expect(view.getByText('Đi theo thứ tự cố định')).toBeInTheDocument()
  })
})
