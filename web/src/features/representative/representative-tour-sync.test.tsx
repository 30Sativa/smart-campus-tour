import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'
import { useRepresentativeTourSync } from './representative-tour-sync'
import { useRepTour } from './representative-hooks'
import { representativeApi } from './api/representative-api'

vi.mock('../../api/signalr', () => ({ createHubConnection: vi.fn() }))
vi.mock('./api/representative-api', () => ({ representativeApi: { tour: vi.fn() } }))

let client: QueryClient
let events: Map<string, () => void>
let reconnected: () => void
let closed: () => void
let connection: {
  start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn>
  off: ReturnType<typeof vi.fn>; onreconnected: ReturnType<typeof vi.fn>; onclose: ReturnType<typeof vi.fn>
}
function Sync() { useRepresentativeTourSync(); return null }
beforeEach(() => {
  events = new Map()
  connection = {
    start: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined),
    on: vi.fn((name, handler) => events.set(name, handler)), off: vi.fn((name) => events.delete(name)),
    onreconnected: vi.fn(handler => { reconnected = handler }), onclose: vi.fn(handler => { closed = handler }),
  }
  vi.mocked(createHubConnection).mockReturnValue(connection as unknown as ReturnType<typeof createHubConnection>)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  useAuthStore.getState().setAuth('token', { userId: 'owner', username: 'rep', role: 'Representative' })
})
afterEach(() => { client.clear(); useAuthStore.getState().logout(); vi.clearAllMocks(); vi.useRealTimers() })

describe('Representative Tour updates', () => {
  it('re-reads only this owner’s Tour data on a signal and catches up on reconnect', async () => {
    const read = vi.fn().mockResolvedValue({ capacity: 20, remainingSeats: 12 })
    const tourKey = ['representative', 'owner', 'tour', 'tour']
    for (const key of [tourKey, ['representative', 'owner', 'tours', {}], ['representative', 'owner', 'registration', 'r'], ['representative', 'other', 'tour', 'tour']]) {
      await client.fetchQuery({ queryKey: key, queryFn: read })
    }
    const view = render(<QueryClientProvider client={client}><Sync /></QueryClientProvider>)
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce())
    expect(createHubConnection).toHaveBeenCalledWith('/hubs/representative-tours', expect.any(Object))
    // Initial connection invalidates cached reads, including changes missed before the handshake.
    await waitFor(() => expect(client.getQueryState(tourKey)?.isInvalidated).toBe(true))
    client.setQueryData(tourKey, { capacity: 20, remainingSeats: 12 })
    act(() => events.get('TourUpdated')!())
    expect(client.getQueryState(tourKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(['representative', 'owner', 'registration', 'r'])?.isInvalidated).toBe(false)
    expect(client.getQueryState(['representative', 'other', 'tour', 'tour'])?.isInvalidated).toBe(false)
    client.setQueryData(tourKey, { capacity: 20, remainingSeats: 12 })
    act(() => reconnected())
    expect(client.getQueryState(tourKey)?.isInvalidated).toBe(true)
    view.unmount()
    expect(events.has('TourUpdated')).toBe(false)
    expect(connection.stop).toHaveBeenCalledOnce()
  })
  it('retries a closed connection and cancels retries when the shell leaves', async () => {
    vi.useFakeTimers()
    const view = render(<QueryClientProvider client={client}><Sync /></QueryClientProvider>)
    await act(async () => { await Promise.resolve() })
    act(() => closed())
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(connection.start).toHaveBeenCalledTimes(2)
    act(() => closed())
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(connection.start).toHaveBeenCalledTimes(2)
  })
  it('polls Tour detail as a fallback when a realtime signal is lost', async () => {
    vi.useFakeTimers()
    vi.mocked(representativeApi.tour).mockResolvedValue({ id: 'tour', capacity: 20, remainingSeats: 12 } as Awaited<ReturnType<typeof representativeApi.tour>>)
    const view = renderHook(() => useRepTour('tour'), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(view.result.current.data?.capacity).toBe(20)
    vi.mocked(representativeApi.tour).mockResolvedValue({ id: 'tour', capacity: 30, remainingSeats: 22 } as Awaited<ReturnType<typeof representativeApi.tour>>)
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(view.result.current.data?.capacity).toBe(30)
    view.unmount()
  })
})
