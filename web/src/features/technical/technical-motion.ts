import { useLayoutEffect, useRef } from 'react'
import { gsap } from 'gsap'

/**
 * The Technical console's small motion budget. Each movement says one thing:
 * the page settles in reading order the first time it opens, a filter's marker
 * slides to the choice that is now in force, and nothing else moves. Opacity
 * and transform only, 150-320ms; with reduced motion only opacity changes.
 *
 * Opacity is animated, never visibility: a hidden element would leave the
 * accessibility tree mid-tween and the page would read as empty.
 */
const EASE = 'power3.out'

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Pages already shown in this tab: a return visit only fades, so moving between pages stays quick. */
const seenPages = new Set<string>()

/** Settles a page's top-level blocks in reading order on its first visit; later visits and reduced motion fade the whole page. */
export function revealPage(root: HTMLElement, pageKey: string): () => void {
  const firstVisit = !seenPages.has(pageKey)
  seenPages.add(pageKey)
  const blocks = Array.from(root.children) as HTMLElement[]
  const tween = firstVisit && !prefersReducedMotion() && blocks.length > 0
    ? gsap.fromTo(blocks, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.035, ease: EASE, clearProps: 'opacity,transform' })
    : gsap.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: 'power2.out', clearProps: 'opacity' })
  return () => { tween.kill(); gsap.set([root, ...blocks], { clearProps: 'opacity,transform' }) }
}

/** For tests: forget which pages were seen. */
export function resetSeenPages() {
  seenPages.clear()
}

/**
 * One marker that slides to whichever child of the container is pressed
 * (`aria-pressed="true"`): a 2px bar under a filter tile, or the white pill of
 * a two-way switch. `watch` is the selection; the marker moves when it changes
 * and follows the container when its width changes.
 */
export function useSlidingMarker<T extends HTMLElement>(shape: 'bar' | 'pill', watch: unknown) {
  const containerRef = useRef<T>(null)
  const markerRef = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    const marker = markerRef.current
    if (!container || !marker) return

    const place = (animate: boolean) => {
      const target = container.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!target) { gsap.set(marker, { opacity: 0 }); placed.current = false; return }
      const box = container.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      const to = shape === 'bar'
        ? { x: rect.left - box.left, y: rect.bottom - box.top - 2, width: rect.width, height: 2, opacity: 1 }
        : { x: rect.left - box.left, y: rect.top - box.top, width: rect.width, height: rect.height, opacity: 1 }
      if (animate && placed.current && !prefersReducedMotion()) gsap.to(marker, { ...to, duration: 0.26, ease: EASE, overwrite: true })
      else gsap.set(marker, to)
      placed.current = true
    }

    place(true)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => place(false))
    observer.observe(container)
    return () => observer.disconnect()
  }, [shape, watch])

  return { containerRef, markerRef }
}
