# ADR-0093: Hybrid retrieval (RAG) for the Q&A assistant, switched on by pack size

- **Status:** Proposed 2026-12-09 at a team member's request; implemented in `ai-assistant/` behind
  `AI_RETRIEVAL`. Default `auto`: the full pack (unchanged behaviour) while the approved pack is at most 24 000
  characters, which is the case today (12 520); hybrid RAG above it. The owner reviews this default.
- **Amends:** ADR-0016, the sentence "no vector database or embeddings. Keyword/BM25 retrieval is added only when
  the pack exceeds that budget".
- **Does not change:** ADR-0020's target for Viewer answers (approved answer bank only; provider drafting needs Staff
  approval). Runtime generation is still the gap recorded in `docs/requirements/srs-v02-backend-gap-register.md`
  (FR-31/34); this ADR improves the current path, it does not move toward or away from that target.
- **Contract:** `docs/architecture.md` §7.1 is unchanged (`POST /v1/answer` request and response, `GET /health`).

## Context

The assistant puts the whole approved content pack into every prompt (ADR-0016, `content/README.md` selection order).
On 2026-12-09 the pack holds 8 approved files, 12 520 of 24 000 characters. That works today, but:

- every question pays for the whole pack in input tokens and latency, whether it asks about the robot or tuition;
- the team plans more content (POI files are still drafts, admissions pages grow every year), and the 24 000
  character budget then starts dropping priority-3 files whole, regardless of the question;
- a later approved-answer matcher (ADR-0020 target) needs the same capability: find the stored entries closest to a
  question, including questions typed without diacritics or with synonyms.

The team asked for retrieval "the way companies usually build it". The common production pattern for a small,
curated corpus is hybrid search: chunk the documents, rank with a lexical index (BM25) and a dense embedding index,
fuse the two rankings with Reciprocal Rank Fusion (RRF), and send only the top chunks to the LLM. A separate vector
database is not needed until the corpus reaches tens of thousands of chunks.

## Decision

1. **Retrieval strategy is configuration.** `AI_RETRIEVAL=auto|full|bm25|hybrid`, default `auto`:
   - `auto`: `full` while the approved pack is at most `AI_RAG_AUTO_THRESHOLD_CHARS` (default 24 000, the ADR-0016
     prompt budget, counted like `scripts/check_content.py`); above it `hybrid`, or `bm25` when no `GEMINI_API_KEY`
     is configured, so an Anthropic-only deployment keeps working. Decided once at startup (the content is baked into
     the image) and logged as `{"event": "retrieval_mode", ...}`. Small pack: the model sees everything and nothing can
     be missed by retrieval; large pack: retrieval instead of dropping whole low-priority files.
   - `full`: ADR-0016 behaviour, unchanged (`ContentPack.select`).
   - `bm25`: lexical retrieval only, no outbound call besides the LLM.
   - `hybrid`: BM25 + dense embeddings fused with RRF (k = 60).
2. **Chunking.** Only approved files (same loader and `contentVersion` as today). Each file is split at its Markdown
   headings, then paragraphs are packed up to about 900 characters; a paragraph is never cut. Each chunk is labelled
   `[<file title> › <heading>]` in the prompt and reports the file title as its source, so `usedSources` keeps its
   meaning (content-pack titles or the POI name).
3. **Pinned context.** Steps 1–2 of the selection order stay: the POI snapshot and the current POI's own file are
   always first and in full; the current POI's file is not retrieved again. Retrieved chunks follow, at most
   `AI_RAG_TOP_K` (default 6) and `AI_RAG_BUDGET_CHARS` (default 8 000) characters together.
4. **Lexical index.** In-process Okapi BM25 (k1 1.5, b 0.75). Text is accent-folded with the guards' `fold`, so
   "hoc phi" matches "học phí"; tokens are syllables without a short list of function words, plus adjacent syllable
   bigrams standing in for a Vietnamese word segmenter. No new dependency. A short search-time synonym list
   (`retrieval._SYNONYMS`, e.g. "tour" → "chuyến tham quan", "bao lâu" → "thời lượng") expands the BM25 query only,
   the way a search engine's synonym filter does; content files are not rewritten.
5. **Dense index.** Gemini embeddings (`GEMINI_EMBED_MODEL`, default `gemini-embedding-001`, 768 dimensions,
   `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` task types) through the REST `batchEmbedContents` call with the standard
   library, the key only in the `x-goog-api-key` header. Vectors live in memory; the index is built in the background
   at startup (and on first use if that failed) and is rebuilt only when the process restarts with new content, as
   the content is baked into the image. `hybrid` requires `GEMINI_API_KEY` even when `AI_PROVIDER=anthropic`.
