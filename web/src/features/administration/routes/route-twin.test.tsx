import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TwinSceneProps } from '../../digital-twin/TwinScene'
import { routeTwin, type RouteShape } from './route-twin'
import { RouteTwinButton } from './RouteTwinDialog'

// jsdom has no WebGL: the scene reports what it was asked to draw.
vi.mock('../../digital-twin/TwinScene', () => ({
  default: (props: TwinSceneProps) => <div data-testid="twin-scene" data-model={props.modelKey} data-stops={props.route?.stops.map(stop => stop.name).join('|')} data-names={String(props.showLabels)} />,
}))
// An uploaded model never finishes downloading here, so its dialog stays loading.
vi.mock('../../digital-twin/uploaded-model-loader', () => ({ loadUploadedModel: () => new Promise(() => undefined) }))

const stop = (stopOrder: number, name: string, x: number) => ({
  poiRevisionId: `poi-${stopOrder}`, sourcePoiVerificationRecordId: 'check', stopOrder, dwellSeconds: 30, headSteps: [], name, x, y: 1, yaw: 0, cameraPreset: 'FRONT',
})
const route = (overrides: Partial<RouteShape> = {}): RouteShape => ({
  name: 'Tuyến sảnh', mapKey: 'betea-v1', endMode: 'LAST_POI', endX: null, endY: null,
  stops: [stop(2, 'Quầy cà phê', 4), stop(1, 'Sảnh', 2)], ...overrides,
})
const model = { url: 'https://cdn.example/model.glb', theta: 0, scale: 1, x0: 0, y0: 0 }

function renderButton(value: RouteShape, withModel: typeof model | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><RouteTwinButton route={value} model={withModel} /></QueryClientProvider>)
}

describe('Staff route 3D view', () => {
  it('draws the stops in route order, nothing targeted, with no flag over the last stop', () => {
    const twin = routeTwin(route(), { transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, calibrated: true, robotScale: 0.5 })
    expect(twin.stops.map(item => item.name)).toEqual(['Sảnh', 'Quầy cà phê'])
    expect(twin.stops.every(item => item.status === 'Upcoming')).toBe(true)
    expect(twin).toMatchObject({ targetIndex: null, heading: 'none', markerScale: 0.5 })
    expect(twin.endPoint).toBeUndefined()
  })

  it('flags the route end pose when it has one', () => {
    const twin = routeTwin(route({ endMode: 'POSE', endX: 9, endY: 8 }), { transform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, calibrated: true })
    expect(twin.endPoint?.position).toEqual({ x: 9, y: 8 })
  })

  it('opens the route on the map model fitted by hand, and closes', async () => {
    renderButton(route(), null)
    fireEvent.click(screen.getByRole('button', { name: 'Xem 3D' }))
    const dialog = screen.getByRole('dialog', { name: 'Xem tuyến trên bản đồ 3D' })
    const scene = await within(dialog).findByTestId('twin-scene')
    expect(scene).toHaveAttribute('data-model', 'fpt-beta')
    expect(scene).toHaveAttribute('data-stops', 'Sảnh|Quầy cà phê')
    expect(scene).toHaveAttribute('data-names', 'true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ẩn tên điểm dừng' }))
    expect(within(dialog).getByTestId('twin-scene')).toHaveAttribute('data-names', 'false')
    expect(within(dialog).getByRole('button', { name: 'Hiện tên điểm dừng' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Đóng' }).at(-1)!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('loads the uploaded model of a map without a hand-fitted one', async () => {
    renderButton(route({ mapKey: 'campus_v1' }), model)
    fireEvent.click(screen.getByRole('button', { name: 'Xem 3D' }))
    expect(within(screen.getByRole('dialog')).getByText('Đang tải bản đồ 3D…')).toBeInTheDocument()
  })

  it('offers no 3D view for a map with neither', () => {
    renderButton(route({ mapKey: 'campus_v1' }), null)
    expect(screen.queryByRole('button', { name: 'Xem 3D' })).not.toBeInTheDocument()
  })
})
