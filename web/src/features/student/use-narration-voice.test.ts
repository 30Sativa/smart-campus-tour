import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captionAt, chunkAtElapsed, NARRATION_RATE, pickVietnameseVoice, silentLineMs, splitForSpeech, STREAM_DELAY_MS, useNarrationVoice, type NarrationSource } from './use-narration-voice'

class FakeUtterance {
  lang = ''
  voice: unknown = null
  rate = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  text: string
  constructor(text: string) { this.text = text }
}

const spoken: FakeUtterance[] = []
const speech = {
  speak: vi.fn((u: FakeUtterance) => { spoken.push(u) }),
  cancel: vi.fn(),
  getVoices: vi.fn(() => [{ lang: 'vi-VN', name: 'An', localService: true }]),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}

const at = (poiId: string, isPlaying = true, extra: Partial<NarrationSource> = {}): NarrationSource =>
  ({ poiId, text: 'Đây là thư viện. Mở cửa từ 7 giờ.', isPlaying, ...extra })

const flush = () => act(() => { vi.runAllTimers() })

beforeEach(() => {
  vi.useFakeTimers()
  spoken.length = 0
  vi.clearAllMocks()
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  Object.defineProperty(window, 'speechSynthesis', { value: speech, configurable: true })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('splitForSpeech', () => {
  it('splits into sentences and caps long ones', () => {
    expect(splitForSpeech('Câu một. Câu hai!')).toEqual(['Câu một.', 'Câu hai!'])
    const long = Array.from({ length: 60 }, () => 'chữ').join(' ')
    expect(splitForSpeech(long, 50).every((c) => c.length <= 50)).toBe(true)
  })
})

describe('pickVietnameseVoice', () => {
  it('prefers the installed Vietnamese voice', () => {
    const voices = [
      { lang: 'en-US', localService: true }, { lang: 'vi-VN', localService: false, name: 'online' }, { lang: 'vi_VN', localService: true, name: 'local' },
    ] as unknown as SpeechSynthesisVoice[]
    expect(pickVietnameseVoice(voices)?.name).toBe('local')
  })
  it('prefers a Natural Vietnamese voice over the installed one', () => {
    const voices = [
      { lang: 'en-US', localService: false, name: 'Microsoft Aria Online (Natural) - English (United States)' },
      { lang: 'vi-VN', localService: true, name: 'Microsoft An - Vietnamese (Vietnam)' },
      { lang: 'vi-VN', localService: false, name: 'Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)' },
    ] as unknown as SpeechSynthesisVoice[]
    expect(pickVietnameseVoice(voices)?.name).toContain('HoaiMy')
  })
  it('picks HoaiMy even when another Natural voice is listed first', () => {
    const voices = [
      { lang: 'vi-VN', localService: false, name: 'Microsoft NamMinh Online (Natural) - Vietnamese (Vietnam)' },
      { lang: 'vi-VN', localService: false, name: 'Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)' },
    ] as unknown as SpeechSynthesisVoice[]
    expect(pickVietnameseVoice(voices)?.name).toContain('HoaiMy')
  })
})

describe('captionAt', () => {
  const chunks = ['Một hai ba.', 'Bốn năm sáu bảy tám chín mười.']
  it('gives each sentence its share of the file by length', () => {
    expect(captionAt(chunks, 0, 10)).toBe(chunks[0])
    expect(captionAt(chunks, 2, 10)).toBe(chunks[0])
    expect(captionAt(chunks, 5, 10)).toBe(chunks[1])
    expect(captionAt(chunks, 12, 10)).toBe(chunks[1])
  })
  it('shows nothing before the duration is known', () => {
    expect(captionAt(chunks, 1, NaN)).toBeNull()
    expect(captionAt(chunks, 1, 0)).toBeNull()
    expect(captionAt([], 1, 10)).toBeNull()
  })
})

describe('useNarrationVoice', () => {
  it('subtitles the sentence being read and clears it when the voice ends', () => {
    const { result } = renderHook(() => useNarrationVoice(at('lib'), false))
    flush()
    expect(result.current.caption).toBeNull()
    act(() => spoken[0].onstart?.())
    expect(result.current.caption).toBe('Đây là thư viện.')
    act(() => spoken[1].onstart?.())
    expect(result.current.caption).toBe('Mở cửa từ 7 giờ.')
    act(() => spoken[1].onend?.())
    expect(result.current.caption).toBeNull()
  })

  it('keeps the subtitles going without sound when the page is muted on arrival', () => {
    const { result } = renderHook(() => useNarrationVoice(at('lib'), true))
    act(() => { vi.advanceTimersByTime(0) })
    expect(speech.speak).not.toHaveBeenCalled()
    expect(result.current.speaking).toBe(false)
    expect(result.current.caption).toBe('Đây là thư viện.')
    act(() => { vi.advanceTimersByTime(silentLineMs('Đây là thư viện.')) })
    expect(result.current.caption).toBe('Mở cửa từ 7 giờ.')
    act(() => { vi.advanceTimersByTime(silentLineMs('Mở cửa từ 7 giờ.')) })
    expect(result.current.caption).toBeNull()
  })

  it('muting cuts the voice and carries on the subtitles from the sentence being read', () => {
    const { result, rerender } = renderHook(({ muted }) => useNarrationVoice(at('lib'), muted), { initialProps: { muted: false } })
    act(() => { vi.advanceTimersByTime(0) })
    act(() => spoken[1].onstart?.())
    speech.cancel.mockClear()
    rerender({ muted: true })
    expect(speech.cancel).toHaveBeenCalled()
    expect(result.current.speaking).toBe(false)
    act(() => { vi.advanceTimersByTime(0) })
    expect(result.current.caption).toBe('Mở cửa từ 7 giờ.')
    act(() => spoken[1].onend?.()) // the cancelled voice's own end does not clear the silent subtitle
    expect(result.current.caption).toBe('Mở cửa từ 7 giờ.')
    rerender({ muted: false }) // unmuting does not restart the voice mid-way; the subtitles finish
    act(() => { vi.advanceTimersByTime(silentLineMs('Mở cửa từ 7 giờ.')) })
    expect(result.current.caption).toBeNull()
    expect(speech.speak).toHaveBeenCalledTimes(2)
  })

  it('times a muted subtitle line from its length, never too short to read', () => {
    expect(silentLineMs('Ngắn.')).toBe(1800)
    expect(silentLineMs('x'.repeat(120))).toBe(10000)
  })

  it('reads the stop once on arrival and again after travelling', () => {
    const { result, rerender } = renderHook(({ n }) => useNarrationVoice(n, false), { initialProps: { n: at('lib') as NarrationSource | undefined } })
    flush()
    expect(spoken.map((u) => u.text)).toEqual(['Đây là thư viện.', 'Mở cửa từ 7 giờ.'])
    expect(spoken[0].lang).toBe('vi-VN')
    expect(spoken.every((u) => u.rate === NARRATION_RATE && u.rate < 1)).toBe(true)
    expect(result.current.speaking).toBe(true)

    rerender({ n: at('lib') }) // next poll, same stop
    flush()
    expect(speech.speak).toHaveBeenCalledTimes(2)

    act(() => spoken[1].onend?.())
    expect(result.current.speaking).toBe(false)

    rerender({ n: undefined }) // travelling
    rerender({ n: at('lab') })
    flush()
    expect(speech.speak).toHaveBeenCalledTimes(4)
  })

  it('waits until the robot is presenting the stop', () => {
    const { rerender } = renderHook(({ n }) => useNarrationVoice(n, false), { initialProps: { n: at('lib', false) } })
    flush()
    expect(speech.speak).not.toHaveBeenCalled()
    rerender({ n: at('lib', true) })
    flush()
    expect(speech.speak).toHaveBeenCalled()
  })

  it('stays silent when muted and replays on demand', () => {
    const source = at('lib')
    const { result } = renderHook(() => useNarrationVoice(source, true))
    flush()
    expect(speech.speak).not.toHaveBeenCalled()
    act(() => result.current.replay())
    expect(speech.speak).toHaveBeenCalledTimes(2)
  })

  it('reports a refused voice and starts it from enable()', () => {
    const source = at('lib')
    const { result } = renderHook(() => useNarrationVoice(source, false))
    flush()
    act(() => spoken[0].onerror?.({ error: 'not-allowed' }))
    expect(result.current.blocked).toBe(true)
    act(() => result.current.enable())
    expect(result.current.blocked).toBe(false)
    expect(speech.speak).toHaveBeenCalledTimes(4)
  })

  it('plays the prepared audio file when the stop has one', async () => {
    const play = vi.fn(() => Promise.resolve())
    vi.stubGlobal('Audio', class { src = ''; currentTime = 0; onended = null; onerror = null; onpause = null; play = play; pause = vi.fn() })
    const source = at('lib', true, { audioUrl: '/audio/lib.mp3' })
    renderHook(() => useNarrationVoice(source, false))
    flush()
    expect(play).toHaveBeenCalled()
    expect(speech.speak).not.toHaveBeenCalled()
  })

  it('reads the text with the browser voice when the audio file cannot be played', async () => {
    const audioEls: { onerror: (() => void) | null }[] = []
    const play = vi.fn(() => Promise.reject(new DOMException('no source', 'NotSupportedError')))
    vi.stubGlobal('Audio', class {
      src = ''; currentTime = 0; onended = null; onerror: (() => void) | null = null; onpause = null; play = play; pause = vi.fn()
      constructor() { audioEls.push(this) }
    })
    const source = at('lib', true, { audioUrl: 'https://api.example.edu/api/narration-audio/x' })
    const { result } = renderHook(() => useNarrationVoice(source, false))
    flush()
    await act(async () => { await Promise.resolve() })
    act(() => audioEls[0].onerror?.()) // the element's own error after the rejected play: still read once
    expect(spoken.map((u) => u.text)).toEqual(['Đây là thư viện.', 'Mở cửa từ 7 giờ.'])
    expect(result.current.speaking).toBe(true)
  })
})

describe('narration clock', () => {
  const NOW = 1_000_000
  beforeEach(() => { vi.setSystemTime(NOW) })

  it('waits for the narration start plus the video delay, so the voice matches the MC in the video', () => {
    renderHook(() => useNarrationVoice(at('lib', true, { startsAt: NOW + 3000 }), false))
    act(() => { vi.advanceTimersByTime(3000 + STREAM_DELAY_MS - 1) })
    expect(speech.speak).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(spoken.map((u) => u.text)).toEqual(['Đây là thư viện.', 'Mở cửa từ 7 giờ.'])
  })

  it('a page that sees the arrival late reads from the sentence being read', () => {
    const late = silentLineMs('Đây là thư viện.') + 500
    renderHook(() => useNarrationVoice(at('lib', true, { startsAt: NOW - STREAM_DELAY_MS - late }), false))
    flush()
    expect(spoken.map((u) => u.text)).toEqual(['Mở cửa từ 7 giờ.'])
  })

  it('a late page plays the file from the moment being read and loads it while waiting', () => {
    const els: { src: string; currentTime: number; play: () => Promise<void> }[] = []
    const play = vi.fn(() => Promise.resolve())
    vi.stubGlobal('Audio', class {
      src = ''; currentTime = 0; paused = true; preload = ''; onended = null; onerror = null; onpause = null; play = play; pause = vi.fn()
      constructor() { els.push(this) }
    })
    const early = at('lib', true, { audioUrl: 'https://api.example.edu/api/narration-audio/x', startsAt: NOW + 2000 })
    const { rerender } = renderHook(({ source }) => useNarrationVoice(source, false), { initialProps: { source: early } })
    expect(els[0].src).toBe('https://api.example.edu/api/narration-audio/x')
    expect(play).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(2000 + STREAM_DELAY_MS) })
    expect(play).toHaveBeenCalledTimes(1)
    expect(els[0].currentTime).toBe(0)

    rerender({ source: { ...early, isPlaying: false } })
    rerender({ source: { ...early, poiId: 'gym', startsAt: NOW - STREAM_DELAY_MS - 5000 } })
    flush()
    expect(els[0].currentTime).toBeCloseTo(5 + (2000 + STREAM_DELAY_MS) / 1000, 1)
  })

  it('a muted page shows the subtitle being read at that moment', () => {
    const late = silentLineMs('Đây là thư viện.') + 500
    const { result } = renderHook(() => useNarrationVoice(at('lib', true, { startsAt: NOW - STREAM_DELAY_MS - late }), true))
    act(() => { vi.advanceTimersByTime(0) })
    expect(result.current.caption).toBe('Mở cửa từ 7 giờ.')
  })

  it('counts sentences by their reading time and reports the end', () => {
    const chunks = ['Đây là thư viện.', 'Mở cửa từ 7 giờ.']
    expect(chunkAtElapsed(chunks, 0)).toBe(0)
    expect(chunkAtElapsed(chunks, silentLineMs(chunks[0]))).toBe(1)
    expect(chunkAtElapsed(chunks, silentLineMs(chunks[0]) + silentLineMs(chunks[1]))).toBe(2)
  })
})
