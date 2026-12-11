import type { TwinLead } from './LeadPath'

/** The look of each state, kept here so the test reads the same numbers the scene draws. */
export function leadLook(lead: Pick<TwinLead, 'emphasis' | 'faded'>) {
  if (lead.faded) return { color: '#c9d4e0', width: 2, opacity: 0.45, halo: null }
  return lead.emphasis
    ? { color: '#ffffff', width: 4, opacity: 1, halo: { color: '#5ec8ff', width: 14, opacity: 0.35 } }
    : { color: '#d6ecff', width: 2.5, opacity: 0.8, halo: null }
}
