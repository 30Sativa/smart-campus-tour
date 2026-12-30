"""Google Gemini adapter (REST models.generateContent).

The API key travels only in the x-goog-api-key header, never in the URL, so it
cannot leak through logged URLs or error messages.
"""

from __future__ import annotations

import json
from urllib.parse import quote

from ..prompting import RESPONSE_SCHEMA
from .base import ProviderBadResponse, ProviderUnavailable
from .transport import Transport, check_status, post_json, read_reply, urllib_transport

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def model_id(model: str) -> str:
    """The bare model ID; AI Studio also shows it as ``models/<id>``."""
    return model.strip().removeprefix("models/")


def method_url(base_url: str, model: str, method: str) -> str:
    return f"{base_url.rstrip('/')}/models/{quote(model, safe='.-_')}:{method}"


class GeminiProvider:
    name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str = GEMINI_BASE_URL,
        transport: Transport = urllib_transport,
        temperature: float = 0.2,
        max_output_tokens: int = 2048,
        thinking_level: str = "low",
        response_schema: dict = RESPONSE_SCHEMA,
    ) -> None:
        self._api_key = api_key
        self.model = model_id(model)
        self._url = method_url(base_url, self.model, "generateContent")
        self._transport = transport
        self._temperature = temperature
        self._max_output_tokens = max_output_tokens
        self._thinking_level = thinking_level.strip().lower()
        self._response_schema = response_schema  # scripts/draft_poi_content.py asks for its own JSON shape

    def __repr__(self) -> str:
        return f"GeminiProvider(model={self.model!r})"

    def build_body(self, system: str, user: str) -> dict:
        config: dict = {
            "temperature": self._temperature,
            "maxOutputTokens": self._max_output_tokens,
            "responseMimeType": "application/json",
            "responseSchema": self._response_schema,
        }
        if self._thinking_level:  # empty = model default; short answers need little reasoning
            config["thinkingConfig"] = {"thinkingLevel": self._thinking_level}
        return {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": config,
        }

    async def generate(self, system: str, user: str, timeout_s: float) -> str:
        status, raw = await post_json(
            self._transport, self._url, {"x-goog-api-key": self._api_key}, self.build_body(system, user), timeout_s
        )
        if status == 429:
            daily, retry_after = _quota_details(raw)
            raise ProviderUnavailable(
                "rate_limited_daily" if daily else "rate_limited", retryable=False, retry_after_s=retry_after
            )
        check_status(status)
        return read_reply(raw, _answer_text)


def _answer_text(data: dict) -> str:
    if data.get("promptFeedback", {}).get("blockReason"):
        raise ProviderBadResponse("blocked")
    candidates = data.get("candidates") or []
    if not candidates:
        raise ProviderBadResponse("no_candidates")
    first = candidates[0]
    if first.get("finishReason") not in (None, "STOP"):
        raise ProviderBadResponse(f"finish_{str(first.get('finishReason')).lower()}")
    parts = (first.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    if not text.strip():
        raise ProviderBadResponse("empty")
    return text


def _quota_details(raw: bytes) -> tuple[bool, float | None]:
    """From a 429 body: (is a per-day quota, suggested retry delay in seconds). Only quota IDs are read."""
    try:
        details = json.loads(raw).get("error", {}).get("details", [])
    except (ValueError, AttributeError):
        return False, None
    daily = False
    retry_after = None
    for d in details if isinstance(details, list) else []:
        for v in (d.get("violations") or []) if isinstance(d, dict) else []:
            if isinstance(v, dict) and "perday" in str(v.get("quotaId", "")).lower():
                daily = True
        delay = d.get("retryDelay") if isinstance(d, dict) else None
        if isinstance(delay, str) and delay.endswith("s"):
            try:
                retry_after = float(delay[:-1])
            except ValueError:
                pass
    return daily, retry_after
