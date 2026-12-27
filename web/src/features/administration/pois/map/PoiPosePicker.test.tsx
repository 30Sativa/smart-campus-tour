import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_POI_MAP } from '../../../maps/raster/catalog'
import { loadMapImage } from '../../../maps/raster/load-map-image'
import { PoiPosePicker, type PickerPose } from './PoiPosePicker'
import { clickAt, installSvgLayout, pointerAt } from '../../../maps/raster/picker-test-support'

vi.mock('../../../maps/raster/load-map-image', () => ({ loadMapImage: vi.fn() }))
const map = { ...DEFAULT_POI_MAP, width: 40, height: 30, origin: [-1, -1, 0] as const }
let restoreLayout: () => void

function renderPicker({ editable = true, initialPose = { x: 0, y: 0, yaw: 0 } as PickerPose, clearanceMeters = undefined as number | undefined } = {}) {
  const onPose = vi.fn()
  const onPending = vi.fn()
  function Harness() {
    const [pose, setPose] = useState(initialPose)
    return <PoiPosePicker map={map} pose={pose} editable={editable} onPoseChange={(next) => { onPose(next); setPose(next) }} onPendingChange={onPending} clearanceMeters={clearanceMeters} />
  }
  render(<Harness />)
  return Object.assign(onPose, { pending: onPending })
}

/** A raster of one grey value everywhere, then `cells` painted over it as [u, v, gray]. */
function raster(fill: number, ...cells: Array<[u: number, v: number, gray: number]>) {
  const pixels = new Uint8ClampedArray(map.width * map.height * 4)
  for (let index = 0; index < pixels.length; index += 4) pixels.fill(fill, index, index + 3).fill(255, index + 3, index + 4)
  for (const [u, v, gray] of cells) pixels.fill(gray, (v * map.width + u) * 4, (v * map.width + u) * 4 + 3)
  return pixels
}

const findMap = async () => await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' }) as unknown as SVGSVGElement
const confirmButton = () => screen.getByRole('button', { name: 'Xác nhận vị trí' })

