import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { TourBallot } from '../tour-vote/vote'
import type { PoiDetail, StudentTourSnapshot } from './student-types'
import { feedChanges, feedMarks, useTourFeed } from './student-feed'
import { journeyProgress } from './student-route'

type Snapshot = Pick<StudentTourSnapshot, 'step' | 'currentPoi' | 'nextPoi'>

const library: PoiDetail = { id: 'library', title: 'Thư viện', order: 1, description: '' }
const lab: PoiDetail = { id: 'lab', title: 'Khu thực hành', order: 2, description: '' }
const hall: PoiDetail = { id: 'hall', title: 'Hội trường', order: 3, description: '' }

const atLibrary: Snapshot = { step: 'holding', currentPoi: library, nextPoi: lab }
const toLab: Snapshot = { step: 'navigating', currentPoi: undefined, nextPoi: lab }
const atLab: Snapshot = { step: 'holding', currentPoi: lab, nextPoi: undefined }

function ballot(change: Partial<TourBallot> = {}): TourBallot {
  return {
    stopVisitId: 'visit-1', open: true, closesAt: null, myVote: null, locked: [], decision: null, paused: false,
    candidates: [{ stopId: 's-lab', poiId: 'lab', name: 'Khu thực hành', votes: 0 }, { stopId: 's-hall', poiId: 'hall', name: 'Hội trường', votes: 0 }],
    ...change,
  }
}

const texts = (prev: Parameters<typeof feedMarks>, next: Parameters<typeof feedMarks>) =>
  feedChanges(feedMarks(...prev), feedMarks(...next)).map(change => change.text)

describe('Viewer event feed', () => {
  it('opens with the join, and an open ballot, but never tells the stop the robot already stood at', () => {
    expect(feedChanges(null, feedMarks(atLibrary, null)).map(change => change.kind)).toEqual(['join'])
    expect(feedChanges(null, feedMarks(atLibrary, ballot())).map(change => change.text))
      .toEqual(['Bạn đã vào xem buổi tham quan', 'Đang mở bầu chọn điểm đến tiếp theo'])
  })

  it('tells the robot leaving for a stop, then arriving there', () => {
    expect(texts([atLibrary, null], [toLab, null])).toEqual(['Robot đang đi tới Khu thực hành'])
    expect(texts([toLab, null], [atLab, null])).toEqual(['Robot đã tới Khu thực hành'])
    expect(texts([atLab, null], [atLab, null])).toEqual([])
  })

  it('tells a ballot opening, the vote, a changed vote and the result once each', () => {
    expect(texts([atLibrary, null], [atLibrary, ballot()])).toEqual(['Đã mở bầu chọn điểm đến tiếp theo'])
    expect(texts([atLibrary, ballot()], [atLibrary, ballot({ myVote: 's-lab' })])).toEqual(['Bạn đã bầu cho Khu thực hành'])
    expect(texts([atLibrary, ballot({ myVote: 's-lab' })], [atLibrary, ballot({ myVote: 's-hall' })])).toEqual(['Bạn đã đổi phiếu sang Hội trường'])
    const decided = ballot({ myVote: 's-hall', decision: { stopId: 's-hall', name: 'Hội trường', reason: 'VOTE', votes: 3 } })
    expect(texts([atLibrary, ballot({ myVote: 's-hall' })], [atLibrary, decided])).toEqual(['Kết quả bầu chọn: Hội trường'])
    expect(texts([atLibrary, decided], [atLibrary, decided])).toEqual([])
  })

  it('tells a vote in the next ballot as a new vote, not a change', () => {
    const next = ballot({ stopVisitId: 'visit-2', myVote: 's-hall' })
    expect(texts([atLab, ballot({ myVote: 's-lab' })], [atLab, next])).toContain('Bạn đã bầu cho Hội trường')
  })

  it('tells the robot heading back to the end point', () => {
    expect(texts([atLab, null], [{ step: 'returning', currentPoi: undefined, nextPoi: undefined }, null])).toEqual(['Robot đang về điểm kết thúc'])
  })

  it('waits for the first poll, then keeps the newest events first with the poll time', () => {
    const { result, rerender } = renderHook(({ snapshot, polledAt }: { snapshot: Snapshot; polledAt: number }) => useTourFeed(snapshot, null, polledAt),
      { initialProps: { snapshot: atLibrary, polledAt: 0 } })
    expect(result.current.events).toEqual([])
    act(() => rerender({ snapshot: atLibrary, polledAt: 1000 }))
    expect(result.current.events.map(event => [event.kind, event.at])).toEqual([['join', 1000]])
    act(() => rerender({ snapshot: toLab, polledAt: 2000 }))
    act(() => rerender({ snapshot: atLab, polledAt: 3000 }))
    expect(result.current.events.map(event => [event.kind, event.at])).toEqual([['arrive', 3000], ['move', 2000], ['join', 1000]])
  })

  it('counts each ballot this row voted in once, however often the vote changes', () => {
    const { result, rerender } = renderHook(({ vote }: { vote: TourBallot | null }) => useTourFeed(atLibrary, vote, 1),
      { initialProps: { vote: ballot() } })
    expect(result.current.votedBallots).toBe(0)
    act(() => rerender({ vote: ballot({ myVote: 's-lab' }) }))
    act(() => rerender({ vote: ballot({ myVote: 's-hall' }) }))
    expect(result.current.votedBallots).toBe(1)
    act(() => rerender({ vote: ballot({ stopVisitId: 'visit-2', myVote: 's-hall' }) }))
    expect(result.current.votedBallots).toBe(2)
  })
})

describe('Journey progress', () => {
  it('counts the stops the robot stood at, not the skipped ones', () => {
    const pois: PoiDetail[] = [
      { ...library, progress: 'VISITED' }, { ...lab, progress: 'SKIPPED' }, { ...hall, progress: 'CURRENT' },
    ]
    const progress = journeyProgress(pois, { step: 'holding', currentPoi: pois[2], nextPoi: undefined })
    expect(progress.states).toEqual(['done', 'done', 'now'])
    expect(progress.seen).toBe(2)
    // Four legs (three stops and the way back): two done and half of the current one.
    expect(progress.percent).toBe(63)
  })
})
