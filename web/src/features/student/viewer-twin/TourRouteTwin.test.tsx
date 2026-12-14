import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { mapConfigFor, mapToScenePose } from '../../digital-twin/map-config'
import type { TwinSceneProps } from '../../digital-twin/TwinScene'
import { StudentEndScreen } from '../components/StudentEndScreen'
import { StudentWaitingRoom } from '../components/StudentWaitingRoom'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import { ROUTE_TWIN_TOO_SLOW_TEXT, useTourRouteTwin } from './TourRouteTwin'
import { REPLAY_STEP_MS } from './ViewerTwin'
import type { TwinCapability } from './device-capability'
import type { ScanMapMeta } from './scan-map'
import { mapResponse, SCAN_MAP } from './scan-map-test-support'

const device = vi.hoisted(() => ({ capability: 'full' as TwinCapability }))
vi.mock('./device-capability', async (actual) => ({
  ...await actual<typeof import('./device-capability')>(),
  useTwinCapability: () => device.capability,
}))
let scene: TwinSceneProps | null = null
vi.mock('../../digital-twin/TwinScene', () => ({
  default: (props: TwinSceneProps) => { scene = props; return <div data-testid="scene" /> },
}))

const pois: PoiDetail[] = [
  { id: 'a', title: 'Sảnh', order: 1, description: '', mapPose: { x: 0, y: 0, yaw: 0 }, progress: 'VISITED' },
  { id: 'b', title: 'Thư viện', order: 2, description: '', mapPose: { x: 2, y: 1, yaw: 0 }, progress: 'SKIPPED' },
  { id: 'c', title: 'Xưởng', order: 3, description: '', mapPose: { x: 4, y: 1, yaw: 0 }, progress: 'VISITED' },
]
const sceneConfig = mapConfigFor('map2-v1')!.scene!
const scenePoint = (poi: PoiDetail) => {
  const at = mapToScenePose(poi.mapPose!, sceneConfig.transform).position
  return [at[0], sceneConfig.groundY ?? 0, at[2]]
}

const wrap = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>)

/** The hook as the invited page uses it: the folded card in place, or the opened map as the page's stage. */
function TourRouteTwin({ pois: stops = pois, mapKey = 'map2-v1', scanMap, kind }:
  { pois?: PoiDetail[]; mapKey?: string; scanMap?: ScanMapMeta; kind: 'preview' | 'journey' }) {
  const twin = useTourRouteTwin({ tourId: 't1', pois: stops, mapKey, scanMap, kind })
  return <>{twin.card}{twin.stage && <div data-testid="stage">{twin.stage({ top: 80, right: 400, bottom: 0, left: 0 })}</div>}</>
}

