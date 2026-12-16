import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'
import { mapConfigFor, mapToScenePose } from '../../digital-twin/map-config'
import type { TwinSceneProps } from '../../digital-twin/TwinScene'
import { VOTE_PAUSED_TEXT, type TourBallot } from '../../tour-vote/vote'
import type { ViewerRobotPosition } from '../invitation/student-tour-view'
import type { PoiDetail } from '../student-types'
import { DECISION_SHOT_MS, ViewerTwin, type ViewerTwinProps } from './ViewerTwin'

vi.mock('../../../api/client', async (actual) => ({
  ...await actual<typeof import('../../../api/client')>(),
  apiClient: vi.fn(),
}))

const loader = vi.hoisted(() => ({ calls: [] as string[], fail: false }))
vi.mock('../../digital-twin/uploaded-model-loader', async () => {
  const { Group } = await import('three')
  return {
    loadUploadedModel: async (url: string) => {
      loader.calls.push(url)
      if (loader.fail) throw new Error('404')
      return { object: Object.assign(new Group(), { name: url }), footprint: { width: 40, centerX: 0, centerZ: 0, floorY: 0 } }
    },
  }
})

let scene: TwinSceneProps | null = null
vi.mock('../../digital-twin/TwinScene', () => ({
  default: (props: TwinSceneProps) => { scene = props; return <div data-testid="scene">{props.robots.length} robots</div> },
}))

const pois: PoiDetail[] = [
  { id: 'a', title: 'Sảnh', order: 1, description: '', mapPose: { x: 0, y: 0, yaw: 0 }, stopId: 'sa', progress: 'CURRENT', dwellSeconds: 60 },
  { id: 'b', title: 'Thư viện', order: 2, description: '', mapPose: { x: 2, y: 1, yaw: 0 }, stopId: 'sb', progress: 'REMAINING' },
  { id: 'c', title: 'Xưởng', order: 3, description: '', mapPose: { x: 4, y: 1, yaw: 0 }, stopId: 'sc', progress: 'REMAINING' },
]
const ballot: TourBallot = {
  stopVisitId: 'v1', open: true, closesAt: new Date(Date.now() + 30_000).toISOString(), myVote: null, locked: [], decision: null, paused: false,
  candidates: [{ stopId: 'sb', poiId: 'b', name: 'Thư viện', votes: 2 }, { stopId: 'sc', poiId: 'c', name: 'Xưởng', votes: 0 }],
}
const position: ViewerRobotPosition = { pose: { x: 0.5, y: 0, yaw: 0 }, headYaw: null, stale: false, at: '2026-12-08T03:00:00Z', mapKey: 'map2-v1' }
const robot = { position, samplePose: () => position.pose }

function show(overrides: Partial<ViewerTwinProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const props: ViewerTwinProps = {
    tourId: 't1', pois, mapKey: 'map2-v1', ballot, locked: [], shared: false, collapsed: false, onToggle: vi.fn(), currentPoiId: 'a', robot, ...overrides,
  }
  const view = render(<QueryClientProvider client={client}><ViewerTwin {...props} /></QueryClientProvider>)
  const update = (next: Partial<ViewerTwinProps>) => view.rerender(<QueryClientProvider client={client}><ViewerTwin {...props} {...next} /></QueryClientProvider>)
  return Object.assign(props, { update })
}

const decided: TourBallot = { ...ballot, open: false, decision: { stopId: 'sc', name: 'Xưởng', reason: 'VOTE', votes: 3 } }
const sceneConfig = mapConfigFor('map2-v1')!.scene!
const workshop = mapToScenePose(pois[2].mapPose!, sceneConfig.transform).position

