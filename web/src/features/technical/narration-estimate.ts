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
