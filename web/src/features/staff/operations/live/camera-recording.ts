import { useCallback, useEffect, useRef, useState } from 'react'
import type { TourNarrationNow } from '../../../administration/tours/types'
import { playableAudioUrl } from '../../../student/invitation/student-tour-view'
import { STREAM_DELAY_MS } from '../../../student/use-narration-voice'

/**
 * ADR-0080: the Operator records the robot camera on the live console, in the browser, to use as a fallback video.
 * The picture is copied frame by frame onto a canvas and the canvas is recorded, so a relay reconnect (a new WebRTC
 * stream) does not end the recording, and the file is capped at 1280x720. While there is no picture the recorder
 * pauses: the file holds only live picture, never a frozen frame.
 *
 * The camera stream has no sound, so the narration Viewers hear at each stop is mixed in here (ADR-0080 amendment):
 * the same file the Student page plays (`TourDetails.narration`), at the same moment on the narration clock, through
 * Web Audio into the recording only. The Operator does not hear it on the console. A stop read by the browser voice
 * (no file) stays silent in the recording. A browser whose Web Audio makes no sound records picture only.
 */
export const RECORDING_WIDTH = 1280
export const RECORDING_HEIGHT = 720
export const RECORDING_FPS = 24
/** About 22 minutes fit under the limit below; Cloudinary re-encodes the file to H.264 720p anyway (ADR-0063). */
export const RECORDING_BITS_PER_SECOND = 600_000
/** The narration track: speech, so a low rate is enough (about 0.5 MB a minute). */
export const RECORDING_AUDIO_BITS_PER_SECOND = 64_000
/** Late by less than this: start the narration from its first word rather than cut it (as the Student page does). */
const NARRATION_SEEK_TOLERANCE_MS = 350
/** How long a new narration track may take to start making sound before the recording goes ahead without it. */
const AUDIO_CLOCK_WAIT_MS = 1000
/** Cloudinary's Free plan takes 100 MB per video (ADR-0063); stop a little before it, the last chunk still comes. */
export const RECORDING_MAX_BYTES = 95 * 1024 * 1024

/**
 * MP4 first (Chrome 126+, Safari), then WebM; both are accepted by the fallback upload. Types naming a sound codec
 * (AAC, Opus) come first, for the narration track.
 */
