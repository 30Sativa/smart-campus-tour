"""Retrieval over the approved content pack (ADR-0093).

Two strategies share one interface:

- ``FullPackRetriever``: the ADR-0016 behaviour, the whole relevant pack in
  priority order (``ContentPack.select``).
- ``HybridRetriever``: RAG. Approved documents are split into chunks at their
  Markdown headings; each question is matched with BM25 (accent-folded
  Vietnamese syllables and syllable bigrams) and, when an embedder is
  configured, with dense embeddings; the two rankings are fused with
  Reciprocal Rank Fusion. The POI snapshot and the current POI's own file are
  always placed first, as before.

Embedding failures never fail a question: the retriever answers with BM25
only and tries to build the vector index again after a cool-down. The build
runs in the background; a question waits for it no longer than for its own
query embedding. Neither logs nor errors contain question text.

Quality steps (ADR-0093 phase 3): dense candidates below a minimum cosine
similarity are dropped, so a question with no related chunk gets no context
(and the service answers "no information" without an LLM call); neighbouring
chunks of one file are merged back into one context block; document vectors
can be cached on disk, keyed by the embedding model and the chunk texts.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import os
import re
import time
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from .content import ContentDoc, ContentPack, ContextItem
from .guards import fold
from .models import PoiSnapshot, Turn

CHUNK_TARGET_CHARS = 900
RRF_K = 60
CANDIDATES = 20
PREVIOUS_TURN_WEIGHT = 0.5

_WORD = re.compile(r"[a-z0-9]+")
_HEADING = re.compile(r"^#{1,6}\s+(.*\S)\s*$")
_PARAGRAPH_BREAK = re.compile(r"\n\s*\n")

# Accent-folded function words that carry no topic. Kept short on purpose:
# question words such as "khong", "bao nhieu" or "o dau" are dropped, nouns never are.
_STOPWORDS = frozenset(
    "a ah ak a la cua va voi cac nhung mot cho thi ma nay do de duoc co o tai trong ra vao len "
    "em minh ban toi nhe oi vay ha hok ko k khong chua gi nao sao dau ai bao nhieu the nhu la "
    "hay hoac nua cung rat lam roi da dang se thi".split()
)


# Search-time synonyms (accent-folded): how visitors ask -> how the content pack says it.
# BM25 only sees shared words; this list covers the common gaps found by scripts/eval_retrieval.py.
# Keep it short and domain-level; a dense embedder covers the long tail.
_SYNONYMS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(rf"\b(?:{pattern})\b"), expansion)
    for pattern, expansion in (
        (r"tour", "chuyen tham quan buoi tham quan"),
        (r"bao lau|may phut|may tieng", "thoi luong thoi gian phut"),
        (r"nam (?:dau|nhat)|nam thu nhat", "giai doan nen tang"),
        (r"hoc (?:nhung )?(?:gi|mon gi)|hoc nhung mon", "chuong trinh hoc hoc phan"),
        (r"ktx", "ky tuc xa"),
        (r"clb", "cau lac bo"),
        (r"tien hoc|het bao nhieu tien|ton bao nhieu", "hoc phi"),
    )
)


def expand_query(text: str) -> str:
    """Append the content-pack wording for known visitor phrasings (BM25 query side only)."""
    folded = fold(text)
    extra = [expansion for pattern, expansion in _SYNONYMS if pattern.search(folded)]
    return text if not extra else f"{text}\n{' '.join(extra)}"


def tokenize(text: str) -> list[str]:
    """Syllable unigrams without stopwords, plus adjacent syllable bigrams.

    Vietnamese words are mostly two syllables ('thư viện', 'học phí'), so the
    bigrams stand in for a word segmenter without a dependency.
    """
    words = _WORD.findall(fold(text))
    out = [w for w in words if w not in _STOPWORDS]
    out += [f"{a}_{b}" for a, b in zip(words, words[1:], strict=False)
            if not (a in _STOPWORDS and b in _STOPWORDS)]
    return out


@dataclass(frozen=True)
class Chunk:
    doc: ContentDoc
    heading: str
    text: str
    seq: int = 0  # position within its file, for merging neighbours

    @property
    def source(self) -> str:
        return self.doc.title

    def label(self) -> str:
        label = f"Điểm tham quan: {self.doc.title}" if self.doc.kind == "poi" else self.doc.title
        return f"{label} › {self.heading}" if self.heading else label

    def context_text(self) -> str:
        return f"[{self.label()}]\n{self.text}"

    def search_text(self) -> str:
        return f"{self.doc.title}\n{self.heading}\n{self.text}"


def chunk_doc(doc: ContentDoc, target: int = CHUNK_TARGET_CHARS) -> list[Chunk]:
    """Split at Markdown headings, then pack paragraphs up to ``target`` characters.

    A paragraph longer than ``target`` stays whole (files are at most 4000
    characters, content/README.md), so a fact is never cut mid-sentence.
    """
    sections: list[tuple[str, list[str]]] = [("", [])]
    for line in doc.body.splitlines():
        if m := _HEADING.match(line):
            sections.append((m.group(1).strip(), []))
        else:
            sections[-1][1].append(line)
    chunks: list[Chunk] = []
    for heading, lines in sections:
        paragraphs = [p.strip() for p in _PARAGRAPH_BREAK.split("\n".join(lines)) if p.strip()]
        current: list[str] = []
        size = 0
        for p in paragraphs:
            if current and size + len(p) > target:
                chunks.append(Chunk(doc, heading, "\n\n".join(current), len(chunks)))
                current, size = [], 0
            current.append(p)
            size += len(p) + 2
        if current:
            chunks.append(Chunk(doc, heading, "\n\n".join(current), len(chunks)))
    return chunks


def merge_adjacent(chunks: Sequence[Chunk]) -> list[ContextItem]:
    """One context block per run of neighbouring chunks of the same file, in reading order.

    Blocks keep the rank order of their best chunk; a heading is repeated only where it changes, so a
    section split in two reads as one passage again.
    """
    runs: list[list[Chunk]] = []
    for chunk in chunks:
        joined = [r for r in runs if r[0].doc is chunk.doc and any(abs(c.seq - chunk.seq) == 1 for c in r)]
        if not joined:
            runs.append([chunk])
            continue
        first = joined[0]
        first.append(chunk)
        for other in joined[1:]:  # seq 1 and 3 were apart until 2 arrived
            first += other
        runs = [r for r in runs if not any(r is o for o in joined[1:])]
    items = []
    for run in runs:
        run.sort(key=lambda c: c.seq)
        parts = [run[0].context_text()]
        for prev, cur in zip(run, run[1:], strict=False):
            parts.append(cur.context_text() if cur.heading != prev.heading else cur.text)
        items.append(ContextItem(run[0].source, "\n\n".join(parts)))
    return items


class Bm25:
    """Okapi BM25 over pre-tokenized documents."""

    def __init__(self, docs: Sequence[list[str]], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self.tf = [Counter(d) for d in docs]
        self.len = [len(d) for d in docs]
        self.avg = (sum(self.len) / len(docs)) if docs else 0.0
        df: Counter[str] = Counter()
        for d in docs:
            df.update(set(d))
        n = len(docs)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def scores(self, query: list[str]) -> list[float]:
        out = []
        for tf, length in zip(self.tf, self.len, strict=True):
            s = 0.0
            norm = self.k1 * (1 - self.b + self.b * length / self.avg) if self.avg else self.k1
            for t in set(query):
                f = tf.get(t)
                if f:
                    s += self.idf[t] * f * (self.k1 + 1) / (f + norm)
            out.append(s)
        return out


def cosine(a: Sequence[float], b: Sequence[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def rrf(rankings: Sequence[Sequence[int]], k: int = RRF_K) -> list[int]:
    """Reciprocal Rank Fusion: indices ordered by sum of 1 / (k + rank)."""
    score: dict[int, float] = {}
    for ranking in rankings:
        for rank, idx in enumerate(ranking, start=1):
            score[idx] = score.get(idx, 0.0) + 1.0 / (k + rank)
    return sorted(score, key=lambda i: (-score[i], i))


class EmbeddingError(Exception):
    """The embedder could not answer. Carries a short reason code only."""


class Embedder(Protocol):
    name: str

    async def embed(self, texts: list[str], task: str, timeout_s: float) -> list[list[float]]:
        """task is 'document' or 'query'; returns one vector per text, in order."""
        ...


class Retriever(Protocol):
    mode: str  # full | bm25 | hybrid
    last_path: str  # how the last select() answered; read it before the next await

    async def warm(self) -> bool:
        """Prepare whatever select() needs. Returns whether it is ready."""
        ...

    async def select(self, poi: PoiSnapshot | None, question: str, recent_turns: list[Turn]) -> list[ContextItem]:
        ...


class FullPackRetriever:
    """ADR-0016: the whole relevant pack, priority order, within the prompt budget."""

    mode = "full"

    def __init__(self, pack: ContentPack) -> None:
        self.pack = pack
        self.last_path = "full"

    async def warm(self) -> bool:
        return True

    async def select(self, poi: PoiSnapshot | None, question: str, recent_turns: list[Turn]) -> list[ContextItem]:
        return self.pack.select(poi)


def pinned_items(pack: ContentPack, poi: PoiSnapshot | None) -> list[ContextItem]:
    """Steps 1-2 of content/README.md: the POI snapshot and the current POI's own file."""
    if poi is None:
        return []
    parts = [f"Tên: {poi.name}"]
    if poi.description:
        parts.append(f"Mô tả: {poi.description}")
    if poi.narration_text:
        parts.append(f"Thuyết minh: {poi.narration_text}")
    items = [ContextItem(poi.name, "Điểm tham quan hiện tại.\n" + "\n".join(parts))]
    own = pack.poi_doc(str(poi.id))
    if own is not None:
        items.append(ContextItem(own.title, f"Thông tin thêm về điểm hiện tại ({poi.name}):\n{own.body}"))
    return items


