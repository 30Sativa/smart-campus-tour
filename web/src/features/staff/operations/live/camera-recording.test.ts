import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RECORDING_BITS_PER_SECOND, RECORDING_MAX_BYTES, fitFrame, formatMegabytes, pickRecordingType, useCameraRecorder } from './camera-recording'
import { FakeRecorder, clock, installRecordingFakes, liveVideo, removeRecordingFakes, setPicture } from './recorder-test-support'

describe('camera recording helpers (ADR-0080)', () => {
  it('prefers MP4, then WebM, and has nothing when the browser records neither', () => {
    expect(pickRecordingType(() => true)?.mimeType).toBe('video/mp4;codecs=avc1')
    expect(pickRecordingType(type => type.startsWith('video/webm'))).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' })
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
    expect(recorder.options).toEqual({ mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: RECORDING_BITS_PER_SECOND })
    expect(recorder.state).toBe('recording')
    expect(result.current.state).toEqual({ phase: 'recording', seconds: 0, bytes: 0, waiting: false })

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
