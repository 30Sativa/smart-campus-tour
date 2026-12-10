import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JITTER_BUFFER_MS, resolveWhepUrl, startWhep } from './whep'

describe('resolveWhepUrl', () => {
  it('accepts the WHEP endpoint as is', () => {
    expect(resolveWhepUrl('http://10.0.0.5:8889/quest/whep')).toBe('http://10.0.0.5:8889/quest/whep')
  })

  it('turns the MediaMTX page address into its WHEP endpoint', () => {
    expect(resolveWhepUrl(' http://10.0.0.5:8889/quest/ ')).toBe('http://10.0.0.5:8889/quest/whep')
    expect(resolveWhepUrl('https://nuc.local/robot1/quest')).toBe('https://nuc.local/robot1/quest/whep')
  })

  it('rejects empty values, non-http URLs and old HLS playlists', () => {
    for (const value of [undefined, null, '', '   ', 'nuc:8889/quest', 'rtsp://10.0.0.5:8554/quest', 'http://10.0.0.5:8080/hls/quest.m3u8']) {
      expect(resolveWhepUrl(value)).toBeNull()
    }
  })
})

type FakeReceiver = { jitterBufferTarget?: number | null }

/** Just enough of RTCPeerConnection for startWhep to finish the offer/answer exchange. */
function installFakePeerConnection(receiverHasJitterBuffer: boolean) {
  const receivers: Record<string, FakeReceiver> = {}
  class FakePeerConnection {
    iceGatheringState = 'complete'
    connectionState = 'new'
    localDescription = { sdp: 'offer' }
    addTransceiver(kind: string) {
      const receiver: FakeReceiver = receiverHasJitterBuffer ? { jitterBufferTarget: null } : {}
      receivers[kind] = receiver
      return { receiver }
    }
    addEventListener() {}
    removeEventListener() {}
    async createOffer() { return { type: 'offer', sdp: 'offer' } }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() {}
  }
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('answer', { status: 201 })))
  return receivers
}

describe('startWhep playout buffer', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps a small playout buffer on the picture and the sound by default', async () => {
    const receivers = installFakePeerConnection(true)
    const session = await startWhep('http://nuc/quest/whep', document.createElement('video'), { audio: true })
    expect(receivers.video.jitterBufferTarget).toBe(DEFAULT_JITTER_BUFFER_MS)
    expect(receivers.audio.jitterBufferTarget).toBe(DEFAULT_JITTER_BUFFER_MS)
    session.close()
  })

  it('leaves the browser default when asked for 0', async () => {
    const receivers = installFakePeerConnection(true)
    const session = await startWhep('http://nuc/quest/whep', document.createElement('video'), { jitterBufferMs: 0 })
    expect(receivers.video.jitterBufferTarget).toBeNull()
    session.close()
  })

  it('still connects in a browser without jitterBufferTarget', async () => {
    const receivers = installFakePeerConnection(false)
    const session = await startWhep('http://nuc/quest/whep', document.createElement('video'))
    expect('jitterBufferTarget' in receivers.video).toBe(false)
    session.close()
  })
})
