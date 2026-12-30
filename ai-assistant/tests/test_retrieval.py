import asyncio
import json
import tempfile
import unittest
import uuid
from pathlib import Path

from campus_assistant import evaluation as ev
from campus_assistant.cache import AnswerCache
from campus_assistant.composition import build_retriever, resolve_retrieval
from campus_assistant.config import ConfigError, Settings
from campus_assistant.content import ContentPack
from campus_assistant.guards import fold
from campus_assistant.models import AnswerRequest, PoiSnapshot, Turn
from campus_assistant.providers.fake import ScriptedProvider
from campus_assistant.providers.gemini_embed import GeminiEmbedder
from campus_assistant.resilience import CircuitBreaker, ConcurrencyLimit
from campus_assistant.retrieval import (
    Bm25,
    EmbeddingError,
    FullPackRetriever,
    HybridRetriever,
    chunk_doc,
    expand_query,
    merge_adjacent,
    rrf,
    tokenize,
)
from campus_assistant.service import AnswerService
from helpers import POI_A, POI_B, REPO_AI, SERVICE_KEY, Clock, TempContent, doc

ROBOT = doc(
    "ve-robot",
    "## Cảm biến\nRobot dùng LiDAR để tránh vật cản.\n\n## Ai điều khiển\nNhân viên vận hành điều khiển robot.",
    title="Về robot",
)
FEES = doc("hoc-phi", "## Học phí\nHọc phí ngành Trí tuệ nhân tạo được công bố hằng năm.", title="Học phí")
LIBRARY = doc("thu-vien", "Thư viện mở cửa từ 8 giờ sáng.", kind="poi", poi=POI_A, title="Thư viện")
LAB = doc("phong-lab", "Phòng lab có máy in 3D.", kind="poi", poi=POI_B, title="Phòng lab")
FILES = {"campus/ve-robot.md": ROBOT, "campus/hoc-phi.md": FEES, "pois/a.md": LIBRARY, "pois/b.md": LAB}


class FakeEmbedder:
    """Bag-of-keywords vectors: dimension i counts keyword i in the accent-folded text."""

    name = "fake-embed"
    KEYWORDS = ("robot", "hoc phi", "thu vien", "lab", "tien")

    def __init__(self, fail: bool = False, fail_query: bool = False, name: str = "fake-embed") -> None:
        self.name = name
        self.fail = fail
        self.fail_query = fail_query
        self.calls: list[tuple[str, int]] = []

    async def embed(self, texts, task, timeout_s):
        self.calls.append((task, len(texts)))
        if self.fail or (task == "query" and self.fail_query):
            raise EmbeddingError("http_503")
        # "tien" (money) is a synonym BM25 cannot see: map it onto the fee dimension.
        return [[float(fold(t).count(k)) + (fold(t).count("tien") if k == "hoc phi" else 0)
                 for k in self.KEYWORDS[:4]] for t in texts]


class HangingEmbedder:
    """Does not answer until ``give_up`` is set, then fails like GeminiEmbedder on a timeout, or uses ``result``."""

    name = "hanging"

    def __init__(self, result: FakeEmbedder | None = None) -> None:
        self.give_up = asyncio.Event()
        self.result = result
        self.calls: list[str] = []

    async def embed(self, texts, task, timeout_s):
        self.calls.append(task)
        await self.give_up.wait()
        if self.result is None:
            raise EmbeddingError("timeout")
        return await self.result.embed(texts, task, timeout_s)


def snapshot(poi_id: str = POI_A, name: str = "Thư viện") -> PoiSnapshot:
    return PoiSnapshot(id=uuid.UUID(poi_id), name=name, description="Mô tả ngắn.")


