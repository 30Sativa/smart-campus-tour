/**
 * ADR-0076 (FR-29): how long a POI's narration is estimated to take, by the rule the server's READY check uses
 * (RouteRuleSettings.EstimateNarrationSeconds): ceil(characters / Routes:NarrationCharsPerSecond). The pace comes
 * with each map version (`routeNarrationCharsPerSecond`); the default below is only the server's own default.
 */
export const DEFAULT_NARRATION_CHARS_PER_SECOND = 10

/** Characters the estimate counts: the text in NFC without surrounding white space (the server counts the same). */
export function narrationCharacters(text: string | null | undefined): number {
  return text ? text.normalize('NFC').trim().length : 0
}

/** Seconds for that many characters, or null when there is nothing to read (such a stop is never refused). */
export function estimatedNarrationSeconds(characters: number | null | undefined, charsPerSecond?: number | null): number | null {
  if (!characters || characters <= 0) return null
  const pace = charsPerSecond && charsPerSecond > 0 ? charsPerSecond : DEFAULT_NARRATION_CHARS_PER_SECOND
  return Math.ceil(characters / pace)
}

/** Dwell a newly ticked stop starts with when its POI has no narration estimate (the form's earlier fixed default). */
export const DEFAULT_DWELL_SECONDS = 30
/** Seconds added after the narration on an ordinary route, so the stop does not end the moment the narration does. */
export const NARRATION_DWELL_MARGIN_SECONDS = 15
/** Seconds added after the narration on a route where Viewers vote the next stop: the form's hint, "cộng khoảng 20 giây để học sinh bầu". */
export const VOTE_DWELL_MARGIN_SECONDS = 20

/**
 * The dwell a stop starts with when Staff ticks its POI: long enough for the approved narration plus a margin, never
 * under the 30-second default nor over the route's maximum dwell. Used only when the stop is added; a saved or edited
 * dwell is never recomputed.
 */
export function defaultDwellSeconds(narrationSeconds: number | null | undefined, voting: boolean, maxDwellSeconds: number): number {
  if (narrationSeconds == null) return DEFAULT_DWELL_SECONDS
  const margin = voting ? VOTE_DWELL_MARGIN_SECONDS : NARRATION_DWELL_MARGIN_SECONDS
  return Math.min(maxDwellSeconds, Math.max(DEFAULT_DWELL_SECONDS, narrationSeconds + margin))
}
