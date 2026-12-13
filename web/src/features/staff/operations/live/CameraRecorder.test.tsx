import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../../api/client'
import type { TourDetails, TourSummary } from '../../../administration/tours/types'
import { CameraRecorder } from './CameraRecorder'
import { FakeRecorder, installRecordingFakes, liveVideo, removeRecordingFakes } from './recorder-test-support'

const api = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), update: vi.fn(), upload: vi.fn() }))
vi.mock('../../../administration/tours/api/tours', () => ({ toursApi: { list: api.list, get: api.get, update: api.update } }))
vi.mock('../../../administration/tours/api/fallback-video', async original => ({
  ...await original<typeof import('../../../administration/tours/api/fallback-video')>(), uploadFallbackVideo: api.upload }))

const STORED = 'https://res.cloudinary.com/demo-cloud/video/authenticated/smartcampus/tours/fallback/0123456789abcdef0123456789abcdef.webm'

function summary(id: string, name: string, routeId = 'route-1', scheduledStartAt = '2026-12-09T02:00:00Z'): TourSummary {
  return { id, name, description: `Mô tả ${name}`, routeId, routeName: 'Tuyến tầng 6', activeRouteId: routeId, scheduledStartAt, state: 'SCHEDULED',
    createdByUserId: 'u', createdAt: '2026-11-01T00:00:00Z', updatedAt: null, rowVersion: `rv-${id}`, registrationCount: 0, invitationCount: 0, routeRevisionId: 'rev-1' }
}

function details(tour: TourSummary, canEditMetadata = true): TourDetails {
  return { tour, permissions: { canEditMetadata, canChangeScheduleAndRoute: canEditMetadata, canCancel: true }, fallbackVideoUrl: null } as unknown as TourDetails
}

const RUNNING = details({ ...summary('tour-1', 'Tour đang chạy'), state: 'RUNNING' }, false)

function renderRecorder(video: HTMLVideoElement | null, onHoldingChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter>
    <CameraRecorder detail={RUNNING} video={video} onHoldingChange={onHoldingChange} />
  </MemoryRouter></QueryClientProvider>)
  return onHoldingChange
}

