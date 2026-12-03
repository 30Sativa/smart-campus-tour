import type { ReactNode } from 'react'
import { CircleCheck } from 'lucide-react'
import { toneClass, type StatusTone } from './status-tone'

/**
 * A short statement inside a panel, form or dialog. The tone is the one status
 * scale (`status-tone.ts`): its colour says how much the line matters, the words
 * say the rule. `action` sits at the end of the line, e.g. a "Thử lại" button.
 *
 * Info, ok and muted lines are a polite `status`; warn and danger are an
 * `alert`. Pass `role="none"` for a line that explains a rule and should not be
 * announced when the page opens.
 */
export function Notice({ tone = 'info', children, action, role, className = '' }: {
  tone?: StatusTone
  children: ReactNode
  action?: ReactNode
  role?: 'status' | 'alert' | 'none'
  className?: string
}) {
  const liveRole = role ?? (tone === 'warn' || tone === 'danger' ? 'alert' : 'status')
  return (
    <div
      role={liveRole === 'none' ? undefined : liveRole}
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border px-3.5 py-2.5 text-[13px] leading-5 ${toneClass[tone]} ${className}`}
    >
      {tone === 'ok' && <CircleCheck size={18} className="shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}
