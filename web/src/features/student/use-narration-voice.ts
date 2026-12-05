/**
 * Plays the prepared narration of the stop the robot has just reached, in the Student's own browser.
 *
 * The Quest live stream is video only (robot/quest-stream drops audio), so the voice is produced here:
 * the POI's `audioUrl` file when one is set (ADR-0081: the server's one HoaiMy voice, the same on every browser),
 * otherwise, or when that file cannot be played, the narration text read aloud by the browser's Vietnamese speech
 * voice. Each arrival plays once; "Nghe lại" plays it again.
 *
 * Narration clock (docs/architecture.md): when the server says when the narration starts (`startsAt`), the voice waits
 * until that moment plus the live video's delay (`STREAM_DELAY_MS`), so it matches the subtitles the MC shows in the
 * headset video. A page that arrives late starts from the sentence being read, like everyone else.
 *
 * Browsers refuse sound before the visitor has clicked the page. In that case `blocked` turns true and the
 * pending narration starts as soon as `enable()` is called from a click.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

export type NarrationSource = {
  poiId: string
  text: string
  audioUrl?: string
  /** True while the robot is presenting this stop (Tour step OBSERVING). */
  isPlaying: boolean
  /**
   * When the narration starts in the headset (`Date.now()` milliseconds, already moved to this browser's clock).
   * Absent from an older server, or before the arrival time is known: the narration starts on arrival.
   */
  startsAt?: number
}

export type NarrationVoice = {
  /** Sound is coming out right now. */
  speaking: boolean
  /** The browser refused to start sound without a click. */
  blocked: boolean
  /** Voices are listed but none speaks Vietnamese, so the text would be read with a foreign accent. */
  noVietnameseVoice: boolean
  /** Call from a click: unlocks sound and starts the narration that was refused. */
  enable: () => void
  /** Plays the current stop's narration again from the start. */
  replay: () => void
  stop: () => void
  /**
   * The sentence being read right now, for the subtitle over the video. While the page is muted the subtitle still
   * runs, timed from each sentence's length; null when there is nothing to read.
   */
  caption: string | null
}

const MAX_CHUNK = 180

/** Speech speed of the browser voice: a little under normal (1), so Students follow a guide's pace over the live video. */
export const NARRATION_RATE = 0.85

/** Reading pace used to time the subtitles while muted: about the browser voice at `NARRATION_RATE`. */
const SILENT_CHARS_PER_SECOND = 12
const SILENT_MIN_LINE_MS = 1800

/**
 * The live video reaches the page about this long after the headset shows it (screen capture, encoding, relay). The
 * voice waits as long, so it is heard with the MC's subtitles in the video rather than ahead of them.
 */
export const STREAM_DELAY_MS = 1200

/** Late by less than this: start from the first word rather than cut it. */
const SEEK_TOLERANCE_MS = 350

/** `Date.now()` at which this page plays the first word, or undefined when the server gave no time. */
export function voiceStartsAt(source: NarrationSource): number | undefined {
  return source.startsAt === undefined ? undefined : source.startsAt + STREAM_DELAY_MS
}

/** How far into the narration this page should already be (ms): 0 before the start or when barely late. */
export function narrationElapsedMs(source: NarrationSource, now = Date.now()): number {
  const first = voiceStartsAt(source)
  const late = first === undefined ? 0 : now - first
  return late > SEEK_TOLERANCE_MS ? late : 0
}

/** The sentence being read `elapsedMs` into the narration, timed like the muted subtitles; `chunks.length` once over. */
export function chunkAtElapsed(chunks: readonly string[], elapsedMs: number): number {
  let end = 0
  for (let index = 0; index < chunks.length; index++) {
    end += silentLineMs(chunks[index])
    if (elapsedMs < end) return index
  }
  return chunks.length
}

/** How long a subtitle line stays up while muted. */
export function silentLineMs(line: string): number {
  return Math.max(SILENT_MIN_LINE_MS, Math.round((line.length / SILENT_CHARS_PER_SECOND) * 1000))
}

/** Sentence-sized chunks: Chrome silently stops one long utterance after about 15 seconds. */
export function splitForSpeech(text: string, max = MAX_CHUNK): string[] {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?…;:]+[.!?…;:]*/g) ?? []
  const chunks: string[] = []
  for (const raw of sentences) {
    const sentence = raw.trim()
    if (!sentence) continue
    if (sentence.length <= max) { chunks.push(sentence); continue }
    let line = ''
    for (const word of sentence.split(' ')) {
      if (line && (line + ' ' + word).length > max) { chunks.push(line); line = word }
      else line = line ? `${line} ${word}` : word
    }
    if (line) chunks.push(line)
  }
  return chunks
}

/** The one narration voice every viewer should hear: Edge's neural "Microsoft HoaiMy Online (Natural)". */
export const NARRATION_VOICE_NAME = 'HoaiMy'

/**
 * A Vietnamese voice: HoaiMy whenever the browser offers it, so every viewer hears the same guide rather than
 * whichever Natural voice happens to be listed first; then another Natural voice, the installed (offline) one, any.
 */
