import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import TechnicalPoisPage from '../../routes/technical/TechnicalPoisPage'
import { useAuthStore } from '../../stores/auth-store'
import { DEFAULT_POI_MAP } from '../administration/pois/map/catalog'
import { poiCheckProgress } from './poi-check-progress'
import type { PoiCheckRunView } from './api/technical'

// jsdom cannot decode a map package, so the raster is given.
vi.mock('../administration/pois/map/use-map-raster', () => ({
  useMapRaster: () => ({ map: { ...DEFAULT_POI_MAP, width: 40, height: 30, origin: [-1, -1, 0] }, error: null, retry: () => {} }),
}))
vi.mock('../administration/pois/map/load-map-image', () => ({ loadMapImage: vi.fn().mockResolvedValue({ pixels: null }) }))

const library = { id: 'map-v1', areaKey: 'library', areaName: 'Library', versionNumber: 1, mapKey: 'library-v1', frameId: 'map' }
const hall = { id: 'map-v2', areaKey: 'hall', areaName: 'Hall', versionNumber: 1, mapKey: 'hall-v1', frameId: 'map' }
const revision = (id: string, name: string, map: typeof library, x: number, y: number, submittedAt: string, navigationStatus = 'NOT_CHECKED') => ({
  id: `rev-${id}`, revisionNumber: 1, mapVersionId: map.id, mapKey: map.mapKey, name, purpose: 'Điểm dừng', description: null,
  x, y, yaw: 0, cameraPreset: 'FRONT', createdAt: submittedAt, isSubmitted: true, submittedAt, navigationStatus,
})
const queued = (id: string, ...args: Parameters<typeof revision> extends [unknown, ...infer R] ? R : never) =>
  ({ proposalId: id, currentRevision: 1, rowVersion: 'AAAAAAAAAAA=', revision: revision(id, ...args) })

let poiQueue: unknown[] = []
let proposals: unknown[] = []
let checkRuns: unknown = null
let diagnostics: unknown = null

const response = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })
const renderPage = () =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TechnicalPoisPage /></MemoryRouter></QueryClientProvider>)
const list = () => within(screen.getByRole('region', { name: 'Danh sách kiểm chứng POI' }))
const stage = () => within(screen.getByRole('region', { name: 'Bản đồ POI' }))

beforeEach(() => {
  poiQueue = [
    queued('lib-gate', 'Cổng thư viện', library, 1, 1, '2026-11-10T08:00:00Z'),
    queued('lib-desk', 'Quầy mượn', library, 4, 1, '2026-11-09T08:00:00Z'),
    queued('lib-far', 'Kho sách', library, 20, 15, '2026-11-11T08:00:00Z'),
    queued('hall-door', 'Cửa hội trường', hall, 2, 2, '2026-11-12T08:00:00Z'),
  ]
  proposals = [{ id: 'lib-passed', currentRevision: 1, rowVersion: 'BBBBBBBBBBB=', revision: revision('lib-passed', 'Sảnh đã đạt', library, 2, 3, '2026-11-01T08:00:00Z', 'PASS') }]
  checkRuns = null
  diagnostics = null
  useAuthStore.getState().setAuth('token', { userId: 'tech-1', username: 'tech', role: 'TechnicalStaff' })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/maps/versions') return response([library, hall].map(map => ({ map, technicalCheckStatus: 'PASSED', canUseForPoiPreparation: true, runningRobot: null, currentlyDeployedOn: [] })))
    if (url.pathname === '/api/technical/physical-robots') return response([])
    if (url.pathname === '/api/technical/poi-verifications') return response(poiQueue)
    if (url.pathname === '/api/staff/poi-proposals') return response(proposals)
    if (url.pathname === '/api/technical/robots/amr-01/diagnostics') return response(diagnostics)
    if (url.pathname.match(/\/api\/technical\/poi-revisions\/[^/]+\/check-runs$/)) return response(checkRuns ?? { canStart: false, blockerCode: 'NO_READY_ROBOT', blockerMessage: null, readyRobotId: null, readyRobotCode: null, readyRobotDisplayName: null, runs: [] })
    return response(null)
  }))
})
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.getState().logout() })

