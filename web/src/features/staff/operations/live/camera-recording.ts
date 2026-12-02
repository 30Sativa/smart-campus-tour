import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * ADR-0080: the Operator records the robot camera on the live console, in the browser, to use as a fallback video.
 * The picture is copied frame by frame onto a canvas and the canvas is recorded, so a relay reconnect (a new WebRTC
 * stream) does not end the recording, and the file is capped at 1280x720. While there is no picture the recorder
 * pauses: the file holds only live picture, never a frozen frame. No sound is recorded.
 */
export const RECORDING_WIDTH = 1280
export const RECORDING_HEIGHT = 720
export const RECORDING_FPS = 24
/** About 22 minutes fit under the limit below; Cloudinary re-encodes the file to H.264 720p anyway (ADR-0063). */
export const RECORDING_BITS_PER_SECOND = 600_000
/** Cloudinary's Free plan takes 100 MB per video (ADR-0063); stop a little before it, the last chunk still comes. */
export const RECORDING_MAX_BYTES = 95 * 1024 * 1024

/** MP4 first (Chrome 126+, Safari), then WebM; both are accepted by the fallback upload. */
const TYPES = [
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
] as const

export type RecordingType = (typeof TYPES)[number]

export function pickRecordingType(isSupported: (type: string) => boolean): RecordingType | null {
  return TYPES.find(type => isSupported(type.mimeType)) ?? null
}

/** This browser can record a canvas: MediaRecorder with a supported type, and canvas capture. */
export function recordingSupport(): RecordingType | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null
  return pickRecordingType(type => MediaRecorder.isTypeSupported(type))
}

/** Where a picture of `width`x`height` sits in the frame, kept whole and centred (black bars around it). */
export function fitFrame(width: number, height: number, frameWidth = RECORDING_WIDTH, frameHeight = RECORDING_HEIGHT) {
  const scale = Math.min(frameWidth / width, frameHeight / height)
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  return { x: Math.round((frameWidth - w) / 2), y: Math.round((frameHeight - h) / 2), width: w, height: h }
}

export type RecordingResult = {
  blob: Blob
  /** Object URL of `blob` for the review player; revoked when the result is discarded. */
  url: string
  seconds: number
  bytes: number
  extension: string
  /** `limit`: stopped by itself at the size limit. */
  stoppedBy: 'operator' | 'limit' | 'error'
}

export type RecorderState =
  | { phase: 'idle'; error: string | null }
  | { phase: 'recording'; seconds: number; bytes: number; waiting: boolean }
  | { phase: 'review'; result: RecordingResult }

type Session = {
  recorder: MediaRecorder
  stream: MediaStream
  timer: ReturnType<typeof setInterval>
  chunks: Blob[]
  bytes: number
  activeMs: number
  lastTick: number
  type: RecordingType
  stoppedBy: RecordingResult['stoppedBy']
}

/**
 * Records `video` (the live picture, or null while there is none). `start` begins, `stop` ends and gives a result to
 * review, `discard` throws the result away. Unmounting stops everything and keeps nothing.
 */
