/**
 * ADR-0065/0091: the Viewer's side of the ballot, shared by the ballot box and the Twin stop card so both show the same
 * clock, the same own vote and send votes the same way. The server decides and counts; this only sends and shows.
 */
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { studentTourViewKey, voteForNextStop, type StudentTourView } from './invitation/student-tour-view'
import { ballotPhase, secondsLeft, type BallotPhase, type TourBallot } from '../tour-vote/vote'

export type BallotState = {
  phase: BallotPhase
  /** Whole seconds left by this browser's clock; null without a deadline or a ballot. */
  left: number | null
  /** Votes are taken now. */
  open: boolean
  /** The stop this row voted for, the one being sent while a vote is on its way. */
  mine: string | null
  pending: boolean
  /** The last refused vote, until the next one; show it through `voteRefusal`. */
  error: unknown
  /** Votes for `stopId`; does nothing while closed, while a vote is on its way, or for the stop already chosen. */
  cast: (stopId: string) => void
}

export function useBallot(tourId: string, ballot: TourBallot | null): BallotState {
  const client = useQueryClient()
  const [now, setNow] = useState(() => Date.now())
  const ticking = Boolean(ballot?.open && !ballot.paused && !ballot.decision)
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  const vote = useMutation({
    mutationFn: ({ stopVisitId, stopId }: { stopVisitId: string; stopId: string }) => voteForNextStop(tourId, stopVisitId, stopId),
    onSuccess: next => {
      if (next) client.setQueryData<StudentTourView | null>(studentTourViewKey(tourId), old => old ? { ...old, ballot: next } : old)
    },
    // A refused vote means the ballot moved on (closed, or the POI was locked): read it again.
    onError: () => void client.invalidateQueries({ queryKey: studentTourViewKey(tourId) }),
  })
  const phase = ballotPhase(ballot, now)
  const open = phase === 'OPEN'
  const mine = vote.isPending ? vote.variables.stopId : ballot?.myVote ?? null
  const cast = (stopId: string) => {
    if (!ballot || !open || vote.isPending || mine === stopId) return
    vote.mutate({ stopVisitId: ballot.stopVisitId, stopId })
  }
  return {
    phase,
    left: ballot ? secondsLeft(ballot.closesAt, now) : null,
    open,
    mine,
    pending: vote.isPending,
    error: vote.isError ? vote.error : null,
    cast,
  }
}
