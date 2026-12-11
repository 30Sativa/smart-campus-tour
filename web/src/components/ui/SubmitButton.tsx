// Lucian UX/UI Prompt #438 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#438
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { buttonClass, type ButtonKind } from './ui-classes'

/** How long the check stays before the button grows back out to its label. */
const DONE_MS = 1000

type Phase = 'idle' | 'busy' | 'done'

/**
 * The one action of a form or a dialog, while it is being saved (port of Lucian
 * #438): the label fades as the button shrinks into a spinning circle, a check
 * draws itself when the save lands, then the button grows back out to its
 * label. The caller still owns the outcome: `busy` comes from its mutation, and
 * `notify()` remains the one place a success is announced.
 *
 * The label stays in the accessibility tree the whole time, so the button keeps
 * its name; `aria-busy` says it is working and the live region beside it says
 * so in words, because the spinner is drawn for the eye only.
 */
export function SubmitButton({
  busy,
  busyLabel = 'Đang lưu',
  doneLabel = '',
  doneTone = 'success',
  kind = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  className = '',
  onClick,
  children,
  ...rest
}: {
  busy: boolean
  /** What a screen reader hears while it saves, since the spinner says nothing. */
  busyLabel?: string
  /**
   * Announced once the save lands. Empty by default, because `notify()` is the
   * one place a success is announced; set it only where nothing else says so.
   */
  doneLabel?: string
  /** `none` keeps the button's own colours while the check draws, for a danger action. */
  doneTone?: 'success' | 'none'
  kind?: ButtonKind
  size?: 'sm' | 'md' | 'lg'
  type?: 'button' | 'submit'
  disabled?: boolean
  className?: string
  onClick?: () => void
  children: ReactNode
  'aria-label'?: string
  title?: string
  form?: string
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [full, setFull] = useState<number | null>(null)
  // The check is shown on the falling edge of `busy`, worked out while
  // rendering rather than in an effect, so the button never draws a frame of
  // the wrong phase. `wasBusy` is state, not a ref, so a double render agrees
  // with itself.
  const [wasBusy, setWasBusy] = useState(busy)
  const [done, setDone] = useState(false)
  if (wasBusy !== busy) {
    setWasBusy(busy)
    setDone(!busy)
  }
  const phase: Phase = busy ? 'busy' : done ? 'done' : 'idle'

  // Measured at its natural width while the label is showing, so the circle has
  // somewhere to grow back to. The pinned width is dropped first, or the
  // measurement would only read back the width set last time.
  useLayoutEffect(() => {
    const element = button.current
    if (phase !== 'idle' || !element) return
    const pinned = element.style.width
    element.style.width = 'auto'
    const width = Math.ceil(element.getBoundingClientRect().width)
    element.style.width = pinned
    if (width > 0) setFull((before) => (before === width ? before : width))
  }, [phase, children, size])

  // The only thing on a clock: how long the check stays before the button grows
  // back out to its label.
  useEffect(() => {
    if (phase !== 'done') return
    const timer = window.setTimeout(() => setDone(false), DONE_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  const circle = size === 'sm' ? 32 : 40
  const shrunk = phase !== 'idle'
  const showCheck = phase === 'done'

  return (
    <>
      <button
        {...rest}
        ref={button}
        type={type}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        onClick={onClick}
        style={{ width: shrunk ? circle : full ?? undefined, borderRadius: shrunk ? 9999 : undefined }}
        className={`ui-submit ${phase === 'idle' && full !== null ? 'ui-submit-grow' : ''} relative shrink-0 overflow-hidden ${buttonClass(kind, size)} ${showCheck && doneTone === 'success' ? '!border-[#a7f3d0] !bg-[#ecfdf5] !text-[#15803d] !shadow-none' : ''} ${className}`}
      >
        <span className={`ui-submit-label flex items-center gap-2 ${shrunk ? 'scale-90 opacity-0 blur-[3px]' : ''}`}>
          {children}
        </span>
        {phase === 'busy' && (
          <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
            <span className="size-[18px] animate-spin rounded-full border-2 border-current/30 border-t-current motion-reduce:animate-none" />
          </span>
        )}
        {showCheck && (
          <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
            <Check size={19} strokeWidth={2.8} className="ui-draw" style={{ '--len': 24 } as CSSProperties} />
          </span>
        )}
      </button>
      <span className="sr-only" role="status">{busy ? busyLabel : showCheck ? doneLabel : ''}</span>
    </>
  )
}
