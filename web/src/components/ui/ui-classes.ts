export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ghost'

const BUTTON_KIND: Record<ButtonKind, string> = {
  // A filled button in every console: the one action a page or dialog is for must read stronger than the white secondary beside it.
  primary:
    'bg-[#2d719e] text-white shadow-xs hover:bg-[#245e84] hover:shadow-sm active:scale-[0.98] disabled:bg-[#e3edf4] disabled:text-[#8fa8bb] disabled:shadow-none disabled:hover:shadow-none',
  secondary:
    'border border-[#d9e9f5] bg-white text-[#285c7d] hover:bg-[#f1f8fe] hover:border-[#a8cde6] active:scale-[0.98] disabled:text-[#94a3b8] disabled:hover:bg-white',
  danger:
    'border border-[#f5c8c2] bg-[#fff1ef] text-[#b23e31] hover:bg-[#fde4e0] active:scale-[0.98] disabled:opacity-50',
  ghost: 'text-[#2d78a9] hover:bg-[#e9f5ff] active:scale-[0.98] disabled:text-[#94a3b8]',
}



export function buttonClass(kind: ButtonKind = 'secondary', size: 'sm' | 'md' | 'lg' = 'md') {
  const sizing =
    size === 'sm'
      ? 'min-h-8 gap-1.5 rounded-lg px-3 text-[13px]'
      : size === 'lg'
      ? 'min-h-10 gap-2 rounded-[10px] px-4 text-sm'
      : 'min-h-10 gap-2 rounded-xl px-4 text-sm'
  // Press and release follow Lucian's button curve: the press is quick and flat,
  // the release springs just past its size and settles (Lucian #438, #008).
  return `inline-flex items-center justify-center whitespace-nowrap font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.34,1.45,0.64,1)] active:duration-100 active:ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none disabled:cursor-not-allowed disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b9dc9] focus-visible:ring-offset-2 ${sizing} ${BUTTON_KIND[kind]}`
}



/* ── Form controls and tables, shared by both consoles ───────────────────── */

/** Text input, select and textarea. `aria-invalid` turns it red; no separate error variant. */
export const inputClass =
  'w-full min-h-10 rounded-xl border border-[#d9e9f5] bg-white px-3 py-2 text-sm text-[#0f172a] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[#64748b] hover:border-[#a8cde6] focus:border-[#2d719e] focus:ring-[3px] focus:ring-[#2d719e]/25 disabled:bg-[#f4f9fd] disabled:text-[#94a3b8] aria-[invalid=true]:border-[#dc2626] aria-[invalid=true]:ring-[#dc2626]/15'



export const labelClass = 'block text-xs font-medium text-[#334155]'



/** Table header cell: sentence case and quiet; the rows carry the weight. */
export const thClass = 'bg-[#f8fafc] px-4 py-3 text-xs font-semibold whitespace-nowrap text-[#475569]'


export const tdClass = 'px-4 py-3 text-sm align-middle'


/** Row: a hover tint so a long row can be followed across the screen. */
export const rowClass = 'transition-colors duration-150 hover:bg-[#fafcfe]'



/* ── Light surfaces: an off-white page with white cards lifted by a soft shadow ── */

/** White card on the off-white page; two soft shadows give depth without a hard border. */
export const cardClass =
  'ct-panel rounded-2xl border border-[#e2e8f0] bg-white shadow-xs'

/** A quieter tile inside a card: one reading (telemetry value, note). */
export const tileClass = 'rounded-xl border border-[#edf2f7] bg-[#f8fafc]'


/* ── Soft console look, shared by the Staff and Admin shells ─────────────── */

/** The shell's ground: a flat off-white, so panels carry the structure and not a decorative gradient. */
export const softConsoleGround = 'bg-[#f4f7fb] text-[#2d3748]'

/**
 * The scroll area of a soft console: every panel (`ct-panel`) becomes a borderless
 * 15px card with a light lift. Primary buttons keep their fill: a light-blue
 * primary on this ground read weaker than the white secondary next to it.
 */
export const softConsoleMain =
  '[&_.ct-panel]:rounded-[15px] [&_.ct-panel]:border-transparent [&_.ct-panel]:shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)]'

/** The header card of a soft console: solid white, with the same light lift as a panel. */
export const softConsoleHeader =
  'flex min-h-[62px] items-center gap-3 rounded-[15px] border border-transparent bg-white px-4 shadow-[0_3.5px_5.5px_rgba(0,0,0,0.04)]'
