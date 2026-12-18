import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import type { TechnicalActionItem } from './api/diagnostics-api'
import { TechnicalBell } from './TechnicalBell'

const mapItem = (waiting: number): TechnicalActionItem => ({ type: 'MAP_WITHOUT_ROBOT', severity: 'INFO', title: 'Bản đồ Betea · betea · phiên bản 1 chưa có robot',
  description: `Betea · betea · phiên bản 1: ${waiting} POI/tuyến đang chờ nhưng chưa robot nào gán bản đồ này.`, targetId: 'map-1', linkUrl: '/technical/maps?map=map-1' })
const poiItem = (now: number, waiting = 5): TechnicalActionItem => ({ type: 'POI_QUEUE', severity: 'INFO', title: `${now} POI đang chờ kiểm chứng kỹ thuật`,
  description: `${now} POI có thể kiểm ngay; ${waiting} POI khác đang chờ robot (xem mục bản đồ chưa có robot).`, targetId: null, linkUrl: '/technical/pois' })
const heldItem = (tour: string): TechnicalActionItem => ({ type: 'HELD_ROBOT', severity: 'WARNING', title: 'Robot amr_01 đang chờ kiểm tra tại chỗ',
  description: `Robot bị giữ sau Tour ${tour}.`, targetId: 'robot-1', linkUrl: '/technical/robots?robot=robot-1' })

let work: TechnicalActionItem[] = []
let client: QueryClient

function Address() {
  const { pathname, search } = useLocation()
  return <p data-testid="address">{pathname + search}</p>
}

/** A fresh page load: nothing is left but what the browser keeps. */
function load(userId = 'tech-1') {
  cleanup()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  useAuthStore.getState().setAuth('token', { userId, username: userId, role: 'TechnicalStaff' })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/technical']}><TechnicalBell /><Address /></MemoryRouter></QueryClientProvider>)
}
async function reread(next: TechnicalActionItem[]) {
  work = next
  await act(() => client.refetchQueries({ queryKey: ['technical', 'dashboard'] }))
}
const bell = (count: number) => screen.findByRole('button', { name: count ? `Thông báo, ${count} việc đang chờ` : 'Thông báo' })
const panel = () => within(screen.getByRole('region', { name: 'Bảng thông báo' }))
async function view(count: number, name: RegExp) {
  fireEvent.click(await bell(count))
  fireEvent.click(panel().getByRole('link', { name }))
}

beforeEach(() => {
  localStorage.clear()
  work = [mapItem(2), poiItem(4)]
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { actionItems: work, robots: [] } }), { status: 200 })))
})
afterEach(() => { useAuthStore.getState().logout(); vi.unstubAllGlobals() })

describe('TechnicalBell', () => {
  it('opens the work, takes only that item off the bell, and keeps it off after a reload', async () => {
    load()
    await view(2, /Bản đồ Betea/)
    expect(screen.getByTestId('address')).toHaveTextContent('/technical/maps?map=map-1')
    fireEvent.click(await bell(1))
    expect(panel().queryByText(/Bản đồ Betea/)).not.toBeInTheDocument()
    expect(panel().getByText(/4 POI đang chờ/)).toBeInTheDocument()

    load()
    fireEvent.click(await bell(1))
    expect(panel().queryByText(/Bản đồ Betea/)).not.toBeInTheDocument()
  })

  it('keeps an item that was only listed, not opened', async () => {
    load()
    fireEvent.click(await bell(2))
    load()
    expect(await bell(2)).toBeInTheDocument()
  })

  it('remembers per account', async () => {
    load('tech-1')
    await view(2, /Bản đồ Betea/)
    load('tech-2')
    expect(await bell(2)).toBeInTheDocument()
    load('tech-1')
    expect(await bell(1)).toBeInTheDocument()
  })

  it('says everything was viewed, not that nothing waits, and leads to the Dashboard', async () => {
    work = [mapItem(2)]
    load()
    await view(1, /Bản đồ Betea/)
    fireEvent.click(await bell(0))
    expect(panel().getByText('Đã xem hết. Còn 1 việc đang chờ xử lý.')).toBeInTheDocument()
    expect(panel().getByRole('link', { name: 'Xem tất cả việc ở Tổng quan' })).toHaveAttribute('href', '/technical')

    await reread([])
    expect(await panel().findByText('Không có việc đang chờ.')).toBeInTheDocument()
    expect(panel().queryByRole('link')).not.toBeInTheDocument()
  })

  it('stays quiet when a queue gets shorter and shows it again when something is added', async () => {
    work = [poiItem(4)]
    load()
    await view(1, /4 POI/)
    await reread([poiItem(3, 6)])
    expect(await bell(0)).toBeInTheDocument()
    // Back to 4 after going down to 3: one POI is new.
    await reread([poiItem(4)])
    expect(await bell(1)).toBeInTheDocument()
  })

  it('shows a map again when more POIs or routes wait for it', async () => {
    work = [mapItem(2)]
    load()
    await view(1, /Bản đồ Betea/)
    await reread([mapItem(3)])
    expect(await bell(1)).toBeInTheDocument()
  })

  it('shows work again when its text changes, or when it was done and came back', async () => {
    work = [heldItem('A')]
    load()
    await view(1, /amr_01/)
    expect(await bell(0)).toBeInTheDocument()
    await reread([heldItem('B')])
    await view(1, /amr_01/)
    // Already on the robot page, so the panel stayed open.
    expect(await bell(0)).toBeInTheDocument()
    await reread([])
    expect(await panel().findByText('Không có việc đang chờ.')).toBeInTheDocument()
    await reread([heldItem('B')])
    expect(await bell(1)).toBeInTheDocument()
  })
})