export function pickVietnameseVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const vi = voices.filter((v) => v.lang?.toLowerCase().replace('_', '-').startsWith('vi'))
  const named = (pattern: RegExp) => vi.find((v) => pattern.test(v.name ?? ''))
  return named(new RegExp(NARRATION_VOICE_NAME, 'i')) ?? named(/natural/i) ?? vi.find((v) => v.localService) ?? vi[0]
}

function speechApi(): SpeechSynthesis | undefined {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined
}

function hasUserActivation(): boolean {
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
  return activation ? activation.hasBeenActive : true
}

type RunCallbacks = { done: () => void; refused: () => void; line?: (text: string) => void }
type FileCallbacks = RunCallbacks & { failed: () => void }

/**
 * The subtitle line of a narration file at `currentTime`: the file has no timing of its own, so each sentence chunk
 * gets the share of the duration its length has of the whole text. Null before the duration is known.
 */
export function captionAt(chunks: readonly string[], currentTime: number, duration: number): string | null {
  if (!chunks.length || !Number.isFinite(duration) || duration <= 0) return null
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const reached = Math.max(0, Math.min(1, currentTime / duration)) * total
  let start = 0
  for (const chunk of chunks) {
    start += chunk.length
    if (reached < start) return chunk
  }
  return chunks[chunks.length - 1]
}

function sameFile(el: HTMLAudioElement, url: string): boolean {
  try { return !!el.src && el.src === new URL(url, window.location.href).href } catch { return false }
}

/**
 * Plays a prepared narration file; `text` gives the subtitle lines. `failed`: the file could not be loaded or played.
 * `firstWordAt`: the `Date.now()` the file's start belongs to; a late start skips what was already said.
 */
function playFile(el: HTMLAudioElement, url: string, text: string, { done, refused, failed, line }: FileCallbacks,
  firstWordAt?: number): void {
  const chunks = splitForSpeech(text)
  // A file loaded ahead of time (`preload`) is kept, so the voice starts without a download.
  if (!sameFile(el, url)) el.src = url
  el.currentTime = 0
  const catchUp = () => {
    const late = firstWordAt === undefined ? 0 : Date.now() - firstWordAt
    if (late > SEEK_TOLERANCE_MS) el.currentTime = late / 1000
  }
  catchUp()
  // Before its length is known a browser may ignore the position: set it again once the file is loaded.
  el.onloadedmetadata = catchUp
  el.onended = done
  el.onerror = failed
  el.onpause = done
  el.ontimeupdate = () => { const caption = captionAt(chunks, el.currentTime, el.duration); if (caption) line?.(caption) }
  el.play().catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'NotAllowedError') refused()
    else failed()
  })
}

/** Queues the narration text sentence by sentence on the browser's speech voice, from sentence `from`. */
function speakText(api: SpeechSynthesis, text: string, voice: SpeechSynthesisVoice | undefined, { done, refused, line }: RunCallbacks,
  from = 0): boolean {
  const chunks = splitForSpeech(text).slice(from)
  if (chunks.length === 0) return false
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk)
    utterance.lang = voice?.lang ?? 'vi-VN'
    if (voice) utterance.voice = voice
    utterance.rate = NARRATION_RATE
    // The subtitle follows the sentence the voice is reading.
    utterance.onstart = () => line?.(chunk)
    if (index === chunks.length - 1) utterance.onend = done
    utterance.onerror = (event) => { if (event.error === 'not-allowed') refused(); else done() }
    api.speak(utterance)
  })
  return true
}

