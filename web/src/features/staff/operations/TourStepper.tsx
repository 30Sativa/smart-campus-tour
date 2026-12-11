// Lucian UX/UI Prompt #042 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#042
import { ArrowLeft, Check, ChevronRight } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { buttonClass } from '../../../components/ui/ui-classes'
import { useTourOrigin } from './tour-origin'
import type { TourDetails } from '../../administration/tours/types'
import { tourSteps, type StepStatus, type TourPageKind } from './tour-steps'

const CIRCLE: Record<StepStatus, string> = {
  done: 'bg-[#ecfdf3] text-[#15803d] border-[#b8dec9]',
  current: 'bg-[#2563eb] text-white border-[#2563eb] shadow-[0_0_0_4px_#dbeafe] scale-[1.08]',
  next: 'bg-white text-[#64748b] border-[#e2e8f0]',
  skipped: 'bg-[#f8fafc] text-[#94a3b8] border-[#e2e8f0]',
}
/** The circle changes shape and colour on its way between steps (Lucian #042). */
const CIRCLE_MOTION = 'transition-[background-color,border-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] motion-reduce:transition-none'
/** The check inside a finished circle draws itself along its own path. */
const DRAWN_CHECK = { '--len': 16 } as CSSProperties

/**
 * The top of every page of one Tour: back to where it was opened from, and
 * the four steps with the page being viewed marked. The three pages stay
 * separate; this is what makes them read as one flow.
 *
 * Port of Lucian #042: the rail fills up to the step being viewed, a finished
 * step's check draws itself and the step in hand wears a halo. The element's
 * sliding content panes are left out on purpose: each step here is its own
 * page with its own address, so the browser moves between them, not a wizard.
 */
export function TourStepper({ detail, page, compact = false }: { detail: Pick<TourDetails, 'tour' | 'startedAt'>; page: TourPageKind; compact?: boolean }) {
  const back = useTourOrigin()
  const steps = tourSteps(detail)
  // How far the rail fills: up to the circle of the step being viewed (Lucian #042).
  const viewingIndex = steps.findIndex((step) => step.key === page)
  const filled = steps.length > 1 && viewingIndex >= 0 ? viewingIndex / (steps.length - 1) : 0

  // The live console needs its height for the Tour itself: back and the steps share one short line there.
  if (compact) return <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
    <Link to={back.to} className={`${buttonClass('ghost', 'sm')} -ml-2`}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
    <nav aria-label="Các bước của Tour">
      <ol className="flex flex-wrap items-center gap-1">
        {steps.map((step, index) => {
          const viewing = step.key === page
          const body = <>
            <span className={`grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-bold ${CIRCLE_MOTION} ${CIRCLE[step.status]}`}>
              {step.status === 'done' ? <Check size={11} strokeWidth={3} aria-hidden="true" className="ui-draw" style={DRAWN_CHECK} /> : index + 1}
            </span>
            <span className={step.status === 'skipped' ? 'text-[#94a3b8] line-through' : ''}>{step.title}</span>
          </>
          const pill = `inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[12.5px] font-semibold ${viewing ? 'border-[#93c5fd] bg-[#eff6ff] text-[#0f172a]' : 'border-transparent text-[#475569]'}`
          return <li key={step.key} aria-current={viewing ? 'step' : undefined} data-status={step.status} className="flex items-center gap-1">
            {index > 0 && <ChevronRight size={13} className="text-[#cbd5e1]" aria-hidden="true" />}
            {step.to && !viewing
              ? <Link to={step.to} title={step.note} className={`${pill} transition-colors duration-150 hover:border-[#93c5fd] hover:bg-white motion-reduce:transition-none`}>{body}</Link>
              : <span title={step.note} className={pill}>{body}</span>}
          </li>
        })}
      </ol>
    </nav>
  </div>
  return <div className="mb-4">
    <Link to={back.to} className={`${buttonClass('ghost', 'sm')} mb-2 -ml-2`}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
    <nav aria-label="Các bước của Tour">
      {/* The rail says how far along the Tour the page being viewed is; the steps below say which is which. */}
      <div aria-hidden="true" className="mb-2 h-[3px] overflow-hidden rounded-full bg-[#e2e8f0]">
        <span style={{ transform: `scaleX(${filled})` }} className="block h-full origin-left rounded-full bg-[#2563eb] transition-transform duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none" />
      </div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((step, index) => {
          const viewing = step.key === page
          const body = <>
            <span className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${CIRCLE_MOTION} ${CIRCLE[step.status]}`}>
              {step.status === 'done' ? <Check size={13} strokeWidth={3} aria-hidden="true" className="ui-draw" style={DRAWN_CHECK} /> : index + 1}
            </span>
            <span className="min-w-0">
              <span className={`block truncate text-[13px] font-semibold ${step.status === 'skipped' ? 'text-[#94a3b8] line-through' : 'text-[#0f172a]'}`}>{step.title}</span>
              <span className="block truncate text-[11.5px] text-[#64748b]">{step.note}</span>
            </span>
          </>
          const box = `flex h-full items-start gap-2.5 rounded-xl border px-3 py-2.5 ${viewing ? 'border-[#93c5fd] bg-[#eff6ff]' : 'border-[#e2e8f0] bg-white'}`
          return <li key={step.key} aria-current={viewing ? 'step' : undefined} data-status={step.status}>
            {step.to && !viewing
              ? <Link to={step.to} className={`${box} transition-colors duration-150 hover:border-[#93c5fd] motion-reduce:transition-none`}>{body}</Link>
              : <div className={box}>{body}</div>}
          </li>
        })}
      </ol>
    </nav>
  </div>
}
