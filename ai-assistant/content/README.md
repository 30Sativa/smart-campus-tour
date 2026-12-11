# Approved content pack

The Q&A assistant answers only from this folder plus the POI snapshot the
backend sends with each question (`docs/architecture.md` §7.1). This folder is
data, not code: the team writes and reviews it; the assistant never edits it.

## Files

```
content/
├── campus/   general knowledge: the remote tour, the robot, the assistant, the site
└── pois/     one file per POI, extra facts beyond the POI's DB Description/NarrationText
```

One Markdown file per topic, UTF-8, Vietnamese (the project language). Keep
answers short in mind: write facts, not marketing copy.

## Frontmatter

Every file starts with this block (simple `key: value` lines, no nesting):

```
---
id: ve-robot                 # unique slug: lowercase a-z, 0-9 and '-'
title: Về robot hướng dẫn     # shown in usedSources
kind: campus                 # campus | poi
poiId:                       # required for kind: poi — the POI GUID in the database
priority: 2                  # campus only: 1 keep first … 3 drop first when over budget (default 2)
status: draft                # draft | approved
reviewedBy:                  # required when approved: name of the team member who checked the facts
reviewedAt:                  # required when approved: YYYY-MM-DD
---
```

Rules (checked by `scripts/check_content.py`, run by `scripts/verify`):

- Only `status: approved` files are used by the assistant. Drafts are ignored.
- An approved file needs `reviewedBy` and `reviewedAt`, and must not contain
  `TODO` or `[ĐIỀN` placeholders.
- No personal data: no email addresses, phone numbers, student names, access
  codes. Staff/representative contact goes through the representative, not
  through this pack.
- Write only facts the team has verified. A missing fact is better than an
  invented one: the assistant will say it does not know.
- Body ≤ 4000 characters per file; the whole approved pack should stay within
  the prompt budget (24 000 characters). The checker prints the usage.
- POI keys are the POI `Id` (GUID), not `MapKey`: several POIs share one map.

## How the assistant builds context (selection order)

For each question the assistant assembles, in this order, until the budget is
used:

1. The POI snapshot from the backend (`name`, `description`, `narrationText`),
   or nothing when the backend sends `poi: null` (general campus context).
2. The approved `pois/` file whose `poiId` equals the snapshot's id.
3. Approved `campus/` files with `priority: 1`.
4. The other approved `pois/` files (so "what is next / elsewhere" questions
   work), each prefixed with its POI title.
5. Approved `campus/` files with `priority: 2`, then `priority: 3`.

When the pack exceeds the budget, an item that does not fit is skipped and
later, smaller items may still be added, so lower-priority content is dropped
first.

With `AI_RETRIEVAL=bm25` or `hybrid` (ADR-0093), or with the default `auto`
once the approved pack is larger than `AI_RAG_AUTO_THRESHOLD_CHARS` (24 000,
the same budget; below it `auto` uses the order above), steps 1–2 stay and retrieval replaces steps 3–5: every approved file is
split at its `##` headings into chunks of about 900 characters, and only the
chunks closest to the question (BM25, plus embeddings in `hybrid`) are added,
at most `AI_RAG_TOP_K` chunks within `AI_RAG_BUDGET_CHARS`. Write one topic
per heading and repeat the subject in each section ("Robot dùng …" rather
than "Nó dùng …"), because a chunk is read without the rest of its file.

`contentVersion` = first 12 hex characters of SHA-256 over the approved files
(sorted by path, path + body). It changes whenever approved content changes and
is part of the answer-cache key, so stale answers are not served.

## Review workflow

1. Edit or fill a draft file.
2. A second team member checks every fact against a real source (site visit,
   school page, official document).
3. Set `status: approved`, `reviewedBy`, `reviewedAt`; run
   `ai-assistant/scripts/verify`.

## Drafting POI files from the database

`scripts/export_pois.sql` (read-only) exports the POIs of the open routes with
the id the backend sends in the snapshot; `scripts/draft_poi_content.py
<export.json>` turns each into a `pois/` draft (Gemini rewrites only the given
text; `--no-llm` copies it). Drafts carry `[ĐIỀN]` lines and go through the
review workflow above like any other file. A VERSIONED route snapshots the POI
revision id, so after a POI edit and a new route revision, export again and
move the reviewed text to the new `poiId`.

## Drafting from the school website

`scripts/draft_from_web.py --id <slug> --title "<topic>" <URL> [<URL> ...]`
(or `--urls-file links.txt`) reads only the given pages of the school's
official website (no link is followed, a redirect to another site is refused,
robots.txt is respected, at most 10 pages) and asks Gemini for short facts on
the topic. For each fact the model must copy the exact sentence of the page
that supports it; a fact whose quote is not found in that page's text, that has
a number its quote does not contain, or that contains an email or phone number,
is dropped and logged. A model busy error is retried twice; `--model` picks
another Gemini model for one run. Each kept fact is
written as `- fact <!-- nguồn: URL | "quote" -->`: the reviewer sees the source,
the assistant never does (comments are stripped). Questions the pages do not
answer become `[ĐIỀN]` lines.

- New file: `--kind campus` (default, optional `--priority`) or
  `--kind poi --poi-id <POI GUID>`.
- Existing draft: `--append` adds only facts it does not already state;
  `--overwrite` replaces it. Approved files are never changed.
- The output is always `status: draft`. The quote check proves the page has
  that sentence, not that the fact words it correctly (a model once labelled a
  general classroom sentence as "Japanese classrooms"), that it is current or
  that the page is official: the reviewer opens
  every link and follows the review workflow above. Pages built entirely with
  JavaScript return no text and are skipped.
