import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, Eye, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { toneClass, type StatusTone } from '../../components/ui/status-tone'
import { buttonClass } from '../../components/ui/ui-classes'
import { prefersReducedMotion, revealPage, useSlidingMarker } from './technical-motion'
import { CheckCircle, ProgressRing } from './TechnicalDialogParts'

export function TechnicalPage({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null)
  // Once per mount: the page settles in reading order, later data does not replay it.
  useLayoutEffect(() => contentRef.current ? revealPage(contentRef.current, window.location.pathname) : undefined, [])
  return <TechChips.Provider value={true}><div className="min-h-full bg-transparent px-4 py-4 sm:px-6 lg:px-8 lg:py-6"><div ref={contentRef} className="mx-auto w-full max-w-[1440px]">{children}</div></div></TechChips.Provider>
}

/**
 * The Technical console's surfaces: a white panel lifted by a soft shadow instead of a border, a head that says
 * what the panel holds now, and a row of figures in one panel. Technical pages only; the shared console
 * primitives stay as they are for Staff and Admin.
 */
/** The demo's quiet buttons: a white one with a blue hairline, and a borderless one for a link in a panel head. */
const techButtonBase = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-[9px] border px-3 text-[13px] font-semibold whitespace-nowrap text-[#285c7d] transition-[background-color,border-color,transform] duration-150 active:scale-[.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none motion-reduce:active:scale-100'
export const techLineButtonClass = `${techButtonBase} border-[#d9e9f5] bg-white hover:border-[#a8cde6] hover:bg-[#f1f8fe]`
export const techGhostButtonClass = `${techButtonBase} border-transparent bg-transparent hover:bg-[#f1f8fe]`

export const techPanelClass = 'min-w-0 overflow-hidden rounded-[15px] bg-white shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)]'

export function TechPanelHead({ title, description, action, titleId }: { title: ReactNode; description?: ReactNode; action?: ReactNode; titleId?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#f1f5f9] px-[18px] py-3.5">
      <div className="min-w-0">
        <h2 id={titleId} className="text-[15px] leading-snug font-semibold text-[#0f172a]">{title}</h2>
        {description && <p className="mt-0.5 text-[12.5px] text-[#5b6b7f]">{description}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  )
}

/**
 * A row of figures in one shadowed panel, cells split by hairlines. With `selected` the tiles filter the list
 * below and one blue bar slides under the tile in force, so the eye follows the change of filter.
 */
export function TechTiles({ label, columns = 'grid-cols-2 md:grid-cols-4', selected, children }: { label: string; columns?: string; selected?: string; children: ReactNode }) {
  const { containerRef, markerRef } = useSlidingMarker<HTMLElement>('bar', selected)
  return (
    <section ref={containerRef} aria-label={label} className={`relative grid gap-px overflow-hidden rounded-[15px] bg-[#f1f5f9] shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)] ${columns}`}>
      {children}
      {selected !== undefined && <span ref={markerRef} aria-hidden="true" data-filter-marker className="pointer-events-none absolute top-0 left-0 z-10 bg-[#2d719e] opacity-0" />}
    </section>
  )
}

/** The figure strip that filters the list below it; kept as a name for the pages that filter. */
export function FilterStrip({ label, columns, selected, children }: { label: string; columns?: string; selected: string; children: ReactNode }) {
  return <TechTiles label={label} columns={columns} selected={selected}>{children}</TechTiles>
}

/**
 * One figure of a `TechTiles` row: a filter button (`onClick`, `pressed`), a link (`to`), or a plain figure.
 * The accessible name is "label: value", so a figure is read whole. `tone="bad"` turns a count above zero red,
 * the one colour kept for a failure.
 */
export function TechTile({ to, onClick, pressed, icon: Icon, label, value, hint, tone }: { to?: string; onClick?: () => void; pressed?: boolean; icon: LucideIcon; label: string; value: ReactNode; hint?: ReactNode; tone?: 'bad' }) {
  const bad = tone === 'bad' && typeof value === 'number' && value > 0
  const name = typeof value === 'string' || typeof value === 'number' ? `${label}: ${value}` : undefined
  const body = (
    <>
      <span className={`flex items-center gap-1.5 text-[12.5px] ${pressed ? 'font-semibold text-[#285c7d]' : 'text-[#5b6b7f]'}`}><Icon size={13} aria-hidden="true" className="shrink-0" /><span className="truncate">{label}</span></span>
      <span className={`mt-0.5 block text-2xl leading-tight font-bold tabular-nums ${bad ? 'text-[#b23e31]' : 'text-[#0f172a]'}`}><span key={name} className="ui-value-in inline-block">{value}</span></span>
      {hint && <span className="mt-0.5 block truncate text-xs text-[#5b6b7f]">{hint}</span>}
    </>
  )
  const shape = 'relative block min-w-0 bg-white px-[18px] pt-3.5 pb-[15px] text-left'
  const interactive = 'transition-colors duration-150 hover:bg-[#fafcfe] active:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5b9dc9] motion-reduce:transition-none'
  if (onClick) return <button type="button" onClick={onClick} aria-pressed={pressed} aria-label={name} className={`${shape} ${interactive} w-full cursor-pointer`}>{body}</button>
  if (to) return <Link to={to} aria-label={name} className={`${shape} ${interactive}`}>{body}</Link>
  return <div className={shape}>{body}</div>
}

/**
 * "Tự làm mới 15 giây" with a ring that fills until the next reload, restarting whenever new figures arrive
 * (`cycleKey`). Off, the ring stays empty; with reduced motion it stays full and still.
 */
export function LiveRefreshToggle({ on, onToggle, seconds, cycleKey }: { on: boolean; onToggle: () => void; seconds: number; cycleKey?: string | number }) {
  const still = prefersReducedMotion()
  const LENGTH = 44
  return (
    <button type="button" aria-pressed={on} onClick={onToggle}
      className={`inline-flex min-h-10 items-center gap-2 rounded-xl border bg-white px-3.5 text-[13.5px] font-semibold transition-colors duration-150 hover:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${on ? 'border-[#d9e9f5] text-[#285c7d]' : 'border-[#e2e8f0] text-[#5b6b7f]'}`}>
      <svg viewBox="0 0 18 18" aria-hidden="true" className="size-4 -rotate-90">
        <circle cx="9" cy="9" r="7" fill="none" strokeWidth="2.4" className="stroke-[#e3f0fa]" />
        {on && <circle key={cycleKey} cx="9" cy="9" r="7" fill="none" strokeWidth="2.4" strokeLinecap="round" className="stroke-[#2d719e]" strokeDasharray={LENGTH} strokeDashoffset={still ? 0 : LENGTH}>
          {!still && <animate attributeName="stroke-dashoffset" from={LENGTH} to="0" dur={`${seconds}s`} fill="freeze" />}
        </circle>}
      </svg>
      {on ? `Tự làm mới ${seconds} giây` : 'Tự làm mới: Tắt'}
    </button>
  )
}

/** A robot that is sending figures now: a blue dot breathing slowly. Offline is an empty ring. */
export function LiveDot({ live }: { live: boolean }) {
  if (!live) return <span aria-hidden="true" className="inline-block size-2 shrink-0 rounded-full border-[1.5px] border-[#94a3b8]" />
  return (
    <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#2d719e] opacity-50 [animation-duration:2.4s] motion-reduce:hidden" />
      <span className="relative inline-flex size-2 rounded-full bg-[#2d719e]" />
    </span>
  )
}

/** Two or three views of one list; the white pill slides to the one shown. */
export function SlidingSwitch<T extends string>({ label, options, value, onChange, className = '' }: { label: string; options: Array<{ value: T; label: ReactNode }>; value: T; onChange: (value: T) => void; className?: string }) {
  const { containerRef, markerRef } = useSlidingMarker<HTMLDivElement>('pill', value)
  return (
    <div ref={containerRef} role="group" aria-label={label} className={`relative inline-flex gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px] ${className}`}>
      <span ref={markerRef} aria-hidden="true" data-switch-marker className="pointer-events-none absolute top-0 left-0 rounded-lg bg-white opacity-0 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" />
      {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
        className={`relative rounded-lg px-3 py-[5px] text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${value === option.value ? 'text-[#0f172a]' : 'text-[#5b6b7f] hover:text-[#0f172a]'}`}>{option.label}</button>)}
    </div>
  )
}

/**
 * Đạt / Không đạt as one switch over a result's boxes. `value` follows the boxes (null while nothing is ticked, so
 * neither side is pressed); `onPass` ticks every box, `onFail` records a Không đạt, and the reason field that then
 * appears (`reasonId`) takes focus.
 */
export function ResultSwitch({ label, value, onPass, onFail, reasonId }: { label: string; value: 'PASS' | 'FAIL' | null; onPass: () => void; onFail: () => void; reasonId: string }) {
  const fail = () => {
    flushSync(onFail)
    document.getElementById(reasonId)?.focus()
  }
  const side = (pressed: boolean, bad: boolean) => `rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none ${pressed ? `bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)] ${bad ? 'text-[#b23e31]' : 'text-[#0f172a]'}` : 'text-[#5b6b7f] hover:text-[#0f172a]'}`
  return (
    <div role="group" aria-label={label} className="grid w-full grid-cols-2 gap-0.5 rounded-[10px] bg-[#eef2f6] p-[3px] sm:w-72">
      <button type="button" aria-pressed={value === 'PASS'} onClick={onPass} className={side(value === 'PASS', false)}>Đạt</button>
      <button type="button" aria-pressed={value === 'FAIL'} onClick={fail} className={side(value === 'FAIL', true)}>Không đạt</button>
    </div>
  )
}

