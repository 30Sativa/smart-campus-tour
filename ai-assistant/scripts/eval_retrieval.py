#!/usr/bin/env python3
"""Measure retrieval quality (ADR-0093) on evals/questions.json, without calling the LLM.

Ground truth is each question's "needsContent" (the approved files it needs). The
retriever ranks chunks for every question; recall@k is the share of questions whose
needed files are all in the top k chunks (or pinned, for the current POI), MRR is the
mean reciprocal rank of the first needed chunk. The average context size with the
default AI_RAG_TOP_K / AI_RAG_BUDGET_CHARS is shown next to the full pack, as a proxy
for input tokens.

From inside ai-assistant/:
    .venv/Scripts/python scripts/eval_retrieval.py                       BM25, offline
    .venv/Scripts/python scripts/eval_retrieval.py --retrieval hybrid    live Gemini embeddings (.env)
    .venv/Scripts/python scripts/eval_retrieval.py --min-recall 0.9 --at 4   exit 1 below the threshold

scripts/verify runs the offline BM25 check with a threshold.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from campus_assistant import evaluation as ev  # noqa: E402
from campus_assistant.config import ConfigError, Settings, load_dotenv  # noqa: E402
from campus_assistant.content import ContentPack  # noqa: E402
from campus_assistant.providers.gemini_embed import GeminiEmbedder  # noqa: E402
from campus_assistant.retrieval import FullPackRetriever, HybridRetriever  # noqa: E402

UNLIMITED = 10**9


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--retrieval", choices=["bm25", "hybrid"], default="bm25")
    ap.add_argument("--k", default="1,2,4,6", help="comma-separated cut-offs (default 1,2,4,6)")
    ap.add_argument("--min-recall", type=float, help="fail (exit 1) when recall@AT is below this")
    ap.add_argument("--at", type=int, default=4, help="k used by --min-recall (default 4)")
    ap.add_argument("--questions", type=Path, default=ROOT / "evals" / "questions.json")
    ap.add_argument("--content", type=Path, default=ROOT / "content")
    args = ap.parse_args(argv)

    ks = sorted({int(k) for k in args.k.split(",")} | {args.at})
    pack = ContentPack.load(args.content)
    settings = Settings.from_env({"AI_SERVICE_KEY": "x" * 16})  # defaults: top_k, budget
    embedder = None
    if args.retrieval == "hybrid":
        try:
            settings = Settings.from_env({**load_dotenv(ROOT / ".env"), "AI_SERVICE_KEY": "x" * 16})
        except ConfigError as exc:
            print(f"Lỗi cấu hình: {exc}")
            return 2
        if not settings.gemini_api_key:
            print("--retrieval hybrid cần GEMINI_API_KEY trong ai-assistant/.env")
            return 2
        embedder = GeminiEmbedder(settings.gemini_api_key, settings.gemini_embed_model,
                                  dimensions=settings.embed_dimensions)

    items = ev.load_items(args.questions)
    retriever = HybridRetriever(pack, embedder, top_k=max(ks), budget=UNLIMITED, query_timeout_s=10.0)
    fallbacks = 0

    async def measure() -> tuple[list[ev.RetrievalHit], list[ev.RetrievalHit], list[ev.RetrievalHit]]:
        nonlocal fallbacks
        if embedder is not None and not await retriever.warm():
            raise ConfigError("không tạo được chỉ mục embedding (kiểm tra key / mạng)")
        ranked = []
        for item in ev.retrieval_items(items, pack):
            ranked += await ev.retrieval_hits([item], pack, retriever)
            fallbacks += retriever.last_path == "bm25_fallback"
        # Same index, production cut-offs: what a question really puts in the prompt.
        retriever.top_k, retriever.budget = settings.rag_top_k, settings.rag_budget_chars
        sized = await ev.retrieval_hits(items, pack, retriever)
        return ranked, sized, await ev.retrieval_hits(items, pack, FullPackRetriever(pack))

    try:
        hits, sized, full = asyncio.run(measure())
    except ConfigError as exc:
        print(f"Lỗi: {exc}")
        return 2
    if not hits:
        print("Không có câu hỏi nào có needsContent khớp nội dung đã duyệt; bỏ qua.")
        return 0
    if fallbacks:
        print(f"CHÚ Ý: {fallbacks} câu không embed được, đã dùng BM25 thay thế.")

    print(f"Retrieval {args.retrieval}: {len(hits)} câu có needsContent, {len(retriever.chunks)} chunk "
          f"từ {len(pack.docs)} file (contentVersion {pack.version})")
    for k in ks:
        print(f"  recall@{k:<2} {ev.recall_at(hits, k):6.1%}")
    print(f"  MRR       {ev.mean_reciprocal_rank(hits):6.3f}")
    avg = sum(h.context_chars for h in sized) / len(sized)
    avg_full = sum(h.context_chars for h in full) / len(full)
    print(f"  context   {avg:,.0f} ký tự/câu với top_k={settings.rag_top_k} "
          f"(full pack {avg_full:,.0f}, {avg / avg_full:.0%})")

    misses = [h for h in hits if not h.found_at(args.at)]
    if misses:
        print(f"\nTrượt ở k={args.at}:")
        for h in misses:
            print(f"  {h.id:<16} cần {sorted(h.need - h.pinned)}; top: {h.ranked[:args.at]}")

    if args.min_recall is not None:
        got = ev.recall_at(hits, args.at)
        if got < args.min_recall:
            print(f"\nFAIL: recall@{args.at} {got:.1%} < ngưỡng {args.min_recall:.0%}")
            return 1
        print(f"\nOK: recall@{args.at} {got:.1%} >= ngưỡng {args.min_recall:.0%}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
