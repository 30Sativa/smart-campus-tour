import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../../stores/auth-store'
import { FallbackVideoField } from './FallbackVideoField'
import { draftOf, formatMark, marksOf, parseMark, type MarkDraft } from './fallback-video-marks'
import { readFileSync } from 'node:fs'

// ADR-0075 stage 2: with the fallback video, Staff set the second each stop of the route starts in it.
const STORED = 'https://res.cloudinary.com/demo-cloud/video/authenticated/smartcampus/tours/fallback/0123456789abcdef0123456789abcdef.mp4'
const STOPS = [{ id: 'stop-1', order: 1, name: 'Cổng chính' }, { id: 'stop-2', order: 2, name: 'Thư viện' }]

describe('fallback video marks', () => {
  it('reads phút:giây or plain seconds and prints them back', () => {
    expect(parseMark('1:35')).toBe(95)
    expect(parseMark('95')).toBe(95)
    expect(parseMark('1:02:05')).toBe(3725)
    expect(parseMark('  ')).toBeNull()
    expect(parseMark('1:75')).toBeUndefined()
    expect(parseMark('abc')).toBeUndefined()
    expect(formatMark(95)).toBe('1:35')
    expect(formatMark(3725)).toBe('1:02:05')
    expect(formatMark(4.9)).toBe('0:04')
  })

  it('keeps the filled stops in recording order and says why the marks cannot be saved', () => {
    expect(marksOf({ texts: { 'stop-1': '2:00', 'stop-2': '0:10' }, duration: null }, STOPS))
      .toEqual({ marks: [{ revisionStopId: 'stop-2', startSeconds: 10 }, { revisionStopId: 'stop-1', startSeconds: 120 }], problem: null })
    expect(marksOf({ texts: { 'stop-1': '', 'stop-2': '0:10' }, duration: null }, STOPS).marks).toHaveLength(1)
    expect(marksOf({ texts: { 'stop-1': 'x' }, duration: null }, STOPS).problem).toBe('sửa mốc thời gian theo dạng phút:giây')
    expect(marksOf({ texts: { 'stop-1': '3:00' }, duration: 120.5 }, STOPS).problem).toBe('đặt mốc thời gian trong độ dài video')
    expect(draftOf([{ revisionStopId: 'stop-1', startSeconds: 95 }]).texts).toEqual({ 'stop-1': '1:35' })
  })
})

class FakeUpload {
  status = 0
  responseText = '{}'
  upload = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open() {}
  send() { queueMicrotask(() => { this.status = 200; this.onload?.() }) }
  abort() { this.onabort?.() }
}

beforeEach(() => {
  useAuthStore.setState({ isAuthReady: true, isAuthenticated: true, accessToken: 'test-token', user: { userId: 'staff', username: 'staff', role: 'Staff' } })
  vi.stubGlobal('XMLHttpRequest', FakeUpload)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: {
    uploadUrl: 'https://api.cloudinary.com/v1_1/demo-cloud/video/upload', fields: {}, storedUrl: STORED, maxBytes: 100 * 1024 * 1024,
  } }), { status: 200 })))
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); useAuthStore.getState().logout() })

function Harness({ initial = '', marks = { texts: {}, duration: null } }: { initial?: string; marks?: MarkDraft }) {
  const [value, setValue] = useState(initial)
  const [draft, setDraft] = useState(marks)
  return <>
    <FallbackVideoField value={value} onChange={setValue} stops={STOPS} marks={draft} onMarksChange={setDraft} />
    <output aria-label="Mốc">{JSON.stringify(marksOf(draft, STOPS))}</output>
  </>
}

describe('FallbackVideoField marks', () => {
  it('asks for marks only once there is a video', () => {
    render(<Harness />)
    expect(screen.queryByRole('group', { name: 'Mốc thời gian của từng điểm trong video' })).toBeNull()
  })

  it('takes a typed mark per stop and flags one that is not phút:giây', () => {
    render(<Harness initial={STORED} marks={draftOf([{ revisionStopId: 'stop-1', startSeconds: 0 }])} />)
    expect(screen.getByLabelText('1. Cổng chính')).toHaveValue('0:00')
    fireEvent.change(screen.getByLabelText('2. Thư viện'), { target: { value: '1:35' } })
    expect(screen.getByLabelText('Mốc')).toHaveTextContent('"startSeconds":95')
    fireEvent.change(screen.getByLabelText('2. Thư viện'), { target: { value: '1:99' } })
    expect(screen.getByText('Nhập dạng phút:giây, ví dụ 1:35.')).toBeInTheDocument()
    expect(screen.getByLabelText('2. Thư viện')).toHaveAttribute('aria-invalid', 'true')
  })

  it('plays the uploaded file so Staff take the moment, and starts a new video without marks', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() }))
    render(<Harness initial={STORED} marks={draftOf([{ revisionStopId: 'stop-1', startSeconds: 30 }])} />)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Chọn tệp video dự phòng'), { target: { files: [new File([new Uint8Array(4)], 'v.mp4', { type: 'video/mp4' })] } })
    })
    expect(await screen.findByText(/Đã tải lên/)).toBeInTheDocument()
    expect(screen.getByLabelText('1. Cổng chính')).toHaveValue('')

    const player = screen.getByLabelText('Xem lại video dự phòng') as HTMLVideoElement
    Object.defineProperty(player, 'duration', { value: 120, configurable: true })
    fireEvent(player, new Event('loadedmetadata'))
    expect(screen.getByText('Độ dài video: 2:00')).toBeInTheDocument()
    // One capture button fills the stops in order and moves on to the next stop without a mark.
    expect(screen.getByText('Đã đặt 0/2 điểm')).toBeInTheDocument()
    player.currentTime = 3.2
    fireEvent.click(screen.getByRole('button', { name: 'Lấy thời điểm này cho Cổng chính' }))
    expect(screen.getByLabelText('1. Cổng chính')).toHaveValue('0:03')
    player.currentTime = 42.7
    fireEvent.click(screen.getByRole('button', { name: 'Lấy thời điểm này cho Thư viện' }))
    expect(screen.getByLabelText('2. Thư viện')).toHaveValue('0:42')
    expect(screen.getByRole('button', { name: 'Mọi điểm đã có mốc' })).toBeDisabled()
    // Focusing a stop picks it again, to redo its mark.
    fireEvent.focus(screen.getByLabelText('1. Cổng chính'))
    player.currentTime = 5
    fireEvent.click(screen.getByRole('button', { name: 'Lấy thời điểm này cho Cổng chính' }))
    expect(screen.getByLabelText('1. Cổng chính')).toHaveValue('0:05')
    expect(screen.getByText('Đã đặt 2/2 điểm')).toBeInTheDocument()
    // The mark sits on the video's timeline; clicking it seeks back there.
    player.currentTime = 0
    fireEvent.click(screen.getByRole('button', { name: 'Tua tới Thư viện' }))
    expect(player.currentTime).toBe(42)

    fireEvent.change(screen.getByLabelText('1. Cổng chính'), { target: { value: '2:30' } })
    expect(screen.getByText('Mốc này nằm sau cuối video.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Bỏ video' }))
    expect(screen.queryByLabelText('2. Thư viện')).toBeNull()
    expect(screen.getByLabelText('Mốc')).toHaveTextContent('"marks":[]')
  })
})

