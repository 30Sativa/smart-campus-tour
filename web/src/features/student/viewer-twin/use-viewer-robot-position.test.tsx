import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { apiClient } from '../../../api/client'
import { lerpPose, lerpYaw, sampleBetween, useViewerRobotPosition } from './use-viewer-robot-position'

vi.mock('../../../api/client', async (actual) => ({
  ...await actual<typeof import('../../../api/client')>(),
  apiClient: vi.fn(),
}))

const wrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('pose interpolation', () => {
  it('turns the short way round across ±π', () => {
    // From 170° to -170° is a 20° turn through 180°, not a 340° spin back through 0°.
    const half = lerpYaw((170 * Math.PI) / 180, (-170 * Math.PI) / 180, 0.5)
    expect(Math.abs(half)).toBeCloseTo(Math.PI, 6)
    expect(lerpYaw(0.2, 0.6, 0.5)).toBeCloseTo(0.4)
  })

  it('clamps the position between the two samples', () => {
    expect(lerpPose({ x: 0, y: 0, yaw: 0 }, { x: 4, y: 2, yaw: 0 }, 0.5)).toEqual({ x: 2, y: 1, yaw: 0 })
    expect(lerpPose({ x: 0, y: 0, yaw: 0 }, { x: 4, y: 2, yaw: 0 }, 3)).toMatchObject({ x: 4, y: 2 })
  })

  it('glides from the previous sample to the newest one over one poll interval', () => {
    const samples = { from: { pose: { x: 0, y: 0, yaw: 0 }, receivedAt: 1000 }, to: { pose: { x: 3, y: 0, yaw: 0 }, receivedAt: 1000 } }
    expect(sampleBetween(samples, 1000, 1500)?.x).toBe(0)
    expect(sampleBetween(samples, 1750, 1500)?.x).toBe(1.5)
    expect(sampleBetween(samples, 9000, 1500)?.x).toBe(3)
    expect(sampleBetween({ from: null, to: samples.to }, 1000)?.x).toBe(3)
    expect(sampleBetween({ from: null, to: null }, 1000)).toBeNull()
  })
})

describe('useViewerRobotPosition', () => {
  afterEach(() => vi.mocked(apiClient).mockReset())

  it('reads the Tour robot while the Tour runs and samples its pose', async () => {
    vi.mocked(apiClient).mockResolvedValue({ success: true, data: { x: 7, y: 2, yaw: 0.5, headYaw: null, stale: false, at: 'T', mapKey: 'm' } })
    const { result } = renderHook(() => useViewerRobotPosition('t', true), { wrapper: wrapper() })
    await waitFor(() => expect(result.current.position).toMatchObject({ pose: { x: 7, y: 2, yaw: 0.5 }, stale: false, mapKey: 'm' }))
    expect(result.current.samplePose(performance.now())).toEqual({ x: 7, y: 2, yaw: 0.5 })
    expect(vi.mocked(apiClient).mock.calls[0][0]).toBe('/api/student/tours/t/robot-position')
  })

  it('asks nothing while the Tour is not running', async () => {
    const { result } = renderHook(() => useViewerRobotPosition('t', false), { wrapper: wrapper() })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(apiClient).not.toHaveBeenCalled()
    expect(result.current.position).toBeNull()
    expect(result.current.samplePose(performance.now())).toBeNull()
  })
})
