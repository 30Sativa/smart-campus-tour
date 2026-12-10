import { describe, expect, it } from 'vitest'
import { ballotPhase, stopTwinState, type TourBallot } from './vote'

const start = Date.parse('2026-12-08T03:00:00Z')
const ballot: TourBallot = {
  stopVisitId: 'v1', open: true, closesAt: new Date(start + 30_000).toISOString(), myVote: 'sc', locked: [], decision: null, paused: false,
  candidates: [{ stopId: 'sb', poiId: 'pb', name: 'B', votes: 2 }, { stopId: 'sc', poiId: 'pc', name: 'C', votes: 1 }],
}

describe('stopTwinState (ADR-0091)', () => {
  it('shows a ballot candidate as votable with its count and the own vote', () => {
    expect(stopTwinState({ id: 'pc', stopId: 'sc', progress: 'REMAINING' }, ballot, [])).toEqual({ state: 'VOTABLE', votes: 1, mine: true, lockReason: null })
    expect(stopTwinState({ id: 'pb', stopId: 'sb', progress: 'NEXT' }, ballot, [])).toMatchObject({ state: 'VOTABLE', votes: 2, mine: false })
  })

  it('puts CURRENT above a lock and a lock above being a candidate', () => {
    const locked = [{ stopId: 'sb', name: 'B', reason: 'Có lớp' }]
    expect(stopTwinState({ id: 'pb', stopId: 'sb', progress: 'CURRENT' }, ballot, locked).state).toBe('CURRENT')
    expect(stopTwinState({ id: 'pb', stopId: 'sb', progress: 'REMAINING' }, ballot, locked))
      .toEqual({ state: 'LOCKED', votes: 2, mine: false, lockReason: 'Có lớp' })
  })

  it('reads a lock reason from the stop when no ballot lists it, but not on a stop already visited', () => {
    expect(stopTwinState({ id: 'pd', progress: 'REMAINING', lockReason: 'Sửa chữa' }, null, []))
      .toEqual({ state: 'LOCKED', votes: null, mine: false, lockReason: 'Sửa chữa' })
    expect(stopTwinState({ id: 'pd', progress: 'VISITED', lockReason: 'Sửa chữa' }, null, []).state).toBe('VISITED')
  })

  it('turns the decided candidate into NEXT and the others back to their progress', () => {
    const decided = { ...ballot, open: false, decision: { stopId: 'sb', name: 'B', reason: 'VOTE', votes: 2 } }
    expect(stopTwinState({ id: 'pb', stopId: 'sb', progress: 'REMAINING' }, decided, []).state).toBe('NEXT')
    expect(stopTwinState({ id: 'pc', stopId: 'sc', progress: 'REMAINING' }, decided, [])).toMatchObject({ state: 'REMAINING', mine: true })
  })

  it('follows the server progress, not the order, without a ballot', () => {
    expect(stopTwinState({ id: 'a', progress: 'VISITED' }, null, []).state).toBe('VISITED')
    expect(stopTwinState({ id: 'a', progress: 'SKIPPED' }, null, []).state).toBe('SKIPPED')
    expect(stopTwinState({ id: 'a', progress: 'NEXT' }, null, []).state).toBe('NEXT')
    expect(stopTwinState({ id: 'a', progress: null }, null, [])).toEqual({ state: 'REMAINING', votes: null, mine: false, lockReason: null })
  })

  it('matches a candidate by POI on a stop that carries no revision stop id', () => {
    expect(stopTwinState({ id: 'pc' }, ballot, [])).toMatchObject({ state: 'VOTABLE', votes: 1, mine: true })
  })
})

describe('ballotPhase', () => {
  it('names each moment of the ballot', () => {
    expect(ballotPhase(null, start)).toBe('NONE')
    expect(ballotPhase(ballot, start)).toBe('OPEN')
    expect(ballotPhase({ ...ballot, closesAt: null }, start)).toBe('OPEN')
    expect(ballotPhase(ballot, start + 30_000)).toBe('CLOSING')
    expect(ballotPhase({ ...ballot, open: false }, start)).toBe('CLOSING')
    expect(ballotPhase({ ...ballot, paused: true }, start)).toBe('PAUSED')
    expect(ballotPhase({ ...ballot, paused: true, decision: { stopId: 'sb', name: 'B', reason: 'VOTE', votes: 2 } }, start)).toBe('DECIDED')
  })
})
