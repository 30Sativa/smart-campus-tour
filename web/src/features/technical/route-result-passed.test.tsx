import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalRouteTestsPage from '../../routes/technical/TechnicalRouteTestsPage'
import { useAuthStore } from '../../stores/auth-store'

const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })

const stop = (poiRevisionId: string, stopOrder: number, name: string) =>
  ({ id: `stop-${stopOrder}`, poiRevisionId, sourcePoiVerificationRecordId: `rec-${stopOrder}`, stopOrder, dwellSeconds: 120, headSteps: [], name, x: stopOrder, y: 1, yaw: 0, cameraPreset: 'FRONT' })

const newer = {
  id: 'run-2', routeRevisionId: 'rev-1', robotCode: 'amr-01', participatingStaffUserId: 'staff-1', resultCode: 'PASS',
  allStopsReached: true, safelyStopped: true, localizationPassed: true, measuredDurationSeconds: 600,
  failureReason: null, evidenceNote: 'Lần hai đạt.', evidencePhotoUrls: [], checkedAt: '2026-12-04T09:59:00Z',
}
const older = { ...newer, id: 'run-1', evidenceNote: 'Lần một đạt.', checkedAt: '2026-12-04T09:58:00Z' }

/** A passed fixed route of two stops, run twice on this path. */
let detail: Record<string, unknown> = {}
/** Every leg of the revision, with how often a robot drove it and how often it arrived within the threshold. */
let legs: unknown[] = []

const baseDetail = {
  routeId: 'route-1', revisionId: 'rev-1', revisionNumber: 1, name: 'test 2', mapVersionId: 'map-v1', mapKey: 'betea-v1',
  configurationFingerprint: 'fp-1', isSubmitted: true, isActive: true, verificationStatus: 'PASS', viewerChoosesNextStop: false,
  dwellDurationSeconds: 120, stops: [stop('poi-rev-1', 1, 'POI A'), stop('poi-rev-2', 2, 'POI B')],
  testRuns: [older, newer], effectiveTestRunId: 'run-2', revisionHistory: [], legCoverage: null,
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TechnicalRouteTestsPage /></MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Opens the one passed route from the list, as Technical does from "Xem kết quả". */
async function openResult() {
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Xem kết quả test 2' }))
  return within(await screen.findByRole('region', { name: 'Kết quả test 2' }))
}

describe('the result sheet of a route that passed', () => {
  beforeEach(() => {
    detail = { ...baseDetail }
    legs = [
      { fromNode: 'S', toNode: 'poi-rev-1', fromName: null, toName: 'POI A', timesRun: 2, timesWithin: 2 },
      { fromNode: 'poi-rev-1', toNode: 'poi-rev-2', fromName: 'POI A', toName: 'POI B', timesRun: 3, timesWithin: 1 },
      { fromNode: 'poi-rev-2', toNode: 'S', fromName: 'POI B', toName: null, timesRun: 4, timesWithin: 4 },
    ]
    useAuthStore.getState().setAuth('fresh', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/routes') return envelope([detail])
      if (url.pathname === '/api/routes/route-1/revisions') return envelope(detail)
      if (url.pathname === '/api/technical/route-verifications/participants') return envelope([{ userId: 'staff-1', fullName: 'Lan Staff' }])
      if (url.pathname === '/api/technical/route-revisions/rev-1/leg-evidence') return envelope({ routeRevisionId: 'rev-1', legs })
      if (url.pathname === '/api/technical/route-revisions/rev-1/test-runs')
        return envelope({ routeRevisionId: 'rev-1', canStart: false, blockerCode: 'ROUTE_ALREADY_PASSED', blockerMessage: 'Tuyến đã đạt.', unverifiedPois: [], runs: [], readyRobotCode: null, readyRobotId: null, readyRobotDisplayName: null, mapAreaName: 'Betea', mapVersionNumber: 1 })
      return envelope([])
    }))
  })
  afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

  it('scrolls the opened result below the sticky header, so Danh sách tuyến stays visible', async () => {
    const scrolled: Element[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this) }
    try {
      const view = await openResult()
      expect(view.getByRole('button', { name: 'Danh sách tuyến' })).toBeInTheDocument()
      const section = screen.getByRole('region', { name: 'Kết quả test 2' })
      expect(scrolled).toContain(section)
      // The sticky console header is about 90 px tall; scroll-mt-4 (16 px) left the back button under it.
      expect(section).toHaveClass('scroll-mt-28')
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('states the verdict in words and drops the result figure that only repeated it', async () => {
    const view = await openResult()
    expect(await view.findByText('Tuyến đã chạy thử đạt')).toBeInTheDocument()
    expect(view.getByText(/Staff tạo Tour được từ phiên bản này/)).toBeInTheDocument()
    // The figures say which run decided it, and who was with the robot.
    const facts = view.getByText('Lần chạy quyết định').closest('dl') as HTMLElement
    expect(within(facts).queryByText('Kết quả')).not.toBeInTheDocument()
    expect(within(facts).getByText('04/12/2026 16:59')).toBeInTheDocument()
    expect(await within(facts).findByText(/Robot amr-01 · Staff đi cùng: Lan Staff/)).toBeInTheDocument()
    expect(within(facts).getByText('Lần chạy đã ghi')).toBeInTheDocument()
    expect(within(facts).getByText('2 lần')).toBeInTheDocument()
  })

  it('draws the journey with each leg counted, instead of the leg table of the test panel', async () => {
    const view = await openResult()
    const journey = within(await view.findByRole('region', { name: 'Hành trình robot đã chạy' }))
    expect(journey.getByText('Bắt đầu')).toBeInTheDocument()
    expect(journey.getByText('POI A')).toBeInTheDocument()
    expect(journey.getByText('POI B')).toBeInTheDocument()
    expect(journey.getByText('Kết thúc')).toBeInTheDocument()
    expect(journey.getByText('2/2', { exact: false })).toBeInTheDocument()
    expect(journey.getByText('3/1', { exact: false })).toBeInTheDocument()
    expect(journey.getByText('4/4', { exact: false })).toBeInTheDocument()
    // The same counts in a table under the robot panel would say it twice, so that table is off here.
    expect(view.queryByRole('region', { name: 'Các chặng đã đi' })).not.toBeInTheDocument()
    // The stops are the journey now, so the third column is gone.
    expect(view.queryByRole('region', { name: 'Điểm dừng của tuyến' })).not.toBeInTheDocument()
  })

  it('opens an older run from the table of runs', async () => {
    const view = await openResult()
    const run = within(view.getByRole('region', { name: 'Chi tiết lần chạy' }))
    expect(await run.findByText(/Lần hai đạt/)).toBeInTheDocument()
    fireEvent.click(view.getByRole('button', { name: /16:58/ }))
    expect(run.getByText(/Lần một đạt/)).toBeInTheDocument()
    expect(view.getByRole('button', { name: /16:58/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the leg table of the test panel for a route whose Viewers choose the next stop', async () => {
    detail = { ...baseDetail, viewerChoosesNextStop: true, legCoverage: { coveredCount: 6, requiredCount: 6, missingLegs: [] } }
    const view = await openResult()
    expect(await view.findByRole('region', { name: 'Hành trình robot đã chạy' })).toBeInTheDocument()
    // A voting route is driven in orders the default journey does not draw, so its own table stays.
    expect(await view.findByRole('region', { name: 'Các chặng đã đi' })).toBeInTheDocument()
    const facts = view.getByText('Chặng đã đi').closest('dl') as HTMLElement
    expect(within(facts).getByText('Đã đi 6/6 chặng')).toBeInTheDocument()
  })
})
