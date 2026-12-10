"""Google Gemini embeddings adapter (REST models.batchEmbedContents), ADR-0093.

Same rules as the generation adapter: the key travels only in the
x-goog-api-key header, the standard library HTTP client runs in a worker
thread, the transport is injectable for tests, and errors carry only a short
reason code (never request/response bodies or question text).
"""

from __future__ import annotations

import asyncio
import json
import socket
import urllib.error
from urllib.parse import quote

from ..retrieval import EmbeddingError
from .gemini import Transport, urllib_transport

BATCH_LIMIT = 100  # requests per batchEmbedContents call
_TASKS = {"document": "RETRIEVAL_DOCUMENT", "query": "RETRIEVAL_QUERY"}


class GeminiEmbedder:
    name = "gemini-embed"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-embedding-001",
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        dimensions: int = 768,
        transport: Transport = urllib_transport,
    ) -> None:
        self._api_key = api_key
        model = model.strip()
        self.model = model[len("models/"):] if model.startswith("models/") else model
        self._url = f"{base_url.rstrip('/')}/models/{quote(self.model, safe='.-_')}:batchEmbedContents"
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
        body = json.dumps(self.build_body(texts, task), ensure_ascii=False).encode()
        headers = {"Content-Type": "application/json", "x-goog-api-key": self._api_key}
        try:
            status, raw = await asyncio.wait_for(
                asyncio.to_thread(self._transport, self._url, headers, body, timeout_s),
                timeout=timeout_s + 1,
            )
        except (TimeoutError, socket.timeout) as exc:
            raise EmbeddingError("timeout") from exc
        except (urllib.error.URLError, OSError) as exc:
            raise EmbeddingError("connection_error") from exc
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
