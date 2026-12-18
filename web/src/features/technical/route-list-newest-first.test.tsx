import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalRouteTestsPage from '../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../stores/auth-store'

const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

const stop = (stopOrder: number) =>
  ({ id: `stop-${stopOrder}`, poiRevisionId: `poi-rev-${stopOrder}`, sourcePoiVerificationRecordId: `rec-${stopOrder}`, stopOrder, dwellSeconds: 60, headSteps: [], name: `POI ${stopOrder}`, x: stopOrder, y: 1, yaw: 0, cameraPreset: 'FRONT' })

/** A passed route whose one run on this path was checked at `checkedAt`; `isActive` false is a route Staff stopped using. */
const passed = (n: number, name: string, checkedAt: string, isActive = true) => ({
  routeId: `route-${n}`, revisionId: `rev-${n}`, revisionNumber: 1, name, mapVersionId: 'map-v1', mapKey: 'betea-v1',
  configurationFingerprint: `fp-${n}`, isSubmitted: true, isActive, verificationStatus: 'PASS', viewerChoosesNextStop: false,
  dwellDurationSeconds: 60, stops: [stop(1), stop(2)], effectiveTestRunId: `run-${n}`, revisionHistory: [], legCoverage: null,
  testRuns: [{
    id: `run-${n}`, routeRevisionId: `rev-${n}`, robotCode: 'amr-01', participatingStaffUserId: 'staff-1', resultCode: 'PASS',
    allStopsReached: true, safelyStopped: true, localizationPassed: true, measuredDurationSeconds: 300,
    failureReason: null, evidenceNote: null, evidencePhotoUrls: [], checkedAt,
  }],
})

describe('the passed route list', () => {
  beforeEach(() => {
    useAuthStore.getState().setAuth('fresh', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    // The server sends them in no useful order; a retired route was run last of all.
    const routes = [
      passed(1, 'route 15/12', '2026-12-15T10:47:00Z'),
      passed(2, 'route cũ đã ngừng', '2026-12-18T11:00:00Z', false),
      passed(3, 'route 04/12', '2026-12-04T09:59:00Z'),
      passed(4, 'route 18/12', '2026-12-18T09:11:00+07:00'),
      passed(5, 'route 17/12', '2026-12-17T11:11:00Z'),
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/routes') return envelope(routes)
      return envelope([])
    }))
  })
  afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  it('puts the route run most recently first, routes no longer in use below', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByRole('button', { name: 'Xem kết quả route 15/12' })
    const order = screen.getAllByRole('button', { name: /^Xem kết quả / }).map(button => button.getAttribute('aria-label') ?? button.textContent)
    expect(order).toEqual([
      'Xem kết quả route 18/12', 'Xem kết quả route 17/12', 'Xem kết quả route 15/12', 'Xem kết quả route 04/12', 'Xem kết quả route cũ đã ngừng',
    ])
  })
})
