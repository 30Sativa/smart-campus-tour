import { useState } from 'react'
import type { TourBallot } from '../tour-vote/vote'
import type { StudentTourSnapshot } from './student-types'

/**
 * The Viewer page's "Dòng sự kiện" (ADR-0091 viewer layout update): what changed on the Tour while this page was open,
 * read from the same view and ballot the page already polls. Nothing new is fetched and nothing is stored: a reload
 * starts the list again from "Bạn đã vào xem".
 */
export type FeedKind = 'join' | 'arrive' | 'move' | 'return' | 'ballot' | 'decided' | 'vote'

/** `at` is when the poll that showed the change answered (ms since epoch), 0 when the page does not know. */
export type FeedEvent = { id: number; at: number; kind: FeedKind; text: string }

/** What the feed compares between two polls; each key changes exactly when its event should be told. */
export type FeedMarks = {
  stop: string | null; stopName: string
  heading: string | null; headingName: string
  returning: boolean
  ballot: string | null
  decided: string | null; decidedName: string
  vote: string | null; voteName: string
}

/** The newest events are kept; the strip shows a handful and older ones are not worth the memory. */
export const FEED_LIMIT = 20

type Snapshot = Pick<StudentTourSnapshot, 'step' | 'currentPoi' | 'nextPoi'>

export function feedMarks(snapshot: Snapshot, ballot: TourBallot | null): FeedMarks {
  const heading = snapshot.step === 'navigating' ? snapshot.nextPoi : undefined
  const decision = ballot?.decision ?? null
  const voted = ballot?.myVote ? ballot.candidates.find(candidate => candidate.stopId === ballot.myVote) : undefined
  return {
    stop: snapshot.currentPoi?.id ?? null, stopName: snapshot.currentPoi?.title ?? '',
    heading: heading?.id ?? null, headingName: heading?.title ?? '',
    returning: snapshot.step === 'returning',
    ballot: ballot && ballot.open && !decision ? ballot.stopVisitId : null,
    decided: ballot && decision ? `${ballot.stopVisitId}|${decision.stopId}` : null, decidedName: decision?.name ?? '',
    vote: ballot?.myVote ? `${ballot.stopVisitId}|${ballot.myVote}` : null, voteName: voted?.name ?? '',
  }
}

/** The events between two polls, oldest first. The first poll only says the viewer joined, and an open ballot. */
export function feedChanges(prev: FeedMarks | null, next: FeedMarks): { kind: FeedKind; text: string }[] {
  const changes: { kind: FeedKind; text: string }[] = []
  if (!prev) {
    changes.push({ kind: 'join', text: 'Bạn đã vào xem buổi tham quan' })
    if (next.ballot) changes.push({ kind: 'ballot', text: 'Đang mở bầu chọn điểm đến tiếp theo' })
    return changes
  }
  if (next.heading && next.heading !== prev.heading) changes.push({ kind: 'move', text: `Robot đang đi tới ${next.headingName}` })
  if (next.stop && next.stop !== prev.stop) changes.push({ kind: 'arrive', text: `Robot đã tới ${next.stopName}` })
  if (next.ballot && next.ballot !== prev.ballot) changes.push({ kind: 'ballot', text: 'Đã mở bầu chọn điểm đến tiếp theo' })
  if (next.vote && next.vote !== prev.vote) {
    const changed = prev.vote !== null && prev.vote.split('|')[0] === next.vote.split('|')[0]
    changes.push({ kind: 'vote', text: next.voteName ? `Bạn ${changed ? 'đã đổi phiếu sang' : 'đã bầu cho'} ${next.voteName}` : 'Bạn đã bầu chọn' })
  }
  if (next.decided && next.decided !== prev.decided) changes.push({ kind: 'decided', text: `Kết quả bầu chọn: ${next.decidedName}` })
  if (next.returning && !prev.returning) changes.push({ kind: 'return', text: 'Robot đang về điểm kết thúc' })
  return changes
}

type FeedState = { marks: FeedMarks | null; key: string; events: FeedEvent[]; ballots: string[]; nextId: number }

/**
 * The feed and the count of ballots this row voted in while the page was open, updated during render when the polled
 * view or ballot changes (no effect, so an event is never one poll late). `polledAt` is when that poll answered, the
 * time each new event carries; 0 means the view has not answered yet, and the feed waits for it, so a stop the robot
 * already stood at is not told as an arrival. Undefined means no poll time is known (events print no time).
 */
export function useTourFeed(snapshot: Snapshot, ballot: TourBallot | null, polledAt?: number) {
  const marks = feedMarks(snapshot, ballot)
  const key = JSON.stringify(marks)
  const [state, setState] = useState<FeedState>({ marks: null, key: '', events: [], ballots: [], nextId: 1 })
  if (state.key !== key && polledAt !== 0) {
    const at = polledAt ?? 0
    const changes = feedChanges(state.marks, marks)
    const added = changes.map((change, index) => ({ ...change, id: state.nextId + index, at }))
    const visit = ballot?.myVote ? ballot.stopVisitId : null
    setState({
      marks, key,
      events: [...added.reverse(), ...state.events].slice(0, FEED_LIMIT),
      ballots: visit && !state.ballots.includes(visit) ? [...state.ballots, visit] : state.ballots,
      nextId: state.nextId + added.length,
    })
  }
  return { events: state.events, votedBallots: state.ballots.length }
}
