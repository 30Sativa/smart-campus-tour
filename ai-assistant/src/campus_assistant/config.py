"""Settings read from environment variables (see .env.example).

Secrets are never printed: Settings has a redacted repr.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[2]


class ConfigError(ValueError):
    """Raised at startup when the configuration is unusable."""


@dataclass(frozen=True)
class Settings:
    service_key: str = field(repr=False)
    provider: str = "gemini"
    gemini_api_key: str = field(default="", repr=False)
    gemini_model: str = ""
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    gemini_thinking_level: str = "low"
    openai_api_key: str = field(default="", repr=False)
    openai_model: str = ""
    openai_base_url: str = ""
    anthropic_api_key: str = field(default="", repr=False)
    anthropic_model: str = "claude-haiku-5-5"
    anthropic_effort: str = "low"
    host: str = "127.0.0.1"
    port: int = 8090
    content_dir: Path = PACKAGE_ROOT / "content"
    request_budget_s: float = 18.0
    llm_attempt_timeout_s: float = 15.0
    retry_min_remaining_s: float = 5.0
    max_concurrent_llm_calls: int = 8
    cache_max_entries: int = 512
    cache_ttl_s: float = 3600.0
    circuit_failure_threshold: int = 5
    circuit_reset_s: float = 30.0
    answer_max_chars: int = 1200
    max_body_bytes: int = 64 * 1024
    retrieval: str = "auto"
    gemini_embed_model: str = "gemini-embedding-001"
    embed_dimensions: int = 768
    embed_timeout_s: float = 3.0
    rag_top_k: int = 6
    rag_budget_chars: int = 8000
    rag_auto_threshold_chars: int = 24_000  # AI_RETRIEVAL=auto: full pack up to this size, RAG above
    rag_min_similarity: float = 0.0  # hybrid: dense candidates below this cosine are dropped (0 = keep all)
    embed_cache_dir: Path | None = None  # hybrid: document vectors cached here across restarts (None = off)

    def validate(self) -> Settings:
        if len(self.service_key) < 16:
            raise ConfigError("AI_SERVICE_KEY must be set (at least 16 characters)")
        if self.provider not in ("gemini", "openai_compat", "anthropic", "fake"):
            raise ConfigError("AI_PROVIDER must be 'gemini', 'openai_compat', 'anthropic' or 'fake'")
        if self.provider == "gemini" and (not self.gemini_api_key or not self.gemini_model):
            raise ConfigError("GEMINI_API_KEY and GEMINI_MODEL are required when AI_PROVIDER=gemini")
        openai_ready = self.openai_api_key and self.openai_model and self.openai_base_url
        if self.provider == "openai_compat" and not openai_ready:
            raise ConfigError("OPENAI_API_KEY, OPENAI_MODEL and OPENAI_BASE_URL are required for openai_compat")
        if self.provider == "anthropic" and (not self.anthropic_api_key or not self.anthropic_model):
            raise ConfigError("ANTHROPIC_API_KEY is required when AI_PROVIDER=anthropic")
        if not self.content_dir.is_dir():
            raise ConfigError(f"AI_CONTENT_DIR does not exist: {self.content_dir}")
        if not 0 < self.llm_attempt_timeout_s <= self.request_budget_s:
            raise ConfigError("LLM attempt timeout must be positive and within the request budget")
        if self.retrieval not in ("auto", "full", "hybrid", "bm25"):
            raise ConfigError("AI_RETRIEVAL must be 'auto', 'full', 'hybrid' or 'bm25'")
        if self.retrieval == "hybrid" and (not self.gemini_api_key or not self.gemini_embed_model):
            raise ConfigError("GEMINI_API_KEY and GEMINI_EMBED_MODEL are required when AI_RETRIEVAL=hybrid")
        rag_ok = self.rag_top_k >= 1 and self.rag_budget_chars >= 1000 and self.rag_auto_threshold_chars >= 1000
        if not rag_ok or not 0 < self.embed_timeout_s < self.request_budget_s:
            raise ConfigError("AI_RAG_TOP_K >= 1, AI_RAG_BUDGET_CHARS and AI_RAG_AUTO_THRESHOLD_CHARS >= 1000, "
                              "embed timeout within the budget")
        if not 0.0 <= self.rag_min_similarity < 1.0:
            raise ConfigError("AI_RAG_MIN_SIMILARITY must be in [0, 1)")
        if self.max_concurrent_llm_calls < 1 or self.cache_max_entries < 0:
            raise ConfigError("concurrency must be >= 1 and cache size >= 0")
        return self

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        e = os.environ if env is None else env

        def num(name: str, default: float, kind: type = float):
            raw = e.get(name, "").strip()
            if not raw:
                return default
            try:
                return kind(raw)
            except ValueError as exc:
                raise ConfigError(f"{name} must be a number") from exc

        content = e.get("AI_CONTENT_DIR", "").strip()
        embed_cache = e.get("AI_EMBED_CACHE_DIR", "").strip()
        return cls(
            service_key=e.get("AI_SERVICE_KEY", "").strip(),
            provider=e.get("AI_PROVIDER", "gemini").strip().lower() or "gemini",
            gemini_api_key=e.get("GEMINI_API_KEY", "").strip(),
            gemini_model=e.get("GEMINI_MODEL", "").strip(),
            gemini_base_url=e.get("GEMINI_BASE_URL", "").strip() or cls.gemini_base_url,
            gemini_thinking_level=e.get("GEMINI_THINKING_LEVEL", cls.gemini_thinking_level).strip(),
            openai_api_key=e.get("OPENAI_API_KEY", "").strip(),
            openai_model=e.get("OPENAI_MODEL", "").strip(),
            openai_base_url=e.get("OPENAI_BASE_URL", "").strip(),
            anthropic_api_key=e.get("ANTHROPIC_API_KEY", "").strip(),
            anthropic_model=e.get("ANTHROPIC_MODEL", "").strip() or cls.anthropic_model,
            anthropic_effort=e.get("ANTHROPIC_EFFORT", cls.anthropic_effort).strip(),
            host=e.get("AI_HOST", "").strip() or cls.host,
            port=num("AI_PORT", cls.port, int),
            content_dir=Path(content) if content else PACKAGE_ROOT / "content",
            request_budget_s=num("AI_REQUEST_BUDGET_SECONDS", cls.request_budget_s),
            llm_attempt_timeout_s=num("AI_LLM_ATTEMPT_TIMEOUT_SECONDS", cls.llm_attempt_timeout_s),
            retry_min_remaining_s=num("AI_RETRY_MIN_REMAINING_SECONDS", cls.retry_min_remaining_s),
            max_concurrent_llm_calls=num("AI_MAX_CONCURRENT_LLM_CALLS", cls.max_concurrent_llm_calls, int),
            cache_max_entries=num("AI_CACHE_MAX_ENTRIES", cls.cache_max_entries, int),
            cache_ttl_s=num("AI_CACHE_TTL_SECONDS", cls.cache_ttl_s),
            circuit_failure_threshold=num("AI_CIRCUIT_FAILURE_THRESHOLD", cls.circuit_failure_threshold, int),
            circuit_reset_s=num("AI_CIRCUIT_RESET_SECONDS", cls.circuit_reset_s),
            retrieval=e.get("AI_RETRIEVAL", "").strip().lower() or cls.retrieval,
            gemini_embed_model=e.get("GEMINI_EMBED_MODEL", "").strip() or cls.gemini_embed_model,
            embed_dimensions=num("GEMINI_EMBED_DIMENSIONS", cls.embed_dimensions, int),
            embed_timeout_s=num("AI_EMBED_TIMEOUT_SECONDS", cls.embed_timeout_s),
            rag_top_k=num("AI_RAG_TOP_K", cls.rag_top_k, int),
            rag_budget_chars=num("AI_RAG_BUDGET_CHARS", cls.rag_budget_chars, int),
            rag_auto_threshold_chars=num("AI_RAG_AUTO_THRESHOLD_CHARS", cls.rag_auto_threshold_chars, int),
            rag_min_similarity=num("AI_RAG_MIN_SIMILARITY", cls.rag_min_similarity),
            embed_cache_dir=Path(embed_cache) if embed_cache else None,
        )


def load_dotenv(path: Path) -> dict[str, str]:
    """Minimal KEY=VALUE reader for local development; real env vars win."""
    values: dict[str, str] = {}
    lines = path.read_text(encoding="utf-8").splitlines() if path.is_file() else []
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return {**values, **os.environ}