describe('Technical POI page, map first', () => {
  it('lists each map version in the dropdown with its waiting count and shows only that map’s POIs', async () => {
    renderPage()
    const tabs = within(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }))
    await waitFor(() => expect(tabs.getAllByRole('option')).toHaveLength(2))
    expect(tabs.getByRole('option', { name: 'Hall · v1, 1 chờ kiểm chứng' })).toHaveProperty('selected', true)
    expect(await list().findByText('Cửa hội trường')).toBeInTheDocument()
    expect(list().queryByText('Cổng thư viện')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Bản đồ có POI' })).toHaveAttribute('aria-labelledby', 'poi-map-select')

    fireEvent.change(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }), { target: { value: (tabs.getByRole('option', { name: 'Library · v1, 3 chờ kiểm chứng' }) as HTMLOptionElement).value } })
    expect(tabs.getByRole('option', { name: /^Library · v1/ })).toHaveProperty('selected', true)
    expect(await list().findByText('Kho sách')).toBeInTheDocument()
    expect(list().queryByText('Cửa hội trường')).not.toBeInTheDocument()
    // The figures count this map only: 3 waiting, 1 passed.
    expect(screen.getByRole('button', { name: 'Chờ kiểm chứng: 3' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Đã đạt: 1' })).toBeInTheDocument()
    // Every POI of the map is a pin, the passed one too, numbered like the list: waiting newest first, then passed.
    expect(stage().getAllByRole('button', { name: /^\d+\. / }).map(pin => pin.getAttribute('aria-label')).sort()).toEqual([
      '1. Kho sách, Chờ kiểm chứng', '2. Cổng thư viện, Chờ kiểm chứng', '3. Quầy mượn, Chờ kiểm chứng', '4. Sảnh đã đạt, Đã đạt',
    ])
  })

  it('selects maps through the dropdown and returns to the previous map', async () => {
    renderPage()
    const select = await screen.findByRole('combobox', { name: 'Bản đồ có POI' })
    const hall = await screen.findByRole('option', { name: /^Hall · v1/ }) as HTMLOptionElement
    const library = screen.getByRole('option', { name: /^Library · v1/ }) as HTMLOptionElement
    fireEvent.change(select, { target: { value: library.value } })
    expect(await list().findByText('Kho sách')).toBeInTheDocument()
    fireEvent.change(select, { target: { value: hall.value } })
    expect(await list().findByText('Cửa hội trường')).toBeInTheDocument()
  })

  it('picks a POI from its pin, switching the filter to its status, and grows the pin of a hovered row', async () => {
    renderPage()
    fireEvent.change(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }), { target: { value: (await screen.findByRole('option', { name: /^Library · v1/ }) as HTMLOptionElement).value } })
    const passedPin = await stage().findByRole('button', { name: '4. Sảnh đã đạt, Đã đạt' })
    fireEvent.click(passedPin)
    expect(screen.getByRole('button', { name: 'Đã đạt: 1' })).toHaveAttribute('aria-pressed', 'true')
    expect(list().getByRole('button', { name: /^Sảnh đã đạt/ })).toHaveAttribute('aria-current', 'true')
    expect(within(screen.getByRole('region', { name: 'Chi tiết POI' })).getByRole('heading', { name: 'Sảnh đã đạt' })).toBeInTheDocument()
    expect(stage().getByRole('button', { name: '4. Sảnh đã đạt, Đã đạt' })).toHaveAttribute('aria-pressed', 'true')

    // Enter on a pin picks it as a click does.
    fireEvent.keyDown(stage().getByRole('button', { name: '2. Cổng thư viện, Chờ kiểm chứng' }), { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Chờ kiểm chứng: 3' })).toHaveAttribute('aria-pressed', 'true')
    expect(list().getByRole('button', { name: /^Cổng thư viện/ })).toHaveAttribute('aria-current', 'true')

    fireEvent.mouseEnter(list().getByRole('button', { name: /^Quầy mượn/ }))
    expect(stage().getByRole('button', { name: '3. Quầy mượn, Chờ kiểm chứng' })).toHaveClass('is-hl')
    fireEvent.mouseLeave(list().getByRole('button', { name: /^Quầy mượn/ }))
    expect(stage().getByRole('button', { name: '3. Quầy mượn, Chờ kiểm chứng' })).not.toHaveClass('is-hl')
  })

  it('suggests the nearest waiting POI on the same map, and the way back from a recorded result', async () => {
    renderPage()
    fireEvent.change(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }), { target: { value: (await screen.findByRole('option', { name: /^Library · v1/ }) as HTMLOptionElement).value } })
    fireEvent.click(await list().findByRole('button', { name: /^Cổng thư viện/ }))
    const detail = within(screen.getByRole('region', { name: 'Chi tiết POI' }))
    // Quầy mượn is 3 m away, Kho sách much further.
    expect(detail.getByText('Quầy mượn')).toBeInTheDocument()
    fireEvent.click(detail.getByRole('button', { name: 'Chọn Quầy mượn' }))
    expect(list().getByRole('button', { name: /^Quầy mượn/ })).toHaveAttribute('aria-current', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Đã đạt: 1' }))
    const result = within(screen.getByRole('region', { name: 'Chi tiết POI' }))
    expect(result.getByText('Còn 3 POI chờ trên bản đồ này.')).toBeInTheDocument()
    fireEvent.click(result.getByRole('button', { name: 'Tới Cổng thư viện' }))
    expect(screen.getByRole('button', { name: 'Chờ kiểm chứng: 3' })).toHaveAttribute('aria-pressed', 'true')
    expect(list().getByRole('button', { name: /^Cổng thư viện/ })).toHaveAttribute('aria-current', 'true')
  })

  it('shows the check steps of a waiting POI and marks where the robot stopped', async () => {
    checkRuns = { canStart: true, blockerCode: null, blockerMessage: null, readyRobotId: 'robot-1', readyRobotCode: 'amr-01', readyRobotDisplayName: null,
      runs: [run({ status: 'Arrived', arrivedX: 2, arrivedY: 2 })] }
    poiQueue = [poiQueue[3]]
    renderPage()
    const steps = within(await screen.findByRole('list', { name: 'Tiến trình kiểm chứng' }))
    await waitFor(() => expect(steps.getByText('Xác nhận camera').closest('li')).toHaveAttribute('aria-current', 'step'))
    expect(steps.getAllByText(', đã xong').map(done => done.closest('li')?.textContent)).toEqual(['1Robot sẵn sàng, đã xong', '2Chạy tới điểm, đã xong'])
    expect(stage().getByText('Robot dừng ở lần chạy gần nhất')).toBeInTheDocument()
  })

  // A POI tried many times used to push the queue down to one row: both panels share one column capped at the
  // viewport, so whatever the history asks for, the list keeps its own height and the history scrolls inside.
  it('keeps the waiting list at its own height however long the run history is', async () => {
    checkRuns = { canStart: true, blockerCode: null, blockerMessage: null, readyRobotId: 'robot-1', readyRobotCode: 'amr-01', readyRobotDisplayName: null,
      runs: Array.from({ length: 12 }, (_, index) => run({ id: `run-${index}`, status: 'Arrived', arrivedX: 2, arrivedY: 2 })) }
    renderPage()
    fireEvent.change(await screen.findByRole('combobox', { name: 'Bản đồ có POI' }), { target: { value: (await screen.findByRole('option', { name: /^Library · v1/ }) as HTMLOptionElement).value } })
    fireEvent.click(await list().findByRole('button', { name: /^Cổng thư viện/ }))
    const history = await screen.findByRole('region', { name: 'Lịch sử các lần chạy' })

    const panel = screen.getByRole('region', { name: 'Danh sách kiểm chứng POI' })
    expect(panel).toHaveClass('xl:shrink-0')
    expect(panel.querySelector('ul')).toHaveClass('xl:max-h-[min(300px,30dvh)]')
    // The history is the one that gives way, and it scrolls instead of being cut off.
    expect(history).not.toHaveClass('xl:shrink-0')
    expect(history.querySelector('ol')).toHaveClass('xl:min-h-0', 'xl:overflow-y-auto')
  })

  describe('the robot itself on the map', () => {
    const driving = () => {
      checkRuns = { canStart: false, blockerCode: null, blockerMessage: null, readyRobotId: 'robot-1', readyRobotCode: 'amr-01', readyRobotDisplayName: null,
        runs: [run({ mapVersionId: 'map-v2', status: 'Running' })] }
      poiQueue = [poiQueue[3]]
    }
    const report = (over: Record<string, unknown>) => ({
      robotCode: 'amr-01', assignedMapKey: 'hall-v1', telemetryFresh: true, pose: { x: 1.5, y: 2, yaw: Math.PI / 2, capturedAt: '2026-11-12T08:01:00Z' }, ...over,
    })

    it('draws the robot driving the run where it reports, as a robot facing its heading', async () => {
      driving()
      diagnostics = report({})
      renderPage()
      const robot = await screen.findByRole('img', { name: 'Robot amr-01, vị trí hiện tại' })
      expect(within(robot).getByTestId('robot-mark')).toHaveAttribute('opacity', '1')
      // Facing +y on a map whose image y grows downwards points up on screen.
      const turn = robot.querySelector('g[transform^="rotate"]')?.getAttribute('transform')
      expect(Number(turn?.match(/rotate\((.+)\)/)?.[1])).toBeCloseTo(-90)
      expect(stage().getByText('amr-01', { selector: 'span' }).parentElement).toHaveTextContent('Robot amr-01, vị trí hiện tại')
    })

    it('fades a pose Fleet Sync stopped refreshing and says when it was taken', async () => {
      driving()
      diagnostics = report({ telemetryFresh: false })
      renderPage()
      const robot = await screen.findByRole('img', { name: /^Robot amr-01, vị trí cuối lúc / })
      expect(within(robot).getByTestId('robot-mark')).toHaveAttribute('opacity', '0.45')
    })

    it('draws nothing for a pose taken on another map', async () => {
      driving()
      diagnostics = report({ assignedMapKey: 'library-v1' })
      renderPage()
      await screen.findByRole('list', { name: 'Tiến trình kiểm chứng' })
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/technical/robots/amr-01/diagnostics'), expect.anything()))
      expect(screen.queryByTestId('poi-robot-pose')).not.toBeInTheDocument()
    })
  })
})