export function useCameraRecorder(video: HTMLVideoElement | null) {
  const [state, setState] = useState<RecorderState>({ phase: 'idle', error: null })
  const videoRef = useRef(video)
  useEffect(() => { videoRef.current = video }, [video])
  const session = useRef<Session | null>(null)
  const resultUrl = useRef<string | null>(null)

  const finish = useCallback((current: Session) => {
    clearInterval(current.timer)
    current.stream.getTracks().forEach(track => track.stop())
    if (session.current !== current) return
    session.current = null
    if (current.bytes === 0) {
      setState({ phase: 'idle', error: current.stoppedBy === 'error' ? 'Trình duyệt dừng ghi giữa chừng và chưa ghi được gì.' : 'Chưa ghi được hình nào: camera chưa có hình trong lúc ghi.' })
      return
    }
    const blob = new Blob(current.chunks, { type: current.type.mimeType.split(';')[0] })
    const url = URL.createObjectURL(blob)
    resultUrl.current = url
    setState({ phase: 'review', result: { blob, url, seconds: Math.round(current.activeMs / 1000), bytes: blob.size,
      extension: current.type.extension, stoppedBy: current.stoppedBy } })
  }, [])

  const stop = useCallback((reason: RecordingResult['stoppedBy'] = 'operator') => {
    const current = session.current
    if (!current) return
    current.stoppedBy = reason
    if (current.recorder.state === 'inactive') finish(current)
    else current.recorder.stop()
  }, [finish])

  const start = useCallback(() => {
    if (session.current) return
    const type = recordingSupport()
    if (!type) {
      setState({ phase: 'idle', error: 'Trình duyệt này không ghi được hình. Hãy dùng Chrome hoặc Edge bản mới.' })
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = RECORDING_WIDTH
    canvas.height = RECORDING_HEIGHT
    const context = canvas.getContext('2d')
    if (!context) {
      setState({ phase: 'idle', error: 'Trình duyệt này không ghi được hình. Hãy dùng Chrome hoặc Edge bản mới.' })
      return
    }
    context.fillStyle = '#000'
    context.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT)
    const stream = canvas.captureStream(RECORDING_FPS)
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, { mimeType: type.mimeType, videoBitsPerSecond: RECORDING_BITS_PER_SECOND })
    } catch {
      stream.getTracks().forEach(track => track.stop())
      setState({ phase: 'idle', error: 'Trình duyệt không bắt đầu ghi được. Thử lại hoặc dùng Chrome bản mới.' })
      return
    }

    const current: Session = { recorder, stream, chunks: [], bytes: 0, activeMs: 0, lastTick: performance.now(), type,
      stoppedBy: 'operator', timer: 0 as unknown as ReturnType<typeof setInterval> }
    session.current = current
    recorder.ondataavailable = event => {
      if (!event.data || event.data.size === 0) return
      current.chunks.push(event.data)
      current.bytes += event.data.size
      if (current.bytes >= RECORDING_MAX_BYTES && current.recorder.state !== 'inactive' && current.stoppedBy === 'operator') stop('limit')
    }
    recorder.onstop = () => finish(current)
    recorder.onerror = () => stop('error')

    let shown = { seconds: -1, bytes: -1, waiting: false }
    const tick = () => {
      if (session.current !== current || recorder.state === 'inactive') return
      const now = performance.now()
      const source = videoRef.current
      const live = Boolean(source && source.videoWidth > 0 && source.videoHeight > 0)
      if (live && source) {
        if (recorder.state === 'paused') recorder.resume()
        else current.activeMs += now - current.lastTick
        const frame = fitFrame(source.videoWidth, source.videoHeight)
        context.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT)
        context.drawImage(source, frame.x, frame.y, frame.width, frame.height)
      } else if (recorder.state === 'recording') {
        recorder.pause()
      }
      current.lastTick = now
      const next = { seconds: Math.floor(current.activeMs / 1000), bytes: current.bytes, waiting: !live }
      if (next.seconds !== shown.seconds || next.bytes !== shown.bytes || next.waiting !== shown.waiting) {
        shown = next
        setState({ phase: 'recording', ...next })
      }
    }
    try {
      recorder.start(1000)
    } catch {
      session.current = null
      stream.getTracks().forEach(track => track.stop())
      setState({ phase: 'idle', error: 'Trình duyệt không bắt đầu ghi được. Thử lại hoặc dùng Chrome bản mới.' })
      return
    }
    current.timer = setInterval(tick, 1000 / RECORDING_FPS)
    tick()
  }, [finish, stop])

  const discard = useCallback(() => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
    resultUrl.current = null
    setState({ phase: 'idle', error: null })
  }, [])

  useEffect(() => () => {
    const current = session.current
    session.current = null
    if (current) {
      clearInterval(current.timer)
      current.recorder.ondataavailable = null
      current.recorder.onstop = null
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      current.stream.getTracks().forEach(track => track.stop())
    }
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
  }, [])

  return { state, start, stop: () => stop('operator'), discard }
}

/** "12,4 MB" */
export function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`
}
