import { describe, expect, it } from 'vitest'
import { leadLook } from './lead-look'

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
