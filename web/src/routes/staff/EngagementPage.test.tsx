import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STAFF_NAV, STAFF_NAV_SECTIONS } from '../../features/staff/staff-nav'
import { stopSuggestions, suggestions } from '../../features/staff/engagement/engagement-labels'
import type { EngagementOverview, PoiEngagement, TourEngagement } from '../../features/staff/engagement/engagement-api'
import EngagementPage from './EngagementPage'
import TourEngagementPage from './TourEngagementPage'

const audience = [
  { rowType: 'SHARED_VIEWING', acceptedRows: 1, joinedRows: 1, votedRows: 0, questions: 0 },
  { rowType: 'INDIVIDUAL', acceptedRows: 8, joinedRows: 6, votedRows: 3, questions: 9 },
]
const poi = (name: string, signals: PoiEngagement['signals'], extra: Partial<PoiEngagement> = {}): PoiEngagement => ({
  poiId: `p-${name}`, name, tours: 2, visits: 2, skips: 0, questions: 4, questionsPerVisit: 2, averageDwellSeconds: 300,
  averagePlannedDwellSeconds: 120, votesReceived: 1, viewersLeft: 0, signals, notReached: 0, skipRate: 0,
  averageDwellDifferenceSeconds: 180, voteEligibleTours: 2, joinedInVisitedTours: 6, dropOffRate: 0, latestRouteId: 'r-1', ...extra,
})

const OVERVIEW: EngagementOverview = {
  from: '2026-10-26T00:00:00Z', to: '2026-11-25T00:00:00Z', tourCount: 2, joinRate: 0.778, questionsPerTour: 4.5,
  completedTourCount: 2, endedEarlyTourCount: 0, cancelledBeforeStartTourCount: 1, totalScheduledTourCount: 3,
  completionRate: 0.667, executedCompletionRate: 1, votingTourCount: 1, votingParticipationRate: 0.5,
  averageDwellSeconds: 210, averagePlannedDwellSeconds: 120,
  audience, questions: { total: 9, waitingRoom: 2, duringTour: 7, atStops: 6, outOfScope: 1 },
  pois: [
    poi('Phòng Lab', ['MOST_QUESTIONS', 'OVER_DWELL']),
    poi('Hội trường', ['SKIPPED'], { visits: 0, skips: 2, questions: 0, questionsPerVisit: null, skipRate: 1, averageDwellSeconds: null, averageDwellDifferenceSeconds: null }),
  ],
  tours: [{
    tourId: 't-1', name: 'Tour sáng', state: 'COMPLETED', outcomeKind: 'COMPLETED', startedAt: '2026-11-20T02:00:00Z',
    routeName: 'Tuyến A', acceptedRows: 5, joinedRows: 4, questions: 6, viewersLeft: 1, actualDurationSeconds: 1800,
    visitedStops: 2, totalStops: 3, votedRows: 3, viewerChoosesNextStop: true,
  }],
  trends: [
    { bucketStart: '2026-11-18T00:00:00+07:00', label: '18/11', tourCount: 1, completedCount: 1, endedEarlyCount: 0, acceptedRows: 4, joinedRows: 3, joinRate: 0.75, questions: 3, questionsPerTour: 3, viewersLeft: 0 },
    { bucketStart: '2026-11-20T00:00:00+07:00', label: '20/11', tourCount: 1, completedCount: 1, endedEarlyCount: 0, acceptedRows: 5, joinedRows: 4, joinRate: 0.8, questions: 6, questionsPerTour: 6, viewersLeft: 1 },
  ],
  routes: [{ routeId: 'r-1', name: 'Tuyến A' }, { routeId: 'r-2', name: 'Tuyến B' }],
  truncated: false,
}

