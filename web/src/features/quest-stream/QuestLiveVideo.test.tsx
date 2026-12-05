import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QuestLiveVideo } from './QuestLiveVideo'
import { retryDelayMs } from './use-whep-stream'

// A stand-in for RTCPeerConnection: records what the WHEP client does and
// lets the test drive the connection state.
class FakePeerConnection extends EventTarget {
  static instances: FakePeerConnection[] = []
  config: RTCConfiguration
  connectionState: RTCPeerConnectionState = 'new'
  iceGatheringState: RTCIceGatheringState = 'complete'
  localDescription: RTCSessionDescriptionInit | null = null
  remoteDescription: RTCSessionDescriptionInit | null = null
  transceivers: Array<{ kind: string; init?: RTCRtpTransceiverInit }> = []
  frames = 0
  closed = false

  constructor(config: RTCConfiguration) {
    super()
    this.config = config
    FakePeerConnection.instances.push(this)
  }
  addTransceiver(kind: string, init?: RTCRtpTransceiverInit) {
    this.transceivers.push({ kind, init })
    return { receiver: {} } // like the real API, which always hands back the transceiver
  }
  async createOffer() {
    return { type: 'offer' as const, sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' }
  }
  async setLocalDescription(description: RTCSessionDescriptionInit) {
    this.localDescription = description
  }
  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.remoteDescription = description
  }
  async getStats() {
    return new Map([['in', { type: 'inbound-rtp', kind: 'video', framesDecoded: this.frames }]])
  }
  close() {
    this.closed = true
  }
  setState(state: RTCPeerConnectionState) {
    this.connectionState = state
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}

const WHEP_URL = 'http://nuc.local:8889/quest/whep'
const pcs = FakePeerConnection.instances
let fetchMock: ReturnType<typeof vi.fn>

function answer(status = 201) {
  if (status !== 201) return new Response('no stream is available on path', { status })
  return new Response('v=0\r\nanswer\r\n', {
    status: 201,
    headers: { 'Content-Type': 'application/sdp', Location: '/quest/whep/7f1c' },
  })
}

/** Waits until connection `n` has its answer applied and the hook saw it. */
async function negotiated(n: number) {
  await waitFor(() => expect(pcs[n]?.remoteDescription).not.toBeNull())
  await act(async () => {})
}

beforeEach(() => {
  pcs.length = 0
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'DELETE' ? new Response(null, { status: 200 }) : answer()))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection)
  window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
  window.HTMLMediaElement.prototype.load = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')

