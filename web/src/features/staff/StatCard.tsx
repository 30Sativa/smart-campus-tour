import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { panelClass } from '../../components/ui/ConsolePrimitives'
import { CountUp } from '../../components/ui/CountUp'

const TONE = {
  sky: 'bg-sky-100 text-sky-700',
  emerald: 'bg-emerald-100 text-emerald-700',
  indigo: 'bg-indigo-100 text-indigo-700',
  amber: 'bg-amber-100 text-amber-700',
} as const

/**
 * One headline figure of a Staff dashboard's top row, as a card: the label, the figure with its unit, one line of
 * context and an icon that only tells the cards apart (the tone carries no status). Render inside a `<dl>`.
 */
export function StatCard({ label, value, unit, note, icon: Icon, tone, warn = false }: {
  label: string
  value: ReactNode
  unit?: string
  note?: ReactNode
  icon: LucideIcon
  tone: keyof typeof TONE
  warn?: boolean
}) {
  return <div className={`${panelClass} group/stat flex min-w-0 items-center justify-between gap-3 px-5 py-4`}>
    <div className="min-w-0">
      <dt className="text-[12.5px] font-semibold text-[#475569]">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-[13px] font-medium text-[#64748b]">
        <strong className={`text-[28px] leading-tight font-bold tracking-[-0.02em] tabular-nums ${warn ? 'text-[#8a5a06]' : 'text-[#0f172a]'}`}>{typeof value === 'number' ? <CountUp value={value} /> : value}</strong>{unit}
      </dd>
      {note && <dd className="mt-1 text-xs break-words text-[#64748b]">{note}</dd>}
    </div>
    <span aria-hidden="true" className={`grid size-[45px] shrink-0 place-items-center rounded-xl transition-transform duration-200 group-hover/stat:-translate-y-0.5 motion-reduce:group-hover/stat:translate-y-0 ${TONE[tone]}`}><Icon size={20} /></span>
  </div>
}

/** The row of `StatCard`s: four across on a wide screen, two on a narrow one. */
export const statRowClass = 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-6'