const TOUR: TourEngagement = {
  tourId: 't-1', name: 'Tour sáng', state: 'COMPLETED', outcomeKind: 'COMPLETED',
  scheduledStartAt: '2026-11-20T02:00:00Z', startedAt: '2026-11-20T02:00:00Z', endedAt: '2026-11-20T02:30:00Z',
  routeId: 'r-1', routeRevisionId: 'rev-1', routeName: 'Tuyến A', viewerChoosesNextStop: true,
  plannedDurationSeconds: 1500, actualDurationSeconds: 1800, visitedStops: 1, skippedStops: 1, notReachedStops: 0,
  routeCompletionRate: 0.5, joinRate: 0.778, votingParticipationRate: 0.429, ballotsOpened: 1,
  audience,
  questions: { total: 6, waitingRoom: 1, duringTour: 5, atStops: 4, outOfScope: 0 }, viewersLeftDuringTour: 1,
  stops: [
    {
      stopId: 's-1', poiId: 'p-1', name: 'Thư viện', plannedOrder: 1, visitOrder: 1, outcome: 'VISITED', arrivedAt: '2026-11-20T02:05:00Z',
      actualDwellSeconds: 300, plannedDwellSeconds: 120, dwellDifferenceSeconds: 180, questions: 3, ballotVoters: 4, votesReceived: 0,
      viewersLeft: 1, signals: ['MOST_QUESTIONS', 'OVER_DWELL'], ballotOpened: true, eligibleAsVoteCandidate: false,
    },
    {
      stopId: 's-2', poiId: 'p-2', name: 'Hội trường', plannedOrder: 2, visitOrder: null, outcome: 'SKIPPED', arrivedAt: null,
      actualDwellSeconds: null, plannedDwellSeconds: 60, dwellDifferenceSeconds: null, questions: 0, ballotVoters: 0, votesReceived: 2,
      viewersLeft: 0, signals: ['SKIPPED'], ballotOpened: false, eligibleAsVoteCandidate: true,
    },
  ],
  timeline: [
    { type: 'TOUR_STARTED', category: 'LIFECYCLE', at: '2026-11-20T02:00:00Z' },
    { type: 'STOP_ARRIVED', category: 'STOP', at: '2026-11-20T02:05:00Z', stopName: 'Thư viện' },
    { type: 'BALLOT_OPENED', category: 'VOTING', at: '2026-11-20T02:05:00Z', stopName: 'Thư viện' },
    { type: 'NEXT_STOP_CHOSEN', category: 'VOTING', at: '2026-11-20T02:10:00Z', stopName: 'Hội trường', reasonCode: 'VOTE', votes: 2 },
    { type: 'STOP_SKIPPED', category: 'STOP', at: '2026-11-20T02:12:00Z', stopName: 'Hội trường', note: 'Đông người' },
    { type: 'TOUR_COMPLETED', category: 'LIFECYCLE', at: '2026-11-20T02:30:00Z' },
  ],
}

const requests: URL[] = []
function stub(overview: EngagementOverview | null = OVERVIEW, status = 200, tour: TourEngagement = TOUR) {
  requests.length = 0
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    requests.push(url)
    if (status !== 200) return new Response(JSON.stringify({ success: false, message: 'down' }), { status })
    const data = url.pathname === '/api/staff/engagement' ? overview : tour
    return new Response(JSON.stringify({ success: true, message: 'OK', data }), { status: 200 })
  }))
}