describe('QuestLiveVideo (WebRTC / WHEP)', () => {
  it('connects to nothing without a source from the server (ADR-0055)', () => {
    render(<QuestLiveVideo source={null} />)
    expect(screen.getByText('Chưa có quyền xem hình Quest')).toBeInTheDocument()
    expect(pcs).toHaveLength(0)
  })

  it('connects with the token in the WHEP URL', async () => {
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL, token: 'v1.T.abc' }} />)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0][0]).toBe(`${WHEP_URL}?token=v1.T.abc`)
  })

  it('offers receive-only video to the WHEP endpoint, then shows the live picture', async () => {
    const { container } = render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} label="AMR-01" />)
    expect(screen.getByText('Đang kết nối nguồn hình…')).toBeInTheDocument()

    await negotiated(0)
    expect(pcs[0].transceivers).toEqual([{ kind: 'video', init: { direction: 'recvonly' } }])
    const [url, init] = posts()[0] as [string, RequestInit]
    expect(url).toBe(WHEP_URL)
    expect(init.headers).toEqual({ 'Content-Type': 'application/sdp' })
    expect(init.body).toContain('m=video')
    expect(pcs[0].remoteDescription).toEqual({ type: 'answer', sdp: 'v=0\r\nanswer\r\n' })
    expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled()

    const video = container.querySelector('video')!
    expect(video.muted).toBe(true)
    expect(video.autoplay).toBe(true)
    expect(video.hasAttribute('playsinline')).toBe(true)
    act(() => {
      video.dispatchEvent(new Event('playing'))
    })
    expect(screen.getByText('Trực tiếp')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('AMR-01')).toBeInTheDocument()
  })

  it('reports offline when there is no stream yet (404) and reconnects by itself', async () => {
    // Install the fake clock before the failed connection schedules its retry.
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(async () => answer(404))
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Không có tín hiệu từ kính Quest')).toBeInTheDocument()
    expect(pcs[0].closed).toBe(true)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(retryDelayMs(0))
    })
    expect(posts()).toHaveLength(2)
  })

  it('treats an unreachable server as offline', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch')
    })
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await waitFor(() => expect(screen.getByText('Không có tín hiệu từ kính Quest')).toBeInTheDocument())
  })

  it('reconnects when the connection fails after going live', async () => {
    const { container } = render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await negotiated(0)
    act(() => {
      container.querySelector('video')!.dispatchEvent(new Event('playing'))
    })
    expect(screen.getByText('Trực tiếp')).toBeInTheDocument()

    vi.useFakeTimers()
    act(() => pcs[0].setState('failed'))
    expect(screen.getByText('Không có tín hiệu từ kính Quest')).toBeInTheDocument()
    expect(pcs[0].closed).toBe(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(retryDelayMs(0))
    })
    expect(pcs).toHaveLength(2)
  })

  it('reconnects immediately when the user presses retry', async () => {
    fetchMock.mockImplementationOnce(async () => answer(404))
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Thử lại ngay/ })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /Thử lại ngay/ }))
    await negotiated(1)
    expect(screen.getByText('Đang kết nối nguồn hình…')).toBeInTheDocument()
  })

  it('closes the connection and frees the server session on unmount', async () => {
    const { unmount } = render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await negotiated(0)
    unmount()
    expect(pcs[0].closed).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('http://nuc.local:8889/quest/whep/7f1c', expect.objectContaining({ method: 'DELETE' }))
  })

  it('says so when the browser has no WebRTC', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined)
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await waitFor(() => expect(screen.getByText('Trình duyệt không phát được hình trực tiếp (WebRTC)')).toBeInTheDocument())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('pauses on request: closes the connection, then reconnects on resume', async () => {
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await negotiated(0)
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng hình' }))
    expect(pcs[0].closed).toBe(true)
    expect(screen.getByText('Đã tạm dừng hình')).toBeInTheDocument()
    expect(screen.getByText('Tạm dừng')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tạm dừng hình' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục xem' }))
    await negotiated(1)
    expect(posts()).toHaveLength(2)
  })

  it('hands out the playing video while the picture is live, and null when paused or gone (ADR-0080)', async () => {
    const onLiveVideo = vi.fn()
    const { container, unmount } = render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} onLiveVideo={onLiveVideo} />)
    await negotiated(0)
    expect(onLiveVideo).toHaveBeenLastCalledWith(null)
    const video = container.querySelector('video')!
    act(() => { video.dispatchEvent(new Event('playing')) })
    expect(onLiveVideo).toHaveBeenLastCalledWith(video)

    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng hình' }))
    expect(onLiveVideo).toHaveBeenLastCalledWith(null)
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục xem' }))
    await negotiated(1)
    act(() => { video.dispatchEvent(new Event('playing')) })
    expect(onLiveVideo).toHaveBeenLastCalledWith(video)
    unmount()
    expect(onLiveVideo).toHaveBeenLastCalledWith(null)
  })

  it('stops pulling the stream while the tab is hidden', async () => {
    let state: DocumentVisibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await negotiated(0)

    state = 'hidden'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(pcs[0].closed).toBe(true)

    state = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await negotiated(1)
    vi.restoreAllMocks()
  })

  it('explains a missing picture with the hint it is given', async () => {
    fetchMock.mockImplementationOnce(async () => answer(404))
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} offlineHint="Đang bật camera trên robot." />)
    await waitFor(() => expect(screen.getByText('Đang bật camera trên robot.')).toBeInTheDocument())
  })

  it('fills the screen with the whole frame on request, and shrinks back', async () => {
    let element: Element | null = null
    const enter = (target: Element) => {
      element = target
      document.dispatchEvent(new Event('fullscreenchange'))
    }
    // jsdom has no Fullscreen API: the browser's is stood in for on this document.
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true })
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element })
    const request = vi.fn(async function (this: Element) { enter(this) })
    const exit = vi.fn(async () => {
      element = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: request })
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })

    const { container } = render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} label="AMR-01" />)
    await negotiated(0)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Xem toàn màn hình' })) })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.contexts[0]).toBe(container.querySelector('figure'))
    expect(container.querySelector('video')).toHaveClass('object-contain')
    expect(screen.getByText('AMR-01')).toBeInTheDocument()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Thoát toàn màn hình' })) })
    expect(exit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Xem toàn màn hình' })).toBeInTheDocument()
    expect(container.querySelector('video')).toHaveClass('object-cover')

    delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen
    delete (document as { exitFullscreen?: unknown }).exitFullscreen
    delete (document as { fullscreenEnabled?: unknown }).fullscreenEnabled
    delete (document as { fullscreenElement?: unknown }).fullscreenElement
  })

  it('offers no fullscreen button when the browser cannot do it', async () => {
    render(<QuestLiveVideo source={{ whepUrl: WHEP_URL }} />)
    await negotiated(0)
    expect(screen.queryByRole('button', { name: 'Xem toàn màn hình' })).not.toBeInTheDocument()
  })

  it('backs off 2 s, 4 s, 8 s, then every 10 s', () => {
    expect([0, 1, 2, 3, 9].map(retryDelayMs)).toEqual([2000, 4000, 8000, 10000, 10000])
  })
})