describe('ViewerTwin (ADR-0091)', () => {
  afterEach(() => { scene = null; vi.mocked(apiClient).mockReset() })

  it('mounts no 3D scene while collapsed', () => {
    const props = show({ collapsed: true })
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mở bản đồ 3D' }))
    expect(props.onToggle).toHaveBeenCalledOnce()
  })

  it('explains a map not calibrated for the 3D model instead of drawing it', () => {
    show({ mapKey: 'campus_v1' })
    expect(screen.getByRole('status')).toHaveTextContent('chưa có bản đồ 3D đã hiệu chỉnh')
    expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
  })

  it('draws the 3D model of the Tour map, never a fixed one', async () => {
    show()
    await screen.findByTestId('scene')
    expect(scene?.modelKey).toBe('nvh-v3')
    const beta = mapConfigFor('betea-v2')!.scene!
    show({ mapKey: 'betea-v2', robot: { position: { ...position, mapKey: 'betea-v2' }, samplePose: () => position.pose } })
    await waitFor(() => expect(scene?.modelKey).toBe('fpt-beta'))
    // The robot and the stops are placed with the Beta map's own fit, on its floor.
    expect(scene?.robots[0]?.transform).toEqual(beta.transform)
    expect(scene?.route?.transform).toEqual(beta.transform)
  })

  it('draws the Tour robot, the stop states, the vote columns and the countdown', async () => {
    show()
    await screen.findByTestId('scene')
    expect(scene?.robots.map(item => item.id)).toEqual(['tour-robot'])
    expect(scene?.route?.endPoint).toBeUndefined()
    expect(scene?.stopStates).toEqual({ a: 'CURRENT', b: 'VOTABLE', c: 'VOTABLE' })
    expect(scene?.voteColumns).toEqual({ b: 2, c: 0 })
    expect(scene?.countdown?.robotId).toBe('tour-robot')
    expect(scene?.countdown?.fraction).toBeGreaterThan(0.4)
  })

  it('follows behind the robot and pauses the camera while the viewer drags', async () => {
    show({ ballot: null })
    await screen.findByTestId('scene')
    expect(scene?.follow?.id).toBe('tour-robot')
    expect(scene?.follow?.rear).toEqual({ paused: false })
    expect(scene?.stopVotes).toBeNull()
    expect(scene?.trails).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Hiện vệt đường đi' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Theo robot' })).toHaveAttribute('aria-pressed', 'true')
    expect(scene?.overhead).toBe(false)
    act(() => scene?.onCameraInteraction?.(true))
    expect(scene?.follow?.rear).toEqual({ paused: true })
    act(() => scene?.onCameraInteraction?.(false))
    expect(scene?.follow?.rear).toEqual({ paused: false })
  })

  it('draws the robot way to the stop it drives to, brighter while it is followed (ADR-0091 update)', async () => {
    const plan = { ...position, plannedPath: [{ x: 0.5, y: 0 }, { x: 4, y: 1 }] }
    show({ ballot: null, leadPoiId: 'c', currentPoiId: null, robot: { position: plan, samplePose: () => plan.pose } })
    await screen.findByTestId('scene')
    expect(scene?.lead).toMatchObject({ points: [{ x: 0.5, y: 0 }, { x: 4, y: 1 }], emphasis: true, faded: false,
      transform: sceneConfig.transform, groundY: sceneConfig.groundY })
    // The line starts where the robot is drawn now, so it stays on the gliding robot.
    expect(scene?.lead?.start?.(0)).toEqual(position.pose)
    fireEvent.click(screen.getByRole('button', { name: 'Toàn cảnh' }))
    expect(scene?.lead?.emphasis).toBe(false)
  })

  it('follows the robot Nav2 plan when it ends at the stop, and fades the line with a stale robot', async () => {
    const plan = { ...position, plannedPath: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 2 }, { x: 4, y: 1.2 }] }
    const props = show({ ballot: null, leadPoiId: 'c', currentPoiId: null, robot: { position: plan, samplePose: () => plan.pose } })
    await screen.findByTestId('scene')
    expect(scene?.lead?.points).toEqual([{ x: 0.5, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 2 }, { x: 4, y: 1.2 }])
    props.update({ robot: { position: { ...plan, stale: true }, samplePose: () => plan.pose } })
    expect(scene?.lead).toMatchObject({ faded: true, start: undefined })
  })

  it('draws no robot way while the robot stands at a stop, nor in the route preview', async () => {
    const props = show({ ballot: null })
    await screen.findByTestId('scene')
    expect(scene?.lead).toBeNull()
    props.update({ leadPoiId: 'c', preview: true })
    await waitFor(() => expect(scene?.robots).toEqual([]))
    expect(scene?.lead).toBeNull()
  })

  it('switches between following the robot, the whole route and the view from above', async () => {
    show({ ballot: null })
    await screen.findByTestId('scene')
    const views = screen.getByRole('toolbar', { name: 'Điều khiển góc nhìn bản đồ 3D' })
    fireEvent.click(within(views).getByRole('button', { name: 'Toàn cảnh' }))
    // The whole route: the camera stops following and draws back over every stop and the robot.
    expect(scene?.follow).toBeNull()
    expect(scene?.overhead).toBe(false)
    expect(scene?.focus?.distance).toBeGreaterThanOrEqual(3)
    expect(within(views).getByRole('button', { name: 'Toàn cảnh' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(views).getByRole('button', { name: 'Theo robot' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(views).getByRole('button', { name: 'Từ trên cao' }))
    // From above it still follows the robot.
    expect(scene?.overhead).toBe(true)
    expect(scene?.follow?.id).toBe('tour-robot')
    expect(scene?.follow?.rear).toBeUndefined()
    expect(scene?.focus?.position).toEqual(scene?.follow?.point)
    fireEvent.click(within(views).getByRole('button', { name: 'Theo robot' }))
    expect(scene?.overhead).toBe(false)
    expect(scene?.follow?.id).toBe('tour-robot')
    expect(within(views).getByRole('button', { name: 'Theo robot' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('draws back to show the robot and every candidate when a ballot opens, and follows again on request', async () => {
    const view = show({ ballot: null })
    await screen.findByTestId('scene')
    view.update({ ballot })
    expect(scene?.follow).toBeNull()
    expect(scene?.focus?.distance).toBeGreaterThanOrEqual(3)
    const follow = screen.getByRole('button', { name: 'Theo robot' })
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(follow)
    expect(scene?.follow?.id).toBe('tour-robot')
    expect(scene?.focus?.position).toEqual(scene?.follow?.point)
    expect(scene?.focus?.distance).toBeUndefined()
    expect(follow).toHaveAttribute('aria-pressed', 'true')
  })

  it('puts a vote button on each candidate on the map and votes from it', async () => {
    vi.mocked(apiClient).mockReturnValue(new Promise(() => {}))
    show()
    await screen.findByTestId('scene')
    expect(scene?.stopVotes).toEqual({ b: { mine: false, pending: false }, c: { mine: false, pending: false } })
    act(() => scene?.onVoteStop?.('c'))
    await waitFor(() => expect(apiClient).toHaveBeenCalledWith('/api/student/tours/t1/vote',
      expect.objectContaining({ method: 'PUT', json: { stopVisitId: 'v1', stopId: 'sc' } })))
    // On its way, the chosen stop already shows as this row's vote and no second vote can start.
    await waitFor(() => expect(scene?.stopVotes).toEqual({ b: { mine: false, pending: true }, c: { mine: true, pending: true } }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says over the map why a vote from it was refused', async () => {
    vi.mocked(apiClient).mockRejectedValue(new Error('offline'))
    show()
    await screen.findByTestId('scene')
    act(() => scene?.onVoteStop?.('b'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa gửi được phiếu')
  })

  it('opens a stop from the scene and votes for it', async () => {
    vi.mocked(apiClient).mockResolvedValue({ success: true, data: { ...ballot, myVote: 'sb' } })
    show()
    await screen.findByTestId('scene')
    act(() => scene?.onSelectStop?.('b'))
    expect(screen.getByRole('dialog', { name: 'Thư viện' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Bầu điểm này' }))
    await waitFor(() => expect(apiClient).toHaveBeenCalledWith('/api/student/tours/t1/vote',
      expect.objectContaining({ method: 'PUT', json: { stopVisitId: 'v1', stopId: 'sb' } })))
    fireEvent.click(screen.getByRole('button', { name: 'Đóng thông tin điểm' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('hides the stop names on request; a tap on a stop opens it, a second tap or the empty map closes it', async () => {
    show()
    await screen.findByTestId('scene')
    expect(scene?.showLabels).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn tên điểm dừng' }))
    expect(scene?.showLabels).toBe(false)
    expect(screen.getByRole('button', { name: 'Hiện tên điểm dừng' })).toHaveAttribute('aria-pressed', 'false')
    act(() => scene?.onSelectStop?.('b'))
    expect(scene?.selectedStopId).toBe('b')
    expect(screen.getByRole('dialog', { name: 'Thư viện' })).toBeInTheDocument()
    act(() => scene?.onSelectStop?.('b'))
    expect(scene?.selectedStopId).toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    act(() => scene?.onSelectStop?.('c'))
    act(() => scene?.onClearStop?.())
    expect(scene?.selectedStopId).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hiện tên điểm dừng' }))
    expect(scene?.showLabels).toBe(true)
  })

  it('opens the same card from the list of stops, for a keyboard or a screen reader', async () => {
    show()
    await screen.findByTestId('scene')
    const stops = screen.getByRole('list', { name: 'Các điểm dừng trên bản đồ 3D' })
    fireEvent.click(within(stops).getByRole('button', { name: 'Xưởng, xem thông tin điểm' }))
    expect(screen.getByRole('dialog', { name: 'Xưởng' })).toHaveFocus()
    expect(scene?.selectedStopId).toBe('c')
    expect(within(stops).getByRole('button', { name: 'Xưởng, xem thông tin điểm' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('says the vote is paused over the scene', async () => {
    show({ ballot: { ...ballot, paused: true } })
    await screen.findByTestId('scene')
    expect(screen.getByText(VOTE_PAUSED_TEXT)).toBeInTheDocument()
    expect(scene?.countdown).toBeNull()
    expect(scene?.stopVotes).toBeNull()
  })

  it('never draws a robot reported on another map', async () => {
    show({ robot: { position: { ...position, mapKey: 'map2-v2' }, samplePose: () => null } })
    await screen.findByTestId('scene')
    expect(scene?.robots).toEqual([])
    expect(screen.getByText('Robot chưa báo vị trí trên bản đồ của tuyến này.')).toBeInTheDocument()
  })

  it('shows where the robot camera looks only when the robot reports its head', async () => {
    show({ robot: { position: { ...position, headYaw: 0.4 }, samplePose: () => position.pose } })
    await screen.findByTestId('scene')
    expect(scene?.robots[0].showViewCone).toBe(true)
    expect(screen.getByText('Hướng camera đang quay')).toBeInTheDocument()
  })

  it('flies to the decided stop and goes back to the robot after 3 s as it waits for a Nav2 plan', async () => {
    const view = show()
    await screen.findByTestId('scene')
    expect(screen.queryByText('Hướng camera đang quay')).not.toBeInTheDocument()
    vi.useFakeTimers()
    try {
      view.update({ ballot: decided })
      expect(scene?.focus?.position).toEqual([workshop[0], sceneConfig.groundY ?? 0, workshop[2]])
      expect(scene?.follow).toBeNull()
      expect(scene?.route?.legs).toBeUndefined()
      expect(scene?.lead).toBeNull()
      const shot = scene?.focus?.id
      act(() => vi.advanceTimersByTime(DECISION_SHOT_MS - 1))
      expect(scene?.focus?.id).toBe(shot)
      act(() => vi.advanceTimersByTime(1))
      expect(scene?.focus?.id).toBe((shot ?? 0) + 1)
      expect(scene?.focus?.position).toEqual(scene?.follow?.point)
      expect(scene?.follow?.id).toBe('tour-robot')
    } finally { vi.useRealTimers() }
  })

  it('waits for the viewer to stop dragging before it moves the camera back', async () => {
    const view = show()
    await screen.findByTestId('scene')
    vi.useFakeTimers()
    try {
      view.update({ ballot: decided })
      const shot = scene?.focus?.id
      act(() => scene?.onCameraInteraction?.(true))
      act(() => vi.advanceTimersByTime(DECISION_SHOT_MS * 2))
      expect(scene?.focus?.id).toBe(shot)
      expect(scene?.follow).toBeNull()
      act(() => scene?.onCameraInteraction?.(false))
      expect(scene?.focus?.id).toBe((shot ?? 0) + 1)
      expect(scene?.follow?.id).toBe('tour-robot')
    } finally { vi.useRealTimers() }
  })

  it('previews the route with no robot, no ballot and no follow controls', async () => {
    show({ preview: true })
    await screen.findByTestId('scene')
    expect(scene?.robots).toEqual([])
    expect(scene?.voteColumns).toEqual({})
    expect(scene?.stopVotes).toBeNull()
    expect(screen.queryByRole('button', { name: 'Theo robot' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Toàn cảnh' })).toHaveAttribute('aria-pressed', 'true')
    act(() => scene?.onSelectStop?.('b'))
    expect(screen.queryByRole('button', { name: /Bầu/ })).not.toBeInTheDocument()
  })

  describe('a map version with an uploaded model (ADR-0100)', () => {
    const model = { url: 'https://res.cloudinary.com/demo/raw/upload/v1/tang-2.glb', theta: 0, scale: 1, x0: 2, y0: 0 }
    const onTang2 = { position: { ...position, mapKey: 'tang-2-v1' }, samplePose: () => position.pose }
    afterEach(() => { loader.calls = []; loader.fail = false })

    it('loads the model and draws the robot where the saved fit puts it', async () => {
      show({ mapKey: 'tang-2-v1', model, robot: onTang2 })
      await screen.findByTestId('scene')
      expect(loader.calls).toEqual([model.url])
      expect(scene?.modelKey).toBe('uploaded')
      expect(scene?.uploadedModel?.name).toBe(model.url)
      // 40 m wide model drawn 20 units wide: the robot 0.5 m along x, moved 2 m by the fit, sits at 2.5 m × 0.5 from the centre.
      const [drawn] = scene!.robots
      expect(mapToScenePose({ ...drawn.pose, yaw: drawn.pose.yaw ?? 0 }, drawn.transform).position[0]).toBeCloseTo(1.25, 6)
      expect(drawn.scale).toBe(0.5)
    })

    it('says the 3D map is loading, then that it could not load', async () => {
      loader.fail = true
      show({ mapKey: 'tang-2-v1', model, robot: onTang2 })
      expect(screen.getByRole('status')).toHaveTextContent('Đang tải bản đồ 3D')
      expect(await screen.findByText('Không tải được bản đồ 3D của tuyến này, bạn xem vị trí robot trên bản đồ 2D nhé.', {}, { timeout: 4000 })).toBeInTheDocument()
      expect(screen.queryByTestId('scene')).not.toBeInTheDocument()
    })

    it('keeps the hand-fitted model of a configured map and downloads nothing', async () => {
      show({ model })
      await screen.findByTestId('scene')
      expect(scene?.modelKey).toBe('nvh-v3')
      expect(loader.calls).toEqual([])
    })
  })
})
