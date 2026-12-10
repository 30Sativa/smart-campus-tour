import { describe, expect, it } from 'vitest'
import { FOCUS_DISTANCE, FOCUS_DISTANCE_OVERHEAD, focusDistance } from './focus-distance'

describe('focus distance', () => {
  it('stops back from the robot, farther when looking straight down', () => {
    expect(focusDistance({}, false)).toBe(FOCUS_DISTANCE)
    expect(focusDistance({}, true)).toBe(FOCUS_DISTANCE_OVERHEAD)
    // At 3 m the robot filled the view; it must keep its surroundings in frame now.
    expect(FOCUS_DISTANCE).toBeGreaterThanOrEqual(6)
    expect(FOCUS_DISTANCE_OVERHEAD).toBeGreaterThan(FOCUS_DISTANCE)
  })

  it('keeps a distance the caller chose, such as a shot framing several stops', () => {
    expect(focusDistance({ distance: 2.5 }, false)).toBe(2.5)
    expect(focusDistance({ distance: 20 }, true)).toBe(20)
  })
})
