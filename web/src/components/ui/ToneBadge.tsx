import { useContext, type ReactNode } from 'react'
import type { StatusTone } from './status-tone'
import { ToneScale, TechChips } from './tone-scale'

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
