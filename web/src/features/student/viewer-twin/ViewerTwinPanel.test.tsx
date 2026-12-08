import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import { ViewerTwinPanel } from './ViewerTwinPanel'
import { TWIN_TOO_SLOW_TEXT, twinPlacement, type ViewerTwinMode } from './viewer-twin-mode'

// Records whether the 3D scene module was ever fetched: a phone must not download it before "Xem 3D".
const loaded = vi.hoisted(() => ({ scene: false }))
vi.mock('../../digital-twin/TwinScene', () => {
  loaded.scene = true
  return { default: () => <div data-testid="scene" /> }
})

const pois: PoiDetail[] = [
  { id: 'a', title: 'Sảnh', order: 1, description: '', x: 20, y: 30, mapPose: { x: 0, y: 0, yaw: 0 }, progress: 'CURRENT', stopId: 'sa' },
  { id: 'b', title: 'Thư viện', order: 2, description: 'Năm tầng sách.', x: 60, y: 40, mapPose: { x: 2, y: 1, yaw: 0 }, progress: 'REMAINING', stopId: 'sb' },
]
const snapshot = { pois, currentPoi: pois[0], nextPoi: undefined, robotPose: null, mapKey: 'map2-v1' } as unknown as StudentTourSnapshot
const robot = { position: null, samplePose: () => null }
const mode = (over: Partial<ViewerTwinMode>): ViewerTwinMode =>
  ({ capability: 'full', placement: 'stage', open: true, setOpen: vi.fn(), tooSlow: false, onFrameDelta: vi.fn(), ...over })

function show(slot: 'stage' | 'map' | 'notice', twinMode: ViewerTwinMode, onAskAi?: (poi: PoiDetail) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>
    <ViewerTwinPanel slot={slot} mode={twinMode} tourId="t1" snapshot={snapshot} robot={robot} ballot={null} locked={[]} shared={false} onAskAi={onAskAi} />
  </QueryClientProvider>)
}

describe('twinPlacement (ADR-0088)', () => {
  it('offers the Twin as the main view on a capable calibrated device, and nowhere once too slow', () => {
    expect(twinPlacement('full', true, false)).toBe('stage')
    expect(twinPlacement('phone-capable', true, false)).toBe('stage')
    expect(twinPlacement('full', false, false)).toBe('none')
    expect(twinPlacement('none', true, false)).toBe('none')
    expect(twinPlacement('full', true, true)).toBe('none')
  })
})

describe('ViewerTwinPanel (ADR-0088)', () => {
  afterEach(() => { loaded.scene = false })

  it('shows the Twin as the stage, with a way back to the video-first page', async () => {
    const twinMode = mode({})
    show('stage', twinMode)
    expect(await screen.findByTestId('scene')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Bản đồ 3D' })).toHaveClass('st-vt--stage')
    fireEvent.click(screen.getByRole('button', { name: 'Tắt bản đồ 3D' }))
    expect(twinMode.setOpen).toHaveBeenCalledWith(false)
  })

  it('says under the video that the Twin was switched off once the device proved too slow', () => {
    show('notice', mode({ placement: 'none', tooSlow: true }))
    expect(screen.getByRole('status')).toHaveTextContent(TWIN_TOO_SLOW_TEXT)
  })

  it('says nothing under the video while the Twin is fine', () => {
    const { container } = show('notice', mode({ open: false }))
    expect(container).toBeEmptyDOMElement()
  })

  it('gives the 2D map tab "Xem 3D" and loads nothing 3D until it is pressed', () => {
    const twinMode = mode({ capability: 'phone-capable', open: false })
    show('map', twinMode)
    expect(screen.getByRole('group', { name: /Bản đồ khuôn viên/ })).toBeInTheDocument()
    expect(loaded.scene).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Xem 3D' }))
    expect(twinMode.setOpen).toHaveBeenCalledWith(true)
  })

  it('falls back to the 2D map with a notice on a slow phone', () => {
    show('map', mode({ capability: 'phone-capable', placement: 'none', open: true, tooSlow: true }))
    expect(screen.getByRole('status')).toHaveTextContent(TWIN_TOO_SLOW_TEXT)
    expect(screen.queryByRole('button', { name: 'Xem 3D' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: /Bản đồ khuôn viên/ })).toBeInTheDocument()
  })

  it('opens the same stop card from a stop on the 2D map', () => {
    const onAskAi = vi.fn()
    show('map', mode({ capability: 'none', placement: 'none', open: false }), onAskAi)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Thư viện, xem thông tin điểm' }), { key: 'Enter' })
    expect(screen.getByRole('dialog', { name: 'Thư viện' })).toHaveTextContent('Năm tầng sách.')
    fireEvent.click(screen.getByRole('button', { name: 'Hỏi AI về điểm này' }))
    expect(onAskAi).toHaveBeenCalledWith(pois[1])
  })
})
