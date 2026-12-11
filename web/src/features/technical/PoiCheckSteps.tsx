// Lucian UX/UI Prompt #444 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#444
import { useState } from 'react'
import { POI_CHECK_STEPS, type PoiCheckProgress } from './poi-check-progress'
import './poi-map-first.css'

const CHECK = <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5 fill-none stroke-current stroke-[3] [stroke-linecap:round] [stroke-linejoin:round]"><path d="m5.5 12.5 4 4 9-9.5" /></svg>

/**
 * Robot sẵn sàng, Chạy tới điểm, Xác nhận camera, Đã ghi kết quả. Moving on fills the line between steps and pops a
 * check onto each finished one; the step in progress breathes, red when the run stopped there.
 */
export function PoiCheckSteps({ progress }: { progress: PoiCheckProgress }) {
  const { current, complete, bad } = progress
  // The step shown before this change: steps passed since then fill one after another.
  const [shown, setShown] = useState(current)
  const [start, setStart] = useState(current)
  if (shown !== current) { setShown(current); setStart(Math.min(shown, current)) }
  const STEP = 0.1
  return (
    <ol aria-label="Tiến trình kiểm chứng" className="relative flex">
      {POI_CHECK_STEPS.map((name, k) => {
        const done = k < current || (complete && k === current)
        const isCur = k === current && !complete
        const stopped = isCur && bad
        const delay = done && k >= start ? (k - start) * STEP + STEP : 0
        const lineOn = k > 0 && k <= current
        const lineDelay = lineOn && k - 1 >= start ? (k - 1 - start) * STEP : 0
        return (
          <li key={name} aria-current={isCur ? 'step' : undefined} className={`relative flex flex-1 flex-col items-center gap-1.5 ${done ? 'is-done' : ''} ${isCur ? 'is-cur' : ''} ${stopped ? 'is-bad' : ''}`} style={{ ['--d' as string]: `${delay}s` }}>
            {k > 0 && <span aria-hidden="true" className={`poi-steps-line absolute top-[13px] right-[calc(50%+18px)] h-[3px] w-[calc(100%-36px)] overflow-hidden rounded-sm bg-[#e2e8f0] ${lineOn ? 'is-on' : ''} ${stopped ? 'is-bad' : ''}`} style={{ ['--d' as string]: `${lineDelay}s` }}><i /></span>}
            <span aria-hidden="true" className={`poi-steps-dot relative z-[1] grid size-7 place-items-center rounded-full text-[12.5px] font-bold tabular-nums ${done ? 'bg-[#2d719e] text-white shadow-[inset_0_0_0_2px_#2d719e]' : stopped ? 'bg-white text-[#b23e31] shadow-[inset_0_0_0_2px_#b23e31]' : isCur ? 'bg-white text-[#2d719e] shadow-[inset_0_0_0_2px_#2d719e]' : 'bg-white text-[#94a3b8] shadow-[inset_0_0_0_2px_#e2e8f0]'}`}>
              <b>{k + 1}</b>{CHECK}
            </span>
            <span className={`text-center text-[11.5px] leading-tight ${isCur ? (stopped ? 'font-bold text-[#b23e31]' : 'font-bold text-[#0f172a]') : done ? 'font-semibold text-[#475569]' : 'font-semibold text-[#94a3b8]'}`}>
              {name}<span className="sr-only">{done ? ', đã xong' : stopped ? ', đang dừng ở bước này' : isCur ? ', bước hiện tại' : ''}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