async function recordAndStop() {
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu ghi' }))
  expect(screen.getByText('Đang ghi')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Dừng ghi' }))
  expect(await screen.findByLabelText('Xem lại bản ghi camera')).toHaveAttribute('src', 'blob:recording-1')
}

beforeEach(() => {
  installRecordingFakes()
  api.list.mockResolvedValue({ data: [summary('tour-2', 'Tour thứ Tư'), summary('tour-3', 'Tour tuyến khác', 'route-9'), RUNNING.tour],
    pagination: { page: 1, pageSize: 100, totalItems: 3, totalPages: 1 } })
  api.get.mockImplementation(async (id: string) => details(summary(id, 'Tour thứ Tư')))
  api.update.mockResolvedValue({})
  api.upload.mockImplementation(async (_file: File, onProgress: (percent: number) => void) => { onProgress(100); return STORED })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  removeRecordingFakes()
  Object.values(api).forEach(mock => mock.mockReset())
})

describe('CameraRecorder (ADR-0080)', () => {
  it('cannot start without a picture from the camera', () => {
    renderRecorder(null)
    expect(screen.getByRole('button', { name: 'Bắt đầu ghi' })).toBeDisabled()
    expect(screen.getByText('Chưa có hình từ camera nên chưa ghi được.')).toBeInTheDocument()
  })

  it('records, plays it back and saves it as the fallback video of a later Tour on the same route only', async () => {
    const holding = renderRecorder(liveVideo())
    await recordAndStop()
    expect(FakeRecorder.last.options.mimeType).toBe('video/webm;codecs=vp9,opus')
    await waitFor(() => expect(holding).toHaveBeenLastCalledWith(true))
    expect(api.list).toHaveBeenCalledWith(expect.objectContaining({ state: 'SCHEDULED', sort: 'scheduledStartAt' }))

    // Only the other SCHEDULED Tour of this route is offered, not this Tour nor another route's.
    const choice = await screen.findByRole('radio', { name: /Tour thứ Tư/ })
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    const save = screen.getByRole('button', { name: 'Lưu làm video dự phòng' })
    expect(save).toBeDisabled()
    fireEvent.click(choice)
    fireEvent.click(save)

    expect(await screen.findByText('Đã lưu làm video dự phòng cho “Tour thứ Tư”.')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('tour-2')
    const file = api.upload.mock.calls[0][0] as File
    expect(file.name).toBe('ghi-hinh-tour-1.webm')
    expect(file.type).toBe('video/webm')
    // Only the video changes, and without marks: they belonged to the old video.
    expect(api.update).toHaveBeenCalledWith('tour-2', { requestId: expect.any(String), expectedRowVersion: 'rv-tour-2', expectedRouteVersion: null,
      configuration: { name: 'Tour thứ Tư', description: 'Mô tả Tour thứ Tư', routeId: 'route-1', scheduledStartAt: '2026-12-09T02:00:00Z', fallbackVideoUrl: STORED } })
    expect(screen.getByRole('link', { name: 'Mở trang sửa Tour' })).toHaveAttribute('href', '/staff/manage/tours/tour-2/edit')
    await waitFor(() => expect(holding).toHaveBeenLastCalledWith(false))
  })

  it('retries a failed save without uploading the recording again', async () => {
    api.update.mockRejectedValueOnce(new ApiError(409, '{}'))
    renderRecorder(liveVideo())
    await recordAndStop()
    fireEvent.click(await screen.findByRole('radio', { name: /Tour thứ Tư/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu làm video dự phòng' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tour đó vừa thay đổi hoặc không còn sửa được. Chọn lại Tour rồi thử lại.')

    fireEvent.click(screen.getByRole('button', { name: 'Lưu làm video dự phòng' }))
    expect(await screen.findByText(/Đã lưu làm video dự phòng/)).toBeInTheDocument()
    expect(api.upload).toHaveBeenCalledTimes(1)
    expect(api.update).toHaveBeenCalledTimes(2)
  })

  it('uploads nothing for a Tour that can no longer be edited', async () => {
    api.get.mockResolvedValue(details(summary('tour-2', 'Tour thứ Tư'), false))
    renderRecorder(liveVideo())
    await recordAndStop()
    fireEvent.click(await screen.findByRole('radio', { name: /Tour thứ Tư/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu làm video dự phòng' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tour “Tour thứ Tư” không còn sửa được nên không nhận video dự phòng.')
    expect(api.upload).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('says when no Tour on the route can take the recording', async () => {
    api.list.mockResolvedValue({ data: [RUNNING.tour], pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } })
    renderRecorder(liveVideo())
    await recordAndStop()
    expect(await screen.findByText(/Chưa có Tour nào đã lên lịch trên tuyến này trong 60 ngày tới/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lưu làm video dự phòng' })).toBeDisabled()
  })

  it('downloads the recording to this computer, which lets the page go without asking', async () => {
    api.list.mockResolvedValue({ data: [RUNNING.tour], pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } })
    const holding = renderRecorder(liveVideo())
    await recordAndStop()
    expect(holding).toHaveBeenLastCalledWith(true)
    const link = screen.getByRole('link', { name: 'Tải bản ghi về máy' })
    expect(link).toHaveAttribute('href', 'blob:recording-1')
    expect(link).toHaveAttribute('download', 'ghi-hinh-tour-1.webm')
    // jsdom does not navigate; the browser would save the file.
    link.addEventListener('click', event => event.preventDefault())
    fireEvent.click(link)
    expect(screen.getByText('Đã tải bản ghi về máy (ghi-hinh-tour-1.webm).')).toBeInTheDocument()
    expect(holding).toHaveBeenLastCalledWith(false)
    // The recording stays on the page: it can still be saved to a Tour or thrown away.
    expect(screen.getByLabelText('Xem lại bản ghi camera')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ bản ghi' }))
    expect(screen.getByRole('dialog', { name: 'Bỏ bản ghi này?' })).toHaveTextContent('Bản ghi đã tải về máy này; bỏ ở đây chỉ xóa khỏi trang.')
    expect(api.upload).not.toHaveBeenCalled()
  })

  it('throws the recording away only after a confirmation', async () => {
    const holding = renderRecorder(liveVideo())
    await recordAndStop()
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ bản ghi' }))
    const dialog = screen.getByRole('dialog', { name: 'Bỏ bản ghi này?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bỏ bản ghi' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bắt đầu ghi' })).toBeEnabled())
    expect(screen.queryByLabelText('Xem lại bản ghi camera')).not.toBeInTheDocument()
    await waitFor(() => expect(holding).toHaveBeenLastCalledWith(false))
    expect(api.upload).not.toHaveBeenCalled()
  })
})
