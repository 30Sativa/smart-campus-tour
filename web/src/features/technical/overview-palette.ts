import type { StatusTone } from '../../components/ui/status-tone'

/**
 * The Technical overview draws in one palette: a steel-blue scale for everything calm (connected, ready, the bars,
 * the links), a muted ochre for a warning and a muted clay for a fault, so nothing on the page shouts. The words
 * beside every colour still carry the state. Other pages keep the shared tone scale.
 */

/** A chip or note: pale fill, hairline border, dark text of the same hue (every pair reads at 4.5:1 or more). */
export const overviewToneClass: Record<StatusTone, string> = {
  ok: 'border-[#c4d8e6] bg-[#eef4f8] text-[#2d6a93]',
  info: 'border-[#c4d8e6] bg-[#eef4f8] text-[#2d6a93]',
  warn: 'border-[#e6d5b3] bg-[#f7f1e5] text-[#7c5d22]',
  danger: 'border-[#e7c9c3] bg-[#f7ece9] text-[#8c4136]',
  muted: 'border-[#dfe4ea] bg-[#f4f6f8] text-[#5b6878]',
}

/** A solid mark with no text on it: a legend square, a status dot, an alert bar. */
export const overviewDotClass: Record<StatusTone, string> = {
  ok: 'bg-[#2d6a93]',
  info: 'bg-[#4f86ad]',
  warn: 'bg-[#c19a55]',
  danger: 'bg-[#a85a4f]',
  muted: 'bg-[#c3ccd6]',
}

/** A bar segment that prints its count, with a figure colour that reads on that fill. */
export const overviewSegmentClass: Record<StatusTone, string> = {
  ok: 'bg-[#2d6a93] text-white',
  info: 'bg-[#8fb4cf] text-[#14334a]',
  warn: 'bg-[#c19a55] text-[#3f2e0c]',
  danger: 'bg-[#a85a4f] text-white',
  muted: 'bg-[#c3ccd6] text-[#334155]',
}

/** Text in a tone on white: a figure that needs a look, a short alert word. */
export const overviewTextClass = { warn: 'text-[#7c5d22]', danger: 'text-[#8c4136]' } as const

/** A card's outline when its robot needs a look. */
export const overviewBorderClass = { warn: 'border-[#e6d5b3]', danger: 'border-[#e2bdb6]', none: 'border-[#e2e8f0]' } as const

/** The calm bar and the link colour. */
export const OVERVIEW_BAR = 'bg-[#4f86ad]'
export const overviewLinkClass = 'text-[#2d6a93] hover:bg-[#eef4f8]'
