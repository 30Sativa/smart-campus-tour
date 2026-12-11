// Lucian UX/UI Prompt #015 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#015
// Lucian UX/UI Prompt #042 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#042
// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
// Lucian UX/UI Prompt #014 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#014
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import './technical-dialogs.css'

/** Keeps `measure` in step with the element's size; jsdom has no ResizeObserver, so tests measure once. */
function useMeasured<T extends HTMLElement>(measure: (root: T) => void, watch: unknown) {
  const ref = useRef<T>(null)
  const latest = useRef(measure)
  // Refreshed after every render (not during it), before the measuring effect below reads it.
  useLayoutEffect(() => { latest.current = measure })
  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    latest.current(root)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => latest.current(root))
    observer.observe(root)
    return () => observer.disconnect()
  }, [watch])
  return ref
}

/** Arrow keys move through the enabled items; Home and End jump to the ends. Returns the index to move to, or null. */
function nextIndex(event: KeyboardEvent, index: number, enabled: boolean[], axis: 'vertical' | 'horizontal'): number | null {
  const forward = axis === 'vertical' ? ['ArrowDown', 'ArrowRight'] : ['ArrowRight', 'ArrowDown']
  const backward = axis === 'vertical' ? ['ArrowUp', 'ArrowLeft'] : ['ArrowLeft', 'ArrowUp']
  const order = enabled.map((on, i) => on ? i : -1).filter(i => i >= 0)
  if (!order.length) return null
  if (event.key === 'Home') return order[0]
  if (event.key === 'End') return order[order.length - 1]
  const step = forward.includes(event.key) ? 1 : backward.includes(event.key) ? -1 : 0
  if (!step) return null
  const at = order.indexOf(index)
  return order[((at < 0 ? 0 : at + step) + order.length) % order.length]
}

export type RadioCard<T extends string> = {
  value: T
  title: ReactNode
  detail?: ReactNode
  tag?: ReactNode
  side?: ReactNode
  disabled?: boolean
  /** The accessible name when `title` is not plain text. */
  label?: string
}

/**
 * #015 Plan radio cards: one card per choice, the frame slides to the chosen card and its dot pops in. A disabled card
 * stays visible with its reason in `detail`, so the reader sees why it cannot be picked. Up and down arrows move the choice.
 */
