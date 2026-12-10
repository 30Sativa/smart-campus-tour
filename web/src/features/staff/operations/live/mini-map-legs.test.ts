import { describe, expect, it } from 'vitest'
import type { TourLeg } from '../../components/fleet-twin'
import { endsAt, miniMapLegs, pathAhead, trimEnd } from './mini-map-legs'

const legs: TourLeg[] = [
  { from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, kind: 'visited' },
  { from: { x: 4, y: 0 }, to: { x: 4, y: 4 }, kind: 'next' },
  { from: { x: 4, y: 4 }, to: { x: 0, y: 4 }, kind: 'later' },
]

describe('mini map legs', () => {
  it('takes a planned path as the plan to a target only when it ends there', () => {
    const path = [{ x: 0, y: 0 }, { x: 2, y: 1 }, { x: 4, y: 3.6 }]

    expect(endsAt(path, { x: 4, y: 4 })).toBe(true)
    expect(endsAt(path, { x: 4, y: 5 })).toBe(false)
    expect(endsAt([], { x: 4, y: 4 })).toBe(false)
  })

  it('draws the Tour legs straight while the robot is not driving', () => {
    expect(miniMapLegs(legs, null, null).map(leg => leg.points)).toEqual(legs.map(leg => [leg.from, leg.to]))
  })

  it('splits the leg the robot drives at its position and goes straight on without a planned path', () => {
    const drawn = miniMapLegs(legs, { x: 4, y: 1 }, null)

    expect(drawn.map(leg => [leg.kind, leg.points])).toEqual([
      ['visited', [{ x: 0, y: 0 }, { x: 4, y: 0 }]],
      ['visited', [{ x: 4, y: 0 }, { x: 4, y: 1 }]],
      ['next', [{ x: 4, y: 1 }, { x: 4, y: 4 }]],
      ['later', [{ x: 4, y: 4 }, { x: 0, y: 4 }]],
    ])
  })

  it('follows the planned detour from the robot, not a straight line through the wall', () => {
    const detour = [{ x: 4, y: 0 }, { x: 4, y: 1 }, { x: 5, y: 2 }, { x: 5, y: 3 }, { x: 4, y: 4 }]

    const next = miniMapLegs(legs, { x: 4.1, y: 1.1 }, detour).find(leg => leg.kind === 'next')

    expect(next?.points).toEqual([{ x: 4.1, y: 1.1 }, { x: 5, y: 2 }, { x: 5, y: 3 }, { x: 4, y: 4 }])
    expect(next?.to).toEqual({ x: 4, y: 4 })
  })

  it('keeps only the part of the plan still ahead of the robot', () => {
    const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]

    expect(pathAhead(path, { x: 1.9, y: 0.1 })).toEqual([{ x: 1.9, y: 0.1 }, { x: 2, y: 0 }, { x: 3, y: 0 }])
    expect(pathAhead(path, { x: 2.6, y: 0 })).toEqual([{ x: 2.6, y: 0 }, { x: 3, y: 0 }])
    expect(pathAhead(path, { x: 3, y: 0 })).toEqual([{ x: 3, y: 0 }, { x: 3, y: 0 }])
  })

  it('keeps the corner just ahead of the robot instead of cutting across it', () => {
    const corner = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }]

    // The corner (2, 0) is the point nearest the robot, but the robot has not turned yet.
    expect(pathAhead(corner, { x: 1.9, y: 0 })).toEqual([{ x: 1.9, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }])
    expect(pathAhead(corner, { x: 2, y: 0.5 })).toEqual([{ x: 2, y: 0.5 }, { x: 2, y: 2 }])
  })

  it('pulls the arrow back from the stop along the last segments, never past half the line', () => {
    const corner = [{ u: 0, v: 0 }, { u: 10, v: 0 }, { u: 10, v: 3 }]

    expect(trimEnd(corner, 2)).toEqual([{ u: 0, v: 0 }, { u: 10, v: 0 }, { u: 10, v: 1 }])
    expect(trimEnd(corner, 5)).toEqual([{ u: 0, v: 0 }, { u: 8, v: 0 }])
    expect(trimEnd(corner, 100)).toEqual([{ u: 0, v: 0 }, { u: 6.5, v: 0 }])
  })
})
