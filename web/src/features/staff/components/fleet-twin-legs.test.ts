import { describe, expect, it } from 'vitest'
import type { TourDetails } from '../../administration/tours/types'
import { tourLegs } from './fleet-twin'

const stop = (id: string, stopOrder: number, x: number) => ({ id, stopOrder, name: id, x, y: 0, yaw: 0, dwellSeconds: 40, poiRevisionId: `poi-${id}` })
// Start (0,0), stops a(1) b(2) c(3), end pose (9,0).
const detail = (step: string | null, current: string | null, patch: Partial<TourDetails> = {}, state = 'RUNNING', voting = false): TourDetails => ({
  tour: { state },
  routeRevision: { revisionId: 'rev', mapKey: 'campus-hcm', viewerChoosesNextStop: voting, endMode: 'POSE', endX: 9, endY: 0, startX: 0, startY: 0,
    stops: [stop('a', 1, 1), stop('b', 2, 2), stop('c', 3, 3)] },
  execution: { currentStep: step, currentRevisionStopId: current },
  ...patch,
} as unknown as TourDetails)
const legs = (value: TourDetails) => tourLegs(value).map(leg => `${leg.kind}:${leg.from.x}->${leg.to.x}`)

describe('tourLegs on a fixed-order Tour', () => {
  it('draws the whole route ahead before the run, in StopOrder and on to the end', () => {
    expect(legs(detail(null, null, {}, 'READY'))).toEqual(['later:0->1', 'later:1->2', 'later:2->3', 'later:3->9'])
  })

  it('waiting at the start: the first leg is the next one', () => {
    expect(legs(detail('INITIALIZING', null))).toEqual(['next:0->1', 'later:1->2', 'later:2->3', 'later:3->9'])
  })

  it('driving to a stop: the legs before it are driven, the leg to it is the one the robot is on', () => {
    expect(legs(detail('NAVIGATING', 'b'))).toEqual(['visited:0->1', 'next:1->2', 'later:2->3', 'later:3->9'])
  })

  it('at a stop: the leg leaving it is next', () => {
    expect(legs(detail('OBSERVING', 'b'))).toEqual(['visited:0->1', 'visited:1->2', 'next:2->3', 'later:3->9'])
    expect(legs(detail('OBSERVING', 'c'))).toEqual(['visited:0->1', 'visited:1->2', 'visited:2->3', 'next:3->9'])
  })

  it('returning: every stop is behind, the leg to the end is next', () => {
    expect(legs(detail('RETURNING_TO_END', null))).toEqual(['visited:0->1', 'visited:1->2', 'visited:2->3', 'next:3->9'])
  })

  it('leaves out a stop the server marks skipped', () => {
    const value = detail('NAVIGATING', 'c', { stopProgress: [{ stopId: 'b', progress: 'SKIPPED' }] })
    expect(legs(value)).toEqual(['visited:0->1', 'next:1->3', 'later:3->9'])
  })

  it('ends at the last stop when the route has no end pose', () => {
    const value = detail('OBSERVING', 'c')
    value.routeRevision!.endMode = 'LAST_STOP' as never
    expect(legs(value)).toEqual(['visited:0->1', 'visited:1->2', 'visited:2->3'])
  })
})

describe('tourLegs on a voting Tour', () => {
  it('draws only what the server knows: the legs driven and the next one', () => {
    const value = detail('OBSERVING', 'c', {
      stopProgress: [{ stopId: 'a', progress: 'VISITED', order: 1 }, { stopId: 'c', progress: 'CURRENT' }, { stopId: 'b', progress: 'REMAINING' }],
      nextTarget: { kind: 'POI', stopId: 'b', name: 'b' },
    }, 'RUNNING', true)
    expect(legs(value)).toEqual(['visited:0->1', 'visited:1->3', 'next:3->2'])
  })

  it('draws no route ahead before the run, since the Viewers choose it', () => {
    expect(tourLegs(detail(null, null, {}, 'READY', true))).toEqual([])
  })
})
