/**
 * ADR-0091: whether this browser draws the Viewer Twin, what the viewer chose for this Tour, and when a device turns
 * out too slow for it. The 2D map and the Tour page work without any of it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

/** `full`: wide screen, Twin beside the video; `phone-capable`: narrow screen, Twin on request; `none`: 2D map only. */
export type TwinCapability = 'full' | 'phone-capable' | 'none'

/** The live page puts the Twin beside the video from this width (the live view's two-column breakpoint). */
export const TWIN_WIDE_QUERY = '(min-width: 1024px)'
/** Below this reported memory (GB) the campus model is not loaded; a browser that reports none is not judged on it. */
export const TWIN_MIN_DEVICE_MEMORY_GB = 4

export function twinCapability({ webgl2, deviceMemory, wide }: { webgl2: boolean; deviceMemory?: number; wide: boolean }): TwinCapability {
  if (!webgl2 || (typeof deviceMemory === 'number' && deviceMemory < TWIN_MIN_DEVICE_MEMORY_GB)) return 'none'
  return wide ? 'full' : 'phone-capable'
}

let webgl2Probe: boolean | null = null

/** One throwaway WebGL2 context, asked once per page and released at once. */
function hasWebgl2(): boolean {
  if (webgl2Probe !== null) return webgl2Probe
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    webgl2Probe = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webgl2Probe = false
  }
  return webgl2Probe
}

const isWide = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(TWIN_WIDE_QUERY).matches

export function detectTwinCapability(): TwinCapability {
  if (typeof document === 'undefined') return 'none'
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return twinCapability({ webgl2: hasWebgl2(), deviceMemory, wide: isWide() })
}

/** `detectTwinCapability`, again whenever the window crosses the wide breakpoint. */
export function useTwinCapability(): TwinCapability {
  const [capability, setCapability] = useState(detectTwinCapability)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(TWIN_WIDE_QUERY)
    const update = () => setCapability(detectTwinCapability())
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  }, [])
  return capability
}

const preferenceKey = (tourId: string) => `campus-tour:viewer-twin:${tourId}`

/**
 * Whether the viewer had the Twin open on this Tour, kept across reloads; null until they choose. Storage may be
 * refused (private mode, a full quota): the choice then lasts for this page only.
 */
export function useTwinPreference(tourId: string): [boolean | null, (open: boolean) => void] {
  const [open, setOpenState] = useState<boolean | null>(() => {
    try {
      const stored = window.localStorage.getItem(preferenceKey(tourId))
      return stored === '1' ? true : stored === '0' ? false : null
    } catch {
      return null
    }
  })
  const setOpen = useCallback((value: boolean) => {
    setOpenState(value)
    try {
      window.localStorage.setItem(preferenceKey(tourId), value ? '1' : '0')
    } catch {
      // Not kept; the page still follows the choice.
    }
  }, [tourId])
  return [open, setOpen]
}

/** Frames drawn slower than this, for SLOW_SECONDS of drawing in a row, give the Twin up for the 2D map. */
export const FPS_FLOOR = 24
export const SLOW_SECONDS = 5
/** A gap this long between frames is an on-demand canvas resting, not a slow frame: it is not counted. */
export const IDLE_GAP_SECONDS = 0.5
/** Frames are judged in buckets of this much drawing time. */
const BUCKET_SECONDS = 1

export type FpsGuardState = { frames: number; time: number; slowFor: number; tripped: boolean }
export const FPS_GUARD_START: FpsGuardState = { frames: 0, time: 0, slowFor: 0, tripped: false }

/**
 * One drawn frame. Drawing time is cut into one-second buckets; a bucket under FPS_FLOOR adds its time to the slow run
 * and any faster bucket ends it. Once tripped it stays tripped.
 */
export function fpsGuardStep(state: FpsGuardState, delta: number): FpsGuardState {
  if (state.tripped || !(delta > 0) || delta >= IDLE_GAP_SECONDS) return state
  const frames = state.frames + 1, time = state.time + delta
  if (time < BUCKET_SECONDS) return { ...state, frames, time }
  const slowFor = frames / time < FPS_FLOOR ? state.slowFor + time : 0
  return { frames: 0, time: 0, slowFor, tripped: slowFor >= SLOW_SECONDS }
}

/**
 * The slow-device guard: `onFrameDelta` goes to the Twin scene (called every drawn frame, so it holds its count in a
 * ref and sets state only once, when the device is found too slow).
 *
 * drei's PerformanceMonitor is not used here: it counts frames per wall-clock window, so an on-demand canvas resting
 * between robot samples would read as a slow device.
 */
export function useFpsGuard(): { tooSlow: boolean; onFrameDelta: (seconds: number) => void; reset: () => void } {
  const [tooSlow, setTooSlow] = useState(false)
  const guard = useRef(FPS_GUARD_START)
  const onFrameDelta = useCallback((seconds: number) => {
    const before = guard.current
    guard.current = fpsGuardStep(before, seconds)
    if (guard.current.tripped && !before.tripped) setTooSlow(true)
  }, [])
  /** "Thử lại 3D": the viewer asks for the Twin back, so counting starts over and the guard may trip again. */
  const reset = useCallback(() => {
    guard.current = FPS_GUARD_START
    setTooSlow(false)
  }, [])
  return { tooSlow, onFrameDelta, reset }
}