const run = (over: Partial<PoiCheckRunView>): PoiCheckRunView => ({
  id: 'run-1', poiRevisionId: 'rev-1', proposalId: 'p-1', mapVersionId: 'map-v1', physicalRobotId: 'robot-1', robotCode: 'amr-01', robotDisplayName: null,
  robotCommandId: null, startedByUserId: 'tech-1', startedAt: '2026-11-12T08:00:00Z', status: 'Running', arrivedX: null, arrivedY: null, arrivedYawDeg: null,
  distanceErrorM: null, yawErrorDeg: null, failureCode: null, failureMessage: null, cameraConfirmedAt: null, cameraConfirmedByUserId: null, cameraNote: null, result: null,
  ...over,
} as PoiCheckRunView)

describe('poiCheckProgress', () => {
  it('reads the newest run into a step', () => {
    expect(poiCheckProgress(undefined)).toEqual({ current: 0, complete: false, bad: false })
    expect(poiCheckProgress({ canStart: false, runs: [] })).toEqual({ current: 0, complete: false, bad: true })
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Queued' })] })).toEqual({ current: 1, complete: false, bad: false })
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Deviated' })] })).toEqual({ current: 1, complete: false, bad: true })
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Arrived' })] })).toEqual({ current: 2, complete: false, bad: false })
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Arrived', result: 'PASS' })] })).toEqual({ current: 3, complete: true, bad: false })
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Arrived', result: 'FAIL' })] })).toEqual({ current: 3, complete: false, bad: true })
    // A cancelled newest run starts over, whatever an older one reached.
    expect(poiCheckProgress({ canStart: true, runs: [run({ status: 'Arrived', startedAt: '2026-11-12T08:00:00Z' }), run({ id: 'run-2', status: 'Cancelled', startedAt: '2026-11-12T09:00:00Z' })] }))
      .toEqual({ current: 0, complete: false, bad: false })
  })
})
