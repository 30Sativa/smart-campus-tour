import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { MapPose } from '../../digital-twin/map-config'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import { ViewerTwinPanel } from './ViewerTwinPanel'
import { mapResponse, SCAN_MAP } from './scan-map-test-support'
import { TWIN_TOO_SLOW_TEXT, twinPlacement, type ViewerTwinMode } from './viewer-twin-mode'

// Records whether the 3D scene module was ever fetched: a phone must not download it before "Xem 3D".
const loaded = vi.hoisted(() => ({ scene: false, lead: undefined as unknown }))
vi.mock('../../digital-twin/TwinScene', () => {
  loaded.scene = true
  return { default: (props: { lead?: unknown }) => { loaded.lead = props.lead; return <div data-testid="scene" /> } }
})

const pois: PoiDetail[] = [
  { id: 'a', title: 'Sảnh', order: 1, description: '', mapPose: { x: 0, y: 0, yaw: 0 }, progress: 'CURRENT', stopId: 'sa' },
  { id: 'b', title: 'Thư viện', order: 2, description: 'Năm tầng sách.', mapPose: { x: 2, y: 1, yaw: 0 }, progress: 'REMAINING', stopId: 'sb' },
]
const snapshot = { pois, currentPoi: pois[0], nextPoi: undefined, scanMap: SCAN_MAP, mapKey: 'map2-v1' } as unknown as StudentTourSnapshot
const robot: { position: ViewerRobotPosition | null; samplePose: () => MapPose | null } = { position: null, samplePose: () => null }
const mode = (over: Partial<ViewerTwinMode>): ViewerTwinMode =>
  ({ capability: 'full', placement: 'stage', open: true, setOpen: vi.fn(), tooSlow: false, retry: vi.fn(), onFrameDelta: vi.fn(), ...over })

function show(slot: 'stage' | 'map' | 'notice' | 'switch', twinMode: ViewerTwinMode, onAskAi?: (poi: PoiDetail) => void,
  shown: { snapshot: StudentTourSnapshot; robot: typeof robot } = { snapshot, robot }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>
    <ViewerTwinPanel slot={slot} mode={twinMode} tourId="t1" snapshot={shown.snapshot} robot={shown.robot} ballot={null} locked={[]} shared={false} onAskAi={onAskAi} />
  </QueryClientProvider>)
}

describe('twinPlacement (ADR-0091)', () => {
  it('offers the Twin as the main view on a capable calibrated device, and nowhere once too slow', () => {
    expect(twinPlacement('full', true, false)).toBe('stage')
    expect(twinPlacement('phone-capable', true, false)).toBe('stage')
    expect(twinPlacement('full', false, false)).toBe('none')
    expect(twinPlacement('none', true, false)).toBe('none')
    expect(twinPlacement('full', true, true)).toBe('none')
  })
})

