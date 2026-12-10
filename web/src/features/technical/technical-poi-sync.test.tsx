import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createHubConnection } from '../../api/signalr'
import { useAuthStore } from '../../stores/auth-store'
import { useTechnicalPoiSync } from './technical-poi-sync'

vi.mock('../../api/signalr', () => ({ createHubConnection: vi.fn() }))

let client: QueryClient
let events: Map<string, (payload?: unknown) => void>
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

  describe('ADR-0092 mapping events', () => {
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
    const connect = async () => {
      const view = renderSync()
      await act(async () => { await Promise.resolve() })
      return view
    }

    it('re-reads the session, the robots, the areas and the dashboard on MappingSessionUpdated, and the maps too on MappingCompleted', async () => {
      const sessionKeys = [['technical', 'mapping-sessions', 'detail', 's1'], ['technical', 'mapping-sessions', 'list', 'active'], ['technical', 'physical-robots', 'all'], ['technical', 'map-areas'], ['technical', 'dashboard']]
      const maps = ['technical', 'maps', 'all']
      const view = await connect()
      for (const key of [...sessionKeys, maps]) client.setQueryData(key, { seeded: true })
      act(() => events.get('MappingSessionUpdated')!({ sessionId: 's1', state: 'SAVING' }))
      expect(sessionKeys.every(stale)).toBe(true)
      expect(stale(maps)).toBe(false)
      for (const key of [...sessionKeys, maps]) client.setQueryData(key, { seeded: true })
      act(() => events.get('MappingCompleted')!({ sessionId: 's1', mapVersionId: 'm1' }))
      expect([...sessionKeys, maps].every(stale)).toBe(true)
      view.unmount()
      expect(events.has('MappingSessionUpdated')).toBe(false)
      expect(events.has('MappingCompleted')).toBe(false)
      expect(events.has('MappingPreview')).toBe(false)
    })

    it('re-reads a session\'s preview at most once a second, keeping the last frame of a burst', async () => {
      vi.useFakeTimers()
      const preview = ['technical', 'mapping-preview', 's1', '2026-12-09T03:01:00Z']
      const other = ['technical', 'mapping-preview', 's2', '']
      const view = await connect()
      client.setQueryData(preview, 'frame-0')
      client.setQueryData(other, 'frame-0')
      act(() => events.get('MappingPreview')!({ sessionId: 's1', capturedAt: 'a' }))
      expect(stale(preview)).toBe(true)
      expect(stale(other)).toBe(false)
      client.setQueryData(preview, 'frame-1')
      act(() => { events.get('MappingPreview')!({ sessionId: 's1', capturedAt: 'b' }); events.get('MappingPreview')!({ sessionId: 's1', capturedAt: 'c' }) })
      expect(stale(preview)).toBe(false)
      await act(async () => { await vi.advanceTimersByTimeAsync(999) })
      expect(stale(preview)).toBe(false)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(stale(preview)).toBe(true)
      // A payload without a session id changes nothing.
      client.setQueryData(preview, 'frame-2')
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
      act(() => events.get('MappingPreview')!({}))
      expect(stale(preview)).toBe(false)
      view.unmount()
    })
  })

  it('re-reads robots, poi-check-runs, and dashboard on RobotNavUpdated, and also poi-proposals on PoiCheckRunUpdated', async () => {
    const view = renderSync()
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce())
    await act(async () => { await Promise.resolve() })

    const navKeys = [
      ['technical', 'physical-robots', 'all'],
      ['technical', 'poi-check-runs', 'rev-1'],
      ['technical', 'dashboard'],
    ]
    const poiProposalsKey = ['technical', 'poi-proposals']
    for (const key of [...navKeys, poiProposalsKey]) client.setQueryData(key, { seeded: true })

    act(() => events.get('RobotNavUpdated')!())
    expect(navKeys.every(stale)).toBe(true)
    expect(stale(poiProposalsKey)).toBe(false)

    for (const key of [...navKeys, poiProposalsKey]) client.setQueryData(key, { seeded: true })
    act(() => events.get('PoiCheckRunUpdated')!())
    expect([...navKeys, poiProposalsKey].every(stale)).toBe(true)

    view.unmount()
    expect(events.has('RobotNavUpdated')).toBe(false)
    expect(events.has('PoiCheckRunUpdated')).toBe(false)
  })

  it('re-reads the route test runs, the route lists, robots and dashboard on RouteTestRunUpdated, and leaves the POI lists alone', async () => {
    const view = renderSync()
    await waitFor(() => expect(connection.start).toHaveBeenCalledOnce())
    await act(async () => { await Promise.resolve() })

    const runKeys = [
      ['technical', 'route-test-runs', 'revision', 'rev-1'],
      ['technical', 'route-test-runs', 'run', 'run-1'],
      ['technical', 'route-test-runs', 'legs', 'rev-1'],
      ['technical', 'route-tests', 'queue'],
      ['technical', 'physical-robots'],
      ['technical', 'dashboard'],
    ]
    const poiProposalsKey = ['technical', 'poi-proposals']
    for (const key of [...runKeys, poiProposalsKey]) client.setQueryData(key, { seeded: true })

    act(() => events.get('RouteTestRunUpdated')!())
    expect(runKeys.every(stale)).toBe(true)
    expect(stale(poiProposalsKey)).toBe(false)

    // A reconnect catches up on the runs too; a robot's navigation change can lift or raise the NAV_OFF blocker.
    for (const key of runKeys) client.setQueryData(key, { seeded: true })
    act(() => reconnected())
    expect(stale(runKeys[0])).toBe(true)
    client.setQueryData(runKeys[0], { seeded: true })
    act(() => events.get('RobotNavUpdated')!())
    expect(stale(runKeys[0])).toBe(true)

    view.unmount()
    expect(events.has('RouteTestRunUpdated')).toBe(false)
  })

  it('does not connect without a signed-in user', () => {
    useAuthStore.getState().logout()
    renderSync()
    expect(createHubConnection).not.toHaveBeenCalled()
  })
})
