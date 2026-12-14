// Lucian UX/UI Prompt #452 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#452
// Adapted for the Student AI question: the attach button is the optional microphone, there is no model
// picker, and an answer cannot be cancelled (no API for it), so the send arrow never turns into stop;
// the border light runs while the assistant answers. Enter sends, Shift+Enter starts a new line.
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { Mic, MicOff } from 'lucide-react'
import '../../landing/lucian-ux.css'

const LINE = 24
const MAX_HEIGHT = 4 * LINE

type Props = {
  value: string
  onChange: (value: string) => void
  /** Called with the question; the parent clears the value. */
  onSubmit: (text: string) => void
  label: string
  placeholder: string
  disabled?: boolean
  /** The assistant is answering: sending waits and the border light runs. */
  answering?: boolean
  maxLength?: number
  voice?: { listening: boolean; onToggle: () => void }
  /** Each new value moves focus into the box, caret at the end (a question filled in for the viewer). */
  focusKey?: number
  compact?: boolean
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

export function AiPromptBox({ value, onChange, onSubmit, label, placeholder, disabled, answering = false, maxLength, voice, focusKey, compact = false }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const send = useRef<HTMLButtonElement>(null)
  const ready = useRef(false)
  const wasAnswering = useRef(answering)
  const canSend = !!value.trim() && !answering

  const bump = (scale: number) => {
    const el = send.current
    if (!el || reducedMotion() || typeof el.animate !== 'function') return
    el.animate([{ transform: 'scale(1)' }, { transform: `scale(${scale})`, offset: .35 }, { transform: 'scale(1.06)', offset: .7 }, { transform: 'scale(1)' }], { duration: 460, easing: 'ease-out' })
  }

  // Grow with the text up to four lines, then scroll inside.
  useLayoutEffect(() => {
    const ta = area.current
    if (!ta) return
    const from = ta.offsetHeight
    ta.style.transition = 'none'
    ta.style.height = '0px'
    const full = ta.scrollHeight
    const to = Math.max(LINE, Math.min(MAX_HEIGHT, full))
    ta.style.height = `${from || LINE}px`
    void ta.offsetHeight
    ta.style.transition = ''
    ta.style.height = `${to}px`
    ta.style.overflowY = full > MAX_HEIGHT ? 'auto' : 'hidden'
  }, [value])

  useEffect(() => {
    const can = !!value.trim()
    if (can && !ready.current && !answering) bump(.86)
    ready.current = can
  }, [value, answering])

  useEffect(() => {
    const ta = area.current
    if (focusKey === undefined || !ta) return
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [focusKey])

  useEffect(() => {
    if (wasAnswering.current && !answering) bump(.9)
    wasAnswering.current = answering
  }, [answering])

  const fly = (text: string) => {
    const host = root.current, frame = box.current, ta = area.current
    if (!host || !frame || !ta || reducedMotion()) return
    const ghost = document.createElement('div')
    if (typeof ghost.animate !== 'function') return
    ghost.className = 'u452-fly'
    ghost.textContent = text
    ghost.setAttribute('aria-hidden', 'true')
    ghost.style.left = `${frame.offsetLeft + ta.offsetLeft}px`
    ghost.style.top = `${frame.offsetTop + ta.offsetTop}px`
    ghost.style.width = `${ta.clientWidth}px`
    host.appendChild(ghost)
    const motion = ghost.animate([{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: 'translateY(-22px) scale(.97)', filter: 'blur(3px)' }],
      { duration: 420, easing: 'cubic-bezier(.3,.6,.3,1)', fill: 'forwards' })
    motion.onfinish = () => ghost.remove()
  }

  const submit = () => {
    if (!canSend) return
    fly(value)
    bump(.82)
    onSubmit(value)
    if (compact) area.current?.focus({ preventScroll: true })
  }

  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  // A click on the padding of the box still lands in the field, as in a native text box.
  const focusField = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    area.current?.focus({ preventScroll: true })
  }

  return <div ref={root} className={`ux u452${compact ? ' u452--compact' : ''}${answering ? ' is-gen' : ''}`}>
    <div ref={box} className="u452-box" onMouseDown={focusField}>
      <i className="u452-glow" aria-hidden="true" />
      <textarea ref={area} className="u452-ta" rows={1} value={value} maxLength={maxLength} disabled={disabled}
        onChange={event => onChange(event.target.value)} onKeyDown={keyDown} placeholder={placeholder} aria-label={label} />
      <div className="u452-bar">
        {voice && <button type="button" className={voice.listening ? 'u452-add is-rec' : 'u452-add'} onClick={voice.onToggle}
          title={voice.listening ? 'Đang nghe...' : 'Nói câu hỏi qua Micro'} aria-label={voice.listening ? 'Đang nghe...' : 'Nói câu hỏi qua Micro'}>
          {voice.listening ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
        </button>}
        <button ref={send} type="button" className="u452-send" onClick={submit} disabled={!canSend}
          title="Gửi câu hỏi" aria-label="Gửi câu hỏi">
          {compact ? 'Gửi' : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5.5M6 11l6-6 6 6" /></svg>}
        </button>
      </div>
    </div>
  </div>
}
