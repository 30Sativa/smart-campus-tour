
# AGENTS.md — `ai-assistant/`

> **STATUS: text Q&A implemented.** `/v1/answer` service, backend endpoint
> (`docs/architecture.md` §7.1) and the live web panel exist. The backend sends the
> POI snapshot once the robot reports arrival at a stop (Fleet Commands results,
> ADR-0042); physical dispatch stays off until M2.3, so on the real robot it is
> still `null`. Container image and EC2 deploy: `deploy/README.md`. Not yet done:
> STT/TTS and load test.

Student private Q&A service for CampusTour DT-AMR (Work Package 4). V1 uses one
project language; multilingual and per-tour language selection are out of scope.
Read the repo-root `AGENTS.md` first; this file covers only this deploy unit.

---

## 1. Scope

This folder owns STT, campus knowledge/retrieval, dialogue/LLM orchestration,
TTS and conversational session behaviour.

The Review 1 target in `docs/requirements/campus-tour-scope.md` and
`docs/decisions/0009-review-1-tour-business-scope.md` is private Q&A scoped to
the authorized invitation, browser session, Tour, and a snapshot of the
currently permitted POI context at question time. Recheck current invitation
and Tour access when accepting a question and before returning its answer; a
revoked invitation must not receive a late response or start a new Q&A request.
Each student's Q&A stays private. A “Điểm xem chung” uses one shared
screen/session, so any answer shown there is shared with that room; it is not a
count or identity for the students watching. The assistant must never control
robot movement. Text Q&A meets this target; the backend snapshots the POI from
the Tour's progress columns, written when the robot reports arrival at a stop.

It does not own person detection, obstacle avoidance, navigation goals, speed
limits or any other movement decision. Those belong to `robot/`. In
particular, `robot/ros2_ws/src/robot_perception/` is WP3 navigation perception,
not part of this assistant.

---

## 2. Stack and layout

Selected by [ADR-0016](../docs/decisions/0016-student-qa-assistant-stack.md);
the HTTP contract is `docs/architecture.md` §7.1.

- Language/runtime: **Python 3.11+**.
- HTTP framework: **Starlette** with **pydantic** models, served by
  **uvicorn** (ADR-0016 addendum). Outbound HTTP uses the standard library.
- LLM provider: **Google Gemini API** (Flash-tier model) behind a provider
  adapter interface. Model ID and key come from configuration only. One
  provider active at a time (`AI_PROVIDER`); the alternatives are an
  OpenAI-compatible gateway and Anthropic Claude (`AI_PROVIDER=anthropic`,
  `ANTHROPIC_API_KEY`, default model `claude-haiku-5-5`, official `anthropic`
  SDK — the one outbound call not made with the standard library; see the
  ADR-0016 implementation update of 2026-11-26).
- Tests and checks: standard-library **unittest**, **ruff**; an offline
  replay of the last live evaluation run (`evals/recorded/latest.json`). Tests
  never call the real provider.
- Packaging: container image (`Dockerfile`) on the backend EC2 host, private
  Docker network only; deploy steps in `deploy/README.md`.

Layout:

```
ai-assistant/
├── pyproject.toml
├── .env.example        names of required variables, no values
├── src/campus_assistant/
│   ├── api.py          Starlette app: /v1/answer, /health, service-key check, safe logs
│   ├── composition.py  builds provider, retriever and service from Settings (the scripts use it too)
│   ├── service.py      orchestration: guard -> cache -> context -> LLM -> parse -> sanitize
│   ├── content.py      content-pack loader, pinned POI context, context selection
│   ├── content_format.py  frontmatter, visible body, contentVersion (shared with scripts/check_content.py)
│   ├── retrieval.py    full pack, or chunked BM25 / hybrid RAG (ADR-0093; composition.resolve_retrieval picks)
│   ├── prompting.py    system prompt and prompt assembly
│   ├── guards.py       normalization, robot-command refusal, answer sanitizing
│   ├── cache.py        bounded TTL answer cache
│   ├── resilience.py   circuit breaker, non-queuing concurrency limit
│   ├── config.py       settings from environment
│   ├── models.py       request/response schemas
│   ├── evaluation.py   grading and retrieval metrics for the scripts
│   └── providers/      provider protocol; transport.py (HTTP call and error mapping); Gemini, OpenAI-compatible,
│                       Anthropic and fake adapters; Gemini embedder
├── Dockerfile          production image (content pack baked in)
├── deploy/             EC2 Compose project, host/SSH deploy scripts, env template
├── content/            approved Markdown content pack (campus/, pois/); rules in content/README.md
├── evals/              questions.json; recorded/latest.json (last live run); reports/ (untracked)
├── tests/              test_architecture.py holds the structure rules of §3
└── scripts/            verify, content checker, evaluation and draft tools (draft_common.py: their shared part)
```

