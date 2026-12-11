// Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, CircleAlert, Info, X } from 'lucide-react'
import { Link } from 'react-router'
import { useToastStore, type Toast, type ToastTone } from './toast-store'
import { Celebration } from './Celebration'

const DURATION: Record<ToastTone, number> = { success: 5000, info: 5000, error: 8000 }
const LEAVE_MS = 260
/** How far a card behind the front one peeks out while the deck is closed. */
const STEP = 11
/** Between two cards once the deck is fanned out. */
const GAP = 8
/** Stand-in height for a card that has not been measured yet. */
const CARD = 56

const TONE: Record<ToastTone, { icon: typeof Info; draw: boolean; dot: string; bar: string }> = {
  success: { icon: Check, draw: true, dot: 'bg-[#1f7a55]', bar: 'bg-[#1f7a55]' },
  info: { icon: Info, draw: false, dot: 'bg-[#2d719e]', bar: 'bg-[#2d719e]' },
  error: { icon: CircleAlert, draw: false, dot: 'bg-[#b23e31]', bar: 'bg-[#b23e31]' },
}

/**
 * The notification deck, bottom right (above the phone menu button below `lg`).
 * Port of Lucian #435: a card springs up from below, its check draws itself and
 * the bar along its foot shows the time left. Cards stack like a deck, the
 * newest in front; pointing at the deck or focusing it fans the cards out and
 * holds every timer. Each card says what finished and leaves after five seconds
 * (errors stay eight). A milestone (`celebrate()`) shows in the middle of the
 * screen instead.
 *
 * Swipe-to-dismiss and the element's Undo are deliberately left out: a console
 * row is undone by its own action, not by a card that is about to disappear.
 */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts)
  const milestone = toasts.find((toast) => toast.celebrate)
  const cards = toasts.filter((toast) => !toast.celebrate)
  const [open, setOpen] = useState(false)
  const [heights, setHeights] = useState<Record<number, number>>({})
  const fanned = open && cards.length > 1

  const measured = useCallback((id: number, height: number) => {
    setHeights((before) => (before[id] === height ? before : { ...before, [id]: height }))
  }, [])

  // The deck answers to any of its cards, and lets go a moment later so that
  // moving the pointer from one card to the next does not fold it up.
  const letGo = useRef(0)
  useEffect(() => () => window.clearTimeout(letGo.current), [])
  const hold = useCallback((on: boolean) => {
    window.clearTimeout(letGo.current)
    if (on) setOpen(true)
    else letGo.current = window.setTimeout(() => setOpen(false), 120)
  }, [])

  // Where each card sits, measured from the front one backwards: closed they
  // stack like a deck, fanned out they sit one above the other.
  const front = cards.length - 1
  const offset = cards.map((_, index) => {
    if (!fanned) return (front - index) * STEP
    let above = 0
    for (let nearer = front; nearer > index; nearer -= 1) above += (heights[cards[nearer].id] ?? CARD) + GAP
    return above
  })

  return (
    <>
      <section aria-label="Thông báo" className="pointer-events-none fixed right-4 bottom-20 z-[60] w-[min(380px,calc(100vw-2rem))] lg:right-5 lg:bottom-5">
        {cards.map((toast, index) => (
          <ToastCard
            key={toast.id}
            toast={toast}
            depth={front - index}
            offset={offset[index]}
            fanned={fanned}
            held={open}
            onHold={hold}
            onHeight={measured}
          />
        ))}
      </section>
      {milestone && <Celebration key={milestone.id} toast={milestone} />}
    </>
  )
}

function ToastCard({ toast, depth, offset, fanned, held, onHold, onHeight }: {
  toast: Toast
  /** 0 is the newest card, in front of the deck. */
  depth: number
  /** How far above the foot of the stack this card sits, in pixels. */
  offset: number
  fanned: boolean
  held: boolean
  /** Fans the deck out and holds every timer while this card has the pointer or focus. */
  onHold: (on: boolean) => void
  onHeight: (id: number, height: number) => void
}) {
  const dismiss = useToastStore((state) => state.dismiss)
  const [leaving, setLeaving] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const remaining = useRef(DURATION[toast.tone])

  // The deck needs each card's own height to fan out, and a card's height never
  // changes once it is on screen.
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight
    if (height) onHeight(toast.id, height)
  }, [toast.id, onHeight])

  useEffect(() => {
    if (held || leaving) return
    const startedAt = Date.now()
    const timer = window.setTimeout(() => setLeaving(true), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt))
    }
  }, [held, leaving])

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => dismiss(toast.id), LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, dismiss, toast.id])

  const { icon: Icon, draw, dot, bar } = TONE[toast.tone]
  const close = () => setLeaving(true)
  // A card behind the front one is a sliver of the deck: scaled down, its words
  // put away until the deck fans out.
  const back = !fanned && depth > 0
  const scale = fanned ? 1 : Math.max(0.6, 1 - depth * 0.055)

  return (
    <div
      ref={card}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => onHold(true)}
      onMouseLeave={() => onHold(false)}
      onFocus={() => onHold(true)}
      onBlur={() => onHold(false)}
      style={{
        transform: leaving
          ? `translateY(${14 - offset}px) scale(${(scale * 0.94).toFixed(3)})`
          : `translateY(${-offset}px) scale(${scale.toFixed(3)})`,
        opacity: leaving ? 0 : 1,
        zIndex: 20 - depth,
      }}
      className={`ui-toast-in pointer-events-auto absolute inset-x-0 bottom-0 flex origin-bottom items-start gap-2.5 overflow-hidden rounded-xl border border-[#e2e8f0] bg-white px-3 pt-2.5 pb-3 shadow-[0_14px_34px_-14px_rgba(15,23,42,0.35)] [&>*]:transition-opacity [&>*]:duration-200 motion-reduce:transition-none ${back ? '[&>*]:opacity-0' : ''} ${leaving ? 'transition-[transform,opacity] duration-[260ms] ease-[cubic-bezier(0.4,0,0.6,1)]' : 'transition-[transform,opacity] duration-[620ms] ease-[cubic-bezier(0.3,1.42,0.52,1)]'}`}
    >
      <span aria-hidden="true" className={`ui-toast-icon mt-px grid size-6 shrink-0 place-items-center rounded-full text-white ${dot}`}>
        <Icon size={15} strokeWidth={2.6} className={draw ? 'ui-draw' : ''} style={draw ? { '--len': 24 } as CSSProperties : undefined} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-5 font-semibold text-[#0f172a]">{toast.title}</p>
        {toast.detail && <p className="mt-px text-xs leading-[1.45] text-[#64748b]">{toast.detail}</p>}
        {toast.action && (
          <Link to={toast.action.to} onClick={close} className="mt-1.5 inline-block rounded text-xs font-semibold text-[#2d719e] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">
            {toast.action.label}
          </Link>
        )}
      </div>
      <button type="button" onClick={close} aria-label="Đóng thông báo" className="grid size-6 shrink-0 place-items-center rounded-md text-[#94a3b8] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">
        <X size={14} aria-hidden="true" />
      </button>
      <span
        aria-hidden="true"
        className={`console-toast-bar absolute bottom-0 left-0 h-[3px] w-full ${bar}`}
        style={{ animationDuration: `${DURATION[toast.tone]}ms`, animationPlayState: held || leaving ? 'paused' : 'running' }}
      />
    </div>
  )
}