const ToneScale = createContext<Record<StatusTone, string>>(toneClass)
/** Lets one page draw its ToneBadges and Notes in a palette of its own; every other page keeps the shared scale. */
export const ToneScaleProvider = ToneScale.Provider

/**
 * The Technical console's chip: a pale pill with a small dot, blue for what is in order, slate for everything that
 * waits and the one red for a fault, so a page of chips stays calm and the words carry the state.
 */
const techChipToneClass: Record<StatusTone, string> = {
  ok: 'border-[#d9e9f5] bg-[#f1f8fe] text-[#285c7d]',
  info: 'border-[#d9e9f5] bg-[#f1f8fe] text-[#285c7d]',
  warn: 'border-[#e2e8f0] bg-[#f6f8fb] text-[#475569]',
  danger: 'border-[#f5c8c2] bg-[#fff4f2] text-[#b23e31]',
  muted: 'border-[#e2e8f0] bg-[#f6f8fb] text-[#475569]',
}
const TechChips = createContext(false)

export function ToneBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  const scale = useContext(ToneScale)
  if (useContext(TechChips)) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-px text-[12px] font-semibold whitespace-nowrap ${techChipToneClass[tone]}`}>
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-70" />{children}
      </span>
    )
  }
  return <span className={`inline-flex items-center rounded-full border px-2 py-px text-[11px] font-bold whitespace-nowrap ${scale[tone]}`}>{children}</span>
}

/** The eye on a table row: the row stays short and the rest opens on demand. */
export function ViewDetailButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" title="Xem chi tiết" aria-label={label} onClick={onClick} className="grid size-8 shrink-0 place-items-center rounded-lg border border-[#e2e8f0] text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]"><Eye size={15} aria-hidden="true" /></button>
}

/**
 * "Chi tiết" under a short card or row: opens the long text in place, the chevron turning as it opens. `controls` is
 * the id of the part it opens, drawn only while open; `extra` is a short word beside it (how many notes wait inside),
 * so a folded warning still shows. It sits above a row's whole-row link (`relative z-10`).
 */
export function DetailsToggle({ open, onToggle, controls, extra }: { open: boolean; onToggle: () => void; controls: string; extra?: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onToggle}
      className="relative z-10 -mx-1 inline-flex min-h-7 items-center gap-1 rounded-md px-1 text-[12.5px] font-semibold text-[#285c7d] transition-colors duration-150 hover:bg-[#f1f8fe] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] motion-reduce:transition-none">
      Chi tiết
      <ChevronDown size={14} strokeWidth={2.2} aria-hidden="true" className={`transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      {extra}
    </button>
  )
}

