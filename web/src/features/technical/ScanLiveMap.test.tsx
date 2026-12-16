import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { MappingSessionView } from './api/mapping-sessions'
import { ScanLiveMap } from './ScanLiveMap'

/** A 400×100 grey picture with a 200×20 scanned strip in the middle (a long corridor). */
function corridorPixels() {
  const width = 400, height = 100
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) {
    const grey = u >= 100 && u < 300 && v >= 40 && v < 60 ? 254 : 205
    pixels.set([grey, grey, grey, 255], (v * width + u) * 4)
  }
  return pixels
}

const session = (overrides: Partial<MappingSessionView> = {}): MappingSessionView => ({
  id: 'scan-1', robotId: 'robot-5', robotCode: 'amr_05', robotDisplayName: 'Robot 5', areaKey: 'hanh-lang', areaName: 'Hành lang', state: 'RUNNING', endReason: null,
  startedAt: '2026-12-09T03:00:00Z', startedByUserId: 'tech-1', startedByName: 'Thành', endedAt: null, lastPreviewAt: '2026-12-09T03:01:00Z', firstPreviewAt: '2026-12-09T03:00:10Z',
  endNote: null, resultMapVersionId: null, resultVersionNumber: null, robotMapRunning: true, rowVersion: 'AAAA', resolution: 0.05,
  // The robot at 7.5 m, 2.5 m: pixel (150, 50) on the 400×100 picture whose origin is the map's (0, 0).
  robotPose: { x: 7.5, y: 2.5, yaw: 0 },
  previewImage: { width: 400, height: 100, capturedAt: '2026-12-09T03:01:00Z', gridWidth: 400, gridHeight: 100, originX: 0, originY: 0, cellsPerPixel: 1 },
  ...overrides,
})

const viewBox = () => screen.getByRole('img', { name: 'Bản đồ đang dựng' }).getAttribute('viewBox')!.split(' ').map(Number)

describe('the map being built', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:scan')
    URL.revokeObjectURL = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 400, height: 100, close() {} })))
    const pixels = corridorPixels()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {}, getImageData: () => ({ data: pixels }) } as unknown as CanvasRenderingContext2D)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const show = () => render(<ScanLiveMap session={session()} blob={new Blob(['png'])} label="Bản đồ đang dựng" dimmed={false} showRobot />)

  it('crops to the scanned corridor, in a frame of its shape, leaving the unknown grey out', async () => {
    show()
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải ảnh')
    const map = await screen.findByRole('img', { name: 'Bản đồ đang dựng' })
    // The strip 100–300 × 40–60 with 8 pixels around it (and at least 48 tall), not the whole 400×100 picture.
    expect(viewBox()).toEqual([92, 26, 216, 48])
    expect((map.parentElement!.parentElement as HTMLElement).style.getPropertyValue('--scan-map-aspect')).toBe('216 / 48')
    expect(map.querySelector('image')).toHaveAttribute('href', 'blob:scan')
    // The robot at its real size: 0.8 m long at 5 cm a pixel is 16 pixels of the picture, not a fixed screen size.
    const body = [...screen.getByTestId('robot-mark').querySelectorAll('rect')].find(rect => rect.getAttribute('fill') === '#1d4ed8')
    expect(Number(body?.getAttribute('width'))).toBeCloseTo(16)
    expect(Number(body?.getAttribute('height'))).toBeCloseTo(16 * 0.56 / 0.8)
  })

  it('"Theo robot" zooms onto the robot, and "Vừa khung" goes back to the whole scanned part', async () => {
    show()
    await screen.findByRole('img', { name: 'Bản đồ đang dựng' })
    const follow = screen.getByRole('button', { name: 'Theo robot' })
    const fit = screen.getByRole('button', { name: 'Vừa khung' })
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    expect(fit).toBeDisabled()

    fireEvent.click(follow)
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    const [x, y, width, height] = viewBox()
    expect(width).toBeLessThan(216)
    expect(x + width / 2).toBeCloseTo(150)
    expect(y + height / 2).toBeCloseTo(50)

    // Zooming keeps following; "Vừa khung" stops it and shows the whole corridor again.
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(fit).toBeEnabled())
    fireEvent.click(fit)
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    expect(viewBox()).toEqual([92, 26, 216, 48])
  })

  it('cannot follow before the robot has a position', async () => {
    render(<ScanLiveMap session={session({ robotPose: null })} blob={new Blob(['png'])} label="Bản đồ đang dựng" dimmed={false} showRobot />)
    await screen.findByRole('img', { name: 'Bản đồ đang dựng' })
    expect(screen.getByRole('button', { name: 'Theo robot' })).toBeDisabled()
    expect(screen.queryByTestId('robot-pose')).not.toBeInTheDocument()
  })
})