describe('POI pose picker', () => {
  beforeEach(() => {
    restoreLayout = installSvgLayout()
    vi.mocked(loadMapImage).mockReset().mockResolvedValue({ pixels: null })
  })
  afterEach(() => { restoreLayout(); vi.unstubAllGlobals() })

  it('places a temporary point and heading after zoom and pan, and changes the pose only on confirm', async () => {
    const onPose = renderPicker()
    const svg = await findMap()
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    const initialView = svg.getAttribute('viewBox')
    fireEvent.pointerDown(svg, { clientX: 500, clientY: 260, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 528, clientY: 260, pointerId: 1 })
    fireEvent.pointerUp(svg, { clientX: 528, clientY: 260, pointerId: 1 })
    expect(svg.getAttribute('viewBox')).not.toBe(initialView)
    // A drag only pans: no temporary point, no pose.
    expect(screen.queryByRole('group', { name: 'Thao tác điểm tạm' })).not.toBeInTheDocument()

    clickAt(svg, 20, 10)
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).not.toBeNull()
    expect(confirmButton()).toBeDisabled()
    expect(screen.getByText('Bấm lần nữa để chọn hướng robot nhìn. Esc để bỏ điểm tạm.')).toBeInTheDocument()
    fireEvent.pointerMove(svg, pointerAt(svg, 20, 8))
    clickAt(svg, 20, 8)
    expect(onPose).not.toHaveBeenCalled()
    expect(onPose.pending).toHaveBeenLastCalledWith(true)
    fireEvent.click(confirmButton())
    expect(onPose).toHaveBeenCalledOnce()
    expect(onPose).toHaveBeenLastCalledWith({ x: 0, y: 0, yaw: 1.570796 })
    expect(onPose.pending).toHaveBeenLastCalledWith(false)
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
  })

  it('refuses a click on an unknown or occupied cell and says why, as the server would', async () => {
    vi.mocked(loadMapImage).mockResolvedValue({ pixels: raster(255, [20, 10, 128], [24, 10, 0]) })
    const onPose = renderPicker({ initialPose: { x: null, y: null, yaw: null } })
    const svg = await findMap()
    clickAt(svg, 20.5, 10.5)
    expect(screen.getByRole('alert')).toHaveTextContent('Điểm nằm trên ô chưa biết (chưa được quét). Chọn một ô trắng.')
    clickAt(svg, 24.5, 10.5)
    expect(screen.getByRole('alert')).toHaveTextContent('Điểm nằm trên ô có vật cản. Chọn một ô trắng.')
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    expect(onPose.pending).not.toHaveBeenCalled()
    clickAt(svg, 10.5, 20.5)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).not.toBeNull()
    expect(onPose).not.toHaveBeenCalled()
  })

  it('refuses a click too close to an obstacle and marks the hover point before the click', async () => {
    vi.mocked(loadMapImage).mockResolvedValue({ pixels: raster(255, [24, 10, 0]) })
    renderPicker({ initialPose: { x: null, y: null, yaw: null }, clearanceMeters: 0.3 })
    const svg = await findMap()
    fireEvent.pointerMove(svg, pointerAt(svg, 21.5, 10.5))
    expect(screen.getByTestId('ghost-blocked')).toBeInTheDocument()
    expect(screen.getByText('Điểm quá sát vật cản (cần trống bán kính 0,30 m).')).toBeInTheDocument()
    clickAt(svg, 21.5, 10.5)
    expect(screen.getByRole('alert')).toHaveTextContent('Điểm quá sát vật cản (cần trống bán kính 0,30 m).')
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    fireEvent.pointerMove(svg, pointerAt(svg, 12.5, 20.5))
    expect(screen.queryByTestId('ghost-blocked')).not.toBeInTheDocument()
  })

  it('drops the temporary point on Esc and keeps the saved pose', async () => {
    const onPose = renderPicker()
    const svg = await findMap()
    clickAt(svg, 30, 20)
    clickAt(svg, 30, 10)
    fireEvent.keyDown(svg, { key: 'Escape' })
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    expect(onPose).not.toHaveBeenCalled()
    expect(onPose.pending).toHaveBeenLastCalledWith(false)
  })

  it('undoes a confirmed move with Hoàn tác or Ctrl+Z', async () => {
    const onPose = renderPicker({ initialPose: { x: 0, y: 0, yaw: 0 } })
    const svg = await findMap()
    clickAt(svg, 30, 20)
    clickAt(svg, 30, 10)
    fireEvent.keyDown(svg, { key: 'Enter' })
    expect(onPose).toHaveBeenLastCalledWith({ x: 0.5, y: -0.5, yaw: 1.570796 })
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }))
    expect(onPose).toHaveBeenLastCalledWith({ x: 0, y: 0, yaw: 0 })
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).not.toBeInTheDocument()

    clickAt(svg, 30, 20)
    clickAt(svg, 30, 10)
    fireEvent.click(confirmButton())
    fireEvent.keyDown(svg, { key: 'z', ctrlKey: true })
    expect(onPose).toHaveBeenLastCalledWith({ x: 0, y: 0, yaw: 0 })
  })

  it('drags the temporary point to move it and its arrow tip to turn it', async () => {
    const onPose = renderPicker({ initialPose: { x: null, y: null, yaw: null } })
    const svg = await findMap()
    clickAt(svg, 20, 10)
    clickAt(svg, 30, 10)
    const move = svg.querySelector('[data-handle="move"]')!
    fireEvent.pointerDown(move, pointerAt(svg, 20, 10))
    fireEvent.pointerMove(svg, pointerAt(svg, 24, 10))
    fireEvent.pointerUp(svg, pointerAt(svg, 24, 10))
    const turn = svg.querySelector('[data-handle="turn"]')!
    fireEvent.pointerDown(turn, pointerAt(svg, 26, 10))
    fireEvent.pointerMove(svg, pointerAt(svg, 24, 4))
    fireEvent.pointerUp(svg, pointerAt(svg, 24, 4))
    expect(onPose).not.toHaveBeenCalled()
    fireEvent.click(confirmButton())
    expect(onPose).toHaveBeenLastCalledWith({ x: 0.2, y: 0, yaw: 1.570796 })
  })

  it('places, moves, turns and confirms from the keyboard', async () => {
    const onPose = renderPicker({ initialPose: { x: null, y: null, yaw: null } })
    const svg = await findMap()
    fireEvent.keyDown(svg, { key: 'Enter' })
    fireEvent.keyDown(svg, { key: 'ArrowRight' })
    fireEvent.keyDown(svg, { key: 'e' })
    fireEvent.keyDown(svg, { key: 'Enter' })
    expect(onPose).toHaveBeenLastCalledWith({ x: 0.05, y: -0.25, yaw: -0.087266 })
  })

  it('draws the required free radius and warns before submit when an obstacle is inside it', async () => {
    const pixels = new Uint8ClampedArray(map.width * map.height * 4).fill(255)
    vi.mocked(loadMapImage).mockResolvedValue({ pixels })
    const { unmount } = render(<PoiPosePicker map={map} pose={{ x: 0, y: 0, yaw: 0 }} editable onPoseChange={() => {}} clearanceMeters={0.3} />)
    const circle = await screen.findByTestId('clearance-circle')
    expect(circle).toHaveAttribute('r', String(0.3 / map.resolution))
    expect(screen.getByRole('status')).toHaveTextContent(/^Ô trống trên bản đồ/)
    unmount()

    const cell = (Math.round((map.height - 1) - 1 / map.resolution) * map.width + Math.round(1.1 / map.resolution)) * 4
    pixels.fill(0, cell, cell + 3)
    render(<PoiPosePicker map={map} pose={{ x: 0, y: 0, yaw: 0 }} editable onPoseChange={() => {}} clearanceMeters={0.3} />)
    await screen.findByTestId('clearance-circle')
    expect(screen.getByRole('status')).toHaveTextContent('Điểm quá sát vật cản (cần trống bán kính 0,30 m).')
  })

  it('on the POI form, refuses a position inside the circle of another POI and places one outside it (ADR-0084)', async () => {
    const onPose = vi.fn()
    const landmarks = [{ x: 0.5, y: 0, label: '1', name: 'Sảnh' }]
    const { rerender } = render(<PoiPosePicker map={map} pose={{ x: null, y: null, yaw: null }} editable onPoseChange={onPose}
      landmarks={landmarks} landmarkRadiusMeters={1} blockInsideLandmarks />)
    const svg = await findMap()
    clickAt(svg, 20, 10)
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Điểm quá gần POI "Sảnh" (cách 0,50 m). Các POI trên cùng bản đồ phải cách nhau ít nhất 1,00 m.')

    rerender(<PoiPosePicker map={map} pose={{ x: null, y: null, yaw: null }} editable onPoseChange={onPose}
      landmarks={landmarks} landmarkRadiusMeters={0.5} blockInsideLandmarks />)
    clickAt(svg, 20, 10)
    clickAt(svg, 30, 10)
    fireEvent.click(confirmButton())
    expect(onPose).toHaveBeenLastCalledWith({ x: 0, y: 0, yaw: 0 })
  })

  it('on a route screen, the stop circles do not block a click', async () => {
    const onPose = vi.fn()
    render(<PoiPosePicker map={map} pose={{ x: null, y: null, yaw: null }} editable onPoseChange={onPose}
      placing="điểm bắt đầu" landmarks={[{ x: 0.5, y: 0, label: '1', name: 'Sảnh' }]} landmarkRadiusMeters={1} />)
    const svg = await findMap()
    clickAt(svg, 20, 10)
    clickAt(svg, 30, 10)
    fireEvent.click(confirmButton())
    expect(onPose).toHaveBeenLastCalledWith({ x: 0, y: 0, yaw: 0 })
  })

  it('on a Staff route screen, draws the stops with their spacing, prompts for what it places and folds the radians away', async () => {
    render(<PoiPosePicker map={map} pose={{ x: 0, y: 0, yaw: Math.PI / 2 }} editable onPoseChange={() => {}}
      placing="điểm kết thúc" landmarks={[{ x: 1, y: 0, label: '1', name: 'Sảnh' }]} landmarkRadiusMeters={1.5} />)
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    const stop = svg.querySelector('[aria-label="1. Sảnh"]')!
    expect(stop.querySelector('circle')).toHaveAttribute('r', String(1.5 / map.resolution))
    expect(screen.getByText('Bấm vào bản đồ để đặt điểm kết thúc.')).toBeInTheDocument()
    expect(screen.getByText('90°')).toBeInTheDocument()
    expect(screen.getByText('Chi tiết kỹ thuật').closest('details')).not.toHaveAttribute('open')
    expect(screen.queryByText(/Độ phân giải bản đồ: /, { selector: 'p.text-xs' })).not.toBeInTheDocument()
  })

  it('keeps the POI wording and inline technical values without the Staff route options', async () => {
    renderPicker()
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    expect(screen.getByText('Yaw 0 = +X, chiều dương quay về +Y')).toBeInTheDocument()
    expect(screen.queryByText('Chi tiết kỹ thuật')).not.toBeInTheDocument()
  })

  it('shows no circle when the screen has no required radius', async () => {
    renderPicker()
    await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    expect(screen.queryByTestId('clearance-circle')).not.toBeInTheDocument()
  })

  it('keeps locked pose unchanged while allowing view controls', async () => {
    const onPose = renderPicker({ editable: false })
    const svg = await findMap()
    expect(screen.getByText('Vị trí đã khóa, chỉ xem và di chuyển bản đồ.')).toBeInTheDocument()
    clickAt(svg, 30, 20)
    fireEvent.keyDown(svg, { key: 'Enter' })
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Thao tác điểm tạm' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    fireEvent.pointerDown(svg, { clientX: 500, clientY: 260, button: 0, pointerId: 1 })
    fireEvent.pointerMove(svg, { clientX: 528, clientY: 260, pointerId: 1 })
    fireEvent.pointerUp(svg, { pointerId: 1 })
    expect(onPose).not.toHaveBeenCalled()
    expect(svg.getAttribute('viewBox')).not.toBe('0 0 40 30')
  })

  it.each([[0, 0], [Math.PI / 2, -90], [-Math.PI / 2, 90], [Math.PI, -180]])('draws ROS yaw %s with SVG rotation %s', async (yaw, rotation) => {
    renderPicker({ initialPose: { x: 0, y: 0, yaw } })
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    expect(svg.querySelector('[aria-label="Pose POI"] > g')).toHaveAttribute('transform', `rotate(${rotation})`)
  })

  it('rejects blank margins and coincident heading clicks, and previews the heading without saving it', async () => {
    const onPose = renderPicker()
    const svg = await findMap()
    clickAt(svg, 20, 10)
    clickAt(svg, 20, 10)
    expect(screen.getByRole('alert')).toHaveTextContent('Chọn hướng cách điểm POI')
    fireEvent.pointerMove(svg, pointerAt(svg, 30, 10))
    expect(svg.querySelector('[aria-label="Điểm tạm"] g')).toHaveAttribute('transform', 'rotate(0)')
    fireEvent.keyDown(svg, { key: 'Enter' })
    expect(screen.getByRole('alert')).toHaveTextContent('Chọn hướng robot nhìn trước khi xác nhận')
    fireEvent.keyDown(svg, { key: 'Escape' })
    clickAt(svg, -10, 10)
    expect(screen.getByRole('alert')).toHaveTextContent('bên trong bản đồ')
    clickAt(svg, -0.0001, 10)
    expect(svg.querySelector('[aria-label="Điểm tạm"]')).toBeNull()
    expect(onPose).not.toHaveBeenCalled()
  })

  it('keeps warning about a saved pose on an occupied cell, which the server still accepts when it is kept', async () => {
    const pixels = new Uint8ClampedArray(map.width * map.height * 4)
    for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255
    vi.mocked(loadMapImage).mockResolvedValue({ pixels })
    renderPicker()
    expect(await screen.findByText(/Điểm nằm trên ô có vật cản/)).toBeInTheDocument()
  })

  it('reports image failure with a retry and never enables map interaction on failure', async () => {
    vi.mocked(loadMapImage).mockRejectedValueOnce(new Error('wrong dimensions')).mockResolvedValue({ pixels: null })
    renderPicker({ initialPose: { x: 500, y: 500, yaw: 0 } })
    expect(await screen.findByText(/Không tải được ảnh đúng kích thước/)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Bản đồ occupancy ROS' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại bản đồ' }))
    const svg = await screen.findByRole('group', { name: 'Bản đồ occupancy ROS' })
    expect(svg.querySelector('[aria-label="Pose POI"]')).toBeNull()
    expect(screen.getByText(/Pose nằm ngoài phạm vi bản đồ/)).toBeInTheDocument()
  })
})