class HybridRetriever:
    """RAG: BM25 + optional dense embeddings, fused with RRF (ADR-0093)."""

    def __init__(
        self,
        pack: ContentPack,
        embedder: Embedder | None = None,
        top_k: int = 6,
        budget: int = 8000,
        query_timeout_s: float = 3.0,
        index_timeout_s: float = 20.0,
        index_retry_s: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
        min_similarity: float = 0.0,
        cache_dir: Path | None = None,
    ) -> None:
        self.pack = pack
        self.embedder = embedder
        self.mode = "hybrid" if embedder is not None else "bm25"
        self.top_k = top_k
        self.budget = budget
        self.query_timeout_s = query_timeout_s
        self.index_timeout_s = index_timeout_s
        self.index_retry_s = index_retry_s
        self.min_similarity = min_similarity
        self.cache_dir = cache_dir
        self._clock = clock
        self.chunks = [c for d in pack.docs for c in chunk_doc(d)]
        self._bm25 = Bm25([tokenize(c.search_text()) for c in self.chunks])
        self._vectors: list[list[float]] | None = None
        self._index_failed_at: float | None = None
        self._build: asyncio.Task[None] | None = None
        self.last_path = self.mode  # hybrid | bm25 | bm25_fallback; safe to log

    @property
    def index_ready(self) -> bool:
        return self._vectors is not None

    async def warm(self) -> bool:
        """Build the vector index now (e.g. at startup). Returns whether it is ready."""
        if (build := self._index_build()) is not None:
            await asyncio.shield(build)
        return self.embedder is None or self.index_ready

    def _index_build(self) -> asyncio.Task[None] | None:
        """The running build, or a new one; None when the index is ready, not wanted or in its cool-down.

        One build is shared by all callers and is never cancelled with one of them. A build tied to a question
        would die with that question's time budget before the embedder's own timeout, so the failure would never
        be recorded and every later question would wait again.
        """
        if self.embedder is None or self.index_ready:
            return None
        if self._build is None or self._build.done():
            if self._index_failed_at is not None and self._clock() - self._index_failed_at < self.index_retry_s:
                return None
            self._build = asyncio.create_task(self._build_index(self.embedder))
        return self._build

    async def _build_index(self, embedder: Embedder) -> None:
        texts = [c.search_text() for c in self.chunks]
        vectors = self._read_cache(texts)
        if vectors is None:
            try:
                vectors = await embedder.embed(texts, "document", self.index_timeout_s) if texts else []
                if len(vectors) != len(self.chunks):
                    raise EmbeddingError("count_mismatch")
            except (EmbeddingError, TimeoutError):
                self._index_failed_at = self._clock()
                return
            except Exception:
                self._index_failed_at = self._clock()  # unexpected: same cool-down, but warm() reports it
                raise
            self._write_cache(texts, vectors)
        self._vectors = vectors
        self._index_failed_at = None

    def _cache_path(self, texts: list[str]) -> Path | None:
        """One file per (embedding model, dimensions, chunk texts); any content or chunking change is a new key."""
        if self.cache_dir is None or self.embedder is None:
            return None
        h = hashlib.sha256()
        for part in (getattr(self.embedder, "model", self.embedder.name),
                     str(getattr(self.embedder, "dimensions", "")), *texts):
            h.update(part.encode("utf-8"))
            h.update(b"\0")
        return self.cache_dir / f"vectors-{h.hexdigest()[:24]}.json"

    def _read_cache(self, texts: list[str]) -> list[list[float]] | None:
        path = self._cache_path(texts)
        if path is None or not path.is_file():
            return None
        try:
            vectors = json.loads(path.read_text(encoding="utf-8"))["vectors"]
        except (OSError, ValueError, KeyError, TypeError):
            return None  # unreadable cache: embed again
        ok = isinstance(vectors, list) and len(vectors) == len(texts) and all(isinstance(v, list) for v in vectors)
        return vectors if ok else None

    def _write_cache(self, texts: list[str], vectors: list[list[float]]) -> None:
        path = self._cache_path(texts)
        if path is None:
            return
        try:  # best effort: a read-only disk only costs a new embedding call at the next start
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"vectors": vectors}), encoding="utf-8")
            os.replace(tmp, path)
        except OSError:
            pass

    async def _dense_ranking(self, query: str) -> list[int] | None:
        """Chunk indices by cosine similarity, without those below ``min_similarity``; None on failure."""
        if (build := self._index_build()) is not None:
            await asyncio.wait({build}, timeout=self.query_timeout_s)  # not ready in time: BM25 for this question
        if self.embedder is None or self._vectors is None:
            return None
        try:
            (qv,) = await self.embedder.embed([query], "query", self.query_timeout_s)
        except (EmbeddingError, TimeoutError, ValueError):
            return None
        sims = [cosine(qv, v) for v in self._vectors]
        ranked = sorted(range(len(sims)), key=lambda i: -sims[i])[:CANDIDATES]
        return [i for i in ranked if sims[i] >= self.min_similarity]

    async def select(self, poi: PoiSnapshot | None, question: str, recent_turns: list[Turn]) -> list[ContextItem]:
        pinned = pinned_items(self.pack, poi)
        current = str(poi.id).lower() if poi is not None else None
        # A follow-up ("chỗ đó mở cửa lúc nào?") needs the previous question to find its topic.
        query = question if not recent_turns else f"{recent_turns[-1].question}\n{question}"

        scores = self._bm25.scores(tokenize(expand_query(question)))
        if recent_turns:
            # The current question names the new topic ("Còn tầng 6 thì sao?"); the previous one only adds context.
            previous = self._bm25.scores(tokenize(expand_query(recent_turns[-1].question)))
            scores = [s + PREVIOUS_TURN_WEIGHT * p for s, p in zip(scores, previous, strict=True)]
        lexical = [i for i in sorted(range(len(scores)), key=lambda i: -scores[i]) if scores[i] > 0][:CANDIDATES]
        dense = await self._dense_ranking(query) if self.embedder is not None else None
        if self.embedder is None:
            self.last_path = "bm25"
        elif dense is None:
            self.last_path = "bm25_fallback"
        else:
            self.last_path = "hybrid"
        order = rrf([lexical, dense]) if dense is not None else lexical

        picked: list[Chunk] = []
        used = sum(len(i.text) for i in pinned)
        for idx in order:
            if len(picked) >= self.top_k:
                break
            chunk = self.chunks[idx]
            if current is not None and chunk.doc.kind == "poi" and chunk.doc.poi_id == current:
                continue  # already pinned in full
            size = len(chunk.context_text())
            if (pinned or picked) and used + size > self.budget:
                continue
            picked.append(chunk)
            used += size
        return pinned + merge_adjacent(picked)