/** The part a `DetailsToggle` opens: it fades in, and stays still for a reader who asks for less motion. */
export const detailsRevealClass = 'transition-[opacity,translate] duration-200 ease-out starting:-translate-y-1 starting:opacity-0 motion-reduce:transition-none'

/** One labelled line of a detail dialog; wrap several in a divided `dl`. */
export function DetailFact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-0.5 py-2 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3"><dt className="text-[13px] text-[#64748b]">{label}</dt><dd className="min-w-0 text-[13px] text-[#1e293b]">{children}</dd></div>
}

/** A short statement with a tone: the colour carries how much it matters, the words carry the rule. */
export function Note({ tone = 'info', children }: { tone?: StatusTone; children: ReactNode }) {
  const scale = useContext(ToneScale)
  return <div className={`rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-5 ${scale[tone]}`}>{children}</div>
}

/** A labelled checkbox row, large enough to hit on a tablet in the field. */
/**
 * The result an observation form will record, worked out from its ticks: every box ticked is Đạt,
 * anything left unticked is Không đạt. Shown beside the save button so the checker sees what is saved.
 */
/**
 * The result the ticks give. `pending` while no box has been ticked or unticked yet: the form has not been
 * filled in, so it reads neither Đạt nor Không đạt.
 */
export function ComputedResult({ passed, pending = false, failed }: {
  passed: boolean; pending?: boolean
  /** The unticked items, in the words of the saved result; shown as "Không đạt ở: …" beside a Không đạt. */
  failed?: string[]
}) {
  if (pending) return <p role="status" className="flex items-center gap-1.5 text-[13px] font-semibold text-[#64748b]">Kết quả: chưa tick mục nào</p>
  return <p role="status" className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-[#334155]">Kết quả: <ToneBadge tone={passed ? 'ok' : 'danger'}>{passed ? 'Đạt' : 'Không đạt'}</ToneBadge>
    {!passed && failed?.length ? <span className="text-xs font-normal text-[#b23e31]">Không đạt ở: {failed.join(', ')}</span> : null}</p>
}

/**
 * Shown under the boxes while the form is still `pending`: records that the robot passed none of them,
 * so the checker does not have to tick and untick a box to reach Không đạt. `onNone` marks the form
 * touched; the reason field that then appears (`reasonId`) takes focus.
 */
export function NoneChecked({ reasonId, onNone }: { reasonId: string; onNone: () => void }) {
  const choose = () => {
    flushSync(onNone)
    document.getElementById(reasonId)?.focus()
  }
  return <button type="button" onClick={choose} className="rounded-md px-1 text-xs font-semibold text-[#b23e31] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9]">Không đạt mục nào</button>
}

/**
 * The line above a result's boxes: how ticking decides the result, and one button that ticks every box at once (or
 * clears them all once every box is ticked). `onChange` marks the form touched, as a click on a box would.
 */
export function CheckListHead({ checks, onChange }: { checks: { checked: boolean; set: (value: boolean) => void }[]; onChange: () => void }) {
  const all = checks.every(check => check.checked)
  const toggle = () => {
    for (const check of checks) check.set(!all)
    onChange()
  }
  return <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
    <p className="text-xs text-[#64748b]">Tick mục đã đạt. Còn mục chưa tick thì kết quả là Không đạt.</p>
    <button type="button" className={buttonClass('ghost', 'sm')} onClick={toggle}>{all ? 'Bỏ tích tất cả' : 'Tích tất cả'}</button>
  </div>
}

/**
 * `pending`: not known yet (still loading), so neither done nor the next step; `hint` says what is being checked.
 * `summary` is the one line a closed step shows; `content` and `action` are what an open step shows.
 */
export type SetupStep = { label: string; done: boolean; hint: string; action?: ReactNode; pending?: boolean; summary?: ReactNode; content?: ReactNode; canOpenEarly?: boolean }

/**
 * A numbered list of steps that can span days and happen partly off the web, so it is a checklist rather than a
 * wizard. Each step holds its own content and buttons, so a job has one place: the step to do (`current`, decided by
 * the caller) is open; a done step is one line that opens on "Xem / đổi"; a step not reached yet has no button.
 */
export function SetupSteps({ title, steps, current, currentTitled = false, note, footer }: { title: string; steps: SetupStep[]; current: number | null
  /** A title above the list already names the step to do: its row keeps the name for screen readers only and starts with the hint. */
  currentTitled?: boolean
  /** One line between the title and the steps, about the whole list (e.g. the robot is scanning a map). */
  note?: ReactNode
  /** Optional footer below the steps inside the section (e.g. robot navigation controls). */
  footer?: ReactNode }) {
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set())
  const uid = useId()
  const toggle = (index: number) => setOpened(previous => {
    const next = new Set(previous)
    if (!next.delete(index)) next.add(index)
    return next
  })
  const doneCount = steps.filter(step => step.done).length
  const complete = doneCount === steps.length
  return (
    <section aria-label={title} className="rounded-xl border border-[#e2e8f0] p-3.5">
      <div className="flex items-center gap-3">
        <ProgressRing done={doneCount} total={steps.length} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[13.5px] font-semibold text-[#0f172a]">{title}</h3>
          <span className={`text-xs font-semibold ${complete ? 'text-[#166534]' : 'text-[#64748b]'}`}>{complete ? `Đã thiết lập xong (${doneCount}/${steps.length})` : `${doneCount}/${steps.length} bước`}</span>
        </div>
      </div>
      {note && <div className="mt-2.5">{note}</div>}
      <ol className="mt-2.5 space-y-1.5">
        {steps.map((step, index) => {
          const isCurrent = index === current
          // Not done and after the step to do (or nothing is next yet): it waits for the step before it, unless marked openable early.
          const later = !step.done && !step.pending && !isCurrent && !step.canOpenEarly && (current === null || index > current)
          const canOpen = !isCurrent && !later && !step.pending && Boolean(step.content || step.action)
          const open = isCurrent || (canOpen && opened.has(index))
          const bodyId = `${uid}-step-${index}`
          return (
            <li key={step.label} aria-current={isCurrent ? 'step' : undefined} className={`rounded-xl px-2.5 py-2 transition-colors duration-300 motion-reduce:transition-none ${isCurrent ? 'bg-[#eff6ff] shadow-[inset_0_0_0_1px_#cfe2f1]' : ''}`}>
              <section aria-label={step.label} className="flex gap-2.5">
                <CheckCircle state={step.done ? 'done' : isCurrent ? 'current' : 'todo'}>{index + 1}</CheckCircle>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className={isCurrent && currentTitled ? 'sr-only' : `pt-0.5 text-[13px] font-semibold ${step.done && !open ? 'text-[#64748b]' : 'text-[#0f172a]'}`}>{step.label}<span className="sr-only">{step.done ? ', đã xong' : isCurrent ? ', bước tiếp theo' : step.pending ? ', đang kiểm tra' : ', chưa làm'}</span></p>
                    {canOpen && <button type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} aria-label={open ? 'Thu gọn' : 'Xem / đổi'} title={open ? 'Thu gọn' : 'Xem / đổi'}
                      className="tdlg-pm size-6 shrink-0 rounded-full bg-[#f1f5f9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2d719e]" onClick={() => toggle(index)} />}
                  </div>
                  {later && index > 0 && <p className="mt-0.5 text-xs text-[#64748b]">Làm sau bước {index}</p>}
                  {isCurrent && step.hint && <p className={currentTitled ? 'text-[13px] text-[#0f172a]' : 'mt-0.5 text-xs text-[#475569]'}>{step.hint}</p>}
                  {step.pending && <p role="status" className="mt-0.5 text-xs text-[#64748b]">{step.hint}</p>}
                  {!open && !later && step.summary && <p className="mt-0.5 text-xs text-[#64748b]">{step.summary}</p>}
                  {open && (step.content || step.action) && <div id={bodyId} className="mt-2 space-y-2 transition duration-300 starting:-translate-y-2 starting:opacity-0 motion-reduce:transition-none">
                    {step.content}
                    {step.action && <div className="flex flex-wrap items-center gap-2">{step.action}</div>}
                  </div>}
                </div>
              </section>
            </li>
          )
        })}
      </ol>
      {footer && <div className="mt-3 border-t border-[#f1f5f9] pt-3">{footer}</div>}
    </section>
  )
}

