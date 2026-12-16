import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TourBallot } from '../../tour-vote/vote'
import { StudentBallotBox } from './StudentBallotBox'
import { ScanMap2D } from '../viewer-twin/ScanMap2D'
import type { ScanMapRaster } from '../viewer-twin/scan-map'
import type { PoiDetail } from '../student-types'
import { buildLiveSnapshot } from '../invitation/student-tour-view'

const start = Date.parse('2026-11-21T03:00:00Z')
const ballot: TourBallot = {
  stopVisitId: 'visit-1', open: true, closesAt: new Date(start + 3_000).toISOString(), myVote: null, locked: [], decision: null, paused: false,
  candidates: [{ stopId: 'sb', poiId: 'pb', name: 'Phòng B', votes: 0 }, { stopId: 'sc', poiId: 'pc', name: 'Phòng C', votes: 1 }],
}
const mount = (value: TourBallot, shared = false) => render(<QueryClientProvider client={new QueryClient()}>
  <div className="st"><StudentBallotBox tourId="t1" ballot={value} locked={[]} shared={shared} /></div>
</QueryClientProvider>)

describe('StudentBallotBox countdown (ADR-0065)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(start) })
  afterEach(() => vi.useRealTimers())

  it('counts down to closesAt and stops taking votes at zero', () => {
    mount(ballot)
    expect(screen.getByRole('timer')).toHaveTextContent('Còn 0:03 để bầu')
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeEnabled()
    act(() => { vi.advanceTimersByTime(2_000) })
    expect(screen.getByRole('timer')).toHaveTextContent('Còn 0:01 để bầu')
    act(() => { vi.advanceTimersByTime(1_000) })
    expect(screen.getByRole('timer')).toHaveTextContent('Đã hết giờ bầu, đang chốt kết quả')
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Phòng C/ })).toBeDisabled()
  })

  it('takes no vote while the fallback video plays, keeping the counts and the own vote', () => {
    mount({ ...ballot, paused: true, myVote: 'sc' })
    expect(screen.getByRole('timer')).toHaveTextContent('Tạm dừng bầu chọn')
    expect(screen.getByText(/Đang phát bản ghi hành trình nên tạm dừng bầu chọn\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Phòng C/ })).toBeDisabled()
    expect(screen.getByText('Bạn đã bầu Phòng C.')).toBeInTheDocument()
    expect(screen.queryByText(/Bạn đổi được phiếu/)).not.toBeInTheDocument()
  })

  it('tells a shared screen that the room has one vote', () => {
    mount(ballot, true)
    expect(screen.getByText(/Màn hình xem chung có một phiếu cho cả phòng\./)).toBeInTheDocument()
  })
})

