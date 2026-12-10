import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { FPS_GUARD_START, fpsGuardStep, twinCapability, useFpsGuard, useTwinPreference, type FpsGuardState } from './device-capability'

const run = (state: FpsGuardState, delta: number, seconds: number) => {
  let next = state
  for (let t = 0; t < seconds; t += delta) next = fpsGuardStep(next, delta)
  return next
}

describe('twinCapability (ADR-0091)', () => {
  it('needs WebGL2 and, where the browser reports it, 4 GB of memory', () => {
    expect(twinCapability({ webgl2: true, wide: true })).toBe('full')
    expect(twinCapability({ webgl2: true, deviceMemory: 8, wide: false })).toBe('phone-capable')
    expect(twinCapability({ webgl2: true, deviceMemory: 4, wide: true })).toBe('full')
    expect(twinCapability({ webgl2: true, deviceMemory: 2, wide: true })).toBe('none')
    expect(twinCapability({ webgl2: false, deviceMemory: 8, wide: true })).toBe('none')
  })
})

describe('fpsGuardStep', () => {
  it('trips after 5 s of frames under 24 FPS and stays tripped', () => {
    const slow = run(FPS_GUARD_START, 1 / 15, 4.5)
    expect(slow.tripped).toBe(false)
    const tripped = run(slow, 1 / 15, 1.2)
    expect(tripped.tripped).toBe(true)
    expect(run(tripped, 1 / 60, 3).tripped).toBe(true)
  })

  it('starts the slow run over after a fast second', () => {
    const slow = run(FPS_GUARD_START, 1 / 15, 4.2)
    const recovered = run(slow, 1 / 60, 1.1)
    expect(recovered.slowFor).toBe(0)
    expect(run(recovered, 1 / 15, 4.2).tripped).toBe(false)
  })

  it('does not count an on-demand canvas resting between frames', () => {
    expect(run(FPS_GUARD_START, 2, 60)).toEqual(FPS_GUARD_START)
    expect(fpsGuardStep(FPS_GUARD_START, 0)).toBe(FPS_GUARD_START)
  })
})

describe('useFpsGuard', () => {
  it('reports a slow device once', () => {
    const { result } = renderHook(() => useFpsGuard())
    const report = result.current.onFrameDelta
    act(() => { for (let i = 0; i < 15 * 6; i += 1) report(1 / 15) })
    expect(result.current.tooSlow).toBe(true)
    expect(result.current.onFrameDelta).toBe(report)
  })

  it('starts counting afresh after "Thử lại 3D" and can trip again', () => {
    const { result } = renderHook(() => useFpsGuard())
    act(() => { for (let i = 0; i < 15 * 6; i += 1) result.current.onFrameDelta(1 / 15) })
    act(() => result.current.reset())
    expect(result.current.tooSlow).toBe(false)
    // Three slow seconds after the reset are not enough on their own: the earlier run was forgotten.
    act(() => { for (let i = 0; i < 15 * 3; i += 1) result.current.onFrameDelta(1 / 15) })
    expect(result.current.tooSlow).toBe(false)
    act(() => { for (let i = 0; i < 15 * 3; i += 1) result.current.onFrameDelta(1 / 15) })
    expect(result.current.tooSlow).toBe(true)
  })
})

describe('useTwinPreference', () => {
  afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

  it('keeps the choice per Tour', () => {
    const { result } = renderHook(() => useTwinPreference('t1'))
    expect(result.current[0]).toBeNull()
    act(() => result.current[1](true))
    expect(result.current[0]).toBe(true)
    expect(renderHook(() => useTwinPreference('t1')).result.current[0]).toBe(true)
    expect(renderHook(() => useTwinPreference('t2')).result.current[0]).toBeNull()
  })

  it('follows the choice for this page when storage is refused', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    const { result } = renderHook(() => useTwinPreference('t1'))
    expect(result.current[0]).toBeNull()
    act(() => result.current[1](false))
    expect(result.current[0]).toBe(false)
  })
})