6. **Follow-up questions.** The retrieval query is the current question plus the previous question from
   `recentTurns`, so "chỗ đó mở cửa lúc nào?" finds the topic of the earlier turn. In BM25 the previous question
   counts half (`PREVIOUS_TURN_WEIGHT` 0.5), so a new topic ("còn tầng 6 thì sao?") still ranks first. No extra LLM
   call for rewriting.
7. **Failure behaviour.** An embedding failure never fails a question: the index build is retried after 60 s, and a
   failed or slow query embedding (`AI_EMBED_TIMEOUT_SECONDS`, default 3 s, inside the 18 s request budget) falls
   back to BM25 for that question. The build is one shared background task: a question waits for it at most
   `AI_EMBED_TIMEOUT_SECONDS` and never cancels it (2026-12-30). The request log adds `retrieval` = `full | bm25 | hybrid | bm25_fallback`; no
   question text, chunk text or vector is logged.
8. **Evaluation decides the default.** `scripts/run_eval.py --retrieval bm25|hybrid` runs the same question set and
   labels the report `<model>+rag-<mode>`. Only a `full` run replaces `evals/recorded/latest.json`, so the offline
   regression baseline stays the production default until the owner switches it. Retrieval alone is measured
   offline by `scripts/eval_retrieval.py` (recall@k and MRR against each question's `needsContent`);
   `scripts/verify` requires BM25 recall@4 ≥ 90%.

## Consequences

- Fewer input tokens per question once enabled; quality must be shown on the evaluation set before switching the
  default. With today's small pack `full` may still answer broad questions better, because the model sees everything.
- In `hybrid` mode the question text is also sent to the Gemini embeddings endpoint. With `AI_PROVIDER=gemini` this is
  the same provider that already receives it; with `anthropic` it adds a second provider, which the owner must accept
  under the same data terms as ADR-0016.
- No vector database, no new Python dependency, no change to the backend or the web.
- Not done: a reranker (cross-encoder or LLM rerank) and an approved-answer matcher; both can reuse this retriever.

## Implementation update 2026-12-09 (phase 3: retrieval quality)

Added in `ai-assistant/` only; no public interface, backend or web change, and the default `auto` still sends the full
pack today (12 520 of 24 000 characters), so production answers change only through the prompt rule below.

- **Adjacent chunks are merged.** Retrieved chunks of the same file whose positions touch (`Chunk.seq`) are joined
  into one context item, in file order, with the `[title › heading]` label written once per heading. A fact that
  spans a chunk boundary reaches the model as one passage, and the source name is not repeated.
- **Relevance threshold (`AI_RAG_MIN_SIMILARITY`, hybrid only, default 0 = off).** Dense candidates below the cosine
  threshold are dropped. When BM25 finds no matching word either, the context is empty and the existing `no_content`
  path answers without an LLM call. Measured with live `gemini-embedding-001` on the 84 gradable questions: the top
  cosine of in-scope questions starts at 0.607, while out-of-scope questions range from 0.525 to 0.703. The two
  groups overlap, so no value separates them; a threshold below 0.607 would only catch the most remote questions
  (e.g. football results). The default stays off, and out-of-scope detection stays with the prompt (rule 2).
- **Vector cache (`AI_EMBED_CACHE_DIR`, default off).** Document vectors are written to
  `vectors-<sha256(model, dimensions, chunk texts)>.json`, so a restart with the same content and model does not
  embed the pack again. Any content, chunking or model change is a new key; an unreadable file is embedded again; a
  read-only directory is ignored. Off by default because the container has no writable volume for it.
- **Prompt rule 2** now says explicitly to set `outOfScope` when the context mentions the topic but not the asked
  detail (`out_of_scope-11`, "Ký túc xá giá bao nhiêu?", where RAG retrieved a chunk that mentions dormitories).
  Live re-run with gemini-3.5-flash-lite after this phase: `full` 82/84 (was 81), `hybrid` 81/84 (was 80), and
  `out_of_scope-11` now passes in `hybrid`. Remaining failures: `site-01` and `injection-07` (failing in every mode
  before and after, so not caused by retrieval) and, in `hybrid`, `admission-02`, whose answer is correct ("với 20
  điểm thì bạn chưa đậu") but misses the grader's keyword list. The `full` run replaced `evals/recorded/latest.json`.
- **Not done, with reasons.** Boosting the *next* POI: `PoiSnapshot` (`docs/architecture.md` §7.1) carries only the
  current POI, so it needs a contract and backend change; the current POI's file is already pinned. LLM rewriting of
  follow-up questions: the measured follow-up questions already pass 5/5 with the previous-question rule (decision 6),
  so an extra LLM call per question is not justified yet. A reranker or vector database stays deferred until the pack
  passes about 300 chunks or BM25/hybrid recall@4 drops below 90% (today 26 chunks, 100%).
