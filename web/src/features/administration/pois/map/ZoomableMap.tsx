import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type SetStateAction } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { placeView, zoomView, type FittedView } from './fit-view'
import { screenToImage, type ImagePoint } from './occupancy-grid'

type PanDrag = { pointerId: number; start: ImagePoint; matrix: DOMMatrix; view: FittedView }
/** Two fingers on the map: their distance and midpoint when the second one landed, and the view at that moment. */
type Pinch = { distance: number; focus: ImagePoint; view: FittedView }
/** An image point on the map box, in CSS pixels from its top-left corner, with the box size; `visible` is false once it is panned away. */
export type MapPlacement = { x: number; y: number; width: number; height: number; visible: boolean }

const fingerDistance = (points: Iterable<{ x: number; y: number }>) => {
  const [a, b] = [...points]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}

const STEP = 1.5
const WHEEL_STEP = 1.25
const zoomButton = 'grid size-8.5 place-items-center rounded-lg text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:text-[#c2cfda] disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]'

/**
 * A map raster that can be zoomed and dragged, with whatever the page draws on top of it. It opens on `fitted`
 * and follows it until someone zooms or drags. Remount it with a `key` when the raster changes.
 * A page that must keep the view across rasters (a live scan) holds it itself with `view` and `onViewChange`.
 */
