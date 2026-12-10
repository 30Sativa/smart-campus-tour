# ADR-0081: Narration is read by one server voice (Azure HoaiMy)

- **Status:** Proposed 02/12/2026 by Thành at the owner's request ("one voice for every Viewer, not tied to the
  browser"). Implemented in backend and web with no schema change. Needs the owner's acceptance because it adds a
  paid external service (Azure AI Speech) and a public route.
- **Amended:** 07/12/2026 by ADR-0088: Gemini (voice Charon) may be the provider instead of Azure; the route then
  answers `audio/wav`. Every other rule here is unchanged.
- **Related:** ADR-0079 (POI created with narration), `docs/architecture.md` (Student view, narration audio),
  `docs/requirements/campus-tour-scope.md` (approved pre-generated narration).

## Context

The Student page read narration with the browser's Web Speech voice. Each browser and OS ships different
Vietnamese voices (or none), so Viewers heard different voices, and some sounded like a foreigner speaking
Vietnamese. Preferring a "Natural" voice in the browser (PR #484) narrows the gap but cannot close it: the voice
list is decided by the Viewer's machine.

The Student view already carries an `audioUrl` per stop, and the page already plays a file when one is set. No stop
had a file because nobody records narration.

## Decision

1. **One server voice.** The backend synthesizes narration with Azure AI Speech, voice `AzureSpeech:Voice`
   (default `vi-VN-HoaiMyNeural`, rate −10 %, MP3 24 kHz mono). Every Viewer receives the same file.
2. **No schema change.** An approved narration revision's text never changes, so its audio is identified by the
   revision id. Anonymous `GET /api/narration-audio/{narrationRevisionId}` synthesizes on the first request and keeps
   the file in server memory (one Azure call for concurrent identical requests; failures are not kept; at most 256
   files). The response is `public, max-age=31536000, immutable`, so browsers and proxies reuse it.
3. **Only approved text.** The route serves APPROVED or SUPERSEDED revisions only. Drafts, discarded or unknown ids
   and blank text give 404 `NARRATION_AUDIO_NOT_FOUND`. Anonymous is acceptable: approved narration is campus text
   every Viewer of a Tour hears, the id is an unguessable GUID, and an `<audio>` element sends no Student header.
4. **Student view.** For a versioned route stop with approved text, `audioUrl` is that path when the server voice is
   configured. A prepared https or same-site file still wins. The web resolves `/api/…` against the API origin.
5. **Fallbacks.** No `AzureSpeech:Region`/`Key` → the feature is off and the browser voice reads as before. Azure
   failure → 503 `NARRATION_AUDIO_UNAVAILABLE`; the page reads the same text with the browser voice once.
6. **Secrets.** `AzureSpeech:Key` lives only in backend user-secrets or deployment secrets, never in Git and never in
   a `VITE_*` variable. Half or invalid settings fail at startup. Logs never contain the narration text.

## Consequences

- One consistent, natural voice for all Viewers, without per-browser setup.
- Azure cost is bounded by distinct approved revisions per server restart, not by Viewers.
- A restart forgets the in-memory files; the first Viewer after it waits for one synthesis (a few seconds).
- Not verified against the real Azure service in CI; tests use a fake HTTP handler.