describe('TourRouteTwin (ADR-0091)', () => {
  afterEach(() => { scene = null; device.capability = 'full' })

  it('previews the route in the waiting room folded, with no robot until opened', async () => {
    wrap(<TourRouteTwin kind="preview" />)
    expect(screen.getByRole('region', { name: 'Xem trước tuyến' })).toBeInTheDocument()
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    expect(scene?.robots).toEqual([])
    expect(screen.queryByRole('button', { name: 'Xem lại hành trình' })).not.toBeInTheDocument()
  })

  it('opens as the page stage, centred on the free part, and folds back into its card', async () => {
    wrap(<TourRouteTwin kind="preview" />)
    expect(screen.queryByTestId('stage')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    const stage = await screen.findByTestId('stage')
    await screen.findByTestId('scene')
    expect(stage).toContainElement(screen.getByRole('region', { name: 'Xem trước tuyến' }))
    expect(scene?.viewInset).toEqual({ top: 80, right: 400, bottom: 0, left: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn bản đồ 3D' }))
    expect(screen.queryByTestId('stage')).not.toBeInTheDocument()
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeInTheDocument()
  })

  it('gives the map up on a device too slow for it, until a reload', async () => {
    wrap(<TourRouteTwin kind="journey" />)
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    // Ten frames a second, well under the floor, for longer than the guard allows.
    act(() => { for (let frame = 0; frame < 80; frame++) scene?.onFrameDelta?.(0.1) })
    expect(screen.queryByTestId('stage')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(ROUTE_TWIN_TOO_SLOW_TEXT)
    expect(screen.queryByRole('button', { name: 'Mở bản đồ 3D' })).not.toBeInTheDocument()
  })

  it('is left out where there is nothing to draw', () => {
    const { rerender } = wrap(<TourRouteTwin mapKey="campus_v1" kind="journey" />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    rerender(<QueryClientProvider client={new QueryClient()}>
      <TourRouteTwin pois={pois.map(poi => ({ ...poi, progress: 'SKIPPED' as const }))} kind="journey" />
    </QueryClientProvider>)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    device.capability = 'none'
    rerender(<QueryClientProvider client={new QueryClient()}><TourRouteTwin kind="preview" /></QueryClientProvider>)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('replays the stops the Tour went through, one after another, then stops', async () => {
    wrap(<TourRouteTwin kind="journey" />)
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    expect(screen.getByText('Bạn đã đi qua 2 điểm dừng.')).toBeInTheDocument()
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Xem lại hành trình' }))
      expect(scene?.focus?.position).toEqual(scenePoint(pois[0]))
      expect(screen.getByText('Điểm 1/2: Sảnh')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS))
      expect(scene?.focus?.position).toEqual(scenePoint(pois[2]))
      expect(screen.getByText('Điểm 2/2: Xưởng')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS))
      expect(screen.getByRole('button', { name: 'Xem lại hành trình' })).toHaveAttribute('aria-pressed', 'false')
    } finally { vi.useRealTimers() }
  })

  it('holds the replay while the viewer drags the camera', async () => {
    wrap(<TourRouteTwin kind="journey" />)
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Xem lại hành trình' }))
      act(() => scene?.onCameraInteraction?.(true))
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS * 3))
      expect(screen.getByText('Điểm 1/2: Sảnh')).toBeInTheDocument()
      act(() => scene?.onCameraInteraction?.(false))
      act(() => vi.advanceTimersByTime(REPLAY_STEP_MS))
      expect(screen.getByText('Điểm 2/2: Xưởng')).toBeInTheDocument()
    } finally { vi.useRealTimers() }
  })
})

describe('TourRouteTwin on the scanned map where 3D is left out (ADR-0099)', () => {
  afterEach(() => { device.capability = 'full'; vi.unstubAllGlobals() })
  const serveMap = () => vi.stubGlobal('fetch', vi.fn(async () => mapResponse()))

  it('marks the visited stops on the scanned map on a device without 3D', async () => {
    serveMap()
    device.capability = 'none'
    wrap(<TourRouteTwin kind="journey" scanMap={SCAN_MAP} />)
    const card = await screen.findByRole('region', { name: 'Hành trình của bạn' })
    expect(card.querySelectorAll('[data-stop]')).toHaveLength(2)
    expect(card.querySelector('polyline')).toBeNull()
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
  })

  it('previews every stop on the scanned map of a map with no 3D, and keeps 3D where it is calibrated', async () => {
    serveMap()
    const { rerender } = wrap(<TourRouteTwin kind="preview" mapKey="campus_v1" scanMap={SCAN_MAP} />)
    await screen.findByRole('region', { name: 'Xem trước tuyến' })
    expect(document.querySelectorAll('[data-stop]')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Mở bản đồ 3D' })).not.toBeInTheDocument()
    rerender(<QueryClientProvider client={new QueryClient()}><TourRouteTwin kind="preview" scanMap={SCAN_MAP} /></QueryClientProvider>)
    expect(screen.getByRole('button', { name: 'Mở bản đồ 3D' })).toBeInTheDocument()
    expect(screen.queryByTestId('route-line')).not.toBeInTheDocument()
  })

  it('falls back to the scanned map once the device proves too slow for 3D', async () => {
    serveMap()
    wrap(<TourRouteTwin kind="journey" scanMap={SCAN_MAP} />)
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    act(() => { for (let frame = 0; frame < 80; frame++) scene?.onFrameDelta?.(0.1) })
    expect(screen.getByRole('status')).toHaveTextContent(ROUTE_TWIN_TOO_SLOW_TEXT)
    const card = await screen.findByRole('region', { name: 'Hành trình của bạn' })
    expect(card.querySelectorAll('[data-stop]')).toHaveLength(2)
  })

  it('shows nothing when the scanned map does not load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
    device.capability = 'none'
    wrap(<TourRouteTwin kind="journey" scanMap={SCAN_MAP} />)
    expect(screen.getByText('Đang tải bản đồ robot quét…')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Đang tải bản đồ robot quét…')).not.toBeInTheDocument(), { timeout: 4000 })
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})

describe('StudentEndScreen journey (ADR-0091)', () => {
  const snapshot = { pois, tourState: 'Completed', step: 'ended', schoolName: 'THPT A' } as unknown as StudentTourSnapshot

  it('counts the visited stops and labels a skipped stop in the recap', () => {
    render(<StudentEndScreen snapshot={snapshot} />)
    expect(screen.getByText('Điểm dừng đã ghé').previousElementSibling).toHaveTextContent('2 / 3')
    const stops = within(screen.getByRole('region', { name: 'Điểm dừng trong tour' }))
    expect(stops.getAllByText('Đã ghé')).toHaveLength(2)
    expect(stops.getByText('Thư viện').closest('li')).toHaveTextContent('Đã bỏ qua')
  })

  it('shows the journey after a Tour that ran, and none for a Tour called off before it started', () => {
    const { rerender } = render(<StudentEndScreen snapshot={snapshot} journey={<p>hành trình</p>} />)
    expect(screen.getByText('hành trình')).toBeInTheDocument()
    rerender(<StudentEndScreen snapshot={{ ...snapshot, tourState: 'Cancelled' }} neverStarted journey={<p>hành trình</p>} />)
    expect(screen.queryByText('hành trình')).not.toBeInTheDocument()
  })

  it('floats its card over the opened journey, which fills the page', () => {
    const { container } = render(<StudentEndScreen snapshot={snapshot} stage={() => <p>bản đồ</p>} onLeave={() => {}} />)
    const panel = screen.getByRole('region', { name: 'Kết quả buổi tham quan' })
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-side', 'left')
    expect(container.querySelector('.st-tw__main')).toHaveTextContent('bản đồ')
    expect(panel).toContainElement(screen.getByRole('heading', { name: 'Hoàn thành chuyến tham quan!' }))
    expect(panel).toContainElement(screen.getByRole('button', { name: 'Rời phòng tham quan' }))
  })
})

describe('StudentWaitingRoom with the route opened (ADR-0091)', () => {
  const snapshot = { pois, tourState: 'Scheduled', step: 'waiting', schoolName: 'THPT A', scheduledAt: '2099-01-01T08:00:00Z' } as unknown as StudentTourSnapshot

  it('puts the countdown in the camera lens and the tabs in a panel over the map', () => {
    const { container } = render(<StudentWaitingRoom snapshot={snapshot} heading="Bạn đã vào phòng chờ" showMicCheck={false}
      routePreview={<p>thẻ gập</p>} stage={() => <p>bản đồ</p>} />)
    expect(container.querySelector('.st-tw__main')).toHaveTextContent('bản đồ')
    expect(screen.queryByText('thẻ gập')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Camera robot' })).toContainElement(screen.getByRole('timer'))
    const panel = screen.getByRole('region', { name: 'Phòng chờ' })
    expect(panel).toContainElement(screen.getByRole('heading', { name: 'Bạn đã vào phòng chờ' }))
    expect(panel).toContainElement(screen.getByRole('tab', { name: 'Chuẩn bị' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ khung camera' }))
    expect(screen.getByRole('button', { name: 'Hiện camera robot' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn bảng bên' }))
    expect(container.querySelector('.st-tw')).toHaveAttribute('data-panel', 'rail')
  })
})
