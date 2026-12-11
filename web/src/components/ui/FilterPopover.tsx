// Lucian UX/UI Prompt #475 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#475
// Lucian UX/UI Prompt #305 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#305
import { Children, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ListFilter, RotateCcw, X } from 'lucide-react'
import { buttonClass } from './ui-classes'
import { useCountUp } from './console-motion'
import { Drawer } from './Drawer'

/**
 * One filter condition currently in force, as the toolbar and the empty state
 * both print it: the label a person reads, and how to drop just that one.
 * `hint` is the figure a client-side filter can offer ("còn 26"); a page that
 * filters on the server leaves it out rather than guessing.
 */
export type FilterCondition = { id: string; label: string; hint?: string; onRemove: () => void }

/** The caption of one control inside the panel, so every page's popup reads the same. */
export const filterFieldClass = 'block text-xs font-semibold text-[#475569]'

/** Tall enough for a panel of four or five conditions; it opens upward when that much room is missing below the pill. */
const PANEL_HEIGHT = 420

type Place = { right: number; top?: number; bottom?: number; up: boolean }

/** Narrow screens get the sheet instead of a popover anchored to the pill, which would not fit. */
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => matches())
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(max-width: 639px)')
    const read = () => setNarrow(query.matches)
    read()
    query.addEventListener('change', read)
    return () => query.removeEventListener('change', read)
  }, [])
  return narrow
}

function matches() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(max-width: 639px)').matches
}

/**
 * The secondary filter conditions of a list page, behind one pill that says how
 * many are in force (port of Lucian #475: the pill itself grows into the panel,
 * and the rows settle in one after another; the footer count and "Đặt lại" come
 * from #305).
 *
 * It owns no filter state: a page passes its own controls as children and keeps
 * reading them from its URL search params or its local state. Filtering applies
 * as soon as a control changes, so `resultCount` is the real number of rows
 * after the fetch, not a prediction for a draft.
 *
 * Keyboard: the pill opens on click or ArrowDown, focus moves into the panel,
 * Escape closes it back on the pill, and moving focus out of the panel closes
 * it. Under 640px the same children open in a `Drawer`.
 */
