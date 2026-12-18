import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StaffManageRouteDetailsPage from '../../../routes/staff/manage/StaffManageRouteDetailsPage'
import { useAuthStore } from '../../../stores/auth-store'

/** 18/12/2026: the Staff route page names the points the latest robot test run missed; the POIs keep their verification. */
const stop = (order: number, id: string, name: string) => ({
  poiRevisionId: id, sourcePoiVerificationRecordId: `rec-${id}`, stopOrder: order, dwellSeconds: 30, headSteps: [], name,
  x: order, y: 0, yaw: 0, cameraPreset: 'FRONT',
})
const route = (overrides: object) => ({
  routeId: 'route-1', revisionId: 'rev-3', revisionNumber: 3, name: 'test 7h', mapKey: 'map1', mapVersionId: 'map-1',
  isSubmitted: true, verificationStatus: 'NOT_TESTED', eligibilityIssues: [], isActive: true, rowVersion: 'a'.repeat(64),
  startX: 0, startY: 0, startYaw: 0, endMode: 'LAST_POI', endX: null, endY: null, endYaw: null, testRuns: [], effectiveTestRunId: null,
  dwellDurationSeconds: 90, stops: [stop(1, 'poi-a', 'Thư viện'), stop(2, 'poi-b', 'Hội trường'), stop(3, 'poi-c', 'Căng tin')],
  revisionHistory: [{ revisionId: 'rev-3', revisionNumber: 3, isSubmitted: true, verificationStatus: 'NOT_TESTED', createdAt: '2026-12-18T02:00:00Z' }],
  ...overrides,
})
const FAILURE = {
  runId: 'run-1', finishedAt: '2026-12-18T03:00:00Z', robotCode: 'amr-01', robotDisplayName: null,
  failedPoints: [
    { legIndex: 3, poiRevisionId: 'poi-c', proposalId: null, poiName: 'Căng tin', fromPoiName: 'Hội trường', reason: 'NAV2_ABORTED', offsetM: null },
    { legIndex: 1, poiRevisionId: 'poi-a', proposalId: 'prop-a', poiName: 'Thư viện', fromPoiName: 'Điểm bắt đầu', reason: 'DEVIATED', offsetM: 0.9 },
  ],
}

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 })
let detail: object = route({})

function showDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/staff/manage/routes/route-1']}><Routes>
    <Route path="/staff/manage/routes/:routeId" element={<StaffManageRouteDetailsPage />} />
  </Routes></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => {
  detail = route({})
  useAuthStore.getState().setAuth('test-token', { userId: 'staff', username: 'staff', role: 'Staff' })
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'https://api.example.test')
    if (url.pathname === '/api/routes/route-1/revisions') return ok(detail)
    return ok([])
  }))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('Staff route page: failed points of the robot test run', () => {
  it('lists each failed point in route order and marks its stop red', async () => {
    detail = route({ latestRobotRunFailure: FAILURE })
    showDetail()
    const banner = within(await screen.findByRole('region', { name: 'Điểm lỗi khi chạy thử robot' }))
    expect(banner.getByText('Chạy thử robot chưa đạt · 2 điểm lỗi')).toBeInTheDocument()
    expect(banner.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Thư viện: dừng lệch 0,90 m, đi từ Điểm bắt đầu',
      'Căng tin: robot không tới được, đi từ Hội trường',
    ])
    expect(banner.getByText(/POI vẫn giữ kết quả kiểm tra POI đạt/)).toBeInTheDocument()
    expect(banner.getByText(/bấm Sửa tuyến ở đầu trang rồi gửi chạy thử lại/)).toBeInTheDocument()
    const stops = within(screen.getByRole('region', { name: 'Các điểm dừng' }))
    expect(stops.getByText('Lỗi chạy thử · dừng lệch 0,90 m')).toBeInTheDocument()
    expect(stops.getByText('Lỗi chạy thử · robot không tới được')).toBeInTheDocument()
    expect(stops.getAllByText(/^Lỗi chạy thử/)).toHaveLength(2)
  })

  it('shows nothing when the revision has no failed robot run', async () => {
    showDetail()
    expect(await screen.findByRole('region', { name: 'Các điểm dừng' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Điểm lỗi khi chạy thử robot' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Lỗi chạy thử/)).not.toBeInTheDocument()
  })

  it('hides the failed points once the revision is PASS', async () => {
    detail = route({ verificationStatus: 'PASS', latestRobotRunFailure: FAILURE })
    showDetail()
    expect(await screen.findByRole('region', { name: 'Các điểm dừng' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Điểm lỗi khi chạy thử robot' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Lỗi chạy thử/)).not.toBeInTheDocument()
  })
})