const TYPES = [
  { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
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

/** The narration to mix in now: `key` changes with each arrival; `firstWordAt` is `Date.now()` ms on this browser. */
export type RecorderNarration = { key: string; audioUrl: string; firstWordAt?: number }

/**
 * The narration of `TourDetails.narration`, placed on this browser's clock: `receivedAt` is when that answer arrived
 * (`dataUpdatedAt`). Like the Student page, the first word waits for the live video's delay, so the voice lands with
 * the MC's subtitles in the recorded picture.
 */
export function recorderNarration(narration: TourNarrationNow | null | undefined, receivedAt: number): RecorderNarration | null {
  const audioUrl = playableAudioUrl(narration?.audioUrl)
  if (!narration || !audioUrl) return null
  const startsAt = Date.parse(narration.startsAt ?? '')
  const serverTime = Date.parse(narration.serverTime)
  const firstWordAt = Number.isFinite(startsAt) && Number.isFinite(serverTime)
    ? startsAt - serverTime + receivedAt + STREAM_DELAY_MS : undefined
  return { key: `${narration.poiId}@${narration.startsAt ?? ''}`, audioUrl, firstWordAt }
}

/** `failed`: the current stop's narration file could not be loaded, so that part of the recording has no sound. */
export type NarrationTrack = 'none' | 'playing' | 'failed'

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
  | { phase: 'recording'; seconds: number; bytes: number; waiting: boolean; narration: NarrationTrack }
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
  /** Null when this browser has no Web Audio: the recording is picture only. */
  audio: SessionAudio | null
}

type SessionAudio = {
  context: AudioContext
  destination: MediaStreamAudioDestinationNode
  source: AudioBufferSourceNode | null
  /** The narration key already started (or tried) in this recording. */
  played: string | null
  track: NarrationTrack
  files: Map<string, Promise<AudioBuffer>>
  /** The recording ended: nothing more is played into it. */
  closed: boolean
}

/**
 * A silent narration track for the recording, or null when this browser has no Web Audio. A constant source of zero
 * is always connected: a destination with nothing playing into it gives the track no samples at all, and Chromium's
 * WebM recorder then holds every frame back waiting for sound, so stopping before the first narration kept nothing
 * (Linux Chromium, which has no MP4 with AAC, on the CI).
 */
function openAudio(): SessionAudio | null {
  if (typeof AudioContext === 'undefined') return null
  try {
    const context = new AudioContext()
    const destination = context.createMediaStreamDestination()
    const silence = context.createConstantSource()
    silence.offset.value = 0
    silence.connect(destination)
    silence.start()
    return { context, destination, source: null, played: null, track: 'none', files: new Map(), closed: false }
  } catch {
    return null
  }
}

/**
 * The context's clock starts moving soon: it renders sound. A context whose clock stands still (no sound device, as in
 * a headless browser on a server) would hold the recorder back waiting for sound, and nothing at all would be recorded.
 */
async function audioClockRuns(context: AudioContext): Promise<boolean> {
  const deadline = Date.now() + AUDIO_CLOCK_WAIT_MS
  void context.resume().catch(() => {})
  for (;;) {
    if (context.state === 'running' && context.currentTime > 0) return true
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

function closeAudio(audio: SessionAudio | null) {
  if (!audio) return
  audio.closed = true
  try { audio.source?.stop() } catch { /* already ended */ }
  audio.source = null
  void audio.context.close().catch(() => {})
}

/**
 * Plays `narration` into the recording at its first word, from where the Viewers are when it is late. Not cancelled
 * when the page re-renders: a newer arrival (`played`) or the end of the recording (`closed`) makes it give up.
 */
function mixNarration(audio: SessionAudio, narration: RecorderNarration) {
  audio.played = narration.key
  const wanted = () => !audio.closed && audio.played === narration.key
  const wait = narration.firstWordAt === undefined ? 0 : Math.max(0, narration.firstWordAt - Date.now())
  const file = narrationFile(audio, narration.audioUrl)
  setTimeout(() => {
    file.then(buffer => {
      if (!wanted()) return
      const late = narration.firstWordAt === undefined ? 0 : Date.now() - narration.firstWordAt
      const offset = late > NARRATION_SEEK_TOLERANCE_MS ? late / 1000 : 0
      if (offset >= buffer.duration) return
      try { audio.source?.stop() } catch { /* already ended */ }
      const source = audio.context.createBufferSource()
      source.buffer = buffer
      source.connect(audio.destination)
      source.onended = () => { if (audio.source === source) { audio.source = null; audio.track = 'none' } }
      audio.source = source
      audio.track = 'playing'
      source.start(0, offset)
    }).catch(() => { if (wanted()) audio.track = 'failed' })
  }, wait)
}

/** The decoded narration file, fetched once per recording. The API sends it with CORS, so no credentials are needed. */
function narrationFile(audio: SessionAudio, url: string): Promise<AudioBuffer> {
  let file = audio.files.get(url)
  if (!file) {
    file = fetch(url, { credentials: 'omit' })
      .then(response => { if (!response.ok) throw new Error(`narration ${response.status}`); return response.arrayBuffer() })
      .then(data => audio.context.decodeAudioData(data))
    file.catch(() => {}) // handled when it is played; not an unhandled rejection while waiting for the first word
    audio.files.set(url, file)
  }
  return file
}

/**
 * Records `video` (the live picture, or null while there is none). `start` begins, `stop` ends and gives a result to
 * review, `discard` throws the result away. Unmounting stops everything and keeps nothing.
 */
export function useCameraRecorder(video: HTMLVideoElement | null, narration: RecorderNarration | null = null) {
  const [state, setState] = useState<RecorderState>({ phase: 'idle', error: null })
  const videoRef = useRef(video)
  useEffect(() => { videoRef.current = video }, [video])
  const narrationRef = useRef(narration)
  useEffect(() => { narrationRef.current = narration }, [narration])
  const session = useRef<Session | null>(null)
  /** Waiting for the narration track to make sound before the recording begins. */
  const starting = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const resultUrl = useRef<string | null>(null)

  const finish = useCallback((current: Session) => {
    clearInterval(current.timer)
    current.stream.getTracks().forEach(track => track.stop())
    closeAudio(current.audio)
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

  const begin = useCallback((type: RecordingType, audio: SessionAudio | null) => {
    const canvas = document.createElement('canvas')
    canvas.width = RECORDING_WIDTH
    canvas.height = RECORDING_HEIGHT
    const context = canvas.getContext('2d')
    if (!context) {
      closeAudio(audio)
      setState({ phase: 'idle', error: 'Trình duyệt này không ghi được hình. Hãy dùng Chrome hoặc Edge bản mới.' })
      return
    }
    context.fillStyle = '#000'
    context.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT)
    const stream = canvas.captureStream(RECORDING_FPS)
    // The track stays silent between narrations.
    audio?.destination.stream.getAudioTracks().forEach(track => stream.addTrack(track))
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, { mimeType: type.mimeType, videoBitsPerSecond: RECORDING_BITS_PER_SECOND,
        ...(audio ? { audioBitsPerSecond: RECORDING_AUDIO_BITS_PER_SECOND } : {}) })
    } catch {
      closeAudio(audio)
      stream.getTracks().forEach(track => track.stop())
      setState({ phase: 'idle', error: 'Trình duyệt không bắt đầu ghi được. Thử lại hoặc dùng Chrome bản mới.' })
      return
    }

    const current: Session = { recorder, stream, chunks: [], bytes: 0, activeMs: 0, lastTick: performance.now(), type,
      stoppedBy: 'operator', timer: 0 as unknown as ReturnType<typeof setInterval>, audio }
    session.current = current
    recorder.ondataavailable = event => {
      if (!event.data || event.data.size === 0) return
      current.chunks.push(event.data)
      current.bytes += event.data.size
      if (current.bytes >= RECORDING_MAX_BYTES && current.recorder.state !== 'inactive' && current.stoppedBy === 'operator') stop('limit')
    }
    recorder.onstop = () => finish(current)
    recorder.onerror = () => stop('error')

    let shown: { seconds: number; bytes: number; waiting: boolean; narration: NarrationTrack } =
      { seconds: -1, bytes: -1, waiting: false, narration: 'none' }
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
      const next = { seconds: Math.floor(current.activeMs / 1000), bytes: current.bytes, waiting: !live,
        narration: current.audio?.track ?? 'none' }
      if (next.seconds !== shown.seconds || next.bytes !== shown.bytes || next.waiting !== shown.waiting
        || next.narration !== shown.narration) {
        shown = next
        setState({ phase: 'recording', ...next })
      }
    }
    try {
      recorder.start(1000)
    } catch {
      session.current = null
      closeAudio(audio)
      stream.getTracks().forEach(track => track.stop())
      setState({ phase: 'idle', error: 'Trình duyệt không bắt đầu ghi được. Thử lại hoặc dùng Chrome bản mới.' })
      return
    }
    current.timer = setInterval(tick, 1000 / RECORDING_FPS)
    tick()
  }, [finish, stop])

  const start = useCallback(() => {
    if (session.current || starting.current) return
    const type = recordingSupport()
    if (!type) {
      setState({ phase: 'idle', error: 'Trình duyệt này không ghi được hình. Hãy dùng Chrome hoặc Edge bản mới.' })
      return
    }
    // Opened from the Operator's click, so the browser lets it run.
    const audio = openAudio()
    if (!audio) {
      begin(type, null)
      return
    }
    starting.current = true
    void audioClockRuns(audio.context).then(runs => {
      starting.current = false
      if (!mounted.current) {
        closeAudio(audio)
        return
      }
      if (runs) {
        begin(type, audio)
        return
      }
      closeAudio(audio)
      begin(type, null)
    })
  }, [begin])

  // Each arrival's narration goes into the recording once, at the narration clock's moment; a recording started late
  // picks it up where the Viewers are, like a Viewer who joins late. A newer arrival replaces it; leaving the stop lets
  // it finish, as on the Student page.
  const recording = state.phase === 'recording'
  const narrationKey = narration?.key ?? null
  useEffect(() => {
    const current = session.current
    const now = narrationRef.current
    const audio = current?.audio
    if (!recording || !current || !audio || !now || audio.played === now.key) return
    mixNarration(audio, now)
  }, [recording, narrationKey])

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
      closeAudio(current.audio)
    }
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current)
  }, [])

  return { state, start, stop: () => stop('operator'), discard }
}

/** "12,4 MB" */
export function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`
}
