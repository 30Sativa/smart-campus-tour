import { useLayoutEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'

/**
 * The consoles' small motion budget, shared by Staff, Technical and Admin.
 * Each movement says one thing: a page settles in reading order the first time
 * it opens, a marker slides to the choice now in force, a figure counts to its
 * new value, a chart grows from its baseline, a section opens or closes, a
 * week slides in the direction it was paged. Opacity and transform only,
 * 150-500ms.
 *
 * Opacity is animated, never visibility: a hidden element would leave the
 * accessibility tree mid-tween and the page would read as empty.
 */
export const EASE = 'power3.out'

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * True only when the browser says the person has no motion preference. Stricter
 * than `!prefersReducedMotion()`: an environment that cannot answer (no
 * matchMedia, a test runner) gets the still page with its final values.
 */
export function motionAllowed(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: no-preference)').matches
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
 * One marker that slides to whichever child of the container is chosen
 * (`aria-pressed="true"` unless `selector` says otherwise): a 2px bar under a
 * filter tile, or the pill of a switch or a sidebar row. `watch` is the
 * selection; the marker moves when it changes and follows the container when
 * its size changes. With nothing chosen the marker hides.
 */
export function useSlidingMarker<T extends HTMLElement>(shape: 'bar' | 'pill', watch: unknown, selector = '[aria-pressed="true"]') {
  const containerRef = useRef<T>(null)
  const markerRef = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    const marker = markerRef.current
    if (!container || !marker) return

    const place = (animate: boolean) => {
      const target = container.querySelector<HTMLElement>(selector)
      if (!target) { gsap.set(marker, { opacity: 0 }); placed.current = false; return }
      const box = container.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      const to = shape === 'bar'
        ? { x: rect.left - box.left, y: rect.bottom - box.top - 2, width: rect.width, height: 2, opacity: 1 }
        : { x: rect.left - box.left, y: rect.top - box.top, width: rect.width, height: rect.height, opacity: 1 }
      if (animate && placed.current && !prefersReducedMotion()) gsap.to(marker, { ...to, duration: 0.26, ease: EASE, overwrite: true })
      else gsap.set(marker, { ...to, overwrite: true })
      placed.current = true
    }

    place(true)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => place(false))
    observer.observe(container)
    return () => observer.disconnect()
  }, [shape, watch, selector])

  return { containerRef, markerRef }
}

/**
 * A figure that counts to its value: from zero when it first appears, from the
 * old value when it changes. Returns the number to draw. Without motion it is
 * the value itself, so a reader never sees a wrong figure there.
 */
export function useCountUp(value: number): number {
  const [shown, setShown] = useState(() => (motionAllowed() ? 0 : value))
  // The figure on screen when the last count stopped; a count starts from there.
  const from = useRef(motionAllowed() ? 0 : value)

  useLayoutEffect(() => {
    if (!motionAllowed() || from.current === value) return
    const state = { n: from.current }
    const tween = gsap.to(state, {
      n: value, duration: 0.5, ease: 'power2.out',
      onUpdate: () => setShown(Math.round(state.n)),
      onComplete: () => { from.current = value; setShown(value) },
    })
    return () => { tween.kill(); from.current = Math.round(state.n) }
  }, [value])

  return motionAllowed() ? shown : value
}

/**
 * Replays a short entrance on the element each time `key` changes after the
 * first render: a 12px slide in the direction of travel when `order` moved
 * (paging a week back or forward: the new one comes from that side), a
 * crossfade otherwise (a filter or a view changed).
 */
export function useSwapIn<T extends HTMLElement>(key: unknown, order?: string | number) {
  const ref = useRef<T>(null)
  const shown = useRef({ key, order })

  useLayoutEffect(() => {
    // Compared with what was last shown, not "first run": StrictMode runs a mount's effect twice.
    const before = shown.current
    if (Object.is(before.key, key)) return
    shown.current = { key, order }
    const el = ref.current
    if (!el || !motionAllowed()) return
    const direction = order == null || before.order == null || order === before.order ? 0 : order > before.order ? 1 : -1
    const tween = gsap.fromTo(el, { opacity: 0, x: direction * 12, y: direction ? 0 : 4 }, { opacity: 1, x: 0, y: 0, duration: 0.24, ease: EASE, clearProps: 'opacity,transform' })
    return () => { tween.kill(); gsap.set(el, { clearProps: 'opacity,transform' }) }
    // `order` is read with the key it changed with; it never triggers on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return ref
}

/**
 * A section that opens and closes by height rather than jumping: the element
 * keeps its last measured height and tweens to the new one when `open`
 * changes. Not on the first render.
 */
export function useHeightTween<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null)
  const last = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const before = last.current
    const after = el.offsetHeight
    last.current = after
    if (before == null || before === after || !motionAllowed()) return
    const tween = gsap.fromTo(el, { height: before, overflow: 'hidden' }, {
      height: after, duration: open ? 0.26 : 0.2, ease: open ? EASE : 'power2.in', clearProps: 'height,overflow',
    })
    return () => { tween.kill(); gsap.set(el, { clearProps: 'height,overflow' }) }
  }, [open])

  return ref
}

/**
 * A console page frame's reveal: on mount, the frame's blocks settle in
 * reading order (first visit in this tab) or the page fades (return visit).
 * Data that arrives later does not replay it. Still under reduced motion.
 */
export function usePageReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useLayoutEffect(() => ref.current && motionAllowed() ? revealPage(ref.current, window.location.pathname) : undefined, [])
  return ref
}

/**
 * The first time a chart has its data, its marks grow from the baseline: bars
 * (`data-bar`) rise one after another, ring arcs (`data-arc`) draw round.
 * Later refreshes only change the figures.
 */
export function useGrowIn<T extends HTMLElement>(ready: boolean) {
  const ref = useRef<T>(null)
  const grown = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!ready || !el || grown.current || !motionAllowed()) return
    const bars = Array.from(el.querySelectorAll<HTMLElement>('[data-bar]'))
    const arcs = Array.from(el.querySelectorAll<SVGElement>('[data-arc]'))
    const finals = arcs.map(arc => arc.getAttribute('stroke-dasharray') ?? '')
    const timeline = gsap.timeline({ onComplete: () => { grown.current = true } })
    if (bars.length) timeline.fromTo(bars, { scaleY: 0, transformOrigin: '50% 100%' }, { scaleY: 1, duration: 0.5, ease: 'power3.out', stagger: 0.035, clearProps: 'transform' }, 0.1)
    // A zero-length dash with a gap longer than any ring: no second dash shows while it draws round.
    arcs.forEach((arc, index) => timeline.fromTo(arc, { attr: { 'stroke-dasharray': '0 10000' } }, { attr: { 'stroke-dasharray': finals[index] }, duration: 0.5, ease: 'power2.out' }, 0.15 + index * 0.08))
    return () => {
      timeline.kill()
      gsap.set(bars, { clearProps: 'transform' })
      arcs.forEach((arc, index) => arc.setAttribute('stroke-dasharray', finals[index]))
    }
  }, [ready])
  return ref
}
