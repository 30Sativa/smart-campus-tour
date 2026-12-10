import { describe, expect, it } from 'vitest'
import { STOP_STATE_LOOK, countdownArc, isTap, voteColumnHeight } from './stop-markers'

describe('Viewer Twin stop markers (ADR-0091)', () => {
  it('takes a press as a tap only when it moved less than 6 px, and a keyboard press always', () => {
    expect(isTap({ x: 10, y: 10 }, { x: 13, y: 14 })).toBe(true) // 5 px
    expect(isTap({ x: 10, y: 10 }, { x: 16, y: 10 })).toBe(false) // 6 px: dragging the camera
    expect(isTap(null, { x: 0, y: 0 })).toBe(true)
  })

  it('names every state in words, not only in colour', () => {
    for (const [state, look] of Object.entries(STOP_STATE_LOOK)) {
      expect(look.color).toMatch(/^#[0-9a-f]{6}$/)
      if (state !== 'REMAINING') expect(look.note).not.toBe('')
    }
  })

  it('grows the vote column with the votes against the leader', () => {
    expect(voteColumnHeight(0, 4)).toBe(0.06)
    expect(voteColumnHeight(2, 4)).toBeCloseTo(0.8)
    expect(voteColumnHeight(4, 4)).toBeCloseTo(1.4)
    expect(voteColumnHeight(3, 0)).toBe(0.06)
  })

  it('draws the countdown in sixtieths of a turn, clamped', () => {
    expect(countdownArc(1)).toBeCloseTo(Math.PI * 2)
    expect(countdownArc(0.5)).toBeCloseTo(Math.PI)
    expect(countdownArc(0.004)).toBe(0)
    expect(countdownArc(-1)).toBe(0)
    expect(countdownArc(Number.NaN)).toBe(0)
    expect(countdownArc(3)).toBeCloseTo(Math.PI * 2)
  })
})