export function RadioCards<T extends string>({ labelledBy, options, value, onChange, disabled = false }: {
  labelledBy: string
  options: RadioCard<T>[]
  value: T | null
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const frameRef = useRef<HTMLSpanElement>(null)
  const chosen = options.findIndex(option => option.value === value)
  const groupRef = useMeasured<HTMLDivElement>(() => {
    const frame = frameRef.current
    const card = buttons.current[chosen]
    if (!frame) return
    if (!card) { frame.style.opacity = '0'; return }
    frame.style.opacity = '1'
    frame.style.top = `${card.offsetTop}px`
    frame.style.height = `${card.offsetHeight}px`
  }, `${chosen}:${options.length}`)
  const enabled = options.map(option => !option.disabled && !disabled)
  const focusable = chosen >= 0 && enabled[chosen] ? chosen : enabled.indexOf(true)
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = nextIndex(event, index, enabled, 'vertical')
    if (target === null) return
    event.preventDefault()
    onChange(options[target].value)
    buttons.current[target]?.focus()
  }
  return (
    <div ref={groupRef} role="radiogroup" aria-labelledby={labelledBy} aria-disabled={disabled || undefined} className="relative flex flex-col gap-2">
      <span ref={frameRef} aria-hidden="true" className="tdlg-cards-frame opacity-0" />
      {options.map((option, index) => {
        const checked = index === chosen
        return (
          <button key={option.value} ref={element => { buttons.current[index] = element }} type="button" role="radio" aria-checked={checked}
            aria-label={option.label} disabled={!enabled[index]} tabIndex={index === focusable ? 0 : -1}
            onClick={() => onChange(option.value)} onKeyDown={event => onKeyDown(event, index)}
            className={`tdlg-card relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[#0f172a] shadow-[0_0_0_1px_#e2e8f0] hover:enabled:shadow-[0_0_0_1px_#cbd5e1] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2d719e] disabled:cursor-not-allowed ${checked ? 'bg-transparent' : enabled[index] ? 'bg-white' : 'bg-[#f8fafc]'}`}>
            <span aria-hidden="true" className={`tdlg-card-dot size-5 shrink-0 rounded-full ${enabled[index] ? 'shadow-[inset_0_0_0_2px_#cbd5e1]' : 'shadow-[inset_0_0_0_2px_#e2e8f0]'}`} />
            <span className="min-w-0 flex-1">
              <span className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] font-semibold ${enabled[index] ? '' : 'text-[#64748b]'}`}>{option.title}{option.tag}</span>
              {option.detail && <span className="mt-px block text-xs text-[#64748b]">{option.detail}</span>}
            </span>
            {option.side && <span className={`max-w-[40%] text-right text-xs transition-colors duration-300 motion-reduce:transition-none sm:whitespace-nowrap ${checked ? 'text-[#0f172a]' : 'text-[#64748b]'}`}>{option.side}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** A small pill after a card title, e.g. "mới nhất" or "đang gán". */
export function CardTag({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return <span className={`rounded-full px-[7px] py-0.5 text-[11px] font-bold ${muted ? 'bg-[#f1f5f9] text-[#64748b]' : 'bg-[#eaf3fa] text-[#285c7d]'}`}>{children}</span>
}

const checkPath = <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-3 [stroke-linecap:round] [stroke-linejoin:round]" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

/** #042 Wizard header: numbered circles joined by a line that fills up to the current step; a finished step draws its check. */
export function WizardSteps({ label, steps, current }: { label: string; steps: string[]; current: number }) {
  const progress = steps.length > 1 ? Math.min(current, steps.length - 1) / (steps.length - 1) : 0
  return (
    <ol aria-label={label} className="relative mx-10 flex justify-between sm:mx-16">
      <li aria-hidden="true" className="tdlg-wz-line absolute top-4 right-[17px] left-[17px] h-[3px] rounded-sm bg-[#eef2f6]" style={{ '--p': progress } as React.CSSProperties}><i /></li>
      {steps.map((step, index) => {
        const state = index < current ? 'is-done' : index === current ? 'is-current' : ''
        return (
          <li key={step} aria-current={index === current ? 'step' : undefined} className={`tdlg-wz-st relative flex w-[34px] flex-col items-center gap-1.5 ${state}`}>
            <span aria-hidden="true" className="tdlg-wz-dot relative grid size-[34px] place-items-center rounded-full bg-white text-[13px] font-bold text-[#64748b] shadow-[inset_0_0_0_2px_#cbd5e1]"><span>{index + 1}</span>{checkPath}</span>
            <small className={`text-[11.5px] font-bold whitespace-nowrap ${state ? 'text-[#0f172a]' : 'text-[#64748b]'}`}>{step}<span className="sr-only">{index < current ? ', đã xong' : index === current ? ', bước hiện tại' : ''}</span></small>
          </li>
        )
      })}
    </ol>
  )
}

/** #042 Wizard content: each step slides in from the side the reader moved towards (`back` for "Quay lại"). */
export function WizardPane({ back = false, children }: { back?: boolean; children: ReactNode }) {
  return <div className={`tdlg-wz-pane ${back ? 'is-back' : ''}`}>{children}</div>
}

export type PillTab<T extends string> = { value: T; label: string; dot?: string }

/** #039 Sliding pill tabs: the dark pill stretches and glides to the chosen tab; arrow keys move between tabs. */
export function PillTabs<T extends string>({ label, idBase, tabs, value, onChange }: {
  label: string
  idBase: string
  tabs: PillTab<T>[]
  value: T
  onChange: (value: T) => void
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const pillRef = useRef<HTMLSpanElement>(null)
  const index = tabs.findIndex(tab => tab.value === value)
  const listRef = useMeasured<HTMLDivElement>(() => {
    const tab = buttons.current[index]
    const pill = pillRef.current
    if (!tab || !pill) return
    pill.style.setProperty('--x', `${tab.offsetLeft}px`)
    pill.style.setProperty('--w', `${tab.offsetWidth}px`)
  }, index)
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const target = nextIndex(event, at, tabs.map(() => true), 'horizontal')
    if (target === null) return
    event.preventDefault()
    onChange(tabs[target].value)
    buttons.current[target]?.focus()
  }
  return (
    <div ref={listRef} role="tablist" aria-label={label} className="relative flex rounded-full bg-white p-1 shadow-[0_0_0_1px_#e2e8f0]">
      <span ref={pillRef} aria-hidden="true" className="tdlg-pill absolute top-1 bottom-1 rounded-full bg-[#0f172a] shadow-[0_8px_16px_-10px_rgba(0,0,0,0.4)]" />
      {tabs.map((tab, at) => {
        const selected = at === index
        return (
          <button key={tab.value} ref={element => { buttons.current[at] = element }} type="button" role="tab" id={`${idBase}-tab-${tab.value}`}
            aria-selected={selected} aria-controls={`${idBase}-panel-${tab.value}`} tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.value)} onKeyDown={event => onKeyDown(event, at)}
            className={`relative h-[34px] flex-1 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors duration-300 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e] ${selected ? 'text-white' : 'text-[#334155]'}`}>
            {tab.label}
            {tab.dot && <><span aria-hidden="true" className="ml-1.5 inline-block size-[7px] rounded-full bg-[#f59e0b] align-[1px]" /><span className="sr-only">, {tab.dot}</span></>}
          </button>
        )
      })}
    </div>
  )
}

/** The panel of one `PillTabs` tab; its children slide in from the side the reader moved towards. */
export function PillTabPanel({ idBase, value, back = false, children }: { idBase: string; value: string; back?: boolean; children: ReactNode }) {
  return <div role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`} className={`tdlg-tabpane space-y-3 ${back ? 'is-back' : ''}`}>{children}</div>
}

/** #014 Progress ring: fills with the share of finished steps and turns into a green check when all are done. */
export function ProgressRing({ done, total }: { done: number; total: number }) {
  const all = total > 0 && done >= total
  return (
    <span aria-hidden="true" className={`tdlg-ring relative size-11 shrink-0 ${all ? 'is-all' : ''}`}>
      <svg viewBox="0 0 48 48" className="size-full -rotate-90">
        <circle cx="24" cy="24" r="20" className="fill-none stroke-[#eef2f6] stroke-[5]" />
        <circle cx="24" cy="24" r="20" className={`tdlg-ring-fg fill-none stroke-[5] [stroke-linecap:round] ${all ? 'stroke-[#15803d]' : 'stroke-[#2d719e]'}`} style={{ '--p': total ? done / total : 0 } as React.CSSProperties} />
      </svg>
      <span className="tdlg-ring-num absolute inset-0 grid place-items-center text-xs font-bold tabular-nums">{done}/{total}</span>
      <span className="tdlg-ring-done absolute inset-2 grid place-items-center rounded-full bg-[#15803d] text-white">{checkPath}</span>
    </span>
  )
}

/** #014 Check circle: a finished item fills green and draws its check; a failed one shows a red "!"; otherwise its number. */
export function CheckCircle({ state, children, size = 'md' }: { state: 'done' | 'fail' | 'current' | 'todo'; children?: ReactNode; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'size-5 text-[11px]' : 'size-6 text-[11.5px]'
  const look = state === 'done' ? 'is-done text-transparent'
    : state === 'fail' ? 'text-[#c0362c] shadow-[inset_0_0_0_2px_#f1c4bf]'
      : state === 'current' ? 'bg-[#2d719e] text-white'
        : 'text-[#64748b] shadow-[inset_0_0_0_2px_#cbd5e1]'
  return (
    <span aria-hidden="true" className={`tdlg-box grid shrink-0 place-items-center rounded-full font-extrabold ${box} ${look}`}>
      {state === 'fail' ? '!' : children}
      <svg viewBox="0 0 24 24" className="fill-none stroke-white stroke-[2.8] [stroke-linecap:round] [stroke-linejoin:round]"><path d="M7 12.5l3.2 3.2L17 9" /></svg>
    </span>
  )
}
