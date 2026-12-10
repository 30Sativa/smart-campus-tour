import type { ReactNode } from 'react'
import { inputClass } from '../../../components/ui/ui-classes'

export const NARRATION_MAX_TEXT = 4000

/**
 * The narration text box shared by the POI narration panel and the POI create form (ADR-0079): the text with its
 * count, "Nghe thử", the length estimate, a line under the box and the server's refusal of the text.
 */
export function NarrationTextField({ id, label, value, onChange, listen, estimate, hint, error, className = inputClass }: {
  id: string; label: string; value: string; onChange: (text: string) => void; listen: ReactNode; estimate: string | null
  hint?: ReactNode; error?: string | null
  /** The input style of the surrounding form. */
  className?: string
}) {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  return <div>
    <label className="block text-sm font-medium text-[#2d3748]" htmlFor={id}>{label}</label>
    <textarea id={id} className={`${className} mt-1.5`} rows={5} maxLength={NARRATION_MAX_TEXT} value={value}
      aria-invalid={error ? true : undefined} aria-describedby={[hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined}
      onChange={event => onChange(event.target.value)} placeholder="Nhập nội dung giới thiệu tại điểm này…" />
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
      {listen}
      <span className="ml-auto text-xs text-[#718096] tabular-nums">{value.length}/{NARRATION_MAX_TEXT}</span>
    </div>
    {estimate && <p className="mt-1 text-xs text-[#64748b]" aria-live="polite">{estimate}</p>}
    {hint && <p id={hintId} className="mt-1 text-xs text-[#718096]">{hint}</p>}
    {error && <p id={errorId} role="alert" className="mt-1 text-xs text-[#b23e31]">{error}</p>}
  </div>
}