Configuration (environment variables, values never committed):
`AI_SERVICE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, plus the budget/limit
settings listed in §7.1. Retrieval (ADR-0093): `AI_RETRIEVAL`
(`auto` default: full pack up to `AI_RAG_AUTO_THRESHOLD_CHARS`, 24 000, then
hybrid, or bm25 without a Gemini key; `full`, `bm25`, `hybrid`),
`GEMINI_EMBED_MODEL`, `AI_RAG_TOP_K`, `AI_RAG_BUDGET_CHARS`,
`AI_EMBED_TIMEOUT_SECONDS`, `AI_RAG_MIN_SIMILARITY` (hybrid, default 0 = off),
`AI_EMBED_CACHE_DIR` (hybrid vector cache, default off). Local `.env` is untracked.

Local run (inside `ai-assistant/`, after the one-time setup in
`scripts/verify`): copy `.env.example` to `.env`, set `AI_SERVICE_KEY` and
either `AI_PROVIDER=fake` or the Gemini variables, then

```bash
PYTHONPATH=src .venv/bin/python -m campus_assistant   # listens on 127.0.0.1:8090
```

---

## 3. Architecture rules

- The assistant must never publish `/cmd_vel`, set Nav2 goals, change
  `/speed_limit`, or expose an API that directly commands robot movement.
- Student Q&A follows the browser/cloud path: browser → backend →
  `ai-assistant` → LLM provider, as defined in `docs/architecture.md` §7.1.
  The assistant is never called directly by browsers and never receives
  roster data, email, access codes, session tokens or account identities. Do
  not route visitor audio through the robot.
- Answers are grounded in the POI snapshot and the approved content pack;
  content without reviewer metadata is not used.
- STT, retrieval/dialogue and TTS orchestration stay in this folder and do not
  run on the robot miniPC. Approved, pre-generated narration is played in the
  browser, not by robot-side cached speech playback.
- Code structure, enforced by `tests/test_architecture.py`: modules import only
  lower layers (`LAYERS` there; give a new module its place); only
  `composition.py` names concrete providers; only `providers/transport.py`
  opens network connections (the Anthropic SDK is the one exception); a new
  third-party package or setting has to be added to the test or `.env.example`.
- A question never waits for the vector index longer than
  `AI_EMBED_TIMEOUT_SECONDS`, and every exit from a provider call must give the
  circuit breaker a verdict or release it (`service._call`).
- Do not log raw visitor audio, transcripts or personal data by default.
- Assistant failure affects private Q&A; approved narration assets remain a
  browser playback path. Assistant failure must not block navigation or safe
  robot shutdown.

---

## 4. Verification

```bash
ai-assistant/scripts/verify
```

One-time setup (needs PyPI access): `python -m venv .venv` and
`.venv/bin/pip install -e ".[dev]"` inside `ai-assistant/`. CI runs the same
script with `REQUIRE_LINT=1` (`.github/workflows/ai-assistant-verify.yml`).

Checks, in order:

- `scripts/test_*.py` — unit tests for the content checker and the draft tools
  (`draft_poi_content.py`, `draft_from_web.py`), offline with fake pages and models.
- `scripts/check_content.py` — validates `content/` frontmatter, review
  rules, personal-data and placeholder checks, size budget, and
  `evals/questions.json`; prints `contentVersion` and how many evaluation
  questions are gradable with the currently approved content.

- `ruff check .` — lint (warning only when ruff is missing locally; required
  in CI).
- `tests/` — service unit tests with fake providers and a fake clock; no
  network.
- `scripts/eval_retrieval.py --retrieval bm25 --min-recall 0.9 --at 4` —
  offline retrieval check (ADR-0093): for every evaluation question with
  `needsContent`, the needed approved files must be in the BM25 top 4 for at
  least 90% of questions. Prints recall@k, MRR, the average context size and
  the misses. `--retrieval hybrid` measures with live Gemini embeddings.

Content rules and the context-selection order are in `content/README.md`.

Quality evaluation (step 3 of the plan): `scripts/run_eval.py` runs every
gradable question in `evals/questions.json` through the real pipeline with
the provider in `.env` (`AI_PROVIDER`; production uses `gemini`), grades it by keywords and writes
`evals/reports/<time>-<model>.md` (untracked). A full live run also writes
`evals/recorded/latest.json`; `tests/test_evaluation.py` replays it offline in
`scripts/verify`, and fails if an answer that passed when recorded now fails
(it guards the code path; prompt changes need a new live run).
`--retrieval bm25|hybrid` compares RAG with the full pack; those runs are
labelled `<model>+rag-<mode>` and never replace `latest.json`.

---

## 5. Hard constraints

- Do not commit model weights, API keys, service-account credentials, raw
  visitor audio or production conversation logs.
- Generated narration must not be interpreted as a robot control command.
- Any public interface change requires the matching update in
  `docs/architecture.md` in the same PR.
