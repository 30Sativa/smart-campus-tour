import type { CSSProperties, ReactNode } from 'react'
import { ArrowRight, Inbox, SearchX } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { buttonClass } from './ui-classes'
import type { FilterCondition } from './FilterPopover'

/**
 * The one way a list says it has nothing to show.
 *
 * - `empty`: there is nothing yet. The title says so in the screen's words,
 *   "Chưa có Tour nào hôm nay", and `action` may offer the way to add one.
 * - `noMatch`: there are rows, but the search or filter hides them all. Use it
 *   only while a search or filter is applied. `onClear` adds a "Xóa bộ lọc" button,
 *   and `conditions` (Lucian #092) offers to drop one condition at a time, each
 *   with the number of rows that condition is hiding where the page can count them.
 *
 * It draws no panel of its own, so it sits inside a table body, a card or a panel.
 */
type EmptyStateProps =
  | { variant: 'empty'; title: string; description?: string; action?: ReactNode; icon?: LucideIcon; className?: string }
  | { variant: 'noMatch'; title?: string; description?: string; action?: ReactNode; onClear?: () => void; conditions?: FilterCondition[]; icon?: LucideIcon; className?: string }

const NO_MATCH_TITLE = 'Không có kết quả phù hợp'
const NO_MATCH_DESCRIPTION = 'Thử từ khóa khác hoặc bỏ bớt bộ lọc.'
const LOOSEN_DESCRIPTION = 'Bỏ một điều kiện dưới đây để thấy kết quả.'
/** Three rows at most: past that the list reads as another filter panel. */
const LOOSEN_LIMIT = 3

export function EmptyState(props: EmptyStateProps) {
  const noMatch = props.variant === 'noMatch'
  const conditions = noMatch ? props.conditions ?? [] : []
  const loosen = conditions.slice(0, LOOSEN_LIMIT)
  const Icon = props.icon ?? (noMatch ? SearchX : Inbox)
  const title = props.title ?? NO_MATCH_TITLE
  const description = props.description ?? (noMatch ? (loosen.length > 0 ? LOOSEN_DESCRIPTION : NO_MATCH_DESCRIPTION) : undefined)
  const clear = noMatch && props.onClear
    ? <button type="button" onClick={props.onClear} className={buttonClass('secondary', 'sm')}>Xóa bộ lọc</button>
    : null

  return (
    <div role="status" className={`ui-fade-in flex flex-col items-center justify-center gap-2 px-6 py-10 text-center ${props.className ?? ''}`}>
      <span className="ui-pop grid size-10 place-items-center rounded-full bg-[#f1f5f9] text-muted" aria-hidden="true">
        <Icon size={18} strokeWidth={2} />
      </span>
      <p className="text-sm font-semibold text-[#0f172a]">{title}</p>
      {description && <p className="max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>}
      {loosen.length > 0 && (
        <div className="mt-2 flex w-full max-w-sm flex-col gap-1.5">
          {loosen.map((condition, index) => (
            <button
              key={condition.id}
              type="button"
              onClick={condition.onRemove}
              aria-label={`Bỏ điều kiện ${condition.label}${condition.hint ? `, ${condition.hint}` : ''}`}
              style={{ '--i': index + 1 } as CSSProperties}
              className="ui-morph-row group flex items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-2.5 py-2 text-left transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.34,1.45,0.64,1)] hover:border-[#cbd5e1] hover:bg-[#f8fafc] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]"
            >
              <span className="shrink-0 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-2 py-0.5 text-xs font-semibold text-[#334155] line-through decoration-[#c9534a]">
                {condition.label}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[#2d719e]">
                {condition.hint ?? 'Bỏ điều kiện này'}
              </span>
              <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-[#94a3b8] transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </button>
          ))}
        </div>
      )}
      {(props.action || clear) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {clear}
          {props.action}
        </div>
      )}
    </div>
  )
}
