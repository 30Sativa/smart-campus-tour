import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DeploymentCheckForm } from './DeploymentCheckForm'
import { headingTip } from './initial-pose'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'

vi.mock('../maps/raster/use-map-raster', () => ({
  useMapRaster: () => ({
    map: { imageUrl: 'data:image/png;base64,AA==', width: 200, height: 160, resolution: 0.05, origin: [0, 0, 0], pixels: null },
    error: null,
    retry: () => {},
  }),
}))

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, message: 'OK', data, errors: null }), {
  status: 200, headers: { 'Content-Type': 'application/json' },
})

const map = {
  id: 'map-1', areaKey: 'phong-127', areaName: 'Phòng 127', versionNumber: 1, mapKey: 'phong-127-v1', packageFileName: 'p.zip',
  packageSha256: 'ab'.repeat(32), imageWidth: 200, imageHeight: 160, resolution: 0.05, originX: 0, originY: 0, originYaw: 0, frameId: 'map',
} as MapVersion

const robot = {
  id: 'robot-2', robotCode: 'amr_02', displayName: 'AMR 02', connectionStatus: 'CONNECTED', firstAcceptedSyncAt: '2026-12-16T11:00:00Z',
  lastSyncReceivedAt: '2026-12-16T12:00:00Z', assignedMapVersionId: 'map-1', assignedMapKey: 'phong-127-v1', navActive: true,
} as PhysicalRobotOption

let sent: string[]
let robotPose: { x: number; y: number; yaw: number; capturedAt: string } | null
let refusePose: boolean

beforeEach(() => {
  sent = []
  robotPose = null
  refusePose = false
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path.endsWith('/initial-pose')) {
      sent.push(String(init?.body))
      if (refusePose) return new Response(JSON.stringify({ success: false, message: 'Robot đang bận.', data: null, errors: null }), {
        status: 409, headers: { 'Content-Type': 'application/json' },
      })
      return ok({ commandId: 'c1' })
    }
    if (path.endsWith('/diagnostics')) return ok({ robotCode: 'amr_02', assignedMapKey: 'phong-127-v1', telemetryFresh: true, pose: robotPose })
    return ok([])
  }))
  // One screen pixel is one image pixel, from the same corner.
  Object.defineProperty(SVGElement.prototype, 'getScreenCTM', { configurable: true, value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }) })
})

function openPicker() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter><DeploymentCheckForm robot={robot} map={map} onDone={() => {}} onCancel={() => {}} /></MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Đặt vị trí ban đầu' }))
}

const at = (clientX: number, clientY: number) => ({ clientX, clientY, button: 0, pointerId: 1 })
const layer = () => screen.getByTestId('initial-pose-hit-layer')
const press = (x: number, y: number) => { fireEvent.pointerDown(layer(), at(x, y)); fireEvent.pointerUp(layer(), at(x, y)) }
const confirm = () => screen.getByRole('button', { name: 'Xác nhận vị trí' })

describe('choosing the initial pose', () => {
  it('sends nothing for a click without a heading, and only sends after the confirmation', async () => {
    openPicker()
    press(40, 60)
    expect(screen.getByTestId('initial-pose-marker')).toBeInTheDocument()
    expect(screen.queryByTestId('initial-pose-arrow')).not.toBeInTheDocument()
    expect(confirm()).toBeDisabled()
    expect(sent).toEqual([])

    // A second press towards the top of the map turns the robot's nose there.
    press(40, 20)
    expect(screen.getByTestId('initial-pose-arrow')).toBeInTheDocument()
    expect(sent).toEqual([])
    fireEvent.click(confirm())
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(JSON.parse(sent[0])).toEqual({ x: 2, y: 5, yawDeg: 90 })
    // The arrow stays until the robot reports where it is.
    await screen.findAllByText('Đã gửi vị trí, chờ robot báo về…')
    expect(screen.getByTestId('initial-pose-arrow')).toBeInTheDocument()
  })

  it('takes place and heading from one drag, lets a later press turn the arrow, and starts over on request', async () => {
    openPicker()
    fireEvent.pointerDown(layer(), at(40, 60))
    fireEvent.pointerMove(layer(), at(100, 60))
    fireEvent.pointerUp(layer(), at(100, 60))
    expect(confirm()).toBeEnabled()

    press(40, 120)
    fireEvent.click(confirm())
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(JSON.parse(sent[0])).toEqual({ x: 2, y: 5, yawDeg: -90 })
  })

  it('starts over with Chọn lại', () => {
    openPicker()
    press(40, 60)
    press(100, 60)
    fireEvent.click(screen.getByRole('button', { name: 'Chọn lại' }))
    expect(screen.queryByTestId('initial-pose-marker')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xác nhận vị trí' })).not.toBeInTheDocument()
  })

  it('keeps the chosen arrow for another try when the server refuses', async () => {
    refusePose = true
    openPicker()
    press(40, 60)
    press(100, 60)
    fireEvent.click(confirm())
    await screen.findAllByRole('alert')
    expect(screen.getByTestId('initial-pose-arrow')).toBeInTheDocument()
    await waitFor(() => expect(confirm()).toBeEnabled())
  })

  it('shows the reported pose within about a second of sending it', async () => {
    openPicker()
    press(40, 60)
    press(100, 60)
    fireEvent.click(confirm())
    await waitFor(() => expect(sent).toHaveLength(1))
    robotPose = { x: 2, y: 5, yaw: 0, capturedAt: '2026-12-16T12:00:05Z' }
    expect(await screen.findByTestId('deployment-robot-heading', {}, { timeout: 2500 })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('initial-pose-marker')).not.toBeInTheDocument())
  })

  it('does not read a shaky click as a heading, at any zoom', () => {
    expect(headingTip({ u: 10, v: 10 }, { u: 14, v: 12 }, 1)).toBeNull()
    expect(headingTip({ u: 10, v: 10 }, { u: 14, v: 12 }, 0.2)).toEqual({ u: 14, v: 12 })
  })
})
