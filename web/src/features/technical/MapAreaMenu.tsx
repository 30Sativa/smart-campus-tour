// Lucian UX/UI Prompt #408 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#408
import { Fragment, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { MoreHorizontal, type LucideIcon } from 'lucide-react'

/** One entry of the menu, or a hairline between two groups of entries. */
/** `note`: one grey line under the entry saying why it is off (ADR-0097: what keeps an area from being deleted). */
export type MapAreaMenuEntry = { label: string; hint?: string; icon: LucideIcon; disabled?: boolean; title?: string; note?: string; onSelect: () => void } | 'separator'

/** Tall enough for a header and eight entries; the menu opens upward when that much room is missing below the button. */
const MENU_HEIGHT = 410

type Place = { right: number; top?: number; bottom?: number; up: boolean }

/**
 * The "..." of one map area row: every action that is not the row's next step (port of Lucian #408, the account menu,
 * opening down and right-aligned under its button). It is drawn over the page (fixed, in a portal) so the list panel's
 * rounded clip never cuts it. Keyboard: ArrowDown/ArrowUp open on the first/last entry and move, Home/End jump,
 * Escape closes back on the button, Tab closes. Nothing in it is red: stopping a version asks again in its own dialog.
 */
export function MapAreaMenu({ label, title, subtitle, entries }: { label: string; title: string; subtitle: string; entries: MapAreaMenuEntry[] }) {
  const [place, setPlace] = useState<Place | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const focusAt = useRef(0)
  const id = useId()
  const open = place !== null
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  const close = useCallback((back = false) => {
    setPlace(null)
    if (back) trigger.current?.focus({ preventScroll: true })
  }, [])
  const show = (at: number) => {
    const rect = trigger.current?.getBoundingClientRect()
    if (!rect) return
    const up = rect.bottom + MENU_HEIGHT > window.innerHeight && rect.top > MENU_HEIGHT
    const right = Math.max(8, window.innerWidth - rect.right)
    focusAt.current = at
    setPlace(up ? { right, bottom: window.innerHeight - rect.top + 8, up } : { right, top: rect.bottom + 8, up })
  }

  useEffect(() => {
    if (!open) return
    const list = items()
    list[(focusAt.current + list.length) % list.length]?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    // A fixed menu would drift from its row on scroll, so scrolling the page closes it.
    const moved = (event: Event) => { if (!menu.current?.contains(event.target as Node)) close() }
    const resized = () => close()
    document.addEventListener('pointerdown', outside)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', resized)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', resized)
    }
  }, [open, close])

  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      show(event.key === 'ArrowDown' ? 0 : -1)
    }
  }
  const onMenuKey = (event: KeyboardEvent) => {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : null
    if (to !== null) {
      event.preventDefault()
      list[(to + list.length) % list.length]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'Tab') {
      close()
    }
  }

  return (
    <>
      <button ref={trigger} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : show(0))} onKeyDown={onTriggerKey}
        className={`grid size-8 shrink-0 place-items-center rounded-[9px] border text-[#475569] transition-colors duration-150 hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${open ? 'border-[#e2e8f0] bg-[#f1f5f9] text-[#0f172a]' : 'border-transparent'}`}>
        <MoreHorizontal size={17} aria-hidden="true" />
      </button>
      {place && createPortal(
        <div ref={menu} id={id} role="menu" aria-label={`Thao tác cho ${title}`} onKeyDown={onMenuKey}
          style={{ right: place.right, top: place.top, bottom: place.bottom }}
          className={`ui-menu-in ${place.up ? 'up' : ''} fixed z-40 w-[248px] rounded-[14px] bg-white p-1.5 shadow-[inset_0_0_0_1px_#e2e8f0,0_22px_44px_-18px_rgba(15,23,42,0.28),0_4px_12px_-6px_rgba(15,23,42,0.12)] before:absolute before:right-[11px] before:size-2.5 before:rotate-45 before:rounded-[2px] before:bg-white before:content-[''] ${place.up ? 'before:-bottom-[5px] before:shadow-[1px_1px_0_0_#e2e8f0]' : 'before:-top-[5px] before:shadow-[-1px_-1px_0_0_#e2e8f0]'}`}>
          <div className="relative flex flex-col gap-px px-2.5 pt-[7px] pb-2" style={{ '--i': 0 } as CSSProperties}>
            <b className="truncate text-[13px] font-semibold text-[#0f172a]">{title}</b>
            <span className="text-xs text-[#5b6b7f]">{subtitle}</span>
          </div>
          {entries.map((entry, index) => {
            if (entry === 'separator') return <div key={`separator-${index}`} role="separator" className="relative mx-1 my-[5px] h-px bg-[#e2e8f0]" style={{ '--i': index + 1 } as CSSProperties} />
            const Icon = entry.icon
            return (
              <Fragment key={entry.label}>
              <button type="button" role="menuitem" tabIndex={-1} aria-label={entry.label} disabled={entry.disabled} title={entry.title} style={{ '--i': index + 1 } as CSSProperties}
                onClick={() => { if (entry.disabled) return; close(true); entry.onSelect() }}
                className="relative flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] font-medium text-[#0f172a] transition-colors duration-150 outline-none hover:bg-[#f1f5f9] focus-visible:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:text-[#94a3b8] disabled:hover:bg-transparent motion-reduce:transition-none">
                <Icon size={17} strokeWidth={1.7} aria-hidden="true" className="shrink-0 text-[#5b6b7f]" />
                <span>{entry.label}</span>
                {entry.hint && <small className="ml-auto text-[11.5px] text-[#8392a5]">{entry.hint}</small>}
              </button>
              {entry.note && <p className="max-w-[260px] px-2.5 pb-1.5 text-[11.5px] leading-4 text-[#64748b]">{entry.note}</p>}
              </Fragment>
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}
