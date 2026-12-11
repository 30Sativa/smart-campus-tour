// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Copy } from 'lucide-react'
import { buttonClass, type ButtonKind } from './ui-classes'
import { copyText } from './clipboard'
import { notify } from './toast-store'

/** How long the check stays before the button goes back to its copy icon (Lucian #008). */
const BACK_MS = 1800

/**
 * Copy one value, with the answer on the button itself (port of Lucian #008):
 * the stacked squares turn out as a check draws itself in, a sheen crosses the
 * button once, and the label reads "Đã sao chép" until it goes back.
 *
 * The button is the whole feedback, so nothing is announced twice: a success
 * raises no toast unless `successNotice` asks for one (a value whose detail
 * cannot fit on a button, such as a new password). A refusal has to tell the
 * reader to copy by hand: inside a dialog or a form `onFailed` keeps that line
 * beside the value, everywhere else it is the one error toast.
 */
export function CopyButton({
  text,
  label,
  copiedLabel = 'Đã sao chép',
  ariaLabel,
  kind = 'secondary',
  size = 'sm',
  className = '',
  successNotice,
  onCopied,
  onFailed,
}: {
  /** The value to copy, or a function returning it when it is read at press time. */
  text: string | (() => string)
  /** Visible label; left out for an icon-only button, which then needs `ariaLabel`. */
  label?: string
  copiedLabel?: string
  ariaLabel?: string
  kind?: ButtonKind
  size?: 'sm' | 'md' | 'lg'
  className?: string
  /** Raises the one success toast as well, for a value the button cannot describe. */
  successNotice?: { title: string; detail?: string }
  onCopied?: () => void
  /** Takes over the refusal, for a dialog or form that says it beside the value instead of in a toast. */
  onFailed?: () => void
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const press = async () => {
    const value = typeof text === 'function' ? text() : text
    const ok = await copyText(value)
    if (!ok) {
      if (onFailed) onFailed()
      else notify({ tone: 'error', title: 'Chưa sao chép được', detail: 'Trình duyệt không cho ghi vào bộ nhớ tạm. Hãy chọn nội dung trên màn hình rồi sao chép thủ công.' })
      return
    }
    if (successNotice) notify(successNotice)
    onCopied?.()
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), BACK_MS)
  }

  return (
    <button
      type="button"
      onClick={press}
      // A visible label is the button's name, so it is not repeated in an aria-label; the check is
      // announced by the live region below instead.
      aria-label={ariaLabel ?? (label ? undefined : 'Sao chép')}
      className={`relative overflow-hidden ${buttonClass(kind, size)} ${copied ? '!border-[#a7f3d0] !bg-[#ecfdf5] !text-[#15803d]' : ''} ${label ? '' : size === 'sm' ? '!px-2' : '!px-2.5'} ${className}`}
    >
      <span className="relative grid size-4 shrink-0 place-items-center" aria-hidden="true">
        <Copy
          size={15}
          className={`absolute transition-[opacity,transform] duration-250 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none ${copied ? 'scale-40 rotate-[30deg] opacity-0' : ''}`}
        />
        {copied && <Check size={16} strokeWidth={2.6} className="ui-draw absolute" style={{ '--len': 24 } as CSSProperties} />}
      </span>
      {label && <span>{copied ? copiedLabel : label}</span>}
      {copied && (
        <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <span className="ui-sheen block size-full bg-[linear-gradient(100deg,transparent_20%,rgba(21,128,61,0.18)_50%,transparent_80%)]" />
        </span>
      )}
      {/* An icon-only button has no text to carry the change, so it gets the live region. A visible
          label is the button's name and already reads "Đã sao chép", which would otherwise be said twice. */}
      {!label && <span className="sr-only" role="status">{copied ? copiedLabel : ''}</span>}
    </button>
  )
}