class TokenizeChunkTest(unittest.TestCase):
    def test_tokens_are_accent_folded_with_bigrams_and_no_stopwords(self) -> None:
        tokens = tokenize("Học phí của ngành AI là bao nhiêu?")
        self.assertIn("hoc_phi", tokens)
        self.assertIn("phi", tokens)
        self.assertNotIn("cua", tokens)
        self.assertEqual(tokenize("hoc phi")[:2], tokenize("HỌC PHÍ")[:2])

    def test_chunks_follow_headings_and_size(self) -> None:
        with TempContent({"campus/ve-robot.md": ROBOT}) as root:
            pack = ContentPack.load(root)
        chunks = chunk_doc(pack.docs[0])
        self.assertEqual([c.heading for c in chunks], ["Cảm biến", "Ai điều khiển"])
        self.assertTrue(chunks[0].context_text().startswith("[Về robot › Cảm biến]\n"))
        long_body = "\n\n".join(f"Đoạn {i} " + "x" * 400 for i in range(5))
        with TempContent({"campus/dai.md": doc("dai", long_body)}) as root:
            long_chunks = chunk_doc(ContentPack.load(root).docs[0], target=900)
        self.assertEqual(len(long_chunks), 3)
        self.assertTrue(all(len(c.text) <= 900 for c in long_chunks))

    def test_bm25_and_rrf(self) -> None:
        bm = Bm25([tokenize("robot lidar"), tokenize("học phí ngành"), tokenize("thư viện")])
        scores = bm.scores(tokenize("hoc phi bao nhieu"))
        self.assertEqual(max(range(3), key=lambda i: scores[i]), 1)
        self.assertEqual(scores[0], 0)
        self.assertEqual(rrf([[2, 0, 1], [0, 2]]), [0, 2, 1])


    def test_merge_adjacent_joins_neighbours_of_one_file_only(self) -> None:
        body = "## Phần dài\n" + "\n\n".join(f"Đoạn {i} " + "x" * 400 for i in range(5))
        with TempContent({"campus/dai.md": doc("dai", body, title="Dài"), "campus/ve-robot.md": ROBOT}) as root:
            docs = {d.title: d for d in ContentPack.load(root).docs}
        long_chunks, robot = chunk_doc(docs["Dài"]), chunk_doc(docs["Về robot"])
        self.assertEqual([c.seq for c in long_chunks], [0, 1, 2])
        # 0 and 2 arrive apart, then 1 joins them into one run, read in file order with the heading once.
        (item,) = merge_adjacent([long_chunks[0], long_chunks[2], long_chunks[1]])
        self.assertEqual(item.source, "Dài")
        self.assertTrue(item.text.startswith("[Dài › Phần dài]\n"))
        self.assertEqual(item.text.count("[Dài"), 1)
        self.assertLess(item.text.index("Đoạn 0"), item.text.index("Đoạn 4"))
        self.assertEqual(len(merge_adjacent([long_chunks[0], long_chunks[2]])), 2)  # not neighbours
        (both,) = merge_adjacent(robot)  # different headings keep their own label
        self.assertIn("[Về robot › Cảm biến]", both.text)
        self.assertIn("[Về robot › Ai điều khiển]", both.text)
        self.assertEqual(len(merge_adjacent([long_chunks[1], robot[0]])), 2)  # seq 1 and 0, but another file


class HybridRetrieverTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self._tmp = TempContent(FILES)
        self.pack = ContentPack.load(self._tmp.__enter__())

    async def asyncTearDown(self) -> None:
        self._tmp.__exit__()

    async def test_bm25_picks_matching_chunk_without_poi(self) -> None:
        r = HybridRetriever(self.pack, None, top_k=1)
        items = await r.select(None, "robot tranh vat can bang gi", [])
        self.assertEqual([i.source for i in items], ["Về robot"])
        self.assertIn("LiDAR", items[0].text)
        self.assertEqual((r.mode, r.last_path), ("bm25", "bm25"))

    async def test_poi_snapshot_and_own_file_are_pinned_first_and_not_repeated(self) -> None:
        r = HybridRetriever(self.pack, None, top_k=5)
        items = await r.select(snapshot(), "thư viện mở cửa lúc nào", [])
        self.assertEqual([i.source for i in items[:2]], ["Thư viện", "Thư viện"])
        self.assertTrue(items[0].text.startswith("Điểm tham quan hiện tại."))
        self.assertEqual(sum("8 giờ" in i.text for i in items), 1)

    async def test_follow_up_uses_previous_question(self) -> None:
        r = HybridRetriever(self.pack, None, top_k=1)
        turns = [Turn(question="Học phí ngành AI?", answer="Học phí được công bố hằng năm.")]
        items = await r.select(None, "còn năm sau thì sao", turns)
        self.assertEqual([i.source for i in items], ["Học phí"])

    async def test_follow_up_current_topic_outranks_previous(self) -> None:
        r = HybridRetriever(self.pack, None, top_k=2)
        turns = [Turn(question="Robot dùng cảm biến gì?", answer="Robot dùng LiDAR.")]
        items = await r.select(None, "Còn học phí thì sao?", turns)
        self.assertEqual([i.source for i in items], ["Học phí", "Về robot"])

    async def test_search_time_synonyms(self) -> None:
        self.assertIn("thoi luong", expand_query("tour nay bao lau z ad"))
        self.assertIn("chuyen tham quan", expand_query("Tour này"))
        self.assertIn("hoc phi", expand_query("tien hoc 1 ky"))
        self.assertEqual(expand_query("thư viện ở đâu"), "thư viện ở đâu")
        self.assertNotIn("tham quan", expand_query("tourism"))  # whole words only
        r = HybridRetriever(self.pack, None, top_k=1)
        items = await r.select(None, "tien hoc nganh AI het bao nhieu tien", [])
        self.assertEqual([i.source for i in items], ["Học phí"])

    async def test_budget_and_top_k(self) -> None:
        r = HybridRetriever(self.pack, None, top_k=2, budget=1000)
        items = await r.select(None, "robot học phí thư viện lab", [])
        self.assertLessEqual(len(items), 2)
        self.assertLessEqual(sum(len(i.text) for i in items), 1000)

    async def test_dense_finds_synonym_bm25_misses(self) -> None:
        emb = FakeEmbedder()
        r = HybridRetriever(self.pack, emb, top_k=1)
        items = await r.select(None, "tien", [])
        self.assertEqual([i.source for i in items], ["Học phí"])
        self.assertEqual(r.last_path, "hybrid")
        self.assertEqual(emb.calls[0], ("document", len(r.chunks)))  # index built once
        self.assertEqual(sum(1 for t, _ in emb.calls if t == "document"), 1)

    async def test_embedding_failure_falls_back_to_bm25_and_retries_later(self) -> None:
        clock = Clock()
        emb = FakeEmbedder(fail=True)
        r = HybridRetriever(self.pack, emb, top_k=1, index_retry_s=60, clock=clock)
        items = await r.select(None, "robot", [])
        self.assertEqual([i.source for i in items], ["Về robot"])
        self.assertEqual(r.last_path, "bm25_fallback")
        await r.select(None, "robot", [])
        self.assertEqual(len(emb.calls), 1)  # no new attempt inside the cool-down
        emb.fail = False
        clock.advance(61)
        await r.select(None, "robot", [])
        self.assertTrue(r.index_ready)
        self.assertEqual(r.last_path, "hybrid")

    async def test_hanging_index_build_never_holds_up_questions(self) -> None:
        """The build outlives the question that started it, so a hanging embedder still reaches the cool-down."""
        clock = Clock()
        emb = HangingEmbedder()
        r = HybridRetriever(self.pack, emb, top_k=1, query_timeout_s=0.02, index_retry_s=60, clock=clock)
        for _ in range(3):  # each question waits query_timeout_s at most, then uses BM25
            items = await asyncio.wait_for(r.select(None, "robot", []), 2)
            self.assertEqual(([i.source for i in items], r.last_path), (["Về robot"], "bm25_fallback"))
        self.assertEqual(emb.calls, ["document"])  # one shared build, not one per question

        emb.give_up.set()  # the embedder's own timeout, long after the questions were answered
        self.assertFalse(await r.warm())
        await r.select(None, "robot", [])
        self.assertEqual(emb.calls, ["document"])  # cool-down: no new build yet
        clock.advance(61)
        self.assertFalse(await r.warm())
        self.assertEqual(emb.calls, ["document", "document"])

    async def test_unexpected_index_error_also_starts_the_cool_down(self) -> None:
        class Broken(HangingEmbedder):
            async def embed(self, texts, task, timeout_s):
                self.calls.append(task)
                raise RuntimeError("adapter bug")

        emb = Broken()
        r = HybridRetriever(self.pack, emb, top_k=1, clock=Clock())
        with self.assertRaises(RuntimeError):  # reported once, to the startup log
            await r.warm()
        items = await r.select(None, "robot", [])
        self.assertEqual(([i.source for i in items], r.last_path), (["Về robot"], "bm25_fallback"))
        self.assertEqual(emb.calls, ["document"])

    async def test_cancelled_question_does_not_cancel_the_index_build(self) -> None:
        emb = HangingEmbedder(result=FakeEmbedder())
        r = HybridRetriever(self.pack, emb, top_k=1, query_timeout_s=5)
        question = asyncio.create_task(r.select(None, "robot", []))
        await asyncio.sleep(0.01)
        question.cancel()  # the request budget ran out
        with self.assertRaises(asyncio.CancelledError):
            await question
        emb.give_up.set()
        self.assertTrue(await r.warm())
        self.assertEqual(emb.calls, ["document"])

    async def test_query_embedding_failure_falls_back(self) -> None:
        r = HybridRetriever(self.pack, FakeEmbedder(fail_query=True), top_k=1)
        self.assertTrue(await r.warm())
        items = await r.select(None, "robot", [])
        self.assertEqual(([i.source for i in items], r.last_path), (["Về robot"], "bm25_fallback"))

    async def test_min_similarity_drops_weak_dense_candidates(self) -> None:
        loose = HybridRetriever(self.pack, FakeEmbedder(), top_k=2)
        self.assertNotEqual(await loose.select(None, "xin chao", []), [])  # 0 = every dense candidate counts
        strict = HybridRetriever(self.pack, FakeEmbedder(), top_k=2, min_similarity=0.5)
        self.assertEqual(await strict.select(None, "xin chao", []), [])  # no word or meaning matches
        self.assertEqual(strict.last_path, "hybrid")
        items = await strict.select(None, "tien", [])  # a strong dense match survives the threshold
        self.assertEqual([i.source for i in items], ["Học phí"])

    async def test_vector_cache_reuses_document_vectors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / "vectors"
            first = FakeEmbedder()
            self.assertTrue(await HybridRetriever(self.pack, first, cache_dir=cache).warm())
            self.assertEqual(first.calls, [("document", len(HybridRetriever(self.pack).chunks))])
            (path,) = cache.glob("vectors-*.json")

            second = FakeEmbedder()
            r = HybridRetriever(self.pack, second, top_k=1, cache_dir=cache)
            self.assertTrue(await r.warm())
            self.assertEqual(second.calls, [])  # read from the file, no embedding call
            self.assertEqual([i.source for i in await r.select(None, "tien", [])], ["Học phí"])
            self.assertEqual(second.calls, [("query", 1)])

            path.write_text("{not json", encoding="utf-8")
            corrupt = FakeEmbedder()
            self.assertTrue(await HybridRetriever(self.pack, corrupt, cache_dir=cache).warm())
            self.assertEqual([t for t, _ in corrupt.calls], ["document"])  # embedded again and rewritten
            self.assertEqual(len(json.loads(path.read_text(encoding="utf-8"))["vectors"]), len(r.chunks))

            other = FakeEmbedder(name="other-model")
            self.assertTrue(await HybridRetriever(self.pack, other, cache_dir=cache).warm())
            self.assertEqual([t for t, _ in other.calls], ["document"])  # another model is another key
            self.assertEqual(len(list(cache.glob("vectors-*.json"))), 2)

            blocked = Path(tmp) / "a-file"
            blocked.write_text("x", encoding="utf-8")
            self.assertTrue(await HybridRetriever(self.pack, FakeEmbedder(), cache_dir=blocked).warm())  # ignored


