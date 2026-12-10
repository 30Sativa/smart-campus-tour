import { describe, expect, it } from 'vitest'
import { viewInsetShift, visibleAspect } from './view-inset'

const none = { top: 0, right: 0, bottom: 0, left: 0 }

describe('viewInsetShift', () => {
  it('leaves an uncovered canvas where it is', () => {
    expect(viewInsetShift(1000, 600, none)).toEqual([0, 0])
  })

  // A positive offset moves the camera's window right and down, so the scene's centre is drawn left of and above the middle.
  it('centres the view in the part a side panel and a header leave free', () => {
    expect(viewInsetShift(1366, 768, { top: 84, right: 400, bottom: 0, left: 0 })).toEqual([200, -42])
    expect(viewInsetShift(375, 812, { top: 100, right: 0, bottom: 300, left: 0 })).toEqual([0, 100])
  })

  it('never follows a cover past two thirds of the canvas', () => {
    const [x] = viewInsetShift(1000, 600, { top: 0, right: 900, bottom: 0, left: 0 })
    expect(x).toBe(325)
  })

  it('does nothing before the canvas has a size', () => {
    expect(viewInsetShift(0, 0, { top: 10, right: 10, bottom: 10, left: 10 })).toEqual([0, 0])
  })
})

describe('visibleAspect', () => {
  it('is the uncovered part width over height', () => {
    expect(visibleAspect(1000, 500, null)).toBe(2)
    expect(visibleAspect(1000, 500, { top: 100, right: 400, bottom: 0, left: 0 })).toBe(1.5)
  })

  it('keeps at least a third of each side', () => {
    expect(visibleAspect(1000, 1000, { top: 0, right: 1000, bottom: 0, left: 0 })).toBe(0.35)
  })
})
