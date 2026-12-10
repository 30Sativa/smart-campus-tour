import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RECORDING_AUDIO_BITS_PER_SECOND, RECORDING_BITS_PER_SECOND, RECORDING_MAX_BYTES, fitFrame, formatMegabytes, pickRecordingType,
  recorderNarration, useCameraRecorder, type RecorderNarration } from './camera-recording'
import { FakeRecorder, clock, installAudioFakes, installRecordingFakes, liveVideo, removeRecordingFakes, setPicture } from './recorder-test-support'

describe('camera recording helpers (ADR-0080)', () => {
  it('prefers MP4, then WebM, with a sound codec first, and has nothing when the browser records neither', () => {
    expect(pickRecordingType(() => true)?.mimeType).toBe('video/mp4;codecs=avc1,mp4a.40.2')
    expect(pickRecordingType(type => type.startsWith('video/webm'))).toEqual({ mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' })
    expect(pickRecordingType(type => type === 'video/webm;codecs=vp9')?.mimeType).toBe('video/webm;codecs=vp9')
    expect(pickRecordingType(type => type === 'video/webm')?.extension).toBe('webm')
    expect(pickRecordingType(() => false)).toBeNull()
  })

  it('keeps the picture whole and centred in the 1280x720 frame', () => {
    expect(fitFrame(1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720 })
    expect(fitFrame(640, 480)).toEqual({ x: 160, y: 0, width: 960, height: 720 })
    expect(fitFrame(1920, 600)).toEqual({ x: 0, y: 160, width: 1280, height: 400 })
  })

  it('prints sizes in megabytes the Vietnamese way', () => {
    expect(formatMegabytes(13_002_342)).toBe('12,4 MB')
    expect(formatMegabytes(0)).toBe('0,0 MB')
  })

  it('places the narration on this browser clock, after the live video delay', () => {
    const narration = { poiId: 'library', audioUrl: 'https://cdn.example.edu/thu-vien.mp3',
      startsAt: '2026-12-05T03:00:05Z', serverTime: '2026-12-05T03:00:00Z' }
    // Starts 5 s after the server answered, which reached this browser at 1000; then 1200 ms of video delay.
    expect(recorderNarration(narration, 1000)).toEqual({ key: 'library@2026-12-05T03:00:05Z',
      audioUrl: 'https://cdn.example.edu/thu-vien.mp3', firstWordAt: 7200 })
    expect(recorderNarration({ ...narration, audioUrl: '/api/narration-audio/abc' }, 1000)?.audioUrl).toMatch(/\/api\/narration-audio\/abc$/)
    expect(recorderNarration({ ...narration, startsAt: null }, 1000)).toEqual({ key: 'library@',
      audioUrl: 'https://cdn.example.edu/thu-vien.mp3', firstWordAt: undefined })
    expect(recorderNarration(null, 1000)).toBeNull()
    expect(recorderNarration({ ...narration, audioUrl: '' }, 1000)).toBeNull()
  })
})

describe('useCameraRecorder', () => {
  let fakes: ReturnType<typeof installRecordingFakes>
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    fakes = installRecordingFakes()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    removeRecordingFakes()
  })

  const advance = (ms: number) => act(() => { clock.now += ms; vi.advanceTimersByTime(ms) })

  it('records only while there is a picture, counts that time, then gives the recording to review', () => {
    const video = liveVideo(640, 480)
    const { result } = renderHook(() => useCameraRecorder(video))
    act(() => result.current.start())
    const recorder = FakeRecorder.last
    expect(recorder.options).toEqual({ mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: RECORDING_BITS_PER_SECOND })
    expect(recorder.state).toBe('recording')
    expect(result.current.state).toEqual({ phase: 'recording', seconds: 0, bytes: 0, waiting: false, narration: 'none' })

    advance(2100)
    expect(result.current.state).toMatchObject({ phase: 'recording', seconds: 2, waiting: false })
    expect(fakes.drawImage).toHaveBeenLastCalledWith(video, 160, 0, 960, 720)
    act(() => recorder.emit(4000))
    advance(50)
    expect(result.current.state).toMatchObject({ bytes: 4000 })

    // The camera loses its picture: the file pauses and the clock stops.
    setPicture(video, 0, 0)
    advance(50)
    expect(recorder.state).toBe('paused')
    expect(result.current.state).toMatchObject({ waiting: true })
    advance(5000)
    expect(result.current.state).toMatchObject({ seconds: 2, waiting: true })
    setPicture(video, 1280, 720)
    advance(50)
    expect(recorder.state).toBe('recording')
    advance(1000)

    act(() => result.current.stop())
    expect(fakes.trackStop).toHaveBeenCalled()
    const state = result.current.state
    if (state.phase !== 'review') throw new Error(`expected review, got ${state.phase}`)
    expect(state.result).toMatchObject({ url: 'blob:recording-1', seconds: 3, extension: 'webm', stoppedBy: 'operator' })
    expect(state.result.blob.type).toBe('video/webm')

    act(() => result.current.discard())
    expect(result.current.state).toEqual({ phase: 'idle', error: null })
    expect(fakes.revoke).toHaveBeenCalledWith('blob:recording-1')
  })

  it('stops by itself at the size limit', () => {
    const { result } = renderHook(() => useCameraRecorder(liveVideo()))
    act(() => result.current.start())
    act(() => FakeRecorder.last.emit(RECORDING_MAX_BYTES))
    expect(FakeRecorder.last.state).toBe('inactive')
    expect(result.current.state).toMatchObject({ phase: 'review', result: { stoppedBy: 'limit' } })
  })

  it('pauses from the start without a picture and keeps nothing when stopped before any', () => {
    const { result } = renderHook(() => useCameraRecorder(liveVideo(0, 0)))
    act(() => result.current.start())
    expect(FakeRecorder.last.state).toBe('paused')
    expect(result.current.state).toMatchObject({ phase: 'recording', waiting: true })
    FakeRecorder.last.finalBytes = 0
    act(() => result.current.stop())
    expect(result.current.state).toEqual({ phase: 'idle', error: 'Chưa ghi được hình nào: camera chưa có hình trong lúc ghi.' })
  })

  it('says so when the browser cannot record', () => {
    FakeRecorder.supported = () => false
    const { result } = renderHook(() => useCameraRecorder(liveVideo()))
    act(() => result.current.start())
    expect(FakeRecorder.instances).toHaveLength(0)
    expect(result.current.state).toEqual({ phase: 'idle', error: 'Trình duyệt này không ghi được hình. Hãy dùng Chrome hoặc Edge bản mới.' })
  })

  it('stops recording and lets the camera go when unmounted', () => {
    const { result, unmount } = renderHook(() => useCameraRecorder(liveVideo()))
    act(() => result.current.start())
    const recorder = FakeRecorder.last
    unmount()
    expect(recorder.state).toBe('inactive')
    expect(fakes.trackStop).toHaveBeenCalled()
  })
})