class RetrievalMetricsTest(unittest.IsolatedAsyncioTestCase):
    """scripts/eval_retrieval.py: recall@k and MRR from each question's needsContent."""

    def test_recall_and_mrr(self) -> None:
        hits = [
            ev.RetrievalHit("a", "c", {"Học phí"}, set(), ["Học phí", "Về robot"]),
            ev.RetrievalHit("b", "c", {"Học phí"}, set(), ["Về robot", "Học phí"]),
            ev.RetrievalHit("c", "c", {"Thư viện"}, {"Thư viện"}, []),  # pinned current POI
            ev.RetrievalHit("d", "c", {"Học phí", "Về robot"}, set(), ["Học phí", "Phòng lab", "Về robot"]),
            ev.RetrievalHit("e", "c", {"Học phí"}, set(), ["Về robot"]),
        ]
        self.assertEqual(ev.recall_at(hits, 1), 2 / 5)
        self.assertEqual(ev.recall_at(hits, 2), 3 / 5)
        self.assertEqual(ev.recall_at(hits, 3), 4 / 5)
        self.assertEqual([h.first_rank() for h in hits], [1, 2, 0, 1, None])
        self.assertAlmostEqual(ev.mean_reciprocal_rank(hits), (1 + 0.5 + 1 + 1 + 0) / 5)
        self.assertEqual(ev.recall_at([], 4), 0.0)

    async def test_hits_use_needs_content_and_pinned_poi(self) -> None:
        with TempContent(FILES) as root:
            pack = ContentPack.load(root)
        items = [
            {"id": "fee", "category": "c", "question": "hoc phi nganh tri tue nhan tao",
             "needsContent": ["hoc-phi"], "expect": {"behavior": "answer"}},
            {"id": "here", "category": "c", "question": "mấy giờ mở cửa?", "poiId": POI_A,
             "needsContent": ["thu-vien"], "expect": {"behavior": "answer"}},
            {"id": "draft", "category": "c", "question": "x", "needsContent": ["chua-duyet"],
             "expect": {"behavior": "answer"}},
            {"id": "refuse", "category": "c", "question": "lái robot đi", "expect": {"behavior": "refuse"}},
        ]
        hits = await ev.retrieval_hits(items, pack, HybridRetriever(pack, None, top_k=3, budget=10**9))
        self.assertEqual([h.id for h in hits], ["fee", "here"])  # only approved needsContent
        self.assertEqual(hits[0].ranked[0], "Học phí")
        self.assertEqual(hits[1].pinned, {"Thư viện"})
        self.assertNotIn("Thư viện", hits[1].ranked)
        self.assertEqual(ev.recall_at(hits, 1), 1.0)
        self.assertGreater(hits[0].context_chars, 0)