describe('ViewerTwinPanel (ADR-0091)', () => {
  // ADR-0099: the 2D tab draws on the route's scanned map, which `GET map` serves.
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => mapResponse())) })
  afterEach(() => { loaded.scene = false; loaded.lead = undefined; vi.unstubAllGlobals() })

  it('shows the Twin as the stage, with a way back to the video-first page', async () => {
    const twinMode = mode({})
    show('stage', twinMode)
    expect(await screen.findByTestId('scene')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Bản đồ 3D' })).toHaveClass('st-vt--stage')
    fireEvent.click(screen.getByRole('button', { name: 'Tắt bản đồ 3D' }))
    expect(twinMode.setOpen).toHaveBeenCalledWith(false)
  })

  it('draws the reported Nav2 plan only while it drives to the next stop', async () => {
    const position: ViewerRobotPosition = { pose: { x: 0.5, y: 0, yaw: 0 }, headYaw: null, stale: false, at: '2026-12-11T03:00:00Z',
      mapKey: 'map2-v1', plannedPath: [{ x: 0.5, y: 0 }, { x: 2, y: 1 }] }
    const driving = { ...snapshot, step: 'navigating', currentPoi: undefined, nextPoi: pois[1] } as unknown as StudentTourSnapshot
    const live = { position, samplePose: () => position.pose }
    const view = show('stage', mode({}), undefined, { snapshot: driving, robot: live })
    await screen.findByTestId('scene')
    expect(loaded.lead).toMatchObject({ points: [{ x: 0.5, y: 0 }, { x: 2, y: 1 }] })
    view.unmount()
    show('stage', mode({}), undefined, { snapshot: { ...driving, step: 'narration', currentPoi: pois[1] } as StudentTourSnapshot, robot: live })
    await screen.findByTestId('scene')
    expect(loaded.lead).toBeNull()
  })

  it('says under the video that the Twin was switched off once the device proved too slow, and offers 3D again', () => {
    const twinMode = mode({ placement: 'none', tooSlow: true })
    show('notice', twinMode)
    expect(screen.getByRole('status')).toHaveTextContent(TWIN_TOO_SLOW_TEXT)
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại 3D' }))
    expect(twinMode.retry).toHaveBeenCalledOnce()
  })

  it('switches between "Xem 3D" and "Xem nhẹ" only where the Twin can go', () => {
    const twinMode = mode({ open: false })
    const { unmount } = show('switch', twinMode)
    const group = screen.getByRole('group', { name: 'Chế độ xem' })
    expect(within(group).getByRole('button', { name: 'Xem nhẹ' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'Xem 3D' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(group).getByRole('button', { name: 'Xem 3D' }))
    expect(twinMode.setOpen).toHaveBeenCalledWith(true)
    unmount()
    const { container } = show('switch', mode({ placement: 'none', tooSlow: true }))
    expect(container).toBeEmptyDOMElement()
  })

  it('says nothing under the video while the Twin is fine', () => {
    const { container } = show('notice', mode({ open: false }))
    expect(container).toBeEmptyDOMElement()
  })

  it('gives the 2D map tab "Xem 3D" and loads nothing 3D until it is pressed', async () => {
    const twinMode = mode({ capability: 'phone-capable', open: false })
    show('map', twinMode)
    expect(await screen.findByRole('group', { name: /Bản đồ robot đã quét/ })).toBeInTheDocument()
    expect(loaded.scene).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Xem 3D' }))
    expect(twinMode.setOpen).toHaveBeenCalledWith(true)
  })

  it('falls back to the 2D map with a notice on a slow phone', async () => {
    show('map', mode({ capability: 'phone-capable', placement: 'none', open: true, tooSlow: true }))
    expect(await screen.findByRole('group', { name: /Bản đồ robot đã quét/ })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(TWIN_TOO_SLOW_TEXT)
    expect(screen.queryByRole('button', { name: 'Xem 3D' })).not.toBeInTheDocument()
  })

  it('opens the same stop card from a stop on the 2D map', async () => {
    const onAskAi = vi.fn()
    show('map', mode({ capability: 'none', placement: 'none', open: false }), onAskAi)
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Thư viện, xem thông tin điểm' }), { key: 'Enter' })
    expect(screen.getByRole('dialog', { name: 'Thư viện' })).toHaveTextContent('Năm tầng sách.')
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI về điểm này' }))
    expect(onAskAi).toHaveBeenCalledWith(pois[1])
  })
  it('asks the Tour scanned map once with the Student cookie and draws the robot only on the route map', async () => {
    const onMap = { pose: { x: 1, y: 0.5, yaw: 0 }, headYaw: null, stale: false, at: 'T', mapKey: 'map2-v1' }
    const { unmount } = show('map', mode({ capability: 'none', placement: 'none', open: false }), undefined,
      { snapshot, robot: { ...robot, position: onMap } })
    const marker = await screen.findByTestId('robot-mark')
    expect(marker).toHaveAttribute('transform', 'translate(10 5)')
    expect(marker.querySelector('g')).toHaveAttribute('transform', 'rotate(0)')
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url, 'http://test.invalid').pathname).toBe('/api/student/tours/t1/map')
    expect(init.credentials).toBe('include')
    expect(new Headers(init.headers).has('Authorization')).toBe(false)
    unmount()
    show('map', mode({ capability: 'none', placement: 'none', open: false }), undefined,
      { snapshot, robot: { ...robot, position: { ...onMap, mapKey: 'map2-v2' } } })
    await screen.findByRole('group', { name: /Bản đồ robot đã quét/ })
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
    expect(screen.getByText('Chưa có vị trí robot')).toBeInTheDocument()
  })

  it('says when the Tour has no scanned map, and offers a retry when it does not load', async () => {
    const { unmount } = show('map', mode({ capability: 'none', placement: 'none', open: false }), undefined,
      { snapshot: { ...snapshot, scanMap: null }, robot })
    expect(screen.getByText(/chưa có bản đồ robot quét/)).toBeInTheDocument()
    expect(globalThis.fetch).not.toHaveBeenCalled()
    unmount()
    vi.mocked(globalThis.fetch).mockResolvedValue(new Response('{}', { status: 500 }))
    show('map', mode({ capability: 'none', placement: 'none', open: false }))
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent('Không tải được bản đồ robot quét.')
    vi.mocked(globalThis.fetch).mockImplementation(async () => mapResponse())
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByRole('group', { name: /Bản đồ robot đã quét/ })).toBeInTheDocument()
  })
})
