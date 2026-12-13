import { describe, expect, it } from 'vitest'
import type { TourLeg } from '../../components/fleet-twin'
import { miniMapLegs } from './mini-map-legs'

const legs: TourLeg[] = [
  { from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, kind: 'visited' },
  { from: { x: 4, y: 0 }, to: { x: 4, y: 4 }, kind: 'next' },
  { from: { x: 4, y: 4 }, to: { x: 0, y: 4 }, kind: 'later' },
]

describe('mini map legs', () => {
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
})
