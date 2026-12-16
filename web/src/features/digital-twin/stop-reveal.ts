import { useState } from 'react'

/** The end point's key among the revealed stops; route stop ids are GUIDs, so it never meets one. */
export const END_POINT_ID = 'route-end'

/**
 * Whether a route stop prints its name and state words ("1 vách tường · Đã tham quan"). With names on, every stop does.
 * With names off, only the stop the viewer tapped open or selected: the others keep their number, so a moving robot is
 * not covered by text, and the stop being driven to stands out by its colour.
 */
export function stopNameShown({ showLabel, emphasis, revealed }: { showLabel: boolean; emphasis: 'target' | 'selected' | null; revealed: boolean }): boolean {
  return showLabel || revealed || emphasis === 'selected'
}

/** A tap on the canvas itself, not on a label or button floating over it (those bubble up to the canvas's container). */
export const onCanvas = (event: { target: EventTarget | null }) => (event.target as Element | null)?.tagName === 'CANVAS'

/**
 * Names off: a tap on a stop prints its name until the same stop is tapped again or the empty map is tapped. R3F calls a
 * miss only for a click that moved 2 px or less, so dragging the camera hides nothing. Names on, nothing is revealed.
 */
export function useStopReveal(showLabels: boolean) {
  const [revealed, setRevealed] = useState<string | null>(null)
  return {
    revealedId: showLabels ? null : revealed,
    toggle: (id: string) => { if (!showLabels) setRevealed(value => value === id ? null : id) },
    /** Answers the route's `onPointerMissed`; true when it was a tap on the empty map. */
    miss: (event: { target: EventTarget | null }) => {
      if (!onCanvas(event)) return false
      setRevealed(null)
      return true
    },
  }
}
