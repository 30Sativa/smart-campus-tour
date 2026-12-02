import { vi } from 'vitest'

/**
 * A stand-in for the browser's recording pieces, which jsdom lacks: `MediaRecorder`, canvas drawing and capture,
 * object URLs and a clock the recorder reads. Tests drive it by hand: `emit` hands the recorder a chunk, `stop`
 * hands it the last one (`finalBytes`) and ends.
 */
export class FakeRecorder {
  static supported = (type: string) => type.startsWith('video/webm')
  static isTypeSupported(type: string) { return FakeRecorder.supported(type) }
  static instances: FakeRecorder[] = []
  static get last() { return FakeRecorder.instances[FakeRecorder.instances.length - 1] }

  state: 'inactive' | 'recording' | 'paused' = 'inactive'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  finalBytes = 10
  readonly stream: MediaStream
  readonly options: MediaRecorderOptions
  constructor(stream: MediaStream, options: MediaRecorderOptions) {
    this.stream = stream
    this.options = options
    FakeRecorder.instances.push(this)
  }
  start() { this.state = 'recording' }
  pause() { this.state = 'paused' }
  resume() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    if (this.finalBytes > 0) this.emit(this.finalBytes)
    this.onstop?.()
  }
  emit(bytes: number) { this.ondataavailable?.({ data: { size: bytes } as Blob }) }
}

export const clock = { now: 0 }

/** Installs the fakes; returns what the tests look at. Undo with `vi.unstubAllGlobals()` and `vi.restoreAllMocks()`. */
export function installRecordingFakes() {
  FakeRecorder.instances = []
  FakeRecorder.supported = type => type.startsWith('video/webm')
  clock.now = 0
  const trackStop = vi.fn()
  const drawImage = vi.fn()
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() =>
    ({ fillStyle: '', fillRect: vi.fn(), drawImage }) as unknown as CanvasRenderingContext2D)
  Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', { configurable: true, writable: true,
    value: vi.fn(() => ({ getTracks: () => [{ stop: trackStop }] })) })
  const revoke = vi.fn()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:recording-1') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke })
  return { trackStop, drawImage, revoke }
}

export function removeRecordingFakes() {
  delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).captureStream
  delete (URL as Partial<typeof URL>).createObjectURL
  delete (URL as Partial<typeof URL>).revokeObjectURL
}

/** A video element showing a picture of the given size (0x0: no picture). */
export function liveVideo(width = 1280, height = 720) {
  const video = document.createElement('video')
  setPicture(video, width, height)
  return video
}

export function setPicture(video: HTMLVideoElement, width: number, height: number) {
  Object.defineProperty(video, 'videoWidth', { configurable: true, value: width })
  Object.defineProperty(video, 'videoHeight', { configurable: true, value: height })
}
