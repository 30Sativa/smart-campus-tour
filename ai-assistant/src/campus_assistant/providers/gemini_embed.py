"""Google Gemini embeddings adapter (REST models.batchEmbedContents), ADR-0093.

Same rules as the generation adapter: the key travels only in the
x-goog-api-key header, and errors carry only a short reason code (never
request/response bodies or question text).
"""

from __future__ import annotations

import json

from ..retrieval import EmbeddingError
from .base import ProviderError
from .gemini import GEMINI_BASE_URL, method_url, model_id
from .transport import Transport, post_json, urllib_transport

BATCH_LIMIT = 100  # requests per batchEmbedContents call
_TASKS = {"document": "RETRIEVAL_DOCUMENT", "query": "RETRIEVAL_QUERY"}


class GeminiEmbedder:
    name = "gemini-embed"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-embedding-001",
        base_url: str = GEMINI_BASE_URL,
        dimensions: int = 768,
        transport: Transport = urllib_transport,
    ) -> None:
        self._api_key = api_key
        self.model = model_id(model)
        self._url = method_url(base_url, self.model, "batchEmbedContents")
        self.dimensions = dimensions
        self._transport = transport

    def __repr__(self) -> str:
        return f"GeminiEmbedder(model={self.model!r})"

    def build_body(self, texts: list[str], task: str) -> dict:
        request: dict = {"model": f"models/{self.model}", "taskType": _TASKS[task]}
        if self.dimensions:
            request["outputDimensionality"] = self.dimensions
        return {"requests": [{**request, "content": {"parts": [{"text": t}]}} for t in texts]}

    async def embed(self, texts: list[str], task: str, timeout_s: float) -> list[list[float]]:
        out: list[list[float]] = []
        for start in range(0, len(texts), BATCH_LIMIT):
            out += await self._batch(texts[start:start + BATCH_LIMIT], task, timeout_s)
        return out

    async def _batch(self, texts: list[str], task: str, timeout_s: float) -> list[list[float]]:
        try:
            status, raw = await post_json(
                self._transport, self._url, {"x-goog-api-key": self._api_key}, self.build_body(texts, task), timeout_s
            )
        except ProviderError as exc:
            raise EmbeddingError(str(exc)) from exc  # timeout | connection_error
        return self._parse(status, raw, len(texts))

    @staticmethod
    def _parse(status: int, raw: bytes, expected: int) -> list[list[float]]:
        if status != 200:
            raise EmbeddingError(f"http_{status}")
        try:
            embeddings = json.loads(raw).get("embeddings") or []
            vectors = [[float(x) for x in e["values"]] for e in embeddings]
        except (ValueError, TypeError, KeyError, AttributeError) as exc:
            raise EmbeddingError("invalid_json") from exc
        if len(vectors) != expected or any(not v for v in vectors):
            raise EmbeddingError("count_mismatch")
        return vectors
