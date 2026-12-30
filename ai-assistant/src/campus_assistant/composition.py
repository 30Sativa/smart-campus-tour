"""Builds the service from Settings: the only module that knows every concrete provider and retriever.

The HTTP app and the evaluation scripts get their parts here, so an evaluation run measures the same wiring
that production uses.
"""

from __future__ import annotations

import json
import logging

from .cache import AnswerCache
from .config import ConfigError, Settings
from .content import ContentPack
from .providers import LlmProvider
from .providers.anthropic_claude import AnthropicProvider
from .providers.fake import ContentEchoProvider
from .providers.gemini import GeminiProvider
from .providers.gemini_embed import GeminiEmbedder
from .providers.openai_compat import OpenAICompatProvider
from .resilience import CircuitBreaker, ConcurrencyLimit
from .retrieval import FullPackRetriever, HybridRetriever, Retriever
from .service import AnswerService, Budget

log = logging.getLogger("campus_assistant")


def build_provider(settings: Settings, name: str | None = None) -> LlmProvider:
    """The adapter for ``name``, or for AI_PROVIDER."""
    name = name or settings.provider
    if name == "gemini":
        return GeminiProvider(
            settings.gemini_api_key,
            settings.gemini_model,
            settings.gemini_base_url,
            thinking_level=settings.gemini_thinking_level,
        )
    if name == "openai_compat":
        return OpenAICompatProvider(settings.openai_api_key, settings.openai_model, settings.openai_base_url)
    if name == "anthropic":
        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model, effort=settings.anthropic_effort)
    if name == "fake":
        return ContentEchoProvider()
    raise ConfigError(f"unknown provider: {name}")


def build_embedder(settings: Settings) -> GeminiEmbedder:
    return GeminiEmbedder(
        settings.gemini_api_key,
        settings.gemini_embed_model,
        settings.gemini_base_url,
        dimensions=settings.embed_dimensions,
    )


def resolve_retrieval(settings: Settings, pack: ContentPack) -> str:
    """AI_RETRIEVAL=auto (default): the whole pack while it fits the threshold (ADR-0016), RAG above it.

    Above the threshold auto uses hybrid when a Gemini key is configured, otherwise BM25, so an
    Anthropic-only deployment keeps working. The content is baked into the image, so this is decided
    once at startup.
    """
    if settings.retrieval != "auto":
        return settings.retrieval
    if pack.chars <= settings.rag_auto_threshold_chars:
        return "full"
    return "hybrid" if settings.gemini_api_key and settings.gemini_embed_model else "bm25"


def build_retriever(settings: Settings, pack: ContentPack) -> Retriever:
    """AI_RETRIEVAL: auto (default), full (ADR-0016), bm25 or hybrid (ADR-0093)."""
    mode = resolve_retrieval(settings, pack)
    if mode == "full":
        return FullPackRetriever(pack)
    return HybridRetriever(
        pack,
        build_embedder(settings) if mode == "hybrid" else None,
        top_k=settings.rag_top_k,
        budget=settings.rag_budget_chars,
        query_timeout_s=settings.embed_timeout_s,
        min_similarity=settings.rag_min_similarity,
        cache_dir=settings.embed_cache_dir,
    )


def build_service(settings: Settings) -> AnswerService:
    pack = ContentPack.load(settings.content_dir)
    if not pack.docs:
        log.warning(json.dumps({"event": "content_empty", "contentVersion": pack.version}))
    retriever = build_retriever(settings, pack)
    log.info(json.dumps({
        "event": "retrieval_mode", "configured": settings.retrieval, "mode": retriever.mode,
        "packChars": pack.chars, "autoThresholdChars": settings.rag_auto_threshold_chars,
    }))
    return AnswerService(
        pack=pack,
        provider=build_provider(settings),
        cache=AnswerCache(settings.cache_max_entries, settings.cache_ttl_s),
        breaker=CircuitBreaker(settings.circuit_failure_threshold, settings.circuit_reset_s),
        limit=ConcurrencyLimit(settings.max_concurrent_llm_calls),
        budget=Budget(
            request_s=settings.request_budget_s,
            attempt_s=settings.llm_attempt_timeout_s,
            retry_min_remaining_s=settings.retry_min_remaining_s,
            answer_max_chars=settings.answer_max_chars,
        ),
        retriever=retriever,
    )