describe('StudentBallotBox over the video in "Xem nhẹ" (ADR-0091 update 2026-12-10)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(start) })
  afterEach(() => vi.useRealTimers())

  const pois: PoiDetail[] = [
    { id: 'pb', title: 'Phòng B', order: 2, description: 'Phòng thí nghiệm robot. Có nhiều máy in 3D.' },
    { id: 'pc', title: 'Phòng C', order: 3, description: 'Thư viện mở cửa cả ngày' },
  ]
  const onVideo = (value: TourBallot | null, extra: { shared?: boolean; onOpen3d?: () => void } = {}) =>
    render(<QueryClientProvider client={new QueryClient()}>
      <div className="st"><StudentBallotBox tourId="t1" ballot={value} shared={extra.shared ?? false} onVideo pois={pois} onOpen3d={extra.onOpen3d}
        locked={[{ stopId: 'sd', name: 'Phòng D', reason: 'Có lớp' }]} /></div>
    </QueryClientProvider>)

  const pill = () => screen.getByRole('button', { expanded: false })

  it('shows nothing on the video without a ballot and leaves the locked list to the guide tab', () => {
    const { container, unmount } = onVideo(null)
    expect(container.querySelector('.st-vote')).toBeNull()
    unmount()
    onVideo(ballot)
    fireEvent.click(pill())
    expect(screen.queryByRole('list', { name: 'Điểm tạm khóa' })).not.toBeInTheDocument()
  })

  it('starts as one small button with the clock, and opens the choices on a tap', () => {
    const { container } = onVideo(ballot)
    expect(pill()).toHaveTextContent('Bầu điểm tiếp theo0:03')
    expect(screen.queryByRole('button', { name: /^Phòng B/ })).not.toBeInTheDocument()
    fireEvent.click(pill())
    expect(screen.getByRole('button', { expanded: true })).toBeInTheDocument()
    expect(screen.getByRole('timer')).toHaveTextContent('Còn 0:03 để bầu')
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeEnabled()
    expect(container.querySelector('.st-vote__time > span')).toHaveStyle({ width: '100%' })
    act(() => { vi.advanceTimersByTime(3_000) })
    expect(screen.getByRole('timer')).toHaveTextContent('Đã hết giờ bầu, đang chốt kết quả')
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeDisabled()
    expect(screen.getByRole('button', { expanded: true })).toHaveTextContent('Đang chốt')
  })

  it('keeps each choice to its name and votes, its description left to a tooltip', () => {
    onVideo(ballot)
    fireEvent.click(pill())
    const choice = screen.getByRole('button', { name: /^Phòng B/ })
    expect(choice).toHaveTextContent('Phòng B0 phiếu')
    expect(choice).toHaveAttribute('title', 'Phòng thí nghiệm robot.')
  })

  it('names the vote already cast on the closed button', () => {
    onVideo({ ...ballot, myVote: 'sc' })
    expect(pill()).toHaveTextContent('Bạn đã bầu Phòng C')
  })

  it('stays closed and says so while the fallback video pauses the ballot', () => {
    onVideo({ ...ballot, paused: true })
    expect(pill()).toHaveTextContent('Tạm dừng bầu chọn')
    fireEvent.click(pill())
    expect(screen.getByText(/Đang phát bản ghi hành trình nên tạm dừng bầu chọn\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Phòng B/ })).toBeDisabled()
  })

  it('shows the decision as one line with no controls', () => {
    onVideo({ ...ballot, open: false, decision: { stopId: 'sc', name: 'Phòng C', reason: 'NO_VOTES', votes: 0 } })
    expect(screen.getByRole('status')).toHaveTextContent('Điểm tiếp theo: Phòng CKhông ai bầu, đi theo thứ tự đã đặt')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('offers the 3D map as a link only while votes are taken', () => {
    const open3d = vi.fn()
    const { unmount } = onVideo(ballot, { onOpen3d: open3d })
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole('button', { name: 'Xem trên bản đồ 3D' }))
    expect(open3d).toHaveBeenCalledOnce()
    unmount()
    onVideo({ ...ballot, paused: true }, { onOpen3d: open3d })
    fireEvent.click(pill())
    expect(screen.queryByRole('button', { name: 'Xem trên bản đồ 3D' })).not.toBeInTheDocument()
  })

  it('speaks of the room on a shared screen', () => {
    const { container } = onVideo({ ...ballot, myVote: 'sc' }, { shared: true })
    expect(container.querySelector('.st-vote')).toHaveClass('is-room')
    expect(pill()).toHaveTextContent('Phòng đã bầu Phòng C')
    fireEvent.click(pill())
    expect(screen.getByText('Phòng đã bầu Phòng C.')).toBeInTheDocument()
    expect(screen.getByText('Màn hình xem chung có một phiếu cho cả phòng.')).toBeInTheDocument()
  })
})