// Lucian UX/UI Prompt #244 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#244
/**
 * Beside a disabled save button: what is still missing, so a greyed-out button never leaves the reader guessing.
 * It is the button's description (pass the same `id` to its aria-describedby), not a live region, so a screen
 * reader hears it on reaching the button instead of on every keystroke.
 *
 * Port of Lucian #244's error summary: the block unfolds rather than appearing all at once, so the save row does
 * not jump under the pointer, and from two items up it counts them and prints one chip each instead of one
 * run-on sentence. The element's red alert card, its shake and its jump-to-the-field links are left out: these
 * buttons stay disabled until the form is complete, so there is no failed press to answer, and every field
 * already says its own refusal beside itself. One item keeps the plain sentence it always had, which needs no
 * count. It folds out but not away, so an empty hint takes no room in the save row at all.
 */
export function SaveBlockedHint({ id, missing, lead = 'Chưa lưu được', tone = 'danger' }: {
  id: string; missing: string[]; lead?: string
  /** `neutral` for what a form simply still needs (grey); the default red is for a real refusal. */
  tone?: 'danger' | 'neutral'
}) {
  if (!missing.length) return null
  const neutral = tone === 'neutral'
  return (
    <div
      id={id}
      className="mr-auto grid min-w-0 grid-rows-[1fr] transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.3,1,0.4,1)] starting:grid-rows-[0fr] motion-reduce:transition-none"
    >
      <div className={`min-h-0 overflow-hidden text-xs ${neutral ? 'text-[#64748b]' : 'text-[#b23e18]'}`}>
        {missing.length < 2
          ? <p>{lead}: {missing[0]}.</p>
          : <>
            <p className="font-semibold">{lead} ({missing.length} việc):</p>
            <ul className="mt-1 flex flex-wrap gap-1">
              {missing.map(item => (
                <li key={item} className={`ui-chip-in rounded-md px-1.5 py-0.5 ${neutral ? 'bg-[#f1f5f9]' : 'bg-[#fbeeec]'}`}>{item}</li>
              ))}
            </ul>
          </>}
      </div>
    </div>
  )
}

export function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode }) {
  // Named by its text explicitly: some assistive tools read a wrapped checkbox by its value, "on".
  const textId = useId()
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg border border-[#e2e8f0] px-3 text-[13px] text-[#334155] transition-colors hover:bg-[#fafcfe] has-[:checked]:border-[#cde9dc] has-[:checked]:bg-[#effbf5]">
      <input type="checkbox" aria-labelledby={textId} checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 accent-[#1f7a55]" />
      <span id={textId}>{children}</span>
    </label>
  )
}