export function FilterPopover({
  label = 'Lọc',
  title = 'Bộ lọc',
  description,
  activeCount,
  resultCount,
  resultNoun = 'kết quả',
  onReset,
  children,
}: {
  /** The pill's own label, when "Lọc" is not specific enough. */
  label?: string
  /** The panel's heading, which also names the dialog. */
  title?: string
  description?: string
  /** How many conditions are in force; drawn as the pill's badge and announced. */
  activeCount: number
  /** Rows after the current filters. Left out when the page cannot say yet. */
  resultCount?: number
  resultNoun?: string
  /** Clears every condition the panel owns. Left out when nothing is resettable. */
  onReset?: () => void
  children: ReactNode
}) {
  const [place, setPlace] = useState<Place | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const narrow = useNarrowScreen()
  const open = narrow ? sheetOpen : place !== null
  const shownCount = useCountUp(resultCount ?? 0)

  const close = useCallback((back = false) => {
    setPlace(null)
    setSheetOpen(false)
    if (back) trigger.current?.focus({ preventScroll: true })
  }, [])

  const show = () => {
    if (narrow) { setSheetOpen(true); return }
    const rect = trigger.current?.getBoundingClientRect()
    if (!rect) return
    const up = rect.bottom + PANEL_HEIGHT > window.innerHeight && rect.top > PANEL_HEIGHT
    const right = Math.max(8, window.innerWidth - rect.right)
    setPlace(up ? { right, bottom: window.innerHeight - rect.top + 8, up } : { right, top: rect.bottom + 8, up })
  }

  // The panel is a dialog, so focus goes into it; the page behind stays usable.
  // A disabled control cannot take focus, so "Đặt lại" is skipped while there is
  // nothing to reset: otherwise focus would stay on the pill and Escape, which
  // the panel listens for, would never reach it.
  useEffect(() => {
    if (place === null) return
    const first = panel.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    ;(first ?? panel.current)?.focus({ preventScroll: true })
  }, [place])

  useEffect(() => {
    if (place === null) return
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    // A fixed panel would drift from its pill on scroll, so scrolling the page closes it.
    const moved = (event: Event) => { if (!panel.current?.contains(event.target as Node)) close() }
    const resized = () => close()
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', resized)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', resized)
    }
  }, [place, close])

  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' && !open) {
      event.preventDefault()
      show()
      return
    }
    // Shift+Tab walks focus back out onto the pill while the panel is open, so
    // Escape has to answer here too.
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
  }
  const onPanelKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }

  const footerLabel = resultCount === undefined
    ? 'Xong'
    : resultCount === 0
    ? 'Không có kết quả phù hợp'
    : <>Xem <span key={resultCount} className="ui-value-in mx-1 tabular-nums">{shownCount}</span> {resultNoun}</>

  const body = (
    <div className="flex flex-col gap-3.5">
      {Children.toArray(children).map((child, index) => (
        <div key={index} className="ui-morph-row min-w-0" style={{ '--i': index + 1 } as CSSProperties}>{child}</div>
      ))}
    </div>
  )

  const reset = onReset && (
    <button
      type="button"
      onClick={() => onReset()}
      disabled={activeCount === 0}
      className={`${buttonClass('ghost', 'sm')} -mr-1.5`}
    >
      <RotateCcw size={14} aria-hidden="true" />Đặt lại
    </button>
  )

  const footer = (
    <button type="button" onClick={() => close(true)} disabled={resultCount === 0} className={`${buttonClass('primary')} w-full`}>
      {footerLabel}
    </button>
  )

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open && !narrow ? id : undefined}
        aria-label={activeCount > 0 ? `${label}, ${activeCount} điều kiện đang bật` : label}
        onClick={() => (open ? close() : show())}
        onKeyDown={onTriggerKey}
        className={`${buttonClass('secondary', 'sm')} ${open ? '!border-[#a8cde6] !bg-[#f1f8fe]' : ''}`}
      >
        <ListFilter size={15} aria-hidden="true" />
        {label}
        {activeCount > 0 && (
          <span key={activeCount} className="ui-pop grid min-w-5 place-items-center rounded-full bg-[#2d719e] px-1.5 text-[11px] font-bold text-white" aria-hidden="true">
            {activeCount}
          </span>
        )}
      </button>

      {narrow ? (
        <Drawer open={sheetOpen} title={title} description={description} onClose={() => close(true)} footer={footer}>
          {reset && <div className="mb-3 flex justify-end">{reset}</div>}
          {body}
        </Drawer>
      ) : (
        place && createPortal(
          <div
            ref={panel}
            id={id}
            role="dialog"
            aria-label={title}
            tabIndex={-1}
            onKeyDown={onPanelKey}
            style={{ right: place.right, top: place.top, bottom: place.bottom, '--mo': place.up ? 'calc(100% - 28px) calc(100% + 8px)' : 'calc(100% - 28px) -8px' } as CSSProperties}
            className="ui-morph-in fixed z-40 flex max-h-[min(420px,calc(100dvh-5rem))] w-[min(360px,calc(100vw-1rem))] flex-col rounded-[16px] bg-white shadow-[inset_0_0_0_1px_#e2e8f0,0_22px_44px_-18px_rgba(15,23,42,0.28),0_4px_12px_-6px_rgba(15,23,42,0.12)] focus-visible:outline-none"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#eef1f4] px-4 py-2.5">
              <div className="min-w-0">
                <b className="text-[13.5px] font-semibold text-[#0f172a]">{title}</b>
                {description && <p className="truncate text-[11.5px] text-[#64748b]">{description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {reset}
                <button type="button" onClick={() => close(true)} aria-label="Đóng bộ lọc" className="grid size-7 place-items-center rounded-lg text-[#94a3b8] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">{body}</div>
            <div className="border-t border-[#eef1f4] px-4 py-3">{footer}</div>
          </div>,
          document.body,
        )
      )}
    </>
  )
}

/**
 * The conditions in force, under the toolbar: each prints its own label and
 * drops on its `×` (Lucian #305). Nothing is drawn while no condition is on.
 */
export function ActiveFilters({ conditions, onClearAll }: { conditions: FilterCondition[]; onClearAll?: () => void }) {
  if (conditions.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Điều kiện đang áp dụng">
      {conditions.map((condition) => (
        <span key={condition.id} className="ui-chip-in inline-flex items-center gap-1 rounded-full border border-[#d9e9f5] bg-[#f1f8fe] py-1 pr-1 pl-2.5 text-[12px] font-semibold text-[#285c7d]">
          {condition.label}
          {condition.hint && <small className="font-medium text-[#64748b]">{condition.hint}</small>}
          <button
            type="button"
            onClick={condition.onRemove}
            aria-label={`Bỏ điều kiện ${condition.label}`}
            className="grid size-5 place-items-center rounded-full text-[#5b8fb0] transition-colors duration-150 hover:bg-[#dceaf6] hover:text-[#1f4f6d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      {onClearAll && conditions.length > 1 && (
        <button type="button" onClick={onClearAll} className={buttonClass('ghost', 'sm')}>Xóa bộ lọc</button>
      )}
    </div>
  )
}
