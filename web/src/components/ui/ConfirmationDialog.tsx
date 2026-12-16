import { useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TriangleAlert, X } from 'lucide-react'
import { buttonClass } from './ui-classes'
import { SubmitButton } from './SubmitButton'
import { useOverlay } from './use-overlay'

const scrim = 'fixed inset-0 bg-[#0f172a]/35 backdrop-blur-[2px] transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none'

/**
 * Every operational action that ends, overrides or re-routes something goes
 * through here (web/AGENTS.md §7). `requireReason` makes the note mandatory,
 * which is what the audit log needs for End early and Reassign.
 */
export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = 'default',
  requireReason = false,
  reasonLabel = 'Lý do / ghi chú',
  reasonNote,
  withReason = true,
  reasonPlaceholder = 'Ghi lại để đồng nghiệp và nhật ký vận hành hiểu vì sao…',
  busyLabel = 'Đang gửi…',
  busy = false,
  confirmDisabled = false,
  reasonDisabled = false,
  minReasonLength = 0,
  error,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  /** `warn`: needs attention (amber mark, normal button); `danger`: loses data or cannot be undone (red mark and button). */
  tone?: 'default' | 'warn' | 'danger'
  requireReason?: boolean
  reasonLabel?: string
  /** Put before "bắt buộc"/"tùy chọn" in the label's brackets, e.g. "GATE A" gives "… (GATE A, bắt buộc)". */
  reasonNote?: string
  /** False for a decision that needs no note (e.g. approving a group). */
  withReason?: boolean
  reasonPlaceholder?: string
  busyLabel?: string
  busy?: boolean
  /** The decision is no longer possible (e.g. the server withdrew it while the dialog was open); say why in `children`. */
  confirmDisabled?: boolean
  /** Nothing can be decided yet, so typing a reason would be wasted (e.g. something still blocks the action). */
  reasonDisabled?: boolean
  /** The reason must have at least this many characters after trimming (a required reason only). */
  minReasonLength?: number
  error?: string | null
  onConfirm: (reason: string) => void
  onCancel: () => void
  children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  const titleId = useId()
  const reasonId = useId()
  const close = () => {
    setReason('')
    onCancel()
  }
  const panelRef = useOverlay(open, close)
  if (!open) return null
  const reasonLength = reason.trim().length
  const missingReason = withReason && requireReason && (!reasonLength || reasonLength < minReasonLength)
  const danger = tone === 'danger'
  const marked = danger || tone === 'warn'

  // Keep confirmations outside the scroll container of any dialog that opened them.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className={scrim} onClick={close} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-[#e2e8f0] bg-white p-6 shadow-[0_20px_48px_rgba(31,49,77,0.18)] transition-[opacity,transform] duration-300 ease-out starting:translate-y-2 starting:scale-[0.98] starting:opacity-0 motion-reduce:transition-none focus-visible:outline-none"
      >
        <div className="flex items-start gap-3">
          {marked && (
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${danger ? 'bg-[#fff1ef] text-[#b23e31]' : 'bg-amber-50 text-amber-700'}`} aria-hidden="true">
              <TriangleAlert size={20} />
            </span>
          )}
          <div className="min-w-0 flex-1 pr-6">
            <h2 id={titleId} className="text-lg font-semibold tracking-[-0.015em] text-[#0f172a]">{title}</h2>
            <div className="mt-1.5 text-sm leading-6 text-[#64748b]">{description}</div>
          </div>
        </div>
        <button type="button" onClick={close} aria-label="Đóng hộp xác nhận" title="Đóng"
          className="absolute top-4 right-4 grid size-8 place-items-center rounded-lg text-[#64748b] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e] motion-reduce:transition-none">
          <X size={16} aria-hidden="true" />
        </button>
        {children && <div className="mt-5">{children}</div>}
        {withReason && (
          <>
            <div className="mt-5 flex items-baseline gap-1">
              <label htmlFor={reasonId} className="block text-[13px] font-medium text-[#334155]">
                {reasonLabel} ({reasonNote ? `${reasonNote}, ` : ''}{requireReason ? 'bắt buộc' : 'tùy chọn'})
              </label>
              {/* Outside the label so the field keeps its name; the words "bắt buộc" already say it to a screen reader. */}
              {requireReason && <span aria-hidden="true" className="text-[13px] font-semibold text-[#b23e31]">*</span>}
            </div>
            <textarea
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={reasonDisabled}
              maxLength={500}
              rows={3}
              placeholder={reasonPlaceholder}
              className="mt-2 w-full rounded-xl border border-[#e2e8f0] px-3 py-2 text-sm text-[#334155] outline-none placeholder:text-[#94a3b8] focus:border-[#2d719e] focus:ring-[3px] focus:ring-[#2d719e]/25 disabled:cursor-not-allowed disabled:bg-[#f8fafc] disabled:text-[#94a3b8]"
            />
            {requireReason && minReasonLength > 0 && reasonLength < minReasonLength && <p className="mt-1 text-xs text-[#64748b]">Cần ít nhất {minReasonLength} ký tự{reasonLength ? `, còn thiếu ${minReasonLength - reasonLength}` : ''}.</p>}
          </>
        )}
        {error && <p role="alert" className="mt-3 rounded-xl border border-[#f5c8c2] bg-[#fff1ef] px-3 py-2 text-sm font-semibold text-[#b23e31]">{error}</p>}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={close} className={buttonClass('secondary')}>Quay lại</button>
          <SubmitButton
            busy={busy}
            busyLabel={busyLabel}
            doneTone={danger ? 'none' : 'success'}
            kind={danger ? 'secondary' : 'primary'}
            disabled={missingReason || confirmDisabled}
            onClick={() => onConfirm(reason.trim())}
            className={danger ? '!border-[#c9534a] !bg-[#c9534a] !text-white hover:!bg-[#b23e31] disabled:!opacity-50' : ''}
          >
            {confirmLabel}
          </SubmitButton>
        </div>
      </div>
    </div>,
    document.body,
  )
}