describe('useCameraRecorder narration track (ADR-0080 amendment)', () => {
  let fakes: ReturnType<typeof installRecordingFakes>
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'Date'] })
    vi.setSystemTime(100_000)
    fakes = installRecordingFakes()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    removeRecordingFakes()
  })

  const library: RecorderNarration = { key: 'library@1', audioUrl: 'https://cdn.example.edu/thu-vien.mp3', firstWordAt: 103_000 }
  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
  const wait = (ms: number) => act(async () => { clock.now += ms; await vi.advanceTimersByTimeAsync(ms) })

  it('records the narration file at its first word, into the recording only, once per arrival', async () => {
    const audio = installAudioFakes()
    const { result, rerender } = renderHook(({ narration }) => useCameraRecorder(liveVideo(), narration),
      { initialProps: { narration: library } })
    act(() => result.current.start())
    await settle()
    const recorder = FakeRecorder.last
    expect(recorder.options).toEqual({ mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: RECORDING_BITS_PER_SECOND,
      audioBitsPerSecond: RECORDING_AUDIO_BITS_PER_SECOND })
    expect(recorder.stream.getTracks()).toHaveLength(2)
    // Silence plays into the track from the start, so a WebM recorder has sound to wait for before the first word.
    expect(audio.silences).toEqual([expect.objectContaining({ offset: { value: 0 }, connected: true, started: true })])

    await wait(2900)
    expect(audio.sources).toHaveLength(0)
    await wait(100)
    expect(audio.fetch).toHaveBeenCalledWith('https://cdn.example.edu/thu-vien.mp3', { credentials: 'omit' })
    expect(audio.sources).toEqual([expect.objectContaining({ offset: 0, connected: true })])
    await wait(100)
    expect(result.current.state).toMatchObject({ narration: 'playing' })

    // The same arrival again (a later poll) does not start it twice.
    rerender({ narration: { ...library } })
    await settle()
    expect(audio.sources).toHaveLength(1)

    act(() => result.current.stop())
    expect(audio.sources[0].stopped).toBe(true)
    expect(audio.close).toHaveBeenCalled()
  })

  it('picks the narration up where the Viewers are when recording starts late', async () => {
    const audio = installAudioFakes()
    const { result } = renderHook(() => useCameraRecorder(liveVideo(), { ...library, firstWordAt: 90_000 }))
    act(() => result.current.start())
    await settle()
    await settle()
    expect(audio.sources[0].offset).toBe(10)
  })

  it('stays silent and says so when the narration file cannot be loaded', async () => {
    installAudioFakes(30, 404)
    const { result } = renderHook(() => useCameraRecorder(liveVideo(), { ...library, firstWordAt: undefined }))
    act(() => result.current.start())
    await settle()
    await wait(100)
    expect(result.current.state).toMatchObject({ phase: 'recording', narration: 'failed' })
  })

  it('records picture only when Web Audio makes no sound, rather than record nothing waiting for it', async () => {
    const audio = installAudioFakes(30, 200, false)
    const { result } = renderHook(() => useCameraRecorder(liveVideo(), library))
    act(() => result.current.start())
    act(() => result.current.start())
    await wait(900)
    expect(FakeRecorder.instances).toHaveLength(0)
    await wait(200)
    expect(FakeRecorder.instances).toHaveLength(1)
    expect(FakeRecorder.last.options).not.toHaveProperty('audioBitsPerSecond')
    expect(FakeRecorder.last.stream.getTracks()).toHaveLength(1)
    expect(audio.close).toHaveBeenCalled()
    expect(result.current.state).toMatchObject({ phase: 'recording', narration: 'none' })
    await wait(5000)
    expect(audio.fetch).not.toHaveBeenCalled()
  })

  it('lets the narration track go when the page closes while it starts', async () => {
    const audio = installAudioFakes(30, 200, false)
    const { result, unmount } = renderHook(() => useCameraRecorder(liveVideo(), library))
    act(() => result.current.start())
    unmount()
    await wait(1100)
    expect(FakeRecorder.instances).toHaveLength(0)
    expect(audio.close).toHaveBeenCalled()
  })

  it('records picture only without Web Audio', () => {
    const { result } = renderHook(() => useCameraRecorder(liveVideo(), library))
    act(() => result.current.start())
    expect(FakeRecorder.last.options).not.toHaveProperty('audioBitsPerSecond')
    expect(result.current.state).toMatchObject({ narration: 'none' })
    expect(fakes.trackStop).not.toHaveBeenCalled()
  })
})
