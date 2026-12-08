import { useRef, type ReactNode } from 'react'
import { isTap, type ScreenPoint } from './stop-markers'

/**
 * ADR-0088: a stop label the Viewer can tap or reach by keyboard. At least 44 px either way (WCAG 2.5.8 target), and a
 * press that moved TAP_SLOP_PX or more is taken as dragging the camera, so it opens nothing.
 */
export function StopButton({ label, onSelect, className = '', pressed, disabled, children }: {
  label: string
  onSelect: () => void
  className?: string
  /** A toggle's state, e.g. the vote button of the stop that holds this row's vote. */
  pressed?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  const down = useRef<ScreenPoint | null>(null)
  return <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled}
    className={`pointer-events-auto inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f62b8] ${className}`}
    onPointerDown={event => { down.current = { x: event.clientX, y: event.clientY } }}
    onClick={event => {
      // A keyboard press has no pointer press (`detail` 0); a mouse or touch press is checked against where it began.
      const start = event.detail === 0 ? null : down.current
      down.current = null
      if (isTap(start, { x: event.clientX, y: event.clientY })) onSelect()
    }}>
    {children}
  </button>
}
