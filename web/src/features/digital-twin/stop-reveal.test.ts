import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { stopNameShown, useStopReveal } from './stop-reveal'

const canvas = { target: document.createElement('canvas') }
const label = { target: document.createElement('button') }

describe('stop names on the 3D map', () => {
  it('prints every name while names are on, and only a tapped or selected stop while they are off', () => {
    expect(stopNameShown({ showLabel: true, emphasis: null, revealed: false })).toBe(true)
    expect(stopNameShown({ showLabel: false, emphasis: null, revealed: false })).toBe(false)
    // The stop being driven to keeps its colour but no text, so the moving robot is not covered.
    expect(stopNameShown({ showLabel: false, emphasis: 'target', revealed: false })).toBe(false)
    expect(stopNameShown({ showLabel: false, emphasis: null, revealed: true })).toBe(true)
    expect(stopNameShown({ showLabel: false, emphasis: 'selected', revealed: false })).toBe(true)
  })

  it('names off: a tap shows that stop alone, a second tap or a tap on the empty map hides it', () => {
    const { result } = renderHook(() => useStopReveal(false))
    act(() => result.current.toggle('a'))
    expect(result.current.revealedId).toBe('a')
    act(() => result.current.toggle('b'))
    expect(result.current.revealedId).toBe('b')
    act(() => result.current.toggle('b'))
    expect(result.current.revealedId).toBeNull()

    act(() => result.current.toggle('a'))
    let missed = true
    // A click on a label or button over the canvas bubbles to its container: that is no tap on the map.
    act(() => { missed = result.current.miss(label) })
    expect(missed).toBe(false)
    expect(result.current.revealedId).toBe('a')
    act(() => { missed = result.current.miss(canvas) })
    expect(missed).toBe(true)
    expect(result.current.revealedId).toBeNull()
  })

  it('names on: a tap reveals nothing, and turning names off starts with none shown', () => {
    const { result, rerender } = renderHook(({ on }) => useStopReveal(on), { initialProps: { on: true } })
    act(() => result.current.toggle('a'))
    expect(result.current.revealedId).toBeNull()
    rerender({ on: false })
    expect(result.current.revealedId).toBeNull()
  })
})