// Student2DMap is retired by ADR-0099; its voting-route behaviour now lives on the scanned map (ScanMap2D).
describe('ScanMap2D on a voting Tour (ADR-0065, ADR-0099)', () => {
  // 10 px per metre, origin at the bottom-left corner: (x, y) metres -> (10x, 100 - 10y) pixels.
  const raster: ScanMapRaster = { width: 100, height: 100, resolution: 0.1, origin: [0, 0, 0], imageUrl: '' }
  const poi = (id: string, order: number, x: number, progress?: PoiDetail['progress']): PoiDetail =>
    ({ id, title: id, order, mapPose: { x, y: 5, yaw: 0 }, description: '', progress })
  const draw = (pois: PoiDetail[], currentPoi?: PoiDetail, nextPoi?: PoiDetail) =>
    render(<ScanMap2D raster={raster} pois={pois} currentPoi={currentPoi} nextPoi={nextPoi} title="Bản đồ" live />)

  it('keeps the stop markers without drawing a leg while Nav2 has no plan', () => {
    const pois = [poi('A', 1, 1, 'VISITED'), poi('B', 2, 5, 'CURRENT'), poi('C', 3, 9, 'NEXT')]
    const { container } = draw(pois, pois[1], pois[2])
    expect(screen.queryByTestId('route-line')).not.toBeInTheDocument()
    expect(screen.queryByTestId('next-leg')).not.toBeInTheDocument()
    expect(screen.queryByText('Đường Nav2')).not.toBeInTheDocument()
    expect(container.querySelector('[data-progress="VISITED"]')).toHaveAttribute('opacity', '0.5')
  })

  it('moves the next-point marker to the POI the server re-chose when the leg target was locked', () => {
    const info = { tourId: 't', tourName: 'Tour', tourState: 'RUNNING', scheduledStartAt: '', invitationExpiresAt: '', rowType: 'INDIVIDUAL', hasFallbackVideo: false }
    const stop = (order: number, poiId: string, progress: string, lockReason: string | null = null) =>
      ({ order, poiId, name: poiId, description: null, narrationText: null, audioUrl: null, narrationSeconds: null, dwellSeconds: 60, progress, lockReason,
        position: { x: [1, 5, 9][order - 1], y: 5, yaw: 0 } })
    const snapshot = buildLiveSnapshot(info, {
      stops: [stop(1, 'A', 'VISITED'), stop(2, 'B', 'NEXT'), stop(3, 'C', 'REMAINING', 'Có lớp')],
      progress: { step: 'NAVIGATING', currentPoiId: 'C', lastArrivedPoiId: 'A', needsAssistance: false, isHeld: false },
    })
    const robot = { pose: { x: 3, y: 5, yaw: 0 }, headYaw: null, stale: false, at: '', mapKey: 'm' }
    const { container } = render(<ScanMap2D raster={raster} pois={snapshot.pois} currentPoi={snapshot.currentPoi}
      nextPoi={snapshot.nextPoi} robot={robot} title="Bản đồ" live />)
    expect(screen.queryByTestId('next-leg')).not.toBeInTheDocument()
    const marker = (progress: string) => container.querySelector(`[data-progress="${progress}"] circle`)
    expect(marker('NEXT')).toHaveAttribute('fill', '#d97706')
    expect(marker('REMAINING')).toHaveAttribute('fill', '#173b5f')
  })

  it('draws and animates only the reported Nav2 geometry on a fixed-order Tour', () => {
    const pois = [poi('A', 1, 1), poi('B', 2, 5)]
    const robot = {
      pose: { x: 1, y: 5, yaw: 0 }, headYaw: null, stale: false, at: '', mapKey: 'm',
      plannedPath: [{ x: 1, y: 5 }, { x: 1, y: 8 }, { x: 5, y: 8 }, { x: 5, y: 5 }],
    }
    const map = (position: typeof robot) => <ScanMap2D raster={raster} pois={pois} currentPoi={pois[0]} nextPoi={pois[1]}
      robot={position} title="Bản đồ" live />
    const { container, rerender } = render(map(robot))
    expect(screen.getByTestId('planned-path')).toHaveAttribute('points', '10,50 10,20 50,20 50,50')
    expect(screen.getByText('Đường Nav2')).toBeInTheDocument()
    expect(container.querySelector('.st-scan__flow')).toHaveAttribute('points', '10,50 10,20 50,20 50,50')
    expect(screen.queryByTestId('route-line')).not.toBeInTheDocument()
    expect(screen.queryByTestId('next-leg')).not.toBeInTheDocument()
    rerender(map({ ...robot, plannedPath: [] }))
    expect(screen.queryByTestId('planned-path')).not.toBeInTheDocument()
    expect(screen.queryByText('Đường Nav2')).not.toBeInTheDocument()
  })
})