export function useNarrationVoice(narration: NarrationSource | undefined, muted: boolean): NarrationVoice {
  const [speaking, setSpeaking] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [noVietnameseVoice, setNoVietnameseVoice] = useState(false)
  const [caption, setCaption] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const voice = useRef<SpeechSynthesisVoice | undefined>(undefined)
  /** poiId whose arrival has already been narrated (or skipped while muted); cleared while the robot travels. */
  const handled = useRef<string | null>(null)
  /** Bumped on every start so callbacks of an older narration are ignored. */
  const run = useRef(0)
  const latest = useRef(narration)
  useEffect(() => { latest.current = narration })
  /** Next subtitle line while muted. */
  const silentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const shown = useRef({ caption, speaking })
  useEffect(() => { shown.current = { caption, speaking } })

  useEffect(() => {
    const api = speechApi()
    if (!api) return
    const load = () => {
      const voices = api.getVoices()
      voice.current = pickVietnameseVoice(voices)
      setNoVietnameseVoice(voices.length > 0 && !voice.current)
    }
    load()
    api.addEventListener?.('voiceschanged', load)
    return () => api.removeEventListener?.('voiceschanged', load)
  }, [])

  /** Silences the device; the playing narration's own pause/cancel events clear `speaking`. */
  const silence = useCallback(() => {
    clearTimeout(silentTimer.current)
    audio.current?.pause()
    speechApi()?.cancel()
  }, [])

  /** Loads the next narration file while the MC is still greeting; never cuts a file that is still playing. */
  const preload = useCallback((url: string) => {
    if (!audio.current) audio.current = new Audio()
    const el = audio.current
    if (el.paused === false || sameFile(el, url)) return
    // The finished narration's handlers must not react to this file loading or failing.
    el.onended = el.onerror = el.onpause = el.ontimeupdate = el.onloadedmetadata = null
    el.preload = 'auto'
    el.src = url
  }, [])

  /** `synced`: follow the narration clock (on arrival, after a refused start); false starts from the first word. */
  const start = useCallback((source: NarrationSource, synced = false) => {
    run.current += 1
    silence()
    const id = run.current
    setCaption(null)
    // The browser voice has no file to seek: it starts from the sentence being read at this moment.
    const from = () => synced ? chunkAtElapsed(splitForSpeech(source.text), narrationElapsedMs(source)) : 0
    const callbacks: RunCallbacks = {
      done: () => { if (run.current === id) { setSpeaking(false); setCaption(null) } },
      refused: () => { if (run.current === id) { setSpeaking(false); setCaption(null); setBlocked(true) } },
      line: (text) => { if (run.current === id) setCaption(text) },
    }

    if (source.audioUrl) {
      if (!audio.current) audio.current = new Audio()
      // The file did not load (server voice down, network): read the text with the browser voice instead, once.
      let fellBack = false
      const failed = () => {
        if (run.current !== id || fellBack) return
        fellBack = true
        const api = speechApi()
        if (!api || !speakText(api, source.text, voice.current, callbacks, from())) callbacks.done()
      }
      playFile(audio.current, source.audioUrl, source.text, { ...callbacks, failed }, synced ? voiceStartsAt(source) : undefined)
    } else {
      const api = speechApi()
      if (!api) return
      if (!hasUserActivation()) { callbacks.refused(); return }
      if (!speakText(api, source.text, voice.current, callbacks, from())) return
    }
    setBlocked(false)
    setSpeaking(true)
  }, [silence])

  /** Subtitles without sound, from sentence `from`: the muted page still reads along. */
  const showSilently = useCallback((source: NarrationSource, from = 0) => {
    run.current += 1
    silence()
    const id = run.current
    const chunks = splitForSpeech(source.text)
    setSpeaking(false)
    const step = (index: number) => {
      if (run.current !== id) return
      if (index >= chunks.length) { setCaption(null); return }
      setCaption(chunks[index])
      silentTimer.current = setTimeout(() => step(index + 1), silentLineMs(chunks[index]))
    }
    step(from)
  }, [silence])

  // Arriving at a stop starts its narration once, at the narration clock's moment; travelling between stops re-arms it.
  useEffect(() => {
    if (!narration) { handled.current = null; return }
    if (!narration.isPlaying || handled.current === narration.poiId) return
    const firstWord = voiceStartsAt(narration)
    const wait = firstWord === undefined ? 0 : Math.max(0, firstWord - Date.now())
    if (wait > 0 && narration.audioUrl && !muted) preload(narration.audioUrl)
    const timer = setTimeout(() => {
      handled.current = narration.poiId
      if (muted) showSilently(narration, chunkAtElapsed(splitForSpeech(narration.text), narrationElapsedMs(narration)))
      else start(narration, true)
    }, wait)
    return () => clearTimeout(timer)
  }, [narration, muted, start, showSilently, preload])

  // Muting cuts the voice at once; the subtitles carry on from the sentence that was being read.
  useEffect(() => {
    if (!muted) return
    const { caption: line, speaking: wasSpeaking } = shown.current
    const current = latest.current
    // Nothing audible (or subtitles already running silently): leave it as it is.
    if (!wasSpeaking || !current) return
    run.current += 1
    silence()
    const from = Math.max(0, line ? splitForSpeech(current.text).indexOf(line) : 0)
    const timer = setTimeout(() => showSilently(current, from), 0)
    return () => clearTimeout(timer)
  }, [muted, silence, showSilently])

  // Leaving the page or the Tour ending stops any sound.
  useEffect(() => () => { run.current += 1; silence() }, [silence])

  const replay = useCallback(() => {
    const current = latest.current
    if (current) start(current)
  }, [start])

  const enable = useCallback(() => {
    setBlocked(false)
    const current = latest.current
    if (current?.isPlaying) start(current, true)
  }, [start])

  const stop = useCallback(() => { run.current += 1; silence(); setSpeaking(false); setCaption(null) }, [silence])

  const on = speaking && !muted
  return { speaking: on, blocked, noVietnameseVoice, enable, replay, stop, caption }
}

/**
 * Reads `text` once with the same voice and sentence chunks the Student page uses, for the POI form's
 * "Nghe thử" button. Called from a click, so the browser allows the sound. Returns a function that stops it.
 */
export function previewNarration(text: string, onEnd: () => void): () => void {
  const api = speechApi()
  if (!api || !splitForSpeech(text).length) { onEnd(); return () => {} }
  api.cancel()
  let finished = false
  const done = () => { if (!finished) { finished = true; onEnd() } }
  speakText(api, text, pickVietnameseVoice(api.getVoices()), { done, refused: done })
  return () => { api.cancel(); done() }
}

/** False when the browser has no speech synthesis at all. */
export const canPreviewNarration = () => !!speechApi()
