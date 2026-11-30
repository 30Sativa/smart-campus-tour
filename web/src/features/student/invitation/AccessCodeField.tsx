// Lucian UX/UI Prompt #406 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#406
// Adapted for the invitation access code: 20 characters shown as four groups of five (the backend's
// display format), one real input laid over the boxes so screen readers and password managers see one
// field, the explicit "Vào tour" button instead of auto-submit, and a refused code is kept, not cleared.
import { useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react'
import '../../landing/lucian-ux.css'
import { ACCESS_CODE_GROUP, ACCESS_CODE_LENGTH, accessCodeChars, formatAccessCode } from './access-code'

const GROUP = ACCESS_CODE_GROUP
const GROUPS = ACCESS_CODE_LENGTH / GROUP

/** Position in the formatted text right after the n-th character. */
function formattedOffset(chars: number) {
  return chars + Math.max(0, Math.ceil(chars / GROUP) - 1)
}

type Props = {
  id: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  /** The code is being checked: the boxes ripple. */
  busy?: boolean
  invalid?: boolean
  /** Changes on each refused attempt, so the shake plays again for the same code. */
  errorKey?: number
  describedBy?: string
}

export function AccessCodeField({ id, value, onChange, disabled, busy, invalid, errorKey = 0, describedBy }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const pendingCaret = useRef<number | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [editedAfter, setEditedAfter] = useState<number | null>(null)
  const chars = accessCodeChars(value)
  const showError = !!invalid && editedAfter !== errorKey

  // Regrouping moves the browser caret to the end; put it back after the character just typed.
  useLayoutEffect(() => {
    const at = pendingCaret.current
    if (at === null || !input.current || document.activeElement !== input.current) return
    pendingCaret.current = null
    input.current.setSelectionRange(at, at)
  })

  const readCaret = () => {
    const el = input.current
    if (!el || document.activeElement !== el) { setCaret(null); return }
    setCaret(accessCodeChars(el.value.slice(0, el.selectionStart ?? el.value.length)).length)
  }

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const el = event.target
    const before = accessCodeChars(el.value.slice(0, el.selectionStart ?? el.value.length)).length
    const next = formatAccessCode(el.value)
    pendingCaret.current = formattedOffset(before)
    setCaret(before)
    setEditedAfter(errorKey)
    onChange(next)
  }

  const current = caret === null ? -1 : Math.min(GROUPS - 1, Math.floor(caret / GROUP))
  const rowClass = ['u406-row', showError && 'is-err is-shake', busy && 'is-busy'].filter(Boolean).join(' ')

  return <div className="ux u406">
    <div className="u406-wrap">
      {/* Keyed by the attempt so a second refusal of the same code shakes again. */}
      <div key={errorKey} className={rowClass} aria-hidden="true">
        {Array.from({ length: GROUPS }, (_, box) => {
          const group = chars.slice(box * GROUP, box * GROUP + GROUP)
          const cls = ['u406-b', group.length === GROUP && 'is-fill', box === current && !disabled && 'is-cur'].filter(Boolean).join(' ')
          return <div key={box} className={cls} style={{ '--i': box } as CSSProperties}>
            {Array.from({ length: GROUP }, (_, slot) => {
              const char = group[slot] ?? ''
              return <span key={`${slot}-${char}`} className={char ? 'u406-g is-pop' : 'u406-g'}>{char}</span>
            })}
          </div>
        })}
      </div>
      <input ref={input} id={id} className="u406-in" type="text" inputMode="text" autoComplete="off" autoCapitalize="characters"
        autoCorrect="off" spellCheck={false} maxLength={ACCESS_CODE_LENGTH + GROUPS - 1} value={value} disabled={disabled}
        onChange={change} onSelect={readCaret} onFocus={readCaret} onBlur={() => setCaret(null)}
        aria-invalid={invalid} aria-describedby={describedBy} required />
    </div>
  </div>
}
