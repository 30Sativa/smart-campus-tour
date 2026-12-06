import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'
import { useTechnicalPoiSync } from './technical-poi-sync'

vi.mock('../../api/signalr', () => ({ createHubConnection: vi.fn() }))

let client: QueryClient
let events: Map<string, () => void>
let reconnected: () => void
let closed: () => void
let connection: {
  start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn>
  off: ReturnType<typeof vi.fn>; onreconnected: ReturnType<typeof vi.fn>; onclose: ReturnType<typeof vi.fn>
}
function Sync() { useTechnicalPoiSync(); return null }
const renderSync = () => render(<QueryClientProvider client={client}><Sync /></QueryClientProvider>)

beforeEach(() => {
  events = new Map()
  connection = {
    start: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined),
    on: vi.fn((name, handler) => events.set(name, handler)), off: vi.fn((name) => events.delete(name)),
    onreconnected: vi.fn(handler => { reconnected = handler }), onclose: vi.fn(handler => { closed = handler }),
  }
  vi.mocked(createHubConnection).mockReturnValue(connection as unknown as ReturnType<typeof createHubConnection>)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  useAuthStore.getState().setAuth('token', { userId: 'tech', username: 'kythuat', role: 'TechnicalStaff' })
})
afterEach(() => { client.clear(); useAuthStore.getState().logout(); vi.clearAllMocks(); vi.useRealTimers() })

describe('Technical POI updates', () => {
  const poiKeys = [
    ['technical', 'poi-proposals', { status: 'SUBMITTED' }],
    ['technical', 'poi-proposal', 'p1'],
    ['technical', 'poi-history', 'p1'],
    ['technical', 'dashboard'],
  ]
  const unrelated = ['technical', 'maps']
  const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
  const seed = () => { for (const key of [...poiKeys, unrelated]) client.setQueryData(key, { seeded: true }) }

  it('re-reads the POI lists, detail and dashboard when Staff changes a POI, and catches up on reconnect', async () => {
    seed()
    const view = renderSync()
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce())
    expect(createHubConnection).toHaveBeenCalledWith('/hubs/technical', expect.any(Object))
    // The first connection catches up on changes made before the handshake.
    await waitFor(() => expect(poiKeys.every(stale)).toBe(true))

    seed()
    act(() => events.get('PoiQueueUpdated')!())
    expect(poiKeys.every(stale)).toBe(true)
    expect(stale(unrelated)).toBe(false)

    seed()
    act(() => reconnected())
    expect(poiKeys.every(stale)).toBe(true)

    view.unmount()
    expect(events.has('PoiQueueUpdated')).toBe(false)
    expect(connection.stop).toHaveBeenCalledOnce()
  })

  it('re-reads the route-test queues and the bell when Staff changes a route, and leaves the POI lists alone', async () => {
    const routeKeys = [['technical', 'route-tests', 'queue'], ['technical', 'route-tests', 'detail', 'r1'], ['technical', 'dashboard']]
    const view = renderSync()
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce())
    await act(async () => { await Promise.resolve() })
    for (const key of [...routeKeys, poiKeys[0]]) client.setQueryData(key, { seeded: true })
    act(() => events.get('RouteQueueUpdated')!())
    expect(routeKeys.every(stale)).toBe(true)
    expect(stale(poiKeys[0])).toBe(false)

    // A reconnect catches up on both.
    for (const key of [...routeKeys, poiKeys[0]]) client.setQueryData(key, { seeded: true })
    act(() => reconnected())
    expect([...routeKeys, poiKeys[0]].every(stale)).toBe(true)

    view.unmount()
    expect(events.has('RouteQueueUpdated')).toBe(false)
  })

  it('retries a closed connection and stops retrying when the shell leaves', async () => {
    vi.useFakeTimers()
    const view = renderSync()
    await act(async () => { await Promise.resolve() })
    act(() => closed())
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(connection.start).toHaveBeenCalledTimes(2)
    act(() => closed())
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(connection.start).toHaveBeenCalledTimes(2)
  })

  it('does not connect without a signed-in user', () => {
    useAuthStore.getState().logout()
    renderSync()
    expect(createHubConnection).not.toHaveBeenCalled()
  })
})
