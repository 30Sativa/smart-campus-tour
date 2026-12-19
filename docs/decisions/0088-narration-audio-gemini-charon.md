# ADR-0088: Gemini (voice Charon) as the narration server voice provider

- **Status:** Proposed 07/12/2026 by Thành. The team could not create the Azure Speech resource that ADR-0081 needs,
  so production had no server voice and each Viewer heard their own browser voice again. Backend implemented, no
  schema change, no web change. Needs the owner's acceptance because it adds a paid external service (Gemini API).
- **Related:** ADR-0081 (one server voice; this ADR adds a second provider and keeps every other rule),
  ADR-0080 (the Operator's recording mixes the same file), `docs/architecture.md` (narration audio).

## Context

ADR-0081 reads approved narration with Azure Speech. Without `AzureSpeech:Region`/`Key` the feature is off, the
Student view carries no `audioUrl` for versioned stops, and the Operator's camera recording has no narration sound.
The team has no working Azure subscription. AWS Polly has no Vietnamese voice. Gemini text-to-speech reads
Vietnamese, and the project already holds a Gemini API key for the AI Assistant (ADR-0016). The team listened to the
prebuilt voices in Google AI Studio and chose **Charon**.

## Decision

1. **Second provider, same contract.** `GeminiSpeech:Key` turns on Gemini (`GeminiNarrationSpeech`) behind the same
   `INarrationSpeech`. Model `GeminiSpeech:Model` (default `gemini-3.8-flash-tts`), voice `GeminiSpeech:Voice`
   (default `Charon`) and an optional `GeminiSpeech:Style` (default: a native Vietnamese campus guide, standard Southern
   accent, all six tones, no foreign accent, natural pace; amended 19/12/2026 because the earlier default read with a
   foreign accent). The call is `POST https://generativelanguage.googleapis.com/v1beta/interactions`
   with the key in `x-goog-api-key`.
2. **At most one provider.** Setting both `AzureSpeech` and `GeminiSpeech` fails at startup: two voices would split
   the Viewers again. Neither → the browser voice, as in ADR-0081.
3. **WAV, not MP3.** Gemini returns WAV (24 kHz mono 16-bit); raw PCM is wrapped in a WAV header. The route
   `GET /api/narration-audio/{narrationRevisionId}` now answers with the provider's media type: `audio/mpeg` for
   Azure, `audio/wav` for Gemini. Browsers' `<audio>` and Web Audio `decodeAudioData` play both, so the web is
   unchanged. Path, caching headers, range support, 404/503 codes and the approved-text rule are unchanged.
4. **Memory bound.** WAV is about 2.9 MB a minute, so the Gemini voice keeps at most 64 files in memory (Azure 256),
   at most 16 MB each. The synthesis budget is 60 s (Azure 30 s).
5. **Secrets.** `GeminiSpeech:Key` lives only in backend user secrets or `/etc/campustour/api.env`, never in Git or a
   `VITE_*` variable. It may hold the same key value as the AI Assistant's `GEMINI_API_KEY`, but it is a separate
   setting of a separate deploy unit. Logs never contain the key or the narration text.

## Consequences

- Production can have one consistent server voice without Azure.
- Files are about 6 times larger than Azure's MP3; the first play after a restart downloads more, and a long
  narration takes longer to synthesize (the page falls back to the browser voice on 503 as before).
- Gemini cost is bounded by distinct approved revisions per server restart, as for Azure.
- The narration length estimate of ADR-0076 is unchanged; Charon's real pace was not measured.
- Not verified against the real Gemini service in CI; tests use a fake HTTP handler.
