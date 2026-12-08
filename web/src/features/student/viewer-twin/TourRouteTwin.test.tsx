import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { mapConfigFor, mapToScenePose } from '../../digital-twin/map-config'
import type { TwinSceneProps } from '../../digital-twin/TwinScene'
import { StudentEndScreen } from '../components/StudentEndScreen'
import type { PoiDetail, StudentTourSnapshot } from '../student-types'
import { TourRouteTwin } from './TourRouteTwin'
import { REPLAY_STEP_MS } from './ViewerTwin'
import type { TwinCapability } from './device-capability'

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

describe('TourRouteTwin (ADR-0088)', () => {
  afterEach(() => { scene = null; device.capability = 'full' })

  it('previews the route in the waiting room folded, with no robot until opened', async () => {
    wrap(<TourRouteTwin tourId="t1" pois={pois} mapKey="map2-v1" kind="preview" />)
    expect(screen.getByRole('region', { name: 'Xem trước tuyến' })).toBeInTheDocument()
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    await screen.findByTestId('scene')
    expect(scene?.robots).toEqual([])
    expect(screen.queryByRole('button', { name: 'Xem lại hành trình' })).not.toBeInTheDocument()
  })

  it('is left out where there is nothing to draw', () => {
    const { rerender } = wrap(<TourRouteTwin tourId="t1" pois={pois} mapKey="campus_v1" kind="journey" />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    rerender(<QueryClientProvider client={new QueryClient()}>
      <TourRouteTwin tourId="t1" pois={pois.map(poi => ({ ...poi, progress: 'SKIPPED' as const }))} mapKey="map2-v1" kind="journey" />
    </QueryClientProvider>)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    device.capability = 'none'
    rerender(<QueryClientProvider client={new QueryClient()}><TourRouteTwin tourId="t1" pois={pois} mapKey="map2-v1" kind="preview" /></QueryClientProvider>)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('replays the stops the Tour went through, one after another, then stops', async () => {
    wrap(<TourRouteTwin tourId="t1" pois={pois} mapKey="map2-v1" kind="journey" />)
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
    wrap(<TourRouteTwin tourId="t1" pois={pois} mapKey="map2-v1" kind="journey" />)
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

describe('StudentEndScreen journey (ADR-0088)', () => {
  const snapshot = { pois, tourState: 'Completed', step: 'ended', schoolName: 'THPT A' } as unknown as StudentTourSnapshot

  it('shows the journey after a Tour that ran, and none for a Tour called off before it started', () => {
    const { rerender } = render(<StudentEndScreen snapshot={snapshot} journey={<p>hành trình</p>} />)
    expect(screen.getByText('hành trình')).toBeInTheDocument()
    rerender(<StudentEndScreen snapshot={{ ...snapshot, tourState: 'Cancelled' }} neverStarted journey={<p>hành trình</p>} />)
    expect(screen.queryByText('hành trình')).not.toBeInTheDocument()
  })
})