class ServiceWiringTest(unittest.IsolatedAsyncioTestCase):
    def service(self, pack, retriever=None, steps=None):
        provider = ScriptedProvider(steps or [json.dumps({"answer": "Robot dùng LiDAR.", "outOfScope": False,
                                                          "usedSources": ["Về robot"]})])
        return AnswerService(pack, provider, AnswerCache(0, 0), CircuitBreaker(5, 30), ConcurrencyLimit(2),
                             retriever=retriever), provider

    async def test_default_is_full_pack_and_rag_is_used_when_given(self) -> None:
        with TempContent(FILES) as root:
            pack = ContentPack.load(root)
        req = AnswerRequest(request_id=uuid.uuid4(), question="Robot tránh vật cản bằng gì?")
        svc, provider = self.service(pack)
        self.assertIsInstance(svc.retriever, FullPackRetriever)
        self.assertEqual((await svc.answer(req)).retrieval, "full")
        self.assertIn("Phòng lab", provider.calls[0][1])  # the whole pack
        svc, provider = self.service(pack, HybridRetriever(pack, None, top_k=1))
        outcome = await svc.answer(req)
        self.assertEqual((outcome.path, outcome.retrieval), ("llm", "bm25"))
        self.assertEqual(outcome.response.used_sources, ["Về robot"])
        self.assertNotIn("Phòng lab", provider.calls[0][1])  # only the retrieved chunk


    async def test_no_relevant_chunk_answers_without_the_llm(self) -> None:
        with TempContent(FILES) as root:
            pack = ContentPack.load(root)
        svc, provider = self.service(pack, HybridRetriever(pack, FakeEmbedder(), min_similarity=0.5))
        outcome = await svc.answer(AnswerRequest(request_id=uuid.uuid4(), question="Xin chào"))
        self.assertEqual((outcome.path, outcome.response.out_of_scope), ("no_content", True))
        self.assertEqual(provider.calls, [])