async function uploadPreview(duration = 120) {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() }))
  render(<Harness initial={STORED} />)
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Chọn tệp video dự phòng'), { target: { files: [new File([new Uint8Array(4)], 'v.mp4', { type: 'video/mp4' })] } })
  })
  await screen.findByText(/Đã tải lên/)
  const player = screen.getByLabelText('Xem lại video dự phòng') as HTMLVideoElement
  Object.defineProperty(player, 'duration', { value: duration, configurable: true })
  fireEvent(player, new Event('loadedmetadata'))
  return player
}

describe('FallbackVideoField mark player', () => {
  it('gives the video the whole field width, never the cover thumbnail size', async () => {
    const player = await uploadPreview()
    expect(player).toHaveClass('w-full', 'aspect-video')
    expect(player).not.toHaveAttribute('width')
    // The Create Tour page sizes the cover thumbnail by its aspect-video class; the rule must leave the player alone.
    const sized = readFileSync('src/features/administration/tours/create-tour.css', 'utf8').match(/[^{}]*aspect-video[^{}]*\{[^}]*width[^}]*\}/g) ?? []
    expect(sized).toHaveLength(2)
    for (const rule of sized) expect(rule).toContain(':not(video)')
  })

  it('keeps the capture button with the controls, right under the video', async () => {
    await uploadPreview()
    const controls = screen.getByRole('group', { name: 'Trình phát canh mốc' })
    expect(within(controls).getByLabelText('Xem lại video dự phòng')).toBeInTheDocument()
    expect(within(controls).getByRole('button', { name: 'Lấy thời điểm này cho Cổng chính' })).toBeEnabled()
  })

  it('plays, pauses, steps by seconds and seeks while printing the current time as phút:giây', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: false, configurable: true })
      this.dispatchEvent(new Event('play'))
      return Promise.resolve()
    })
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: true, configurable: true })
      this.dispatchEvent(new Event('pause'))
    })
    const player = await uploadPreview(120)
    const now = () => screen.getByLabelText('Thời điểm hiện tại')

    fireEvent.click(screen.getByRole('button', { name: 'Phát' }))
    expect(play).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng' }))
    expect(pause).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Phát' })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('slider', { name: 'Thanh tua video' }), { target: { value: '65' } })
    expect(player.currentTime).toBe(65)
    expect(now()).toHaveTextContent('1:05')
    fireEvent.click(screen.getByRole('button', { name: 'Tới 5 giây' }))
    expect(now()).toHaveTextContent('1:10')
    fireEvent.click(screen.getByRole('button', { name: 'Lùi 1 giây' }))
    expect(player.currentTime).toBe(69)
    expect(now()).toHaveTextContent('1:09')
    // Steps stay inside the recording.
    player.currentTime = 2
    fireEvent.click(screen.getByRole('button', { name: 'Lùi 5 giây' }))
    expect(player.currentTime).toBe(0)
    player.currentTime = 118
    fireEvent.click(screen.getByRole('button', { name: 'Tới 5 giây' }))
    expect(player.currentTime).toBe(120)
    expect(now()).toHaveTextContent('2:00')

    // The time the controls landed on is the one the capture takes.
    fireEvent.change(screen.getByRole('slider', { name: 'Thanh tua video' }), { target: { value: '42.6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lấy thời điểm này cho Cổng chính' }))
    expect(screen.getByLabelText('1. Cổng chính')).toHaveValue('0:42')
  })

  it('slows the video down to find the exact second', async () => {
    const player = await uploadPreview()
    expect(screen.getByRole('button', { name: '1x' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '0,5x' }))
    expect(player.playbackRate).toBe(0.5)
    expect(screen.getByRole('button', { name: '0,5x' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1x' })).toHaveAttribute('aria-pressed', 'false')
  })
})
