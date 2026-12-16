import { useId, useState, type ReactNode } from 'react'
import { ConfirmationDialog } from './ConfirmationDialog'
import { inputClass } from './ui-classes'

/**
 * A delete that cannot be undone, confirmed by typing the exact name of what goes (ADR-0102: a route or a POI no Tour or
 * route uses). The confirm button stays off until the typed text matches; the server checks the rule again and may refuse.
 */
export function TypedNameDeleteDialog({ name, title, description, confirmLabel, busy, error, refusal, onConfirm, onCancel }: {
  name: string
  title: string
  description: ReactNode
  confirmLabel: string
  busy: boolean
  error?: string | null
  /** What blocked the delete on the server, shown under the field. */
  refusal?: ReactNode
  onConfirm: () => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const matches = typed.trim() === name.trim()
  return (
    <ConfirmationDialog open tone="danger" withReason={false} title={title} confirmLabel={confirmLabel} busyLabel="Đang xóa…"
      busy={busy} confirmDisabled={!matches} error={error} description={description}
      onConfirm={() => { if (matches) onConfirm() }} onCancel={onCancel}>
      <label htmlFor={inputId} className="block text-[13px] font-medium text-[#334155]">
        Gõ đúng tên <span className="rounded bg-[#f1f5f9] px-1.5 py-0.5 font-semibold text-[#0f172a]">{name}</span> để xác nhận
      </label>
      <input id={inputId} value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" spellCheck={false}
        aria-invalid={typed.length > 0 && !matches} className={`${inputClass} mt-2`} />
      {typed.length > 0 && !matches && <p className="mt-1 text-xs text-[#b23e31]">Tên chưa khớp.</p>}
      {refusal}
    </ConfirmationDialog>
  )
}
