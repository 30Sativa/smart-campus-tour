import type { StatusTone } from '../../components/ui/status-tone'

/**
 * The Technical overview draws in one palette: the system blue for everything calm (connected, ready, the bars,
 * the links), a muted ochre for a warning and the one red for a fault, so nothing on the page shouts. The words
 * beside every colour still carry the state. Other pages keep the shared tone scale.
 */

/** A chip or note: pale fill, hairline border, dark text of the same hue (every pair reads at 4.5:1 or more). */
export const overviewToneClass: Record<StatusTone, string> = {
  ok: 'border-[#d9e9f5] bg-[#f1f8fe] text-[#285c7d]',
  info: 'border-[#d9e9f5] bg-[#f1f8fe] text-[#285c7d]',
  warn: 'border-[#e6d5b3] bg-[#f7f1e5] text-[#7c5d22]',
  danger: 'border-[#f5c8c2] bg-[#fff4f2] text-[#b23e31]',
  muted: 'border-[#dfe4ea] bg-[#f4f6f8] text-[#5b6878]',
}

/** A solid mark with no text on it: a legend square, a status dot, an alert bar. */
export const overviewDotClass: Record<StatusTone, string> = {
  ok: 'bg-[#2d719e]',
  info: 'bg-[#9cc3de]',
  warn: 'bg-[#c19a55]',
  danger: 'bg-[#b23e31]',
  muted: 'bg-[#c3ccd6]',
}

/** A bar segment that prints its count, with a figure colour that reads on that fill. */
export const overviewSegmentClass: Record<StatusTone, string> = {
  ok: 'bg-[#2d719e] text-white',
  info: 'bg-[#9cc3de] text-[#14334a]',
  warn: 'bg-[#c19a55] text-[#3f2e0c]',
  danger: 'bg-[#b23e31] text-white',
  muted: 'bg-[#c3ccd6] text-[#334155]',
}

/** Text in a tone on white: a figure that needs a look, a short alert word. */
export const overviewTextClass = { warn: 'text-[#7c5d22]', danger: 'text-[#b23e31]' } as const

/** A card's outline when its robot needs a look. */
export const overviewBorderClass = { warn: 'border-[#e6d5b3]', danger: 'border-[#f5c8c2]', none: 'border-[#e2e8f0]' } as const

/** The calm bar and the link colour. */
export const OVERVIEW_BAR = 'bg-[#2d719e]'
export const overviewLinkClass = 'text-[#285c7d] hover:bg-[#f1f8fe]'
