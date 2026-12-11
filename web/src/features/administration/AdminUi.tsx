/**
 * Administration building blocks. Shared presentation comes from
 * `components/ui`; administration state and labels stay in this feature.
 */
import type { CSSProperties, ReactNode } from 'react'
import { CircleAlert, MailCheck, MailWarning, MailX, TriangleAlert } from 'lucide-react'
import type { AdminRegistration, RegistrationState, TourState } from '../../api/contracts/admin'
import { FilterChips } from '../../components/ui/ConsolePrimitives'
import { inputClass } from '../../components/ui/ui-classes'
import { usePageReveal } from '../../components/ui/console-motion'
import type { DateRangeKey } from './admin-format'
import { toneClass, type StatusTone } from '../../components/ui/status-tone'
import { formatStamp } from './admin-format'
import { ADMIN_ENTITY_STATUS, REGISTRATION_STATE, TOUR_STATE } from './admin-status'

/**
 * Frame of every admin page (and the Staff manage pages): the operations page
 * frame, so both consoles share gutters and width. Its blocks settle in on the
 * first visit (`usePageReveal`).
 */
export function AdminPage({ children }: { children: ReactNode }) {
  const contentRef = usePageReveal<HTMLDivElement>()
  return (
    <div className="min-h-full bg-transparent px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
      <div ref={contentRef} className="mx-auto w-full max-w-[1440px]">
        {children}
      </div>
    </div>
  )
}

function Badge({ label, tone, size = 'sm' }: { label: string; tone: StatusTone; size?: 'sm' | 'md' }) {
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warn' ? TriangleAlert : null
  const md = size === 'md'
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap ${md ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-1 text-[11px]'} ${toneClass[tone]}`}>
      {Icon && <Icon size={md ? 14 : 12} aria-hidden="true" />}
      {label}
    </span>
  )
}

export function TourStateBadge({ state, size }: { state: TourState; size?: 'sm' | 'md' }) {
  return <Badge {...TOUR_STATE[state]} size={size} />
}

export function RegistrationStateBadge({ state }: { state: RegistrationState }) {
  return <Badge {...REGISTRATION_STATE[state]} />
}

export function AdminStatusBadge({ status }: { status: keyof typeof ADMIN_ENTITY_STATUS }) {
  const { label, tone } = ADMIN_ENTITY_STATUS[status]
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warn' ? TriangleAlert : null
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap transition-colors duration-200 px-2.5 py-0.5 text-[11px] ${toneClass[tone]}`}>
      {Icon && <Icon size={12} aria-hidden="true" />}
      {label}
    </span>
  )
}

/**
 * Participation e-mail, a separate fact from the registration state (scope
 * §3.4): the time the mail service accepted the last send, not a read receipt.
 */
export function InvitationStatus({ registration }: { registration: Pick<AdminRegistration, 'state' | 'invitationSentAt' | 'invitationFailed'> }) {
  if (registration.state !== 'Approved') return <span className="text-xs text-[#94a3b8]">-</span>
  if (registration.invitationFailed)
    return <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#b23e31]"><MailX size={14} aria-hidden="true" />Gửi lỗi, cần gửi lại</span>
  if (registration.invitationSentAt)
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2f7a5b]"><MailCheck size={14} aria-hidden="true" />Đã gửi {formatStamp(registration.invitationSentAt)}</span>
  return <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#92400e]"><MailWarning size={14} aria-hidden="true" />Chưa gửi</span>
}

/** Placeholder rows while a list loads: the page keeps its shape. */
export function SkeletonRows({ rows = 5, label = 'Đang tải' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        // Same bone as the page and panel skeletons (Lucian #439), one sweep behind the row above.
        <div key={i} className="ui-bone h-12 rounded-xl" style={{ '--i': i } as CSSProperties} />
      ))}
    </div>
  )
}

/** Wraps a wide table: horizontal scroll on tablet, hidden below `md` where cards take over. */
export function TableFrame({ children, label, wide = false }: { children: ReactNode; label: string; wide?: boolean }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className={`w-full text-left text-sm ${wide ? 'min-w-[1040px]' : 'min-w-[860px]'}`} aria-label={label}>{children}</table>
    </div>
  )
}

/**
 * Today / this week / a custom range. The two date inputs appear only for a
 * custom range, directly under the chips, and keep what was typed.
 */
export function DateRangeFilter({ label, value, from, to, options, onChange }: {
  label: string
  value: DateRangeKey
  from: string
  to: string
  options: Array<{ value: DateRangeKey; label: string }>
  onChange: (next: { date: DateRangeKey; from?: string; to?: string }) => void
}) {
  return (
    <div className="min-w-0 space-y-3">
      <FilterChips<DateRangeKey> label={label} value={value} onChange={(date) => onChange({ date })} options={options} />
      {value === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 transition-opacity duration-200 starting:opacity-0">
          <label className="text-xs font-medium text-[#475569]">Từ ngày<input type="date" value={from} max={to || undefined} onChange={(event) => onChange({ date: 'custom', from: event.target.value, to })} className={`${inputClass} mt-1 w-44`} /></label>
          <label className="text-xs font-medium text-[#475569]">Đến ngày<input type="date" value={to} min={from || undefined} onChange={(event) => onChange({ date: 'custom', from, to: event.target.value })} className={`${inputClass} mt-1 w-44`} /></label>
        </div>
      )}
    </div>
  )
}
