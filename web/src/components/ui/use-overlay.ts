import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** Open overlays, innermost last: only the top one answers Escape and Tab. */
const stack: symbol[] = []
let lockedOverflow: string | null = null

function focusableIn(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => !element.closest('[inert]') && element.getAttribute('aria-hidden') !== 'true',
  )
}

/**
 * Shared focus behaviour for the console's modal overlays (Drawer, Modal,
 * ConfirmationDialog): focus moves in on open, Tab and Shift+Tab stay inside
 * the panel, Escape closes, the page behind does not scroll, and focus returns
 * to the opener on close. With overlays stacked, only the top one reacts.
 */
export function useOverlay(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!open) return
    const id = Symbol('overlay')
    stack.push(id)
    if (stack.length === 1) {
      lockedOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    const opener = document.activeElement
    panelRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== id) return
      if (event.key === 'Escape') {
        closeRef.current()
        return
      }
      const panel = panelRef.current
      if (event.key !== 'Tab' || !panel) return
      const items = focusableIn(panel)
      if (items.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      const inside = active instanceof Node && panel.contains(active)
      if (event.shiftKey && (active === first || active === panel || !inside)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      const index = stack.indexOf(id)
      if (index !== -1) stack.splice(index, 1)
      if (stack.length === 0 && lockedOverflow !== null) {
        document.body.style.overflow = lockedOverflow
        lockedOverflow = null
      }
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus()
    }
  }, [open])
  return panelRef
}
