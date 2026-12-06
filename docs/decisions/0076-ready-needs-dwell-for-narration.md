# ADR-0076: READY needs each stop's dwell to hold its estimated narration

- **Status:** Proposed 30/11/2026 by the repository owner's request (Phiếu v1.14, Report 3 FR-29, Must). The estimate
  from text, a configurable reading pace with a long-erring default, the warning in the editors and no schema change
  were chosen by the owner in the implementing session. Implemented in backend and web; needs the owner's acceptance.
- **Amends:** ADR-0042 READY conditions table (one new row); ADR-0054 is unchanged.
- **Related:** ADR-0060 (approved narration, snapshot on route save), ADR-0067 (Tour moves to newer approved narration),
  `docs/architecture.md` §3.2 READY conditions.

## Context

Report 3 FR-29: a Tour may become READY only when the dwell at every POI of its route is at least the length of that
POI's approved narration. The current narration model (ADR-0060, `PoiNarrationRevisions`) stores text and an optional
video URL, no audio file and no length: every Viewer hears the text read by the browser's Vietnamese voice
(`web/src/features/student/use-narration-voice.ts`). Only the retired v1.0 `Pois` table has `AudioUrl` /
`NarrationSeconds`, and no versioned route reads it. A rule "skip a POI with no length" would therefore never fire.

## Decision

1. **Length is estimated from the text.** Estimated seconds = `ceil(characters / Routes:NarrationCharsPerSecond)`,
   where `characters` is the narration text in Unicode NFC with the surrounding white space removed, counted in UTF-16
   units (the same as a JavaScript string's `length`).
2. **The pace is configuration, and its default errs long.** `Routes:NarrationCharsPerSecond`, default **10**, must be
   greater than 0 and at most 50 (startup fails otherwise). The web's muted subtitles time the same browser voice at
   12 characters per second (`SILENT_CHARS_PER_SECOND`); 10 is slower on purpose, so the estimate is about 20 % longer
   than that reading, never shorter. Example: 301 characters → 31 s.
3. **The READY check.** For every stop of the Tour's route revision, in stop order, whose saved `NarrationText` gives
   an estimate longer than its `DwellSeconds`, READY reports `DWELL_SHORTER_THAN_NARRATION` with a Vietnamese message
   naming the stop and both numbers ("Điểm dừng "Thư viện" dừng 30 giây, ngắn hơn thời lượng thuyết minh ước lượng 31
   giây. …"). One blocker per short stop. It runs only once the revision is known (`ROUTE_VERSION_REQUIRED` passed). Mark
   READY, the Tour detail and the Tour list evaluate it, as every other row of the table. A dwell equal to the estimate
   passes.
4. **No text, no estimate.** A stop with no narration text (null or white space) has no estimated length and is never
   refused for it: the browser voice has nothing to read there. This is also what a stop of a revision saved before
   ADR-0060 can hold.
5. **The text the Tour runs is the one checked.** The check reads the route revision stop's `NarrationText` snapshot
   (ADR-0060), not the POI's current approved text. ADR-0067 moving the Tour to a newer revision changes what is checked.
6. **Shown while authoring, not enforced there.** The API sends what the editors need, no business rule changes there:
   `GET /api/maps/versions[/{id}]` adds `routeNarrationCharsPerSecond`; the POI narration summary (`narration.approved`
   and `narration.draft`) adds `narrationCharacters`. The route form shows "Thuyết minh ước lượng N giây" under each
   stop and an alert while the dwell is shorter, repeated on the review step; the POI narration panel shows the estimate
   of the approved text and, while typing, of the draft. Saving a route is not refused: the server's READY check stays
   the gate.
7. **No schema change.**

## Rejected alternatives

- **Add a length column to `PoiNarrationRevisions` (Staff type it).** A typed number drifts from the text and needs a
  schema change, API, editor field and approval of the number; the owner chose not to change the schema.
- **Read `Pois.NarrationSeconds`.** It belongs to the retired v1.0 model; versioned routes never set or read it.
- **Measure the browser voice.** Voices and speeds differ per device and the server cannot run them.
- **Refuse the route save.** A route may be saved and fixed before any Tour runs; only READY decides that a Tour can run.

## Consequences

- Saved routes may now block READY. `backend/database/reports/dwell-shorter-than-narration.sql` (read-only) lists every
  saved stop the rule would refuse, with route, revision, open Tours, POI, dwell, characters and estimate; run it on a
  database before deploying and fix or accept those stops.
- The estimate is approximate: punctuation and numbers read at a different pace than letters. A slower configured pace
  makes it safer and refuses more stops.
- Not verified here: how long the real browser voices take for the real narration texts; the default pace is a
  conservative assumption, not a measurement.

## Addendum: default dwell from the narration (2026-11-30)

Web only; the READY rule, API and schema are unchanged. When Staff ticks a POI into a route, the new stop's dwell starts
at `max(30, estimate + 15)` seconds, or `max(30, estimate + 20)` on a route where Viewers vote the next stop (the form's
existing hint, about 20 seconds to vote), never above the maximum dwell of 300 seconds; a POI with no estimate starts at
30 as before. This applies only at the tick: opening a saved route, moving a stop to a newer POI revision, switching
voting on or off, or a later narration approval never changes a dwell already on the route, and a value Staff typed is
never overwritten. `defaultDwellSeconds` in `web/src/features/technical/narration-estimate.ts` holds the rule.

## Addendum: route save refuses a dwell shorter than the narration (2026-12-06)

Decided by the repository owner on 06/12/2026. It replaces the last sentence of Decision 6 ("Saving a route is not
refused") and moves "Refuse the route save" out of the rejected alternatives; the estimate, pace and READY rule are
unchanged. No schema change.

- `POST`/`PUT` of a route revision (`SaveRouteRevision`) estimates, for every stop, the approved narration text it
  snapshots (ADR-0060) with the same formula and pace. When a stop's `DwellSeconds` is shorter, the save is refused with
  409 `DWELL_SHORTER_THAN_NARRATION` and the message "Điểm dừng "<POI>" dừng N giây, ngắn hơn thời lượng thuyết minh
  ước lượng M giây. Tăng thời gian dừng hoặc rút gọn thuyết minh của POI này." (first short stop in stop order). A
  dwell equal to the estimate, or a stop with no narration text, passes.
- The route form blocks "Tiếp" on the stops step and the save while a stop is short, and names the stop and the minimum
  dwell ("tăng thời gian dừng của <POI> lên ít nhất M giây"); the per-stop alert and the review step say the route cannot
  be saved yet.
- READY keeps its check: revisions saved before this addendum, and a Tour moved to a newer approved narration
  (ADR-0067), can still hold a short stop, and READY stays the gate for them.
