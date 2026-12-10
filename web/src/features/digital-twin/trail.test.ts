import { describe, expect, it } from 'vitest'
import { extendTrail, TRAIL_MAX_AGE_MS, TRAIL_MAX_POINTS, type TrailSample } from './trail'

describe('robot trail', () => {
  it('adds a point only after the robot moved, and keeps the same array at rest', () => {
    const first = extendTrail([], [0, 0, 0], 0)
    expect(first).toEqual([{ point: [0, 0, 0], at: 0 }])
    expect(extendTrail(first, [0.01, 0, 0.01], 1000)).toBe(first)
    expect(extendTrail(first, [1, 0, 0], 2000).map(sample => sample.point)).toEqual([[0, 0, 0], [1, 0, 0]])
  })

  it('starts over after a jump instead of drawing a line through walls', () => {
    const trail = extendTrail(extendTrail([], [0, 0, 0], 0), [1, 0, 0], 1000)
    expect(extendTrail(trail, [20, 0, 0], 2000)).toEqual([{ point: [20, 0, 0], at: 2000 }])
  })

  it('forgets points older than its window and keeps at most its length', () => {
    const old: TrailSample[] = [{ point: [0, 0, 0], at: 0 }, { point: [1, 0, 0], at: 1000 }]
    expect(extendTrail(old, [1.5, 0, 0], TRAIL_MAX_AGE_MS + 500).map(sample => sample.at)).toEqual([1000, TRAIL_MAX_AGE_MS + 500])
    let trail: TrailSample[] = []
    for (let index = 0; index < TRAIL_MAX_POINTS + 20; index++) trail = extendTrail(trail, [index * 0.1, 0, 0], index)
    expect(trail).toHaveLength(TRAIL_MAX_POINTS)
    expect(trail.at(-1)!.at).toBe(TRAIL_MAX_POINTS + 19)
  })
})