const show = (path = '/staff/engagement') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/staff/engagement" element={<EngagementPage />} />
        <Route path="/staff/engagement/:tourId" element={<TourEngagementPage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Engagement report', () => {
  it('is in the Staff menu under its page title', () => {
    expect(STAFF_NAV.find(item => item.path === '/staff/engagement')?.label).toBe('Phân tích tương tác')
    // An operations report, beside the robots and the live console, not filed under the Tour log.
    expect(STAFF_NAV_SECTIONS.find(section => section.items.some(item => item.path === '/staff/engagement'))?.label).toBe('Vận hành')
  })

  it('shows participation by invitation type, POIs, trends and actionable suggestions with Workflow A links', async () => {
    stub()
    show()
    expect(await screen.findByRole('heading', { name: 'Phân tích tương tác' })).toBeInTheDocument()
    const kpis = await screen.findByRole('region', { name: 'Tổng hợp tương tác' })
    expect(within(kpis).getByText('78%')).toBeInTheDocument()
    expect(within(kpis).getByText('4,5')).toBeInTheDocument()

    const who = screen.getByRole('table', { name: 'Tham gia theo loại lời mời' })
    const rows = within(who).getAllByRole('row').slice(1)
    expect(rows.map(row => within(row).getByRole('rowheader').textContent)).toEqual(['Lời mời cá nhân', 'Phòng xem chung'])
    expect(within(rows[0]).getByText('(75%)')).toBeInTheDocument()

    // Trend chart shows chronological buckets from real data.
    const trend = screen.getByRole('region', { name: 'Xu hướng tương tác theo thời gian' })
    expect(within(trend).getByText('18/11')).toBeInTheDocument()
    expect(within(trend).getByText('20/11')).toBeInTheDocument()
    // The latest bucket's rate is explained by its own invitation counts, never by a Tour count beside it.
    expect(within(trend).getByText('4/5 lời mời đã vào xem')).toBeInTheDocument()
    expect(within(trend).queryByText(/xong/)).not.toBeInTheDocument()
    expect(within(trend).getByText('+5 điểm %')).toBeInTheDocument()
    // Hover or keyboard focus on a bucket shows every figure of it.
    fireEvent.focus(within(trend).getByRole('listitem', { name: /^18\/11:/ }))
    const tip = within(trend).getByRole('tooltip')
    expect(tip).toHaveTextContent('3/4 lời mời đã vào xem')
    expect(tip).toHaveTextContent('1 buổi: 1 hoàn thành')
    // Switching metric keeps one axis and one unit.
    fireEvent.click(within(trend).getByRole('button', { name: 'Câu hỏi/buổi' }))
    expect(within(trend).getByText('6 câu hỏi AI trong 1 buổi')).toBeInTheDocument()
    // The same figures as a table, for reading without the chart.
    fireEvent.click(within(trend).getByRole('button', { name: 'Xem bảng số liệu' }))
    const trendRows = within(within(trend).getByRole('table', { name: 'Số liệu xu hướng theo kỳ' })).getAllByRole('row').slice(1)
    expect(trendRows.map(row => within(row).getByRole('rowheader').textContent)).toEqual(['18/11', '20/11'])
    expect(within(trendRows[1]).getByText('4/5')).toBeInTheDocument()
    expect(within(trendRows[1]).getByText('80%')).toBeInTheDocument()

    // Actionable insights connect Workflow E back to Workflow A.
    const tips = screen.getByRole('region', { name: 'Gợi ý cải thiện tuyến' })
    expect(within(tips).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      expect.stringContaining('Hội trường'), expect.stringContaining('Phòng Lab'), expect.stringContaining('Phòng Lab'),
    ])
    expect(within(tips).getAllByRole('link', { name: /Xem thuyết minh/ })[0]).toHaveAttribute('href', '/staff/manage/pois/p-Phòng Lab?tab=thuyet-minh')

    // One detail card: its tabs switch the table inside it, and unvisited POIs print '-' instead of 0.
    const detail = within(screen.getByRole('region', { name: 'Số liệu chi tiết' }))
    expect(detail.getByRole('searchbox', { name: 'Tìm trong số liệu chi tiết' })).toBeInTheDocument()
    const poiTable = detail.getByRole('table', { name: 'Tương tác theo POI' })
    const hallRow = within(poiTable).getAllByRole('row')[2]
    expect(within(hallRow).getAllByText('-').length).toBeGreaterThanOrEqual(3)

    fireEvent.click(detail.getByRole('button', { name: 'Theo buổi (1)' }))
    expect(detail.getByRole('link', { name: 'Tour sáng' })).toHaveAttribute('href', '/staff/engagement/t-1')
    expect(screen.queryByRole('table', { name: 'Tương tác theo POI' })).not.toBeInTheDocument()
    fireEvent.click(detail.getByRole('button', { name: 'Theo POI (2)' }))
    expect(detail.getByRole('table', { name: 'Tương tác theo POI' })).toBeInTheDocument()
    expect(screen.getByText(/nội dung không được lưu/)).toBeInTheDocument()
  })

  it('asks for a new period, route, or outcome filter when Staff picks one', async () => {
    stub()
    show()
    await screen.findByRole('region', { name: 'Tổng hợp tương tác' })
    const first = requests[0].searchParams
    fireEvent.click(screen.getByRole('button', { name: '7 ngày' }))
    await waitFor(() => expect(requests.length).toBe(2))
    const second = requests[1].searchParams
    const days = (params: URLSearchParams) => (Date.parse(params.get('to')!) - Date.parse(params.get('from')!)) / 86_400_000
    expect(Math.round(days(first))).toBe(30)
    expect(Math.round(days(second))).toBe(7)

    // The route and outcome conditions live behind the "Lọc" pill (Lucian #475), so open it first.
    fireEvent.click(screen.getByRole('button', { name: /^Lọc/ }))
    await screen.findByRole('option', { name: 'Tuyến B' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Lọc theo tuyến tham quan' }), { target: { value: 'r-2' } })
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('routeId')).toBe('r-2'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Lọc theo kết quả buổi' }), { target: { value: 'ENDED_EARLY' } })
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('outcome')).toBe('ENDED_EARLY'))
  })

  it('compares the selected metric including skips and shows question phases without double counting stop questions', async () => {
    stub()
    show()
    const chart = await screen.findByRole('region', { name: 'Biểu đồ tương tác theo điểm dừng' })
    const values = () => within(chart).getAllByRole('listitem').map(item => item.textContent)
    expect(values()).toEqual(['Phòng Lab4', 'Hội trường0'])
    fireEvent.click(within(chart).getByRole('button', { name: 'Được bầu' }))
    expect(values()).toEqual(['Hội trường1', 'Phòng Lab1'])
    fireEvent.click(within(chart).getByRole('button', { name: 'Rời buổi' }))
    expect(values()).toEqual(['Hội trường0', 'Phòng Lab0'])
    fireEvent.click(within(chart).getByRole('button', { name: 'Bỏ qua' }))
    expect(values()).toEqual(['Hội trường2', 'Phòng Lab0'])
    expect(screen.getByRole('img', { name: 'Câu hỏi theo giai đoạn: Trong Tour 7, Phòng chờ 2' })).toBeInTheDocument()
  })

  it('plots returned Tour counts in time order and keeps undated Tours explicit', async () => {
    stub({ ...OVERVIEW, tours: [
      { ...OVERVIEW.tours[0], tourId: 'late', name: 'Buổi sau', startedAt: '2026-11-22T02:00:00Z', joinedRows: 12, questions: 8 },
      { ...OVERVIEW.tours[0], tourId: 'early', name: 'Buổi trước', startedAt: '2026-11-19T02:00:00Z', joinedRows: 7, questions: 4 },
      { ...OVERVIEW.tours[0], tourId: 'undated', name: 'Buổi chưa ghi giờ', startedAt: null },
    ] })
    show()
    const chart = await screen.findByRole('region', { name: 'Biểu đồ tương tác theo buổi' })
    const rows = within(chart).getByRole('list', { name: 'Số liệu biểu đồ từng buổi' })
    expect(within(rows).getAllByRole('listitem').map(row => row.textContent)).toEqual([
      expect.stringContaining('Buổi trước'), expect.stringContaining('Buổi sau'),
    ])
    expect(rows).toHaveTextContent('7 lời mời đã vào xem, 4 câu hỏi AI')
    expect(rows).toHaveTextContent('12 lời mời đã vào xem, 8 câu hỏi AI')
    expect(within(chart).getByText('1 buổi chưa có giờ bắt đầu, xem trong bảng chi tiết.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Theo buổi (3)' }))
    expect(screen.getByRole('link', { name: 'Buổi chưa ghi giờ' })).toHaveAttribute('href', '/staff/engagement/undated')
  })

  it('refreshes the same report period without clearing the selected detail view', async () => {
    stub()
    show('/staff/engagement?view=tours&period=7')
    await screen.findByRole('table', { name: 'Tương tác từng buổi' })
    const initial = requests[0].search
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }))
    await waitFor(() => expect(requests.length).toBe(2))
    expect(requests[1].search).toBe(initial)
    expect(screen.getByRole('button', { name: 'Theo buổi (1)' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('bounds the comparison while allowing every POI to be viewed, and labels zero questions', async () => {
    stub({ ...OVERVIEW, pois: Array.from({ length: 8 }, (_, i) => poi(`Điểm ${i}`, [], { questions: i })),
      questions: { total: 0, waitingRoom: 0, duringTour: 0, atStops: 0, outOfScope: 0 } })
    show()
    const chart = await screen.findByRole('region', { name: 'Biểu đồ tương tác theo điểm dừng' })
    expect(within(chart).getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(within(chart).getByRole('button', { name: 'Xem tất cả 8 điểm' }))
    expect(within(chart).getAllByRole('listitem')).toHaveLength(8)
    fireEvent.click(within(chart).getByRole('button', { name: 'Thu gọn' }))
    expect(within(chart).getAllByRole('listitem')).toHaveLength(6)
    expect(screen.getByText('Chưa có câu hỏi AI trong khoảng này.')).toBeInTheDocument()
  })

  it('keeps missing POI data explicit and warns when the report is limited', async () => {
    stub({ ...OVERVIEW, pois: [], truncated: true })
    show()
    expect(await screen.findByText('Chưa có dữ liệu điểm dừng để vẽ biểu đồ.')).toBeInTheDocument()
    expect(screen.getByText(/toàn bộ số liệu chỉ tính các buổi gần nhất/)).toHaveAttribute('role', 'status')
  })

  it('bounds long reports, searches across every page, and resets pagination on detail changes', async () => {
    stub({ ...OVERVIEW,
      pois: Array.from({ length: 23 }, (_, i) => poi(`Điểm ${i}`, ['NO_QUESTIONS'])),
      tours: Array.from({ length: 33 }, (_, i) => ({ ...OVERVIEW.tours[0], tourId: `tour-${i}`, name: `Tour ${i}` })),
    })
    show()
    const tips = await screen.findByRole('region', { name: 'Gợi ý cải thiện tuyến' })
    expect(within(tips).getAllByRole('listitem')).toHaveLength(4)
    fireEvent.click(within(tips).getByRole('button', { name: 'Xem tất cả 23 gợi ý' }))
    expect(within(tips).getAllByRole('listitem')).toHaveLength(23)
    fireEvent.click(within(tips).getByRole('button', { name: 'Thu gọn gợi ý' }))
    expect(within(tips).getAllByRole('listitem')).toHaveLength(4)
    fireEvent.click(screen.getByRole('button', { name: 'Theo POI (23)' }))
    const table = screen.getByRole('table', { name: 'Tương tác theo POI' })
    expect(within(table).getAllByRole('row')).toHaveLength(7)
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Phân trang POI' })).getByRole('button', { name: 'Trang sau' }))
    expect(within(table).getByRole('rowheader', { name: 'Điểm 6' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm trong số liệu chi tiết' }), { target: { value: 'Điểm 22' } })
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    expect(within(table).getByRole('rowheader', { name: 'Điểm 22' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Theo buổi (33)' }))
    const tours = screen.getByRole('table', { name: 'Tương tác từng buổi' })
    expect(within(tours).getAllByRole('row')).toHaveLength(7)
    expect(within(tours).getByRole('link', { name: 'Tour 0' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm trong số liệu chi tiết' }), { target: { value: 'Tour 32' } })
    expect(within(tours).getAllByRole('row')).toHaveLength(2)
    expect(within(tours).getByRole('link', { name: 'Tour 32' })).toHaveAttribute('href', '/staff/engagement/tour-32')
  })

  it('restores the selected report view and page from its URL', async () => {
    stub({ ...OVERVIEW, tours: Array.from({ length: 20 }, (_, i) => ({ ...OVERVIEW.tours[0], tourId: `tour-${i}`, name: `Buổi ${i}` })) })
    show('/staff/engagement?view=tours&page=3&period=7')
    const table = await screen.findByRole('table', { name: 'Tương tác từng buổi' })
    expect(within(table).getByRole('link', { name: 'Buổi 12' })).toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(7)
    expect(screen.getByRole('button', { name: '7 ngày' })).toHaveAttribute('aria-pressed', 'true')
    const params = requests[0].searchParams
    expect((Date.parse(params.get('to')!) - Date.parse(params.get('from')!)) / 86_400_000).toBe(7)
  })

  it('says so when no Tour ended in the period (including cancelled-only note), and offers a retry on error', async () => {
    stub({ ...OVERVIEW, tourCount: 0, completedTourCount: 0, endedEarlyTourCount: 0, cancelledBeforeStartTourCount: 2, pois: [], tours: [], trends: [] })
    show()
    expect(await screen.findByText('Chưa có buổi nào kết thúc trong khoảng này.')).toBeInTheDocument()
    expect(screen.getByText(/Có 2 buổi đã hủy trước giờ chạy/)).toBeInTheDocument()
    cleanup()
    stub(null, 500)
    show()
    expect(await screen.findByRole('button', { name: /Thử lại/ })).toBeInTheDocument()
  })

  it('shows one Tour stop by stop, with timeline, dwell diff and Workflow A links', async () => {
    stub()
    show('/staff/engagement/t-1')
    expect(await screen.findByRole('heading', { name: 'Tour sáng' })).toBeInTheDocument()
    expect(requests[0].pathname).toBe('/api/staff/manage/tours/t-1/engagement')

    // Route link and timeline from persisted events.
    expect(screen.getByRole('link', { name: /Xem tuyến/ })).toHaveAttribute('href', '/staff/manage/routes/r-1?revisionId=rev-1')
    const timeline = screen.getByRole('region', { name: 'Diễn biến Tour' })
    expect(within(timeline).getByText('Bắt đầu Tour')).toBeInTheDocument()
    expect(within(timeline).getByText(/Mở bình chọn điểm tiếp theo tại Thư viện/)).toBeInTheDocument()
    expect(within(timeline).getByText(/Chốt điểm tiếp theo: Hội trường/)).toBeInTheDocument()

    // Stop table shows dwell diff, signals, and Workflow A narration link.
    const table = screen.getByRole('table', { name: 'Tương tác theo điểm dừng' })
    const [library, hall] = within(table).getAllByRole('row').slice(1)
    expect(within(library).getByText('Được hỏi nhiều nhất')).toBeInTheDocument()
    expect(within(library).getByText('Dừng lâu hơn kế hoạch')).toBeInTheDocument()
    expect(within(library).getByText('5 phút')).toBeInTheDocument()
    expect(within(library).getByText('+3 phút')).toBeInTheDocument()
    expect(within(hall).getByText('Đã bỏ qua')).toBeInTheDocument()
    expect(within(library).getByRole('link', { name: 'Xem thuyết minh của Thư viện' })).toHaveAttribute('href', '/staff/manage/pois/p-1?tab=thuyet-minh')

    const chart = screen.getByRole('region', { name: 'Biểu đồ tương tác theo điểm dừng' })
    fireEvent.click(within(chart).getByRole('button', { name: 'Được bầu' }))
    expect(within(chart).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Thư viện0', 'Hội trường2'])
    expect(screen.getByRole('link', { name: /Phân tích tương tác/ })).toHaveAttribute('href', '/staff/engagement')
  })

  it('shows a clean empty report for a Tour cancelled before start', async () => {
    stub(OVERVIEW, 200, {
      ...TOUR,
      state: 'CANCELLED',
      outcomeKind: 'CANCELLED_BEFORE_START',
      startedAt: null,
      endReason: 'Trường xin dời lịch',
      actualDurationSeconds: null,
      visitedStops: 0,
      skippedStops: 0,
      notReachedStops: 2,
      timeline: [],
    })
    show('/staff/engagement/t-cancelled')
    expect(await screen.findByText('Tour đã bị hủy trước giờ bắt đầu nên chưa có dữ liệu vận hành.')).toBeInTheDocument()
    expect(screen.getByText(/Trường xin dời lịch/)).toBeInTheDocument()
  })
})

describe('engagement suggestions', () => {
  it('puts departures and skips before questions, one per POI and signal, with Workflow A links', () => {
    const items = suggestions([poi('B', ['MOST_QUESTIONS']), poi('A', ['MOST_LEFT', 'MOST_VOTED']), poi('C', ['SKIPPED'], { routeCount: 2 })])
    expect(items.map(item => `${item.poi}:${item.signal}`)).toEqual(['A:MOST_LEFT', 'C:SKIPPED', 'B:MOST_QUESTIONS', 'A:MOST_VOTED'])
    expect(items[0].links.some(link => link.to.includes('/staff/manage/pois/p-A?tab=thuyet-minh'))).toBe(true)
    expect(items[1].links.map(link => link.label)).toContain('Xem tuyến gần nhất')
    expect(items[1].links.map(link => link.label)).toContain('Danh mục tuyến')

    const tourTips = stopSuggestions(TOUR.stops, 'r-1', 'rev-1')
    expect(tourTips.map(item => `${item.poi}:${item.signal}`)).toEqual(['Hội trường:SKIPPED', 'Thư viện:MOST_QUESTIONS', 'Thư viện:OVER_DWELL'])
    expect(tourTips[2].links[0].to).toBe('/staff/manage/routes/r-1?revisionId=rev-1')
  })
})