class ConfigAndEmbedderTest(unittest.IsolatedAsyncioTestCase):
    def test_retrieval_settings(self) -> None:
        base = {"AI_SERVICE_KEY": SERVICE_KEY, "AI_PROVIDER": "fake"}
        self.assertEqual(Settings.from_env(base).validate().retrieval, "auto")  # default since RAG phase 2
        self.assertEqual(Settings.from_env(base).validate().rag_auto_threshold_chars, 24_000)
        self.assertEqual(Settings.from_env({**base, "AI_RETRIEVAL": "BM25"}).validate().retrieval, "bm25")
        for bad in ({"AI_RETRIEVAL": "vector"}, {"AI_RETRIEVAL": "hybrid"}, {"AI_RAG_TOP_K": "0"},
                    {"AI_EMBED_TIMEOUT_SECONDS": "30"}, {"AI_RAG_AUTO_THRESHOLD_CHARS": "10"}):
            with self.subTest(bad=bad), self.assertRaises(ConfigError):
                Settings.from_env({**base, **bad}).validate()
        s = Settings.from_env({**base, "AI_RETRIEVAL": "hybrid", "GEMINI_API_KEY": "secret-k"}).validate()
        self.assertEqual(s.gemini_embed_model, "gemini-embedding-001")
        self.assertNotIn("secret-k", repr(s))

    def test_threshold_and_cache_settings(self) -> None:
        base = {"AI_SERVICE_KEY": SERVICE_KEY, "AI_PROVIDER": "fake", "AI_RETRIEVAL": "hybrid", "GEMINI_API_KEY": "k"}
        s = Settings.from_env(base).validate()
        self.assertEqual((s.rag_min_similarity, s.embed_cache_dir), (0.0, None))  # both off by default
        env = {**base, "AI_RAG_MIN_SIMILARITY": "0.6", "AI_EMBED_CACHE_DIR": "/var/cache/ai"}
        s = Settings.from_env(env).validate()
        self.assertEqual((s.rag_min_similarity, s.embed_cache_dir), (0.6, Path("/var/cache/ai")))
        self.assertIsNone(Settings.from_env({**base, "AI_EMBED_CACHE_DIR": "  "}).validate().embed_cache_dir)
        for bad in ("1.0", "-0.1"):
            with self.subTest(bad=bad), self.assertRaises(ConfigError):
                Settings.from_env({**base, "AI_RAG_MIN_SIMILARITY": bad}).validate()
        r = build_retriever(s, ContentPack.load(REPO_AI / "content"))
        self.assertEqual((r.min_similarity, r.cache_dir), (0.6, Path("/var/cache/ai")))

    def test_build_retriever_per_mode(self) -> None:
        pack = ContentPack.load(REPO_AI / "content")
        base = {"AI_SERVICE_KEY": SERVICE_KEY, "AI_PROVIDER": "fake", "GEMINI_API_KEY": "k"}
        modes = {m: build_retriever(Settings.from_env({**base, "AI_RETRIEVAL": m}).validate(), pack).mode
                 for m in ("full", "bm25", "hybrid")}
        self.assertEqual(modes, {"full": "full", "bm25": "bm25", "hybrid": "hybrid"})

    def test_auto_is_full_pack_until_the_threshold_then_rag(self) -> None:
        pack = ContentPack.load(REPO_AI / "content")
        base = {"AI_SERVICE_KEY": SERVICE_KEY, "AI_PROVIDER": "fake"}

        def mode(**env: str) -> str:
            return build_retriever(Settings.from_env({**base, **env}).validate(), pack).mode

        # The real pack picks its side of the default 24 000 threshold (ADR-0016 full pack below, ADR-0093 RAG above).
        default = "full" if pack.chars <= 24_000 else "bm25"
        self.assertEqual(mode(), default)
        self.assertEqual(mode(GEMINI_API_KEY="k"), "full" if default == "full" else "hybrid")
        self.assertEqual(mode(AI_RAG_AUTO_THRESHOLD_CHARS=str(pack.chars)), "full")  # at the threshold: still full
        over = str(pack.chars - 1)
        self.assertEqual(mode(AI_RAG_AUTO_THRESHOLD_CHARS=over, GEMINI_API_KEY="k"), "hybrid")
        self.assertEqual(mode(AI_RAG_AUTO_THRESHOLD_CHARS=over), "bm25")  # no Gemini key: lexical RAG only
        self.assertEqual(mode(AI_RETRIEVAL="full", AI_RAG_AUTO_THRESHOLD_CHARS=over), "full")  # explicit wins
        self.assertEqual(resolve_retrieval(Settings.from_env(base).validate(), pack), default)
        self.assertEqual(mode(AI_RAG_AUTO_THRESHOLD_CHARS=str(pack.chars + 1)), "full")  # under the threshold: full

    async def test_gemini_embedder_request_and_errors(self) -> None:
        seen = {}

        def transport(url, headers, body, timeout_s):
            seen.update(url=url, headers=headers, body=json.loads(body))
            return 200, json.dumps({"embeddings": [{"values": [0.1, 0.2]}, {"values": [0.3, 0.4]}]}).encode()

        emb = GeminiEmbedder("key-123", "models/gemini-embedding-001", transport=transport, dimensions=2)
        vectors = await emb.embed(["a", "b"], "document", 5)
        self.assertEqual(vectors, [[0.1, 0.2], [0.3, 0.4]])
        self.assertTrue(seen["url"].endswith("/models/gemini-embedding-001:batchEmbedContents"))
        self.assertNotIn("key-123", seen["url"])
        self.assertEqual(seen["headers"]["x-goog-api-key"], "key-123")
        first = seen["body"]["requests"][0]
        self.assertEqual((first["taskType"], first["outputDimensionality"]), ("RETRIEVAL_DOCUMENT", 2))
        self.assertEqual(first["content"]["parts"][0]["text"], "a")

        for status, raw, reason in ((429, b"{}", "http_429"), (200, b"not json", "invalid_json"),
                                    (200, b'{"embeddings": [{"values": [1]}]}', "count_mismatch")):
            bad = GeminiEmbedder("k", transport=lambda *a, s=status, r=raw: (s, r))
            with self.subTest(reason=reason), self.assertRaises(EmbeddingError) as ctx:
                await bad.embed(["a", "b"], "query", 5)
            self.assertEqual(str(ctx.exception), reason)