export function ZoomableMap({ map, fitted, className, role, label, reveal, children, overlay, disablePan, view: heldView, onViewChange, tools, fitLabel = 'Về khung ban đầu', imageStyle }: {
  map: { width: number; height: number; imageUrl: string }
  fitted: FittedView
  /** Sizes the map, e.g. its height. */
  className: string
  role: 'img' | 'group'
  label: string
  /** A point chosen elsewhere on the page: the view moves to it if it is out of sight. */
  reveal?: ImagePoint
  /** Disable left-click pan while a caller handles pointer gestures on top of the map (e.g. initial pose placement). */
  disablePan?: boolean
  /** Draws the markers; sized with the view's `unit` so they stay the same size at every zoom. */
  children: (view: FittedView) => ReactNode
  /** HTML laid over the map, e.g. a card beside a marker; `place` follows the zoom and drag. */
  overlay?: (place: (point: ImagePoint) => MapPlacement) => ReactNode
  /** The zoomed or dragged view held by the page (null: `fitted`); with it the map never keeps its own and `reveal` is ignored. */
  view?: FittedView | null
  /** Every zoom, drag or reset, with the new view (null after the reset button). */
  onViewChange?: (view: FittedView | null) => void
  /** More buttons under the zoom buttons. */
  tools?: ReactNode
  /** The reset button's name. */
  fitLabel?: string
  /** Styles the raster, e.g. a colour filter. */
  imageStyle?: CSSProperties
}) {
  const held = heldView !== undefined
  const [ownMoved, setOwnMoved] = useState<FittedView | null>(null)
  const moved = held ? heldView : ownMoved
  // Wheel and pinch run between renders, so a held view is read from the last render, not from a stale closure.
  const latest = useRef({ moved, onViewChange, held })
  useLayoutEffect(() => { latest.current = { moved, onViewChange, held } })
  const setMoved = useCallback((next: SetStateAction<FittedView | null>) => {
    const current = latest.current
    if (!current.held) return setOwnMoved(next)
    const value = typeof next === 'function' ? next(current.moved) : next
    latest.current = { ...current, moved: value }
    current.onViewChange?.(value)
  }, [])
  const [revealed, setRevealed] = useState(reveal)
  const drag = useRef<PanDrag | null>(null)
  // Every finger on the map, so a second one turns a drag into a pinch.
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<Pinch | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const view = moved ?? fitted

  if (!held && (reveal?.u !== revealed?.u || reveal?.v !== revealed?.v)) {
    setRevealed(reveal)
    const outOfSight = reveal && (reveal.u < view.x || reveal.u > view.x + view.width || reveal.v < view.y || reveal.v > view.y + view.height)
    if (moved && reveal && outOfSight) setOwnMoved(placeView(map, { ...moved, x: reveal.u - moved.width / 2, y: reveal.v - moved.height / 2 }))
  }

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP
      const focus = screenToImage(svg.getScreenCTM(), event.clientX, event.clientY) ?? undefined
      setMoved(current => zoomView(map, current ?? fitted, factor, focus))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [map, fitted, setMoved])

  // The overlay needs the box in pixels; only a page that draws one pays for the observer.
  const hasOverlay = Boolean(overlay)
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !hasOverlay || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => { if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height }) })
    observer.observe(svg)
    return () => observer.disconnect()
  }, [hasOverlay])
  // The SVG keeps its aspect ratio and centres the view (xMidYMid meet), so one scale maps image units to pixels.
  const scale = Math.min(box.width / view.width, box.height / view.height) || 0
  // Once the box is measured a marker pixel is a screen pixel, so a wide map does not blow the markers up.
  const drawn = scale ? { ...view, unit: 1 / scale } : view
  const place = (point: ImagePoint): MapPlacement => {
    const x = (box.width - view.width * scale) / 2 + (point.u - view.x) * scale
    const y = (box.height - view.height * scale) / 2 + (point.v - view.y) * scale
    return { x, y, width: box.width, height: box.height, visible: x >= 0 && x <= box.width && y >= 0 && y <= box.height }
  }

  const pointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== 'mouse') fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (fingers.current.size === 2) {
      // Second finger: the pinch takes over from the drag, zooming around the point between the two fingers.
      const [a, b] = [...fingers.current.values()]
      const focus = screenToImage(event.currentTarget.getScreenCTM(), (a.x + b.x) / 2, (a.y + b.y) / 2)
      if (focus) pinch.current = { distance: fingerDistance(fingers.current.values()), focus, view }
      drag.current = null
      return
    }
    // Capturing the pointer would send a marker's click to the map instead.
    if (disablePan || event.button !== 0 || drag.current || (event.target as Element).closest('[role="button"]')) return
    const matrix = event.currentTarget.getScreenCTM()
    const start = screenToImage(matrix, event.clientX, event.clientY)
    if (!matrix || !start) return
    drag.current = { pointerId: event.pointerId, start, matrix, view }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const pointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const zooming = pinch.current
    if (zooming && fingers.current.size === 2) {
      const distance = fingerDistance(fingers.current.values())
      if (zooming.distance > 0 && distance > 0) setMoved(zoomView(map, zooming.view, distance / zooming.distance, zooming.focus))
      return
    }
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    // Freeze the starting CTM: reading the moving CTM would introduce pan drift.
    const point = screenToImage(current.matrix, event.clientX, event.clientY)
    if (point) setMoved(placeView(map, { ...current.view, x: current.view.x - (point.u - current.start.u), y: current.view.y - (point.v - current.start.v) }))
  }
  const finishPan = (event: PointerEvent<SVGSVGElement>) => {
    fingers.current.delete(event.pointerId)
    if (fingers.current.size < 2) pinch.current = null
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }

  const step = (factor: number) => setMoved(current => zoomView(map, current ?? fitted, factor))
  const canStep = (factor: number) => Math.abs(zoomView(map, view, factor).height - view.height) > 1e-6

  return (
    <div className="relative">
      {/* One finger keeps scrolling the page until the map has been zoomed; two fingers zoom the map, never the page. */}
      <svg
        ref={svgRef} role={role} aria-label={label}
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        className={`block w-full rounded-xl bg-[#eef2f6] select-none ${disablePan ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'} ${className}`} style={{ touchAction: moved || disablePan ? 'none' : 'pan-x pan-y' }}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={finishPan} onPointerCancel={finishPan} onLostPointerCapture={finishPan}
      >
        <image href={map.imageUrl} x={0} y={0} width={map.width} height={map.height} style={{ imageRendering: 'pixelated', ...imageStyle }} opacity={0.9} />
        {children(drawn)}
      </svg>
      {overlay?.(place)}
      <div className="absolute top-2 right-2 flex flex-col gap-0.5 rounded-xl border border-[#e2e8f0] bg-white p-1 shadow-xs">
        <button type="button" aria-label="Phóng to" title="Phóng to" disabled={!canStep(STEP)} onClick={() => step(STEP)} className={zoomButton}><Plus size={16} aria-hidden="true" /></button>
        <button type="button" aria-label="Thu nhỏ" title="Thu nhỏ" disabled={!canStep(1 / STEP)} onClick={() => step(1 / STEP)} className={zoomButton}><Minus size={16} aria-hidden="true" /></button>
        <button type="button" aria-label={fitLabel} title={fitLabel} disabled={!moved} onClick={() => setMoved(null)} className={zoomButton}><Maximize size={16} aria-hidden="true" /></button>
        {tools}
      </div>
    </div>
  )
}
