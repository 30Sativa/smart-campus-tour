// Lucian UX/UI Prompt #454 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#454
import type { ReactNode } from 'react'
import type { ScanStep, ScanStepState } from './scan-steps'

const stateText: Record<ScanStepState, string> = { wait: 'chưa tới', run: 'đang làm', done: 'xong', stopped: 'dừng ở bước này' }

/** Each step is one fixed-height row, so the track behind the icons runs from the first centre to the last. */
const ROW = 38

/**
 * The stages as a vertical list (Lucian #454, task steps): a ring for a stage not reached, a spinner on the running one,
 * a green check on a finished one, and the track between them filling as stages finish. The footer carries the live
 * status line while the scan runs and how it ended afterwards.
 */
export function ScanSteps({ steps, footer, footerIcon, stoppedTone = 'danger' }: {
  steps: ScanStep[]
  footer: ReactNode
  footerIcon: 'live' | 'ok' | 'stopped'
  stoppedTone?: 'danger' | 'muted'
}) {
  const doneCount = steps.filter(step => step.state === 'done').length
  const fill = steps.length > 1 ? Math.min(1, Math.max(0, doneCount - 1 + (steps[doneCount]?.state === 'run' ? 0.5 : 0)) / (steps.length - 1)) : 0
  return (
    <div className="relative rounded-2xl bg-white pt-[9px] shadow-[0_0_0_1px_#e2e8f0]">
      <i aria-hidden="true" className="absolute left-[26px] w-[1.5px] overflow-hidden rounded-sm bg-[#e2e8f0]" style={{ top: 9 + ROW / 2, height: ROW * (steps.length - 1) }}>
        <i className="absolute inset-0 origin-top bg-[#0f8a5f] transition-transform duration-[600ms] ease-[cubic-bezier(.5,0,.2,1)] motion-reduce:transition-none" style={{ transform: `scaleY(${fill})` }} />
      </i>
      <ol aria-label="Các bước quét" className="relative m-0 list-none px-4">
        {steps.map(step => (
          <li key={step.key} data-step={step.state} className="relative flex items-center gap-3" style={{ height: ROW }}>
            <StepIcon state={step.state} stoppedTone={stoppedTone} />
            <span className={`min-w-0 flex-1 truncate text-[13.5px] ${step.state === 'done' ? 'font-medium text-[#0f172a]' : step.state === 'run' ? 'font-semibold text-[#1f5379]' : step.state === 'stopped' ? 'font-semibold text-[#0f172a]' : 'font-medium text-[#64748b]'}`}>
              {step.label}<span className="sr-only">: {stateText[step.state]}</span>
            </span>
            {step.meta && <span className="shrink-0 text-[12.5px] text-[#64748b] tabular-nums ui-fade-in">{step.meta}</span>}
          </li>
        ))}
      </ol>
      <div className="mt-[7px] flex min-h-12 items-start gap-2.5 border-t border-[#f1f5f9] py-3 pr-3 pl-4">
        <span className="relative mt-px grid size-[21px] shrink-0 place-items-center" aria-hidden="true">
          {footerIcon === 'live' && <>
            <span className="absolute size-[7px] animate-ping rounded-full bg-[#2d719e] opacity-50 motion-reduce:hidden" />
            <span className="relative size-[7px] rounded-full bg-[#2d719e]" />
          </>}
          {footerIcon === 'ok' && <svg viewBox="0 0 24 24" className="size-[21px] fill-none stroke-[#0f8a5f] stroke-2 [stroke-linecap:round] [stroke-linejoin:round]"><circle cx="12" cy="12" r="9.2" /><path d="m8 12.3 2.8 2.8L16.2 9.6" /></svg>}
          {footerIcon === 'stopped' && <svg viewBox="0 0 24 24" className={`size-[21px] fill-none stroke-2 [stroke-linecap:round] ${stoppedTone === 'danger' ? 'stroke-[#b23e31]' : 'stroke-[#64748b]'}`}><circle cx="12" cy="12" r="9.2" /><path d="m9 9 6 6m0-6-6 6" /></svg>}
        </span>
        <div className="min-w-0 flex-1 text-[13.5px]">{footer}</div>
      </div>
    </div>
  )
}

function StepIcon({ state, stoppedTone }: { state: ScanStepState; stoppedTone: 'danger' | 'muted' }) {
  return (
    <span className="relative grid size-[21px] shrink-0 place-items-center rounded-full bg-white" aria-hidden="true">
      {state === 'wait' && <i className="size-[9px] rounded-full opacity-70 shadow-[inset_0_0_0_1.5px_#64748b]" />}
      {state === 'run' && <i className="size-[17px] animate-spin rounded-full border-2 border-[#dbe8f2] border-t-[#2d719e] [animation-duration:0.7s] motion-reduce:animate-none" />}
      {state === 'done' && <span className="grid size-[21px] place-items-center rounded-full bg-[#0f8a5f] text-white ui-chip-in">
        <svg viewBox="0 0 24 24" className="size-3 fill-none stroke-current stroke-[3] [stroke-linecap:round] [stroke-linejoin:round]"><path d="m6 12.5 4 4 8-9" /></svg>
      </span>}
      {state === 'stopped' && <span className={`grid size-[21px] place-items-center rounded-full text-white ${stoppedTone === 'danger' ? 'bg-[#b23e31]' : 'bg-[#94a3b8]'}`}>
        <svg viewBox="0 0 24 24" className="size-3 fill-none stroke-current stroke-[3] [stroke-linecap:round]"><path d="m8 8 8 8m0-8-8 8" /></svg>
      </span>}
    </span>
  )
}
