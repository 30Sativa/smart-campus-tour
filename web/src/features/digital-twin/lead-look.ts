import type { TwinLead } from './twin-scene-types'

/** The dashes of the lead line, in scene metres at scale 1. */
export const LEAD_DASH_SIZE = 0.35
export const LEAD_GAP_SIZE = 0.22
/** How fast the dash pattern travels, in scene metres a second: one dash and gap take about 0.85 s, as on the 2D maps. */
export const LEAD_FLOW_SPEED = (LEAD_DASH_SIZE + LEAD_GAP_SIZE) / 0.85

/**
 * How far the dash pattern moves in `seconds`. Negative, because the shader counts the pattern from the start of the
 * line: taking the offset down walks the dashes towards the stop, so the line says which way the robot is going.
 */
export const leadDashShift = (seconds: number, scale = 1) => -seconds * LEAD_FLOW_SPEED * scale

/** The look of each state, kept here so the test reads the same numbers the scene draws. */
export function leadLook(lead: Pick<TwinLead, 'emphasis' | 'faded'>) {
  if (lead.faded) return { color: '#c9d4e0', width: 2, opacity: 0.45, halo: null }
  return lead.emphasis
    ? { color: '#ffffff', width: 4, opacity: 1, halo: { color: '#5ec8ff', width: 14, opacity: 0.35 } }
    : { color: '#d6ecff', width: 2.5, opacity: 0.8, halo: null }
}
