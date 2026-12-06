import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TourDetails } from '../../../administration/tours/types'
import { installSvgLayout, pointerAt } from '../../../administration/pois/map/picker-test-support'
import { fleetKey, type FleetRobot, type FleetSnapshot } from '../fleet-telemetry'
import { LiveMiniMap } from './LiveMiniMap'

vi.mock('../../../administration/pois/map/use-map-raster', () => ({
  useMapRaster: () => ({ map: { width: 200, height: 200, resolution: 0.05, origin: [0, 0, 0], imageUrl: 'map.png' }, error: null, retry: () => {} }),
}))

const robot = (patch: Partial<FleetRobot> = {}): FleetRobot => ({
  id: 'amr_01', name: 'AMR 01', connectionState: 'Live', batteryPercent: 80, lastSeenAt: new Date().toISOString(),
  telemetryAgeSeconds: 0, source: 'Physical', pose: { x: 2, y: 3, yaw: Math.PI / 2, capturedAt: new Date().toISOString() },
  poseAgeSeconds: 0.5, localized: true, motionReady: true, syncFresh: true, poseFresh: true, executionStatus: 'NAVIGATING',
  mapKey: 'map2-v2', frameId: 'map', legId: null, faultCode: null, needsCheck: false, ...patch,
})

const detail = {
  tour: { id: 'tour-1', name: 'Tour sáng', state: 'RUNNING' },
  reservation: { robotCode: 'amr_01' },
  execution: { currentRevisionStopId: null, currentStep: 'DWELLING', operationalStatus: 'NORMAL', assistanceReason: null, command: null },
  routeRevision: { revisionId: 'rev', mapVersionId: 'mv', mapKey: 'map2-v2', startX: 0, startY: 0, endMode: 'LAST_POI', endX: null, endY: null, stops: [
    { id: 'stop-1', stopOrder: 1, name: 'Sảnh', poiRevisionId: 'p1', x: 1, y: 1, yaw: 0, dwellSeconds: 30 },
  ] },
} as unknown as TourDetails

function renderMap(robots: FleetRobot[], twinLink?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData<FleetSnapshot>(fleetKey, { robots, receivedAt: Date.now() })
  return render(<QueryClientProvider client={client}><MemoryRouter><LiveMiniMap detail={detail} twinLink={twinLink} /></MemoryRouter></QueryClientProvider>)
}

describe('live mini map robot', () => {
  it('draws the robot as a robot at its reported place and heading', () => {
    renderMap([robot()])
    const mark = screen.getByTestId('robot-mark')
    // (2, 3) m on a 0.05 m grid 200 cells high: u = 40, v = 200 - 60.
    expect(mark).toHaveAttribute('transform', 'translate(40 140)')
    expect(mark).toHaveAttribute('opacity', '1')
    // Facing +y in ROS is facing up on the image.
    expect(mark.querySelector('g')).toHaveAttribute('transform', 'rotate(-90)')
    expect(mark.querySelector('svg')).toBeInTheDocument()
  })


  it('draws the robot at its real length, not a mark bigger than the corridor', () => {
    renderMap([robot()])
    // 0.8 m on a 0.05 m grid is 16 cells; the smallest mark stays shorter, so the robot is not blown up past its corridor.
    const body = [...screen.getByTestId('robot-mark').querySelectorAll('rect')].find(rect => rect.getAttribute('fill') !== '#1e293b')
    expect(body).toHaveAttribute('width', '16')
  })

  it('fades the robot while its pose is old', () => {
    renderMap([robot({ poseFresh: false })])
    expect(screen.getByTestId('robot-mark')).toHaveAttribute('opacity', '0.45')
  })

  it('draws no robot without a pose', () => {
    renderMap([robot({ pose: null })])
    expect(screen.queryByTestId('robot-mark')).not.toBeInTheDocument()
  })


  it('zooms in and back to the route frame without leaving the page', () => {
    renderMap([robot()])
    const map = screen.getByRole('img', { name: /Bản đồ nhỏ tuyến/ })
    // A drag or a zoom button on the map must not open the Digital Twin, so the map is not inside a link.
    expect(map.closest('a')).toBeNull()
    const framed = map.getAttribute('viewBox')
    const rows = (box: string | null) => Number(box?.split(' ')[3])
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    expect(rows(map.getAttribute('viewBox'))).toBeLessThan(rows(framed))
    // The robot keeps its real size on the zoomed map, larger than the minimum mark.
    const body = [...screen.getByTestId('robot-mark').querySelectorAll('rect')].find(rect => rect.getAttribute('fill') !== '#1e293b')
    expect(body).toHaveAttribute('width', '16')
    fireEvent.click(screen.getByRole('button', { name: 'Về khung ban đầu' }))
    expect(map).toHaveAttribute('viewBox', framed)
  })
})

describe('live mini map zoom', () => {
  let restore = () => {}
  beforeEach(() => { restore = installSvgLayout() })
  afterEach(() => restore())

  it('zooms with the wheel and the buttons, and goes back to the whole route', () => {
    renderMap([robot()])
    const map = screen.getByRole('img', { name: /Cuộn chuột để phóng to/ })
    const fitted = map.getAttribute('viewBox')
    fireEvent.wheel(map, { ...pointerAt(map as unknown as SVGSVGElement, 40, 140), deltaY: -100 })
    expect(map.getAttribute('viewBox')).not.toBe(fitted)
    fireEvent.click(screen.getByRole('button', { name: 'Về khung ban đầu' }))
    expect(map.getAttribute('viewBox')).toBe(fitted)
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }))
    expect(map.getAttribute('viewBox')).not.toBe(fitted)
  })

  it('keeps the map out of the Digital Twin link so dragging does not open it', () => {
    renderMap([robot()])
    expect(screen.getByRole('img', { name: /Cuộn chuột/ }).closest('a')).toBeNull()
    expect(screen.getByRole('link', { name: 'Mở Digital Twin' })).toHaveAttribute('href', '/staff/digital-twin?robot=amr_01')
  })

  it('leaves the Digital Twin link to a page that has its own', () => {
    renderMap([robot()], false)
    expect(screen.queryByRole('link', { name: 'Mở Digital Twin' })).not.toBeInTheDocument()
  })
})
