import { describe, expect, it } from 'vitest'
import { LEAD_DASH_SIZE, LEAD_GAP_SIZE, leadDashShift, leadLook } from './lead-look'

describe('leadLook (ADR-0091 update, the robot way to its next stop)', () => {
  it('is a white dashed line that grows wider and glows while the robot is followed', () => {
    const plain = leadLook({ emphasis: false })
    const followed = leadLook({ emphasis: true })
    expect(plain.halo).toBeNull()
    expect(followed.color).toBe('#ffffff')
    expect(followed.width).toBeGreaterThan(plain.width)
    expect(followed.opacity).toBeGreaterThan(plain.opacity)
    expect(followed.halo?.width).toBeGreaterThan(followed.width)
  })

  it('fades with a stale robot, followed or not, and never glows then', () => {
    expect(leadLook({ emphasis: true, faded: true })).toEqual(leadLook({ emphasis: false, faded: true }))
    expect(leadLook({ emphasis: true, faded: true }).halo).toBeNull()
    expect(leadLook({ emphasis: false, faded: true }).opacity).toBeLessThan(leadLook({ emphasis: false }).opacity)
  })
})

describe('leadDashShift (the dashes flowing towards the stop)', () => {
  it('walks the pattern towards the stop, one dash and gap in about 0.85 s', () => {
    expect(leadDashShift(1)).toBeLessThan(0)
    expect(leadDashShift(0.85)).toBeCloseTo(-(LEAD_DASH_SIZE + LEAD_GAP_SIZE), 5)
    expect(leadDashShift(0)).toBeCloseTo(0, 10)
  })

  it('moves as far through a smaller scene as the dashes there are short, so the flow looks the same', () => {
    expect(leadDashShift(0.85, 0.5)).toBeCloseTo(-(LEAD_DASH_SIZE * 0.5 + LEAD_GAP_SIZE * 0.5), 5)
  })
})
