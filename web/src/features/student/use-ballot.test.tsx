import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { ApiError, apiClient } from '../../api/client'
import { studentTourViewKey } from './invitation/student-tour-view'
import { useBallot } from './use-ballot'
import type { TourBallot } from '../tour-vote/vote'

vi.mock('../../api/client', async (actual) => ({
  ...await actual<typeof import('../../api/client')>(),
  apiClient: vi.fn(),
}))

const ballot: TourBallot = {
  stopVisitId: 'v1', open: true, closesAt: null, myVote: null, locked: [], decision: null, paused: false,
  candidates: [{ stopId: 'sb', poiId: 'pb', name: 'B', votes: 0 }, { stopId: 'sc', poiId: 'pc', name: 'C', votes: 0 }],
}

function setup(value: TourBallot | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(studentTourViewKey('t1'), { stops: [], ballot: value })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, ...renderHook(({ b }) => useBallot('t1', b), { wrapper, initialProps: { b: value } }) }
}

describe('useBallot (ADR-0065/0091)', () => {
  afterEach(() => vi.mocked(apiClient).mockReset())

  it('sends a vote and puts the server answer into the view', async () => {
    vi.mocked(apiClient).mockResolvedValue({ success: true, data: { ...ballot, myVote: 'sc' } })
    const { result, client } = setup(ballot)
    act(() => result.current.cast('sc'))
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(vi.mocked(apiClient).mock.calls[0]).toEqual(['/api/student/tours/t1/vote',
      { method: 'PUT', credentials: 'include', auth: false, json: { stopVisitId: 'v1', stopId: 'sc' } }])
    expect(client.getQueryData<{ ballot: TourBallot }>(studentTourViewKey('t1'))?.ballot.myVote).toBe('sc')
  })

  it('sends nothing while closed, paused, decided or for the stop already chosen', () => {
    for (const value of [{ ...ballot, open: false }, { ...ballot, paused: true }, { ...ballot, myVote: 'sb' },
      { ...ballot, decision: { stopId: 'sb', name: 'B', reason: 'VOTE', votes: 1 } }]) {
      const { result, unmount } = setup(value)
      act(() => result.current.cast('sb'))
      unmount()
    }
    const { result } = setup(null)
    act(() => result.current.cast('sb'))
    expect(result.current.phase).toBe('NONE')
    expect(apiClient).not.toHaveBeenCalled()
  })

  it('keeps the refusal and reads the ballot again', async () => {
    vi.mocked(apiClient).mockRejectedValue(new ApiError(409, JSON.stringify({ errors: { code: 'VOTE_CLOSED' } })))
    const { result, client } = setup(ballot)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    act(() => result.current.cast('sb'))
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError))
    expect(result.current.mine).toBeNull()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studentTourViewKey('t1') })
  })
})
