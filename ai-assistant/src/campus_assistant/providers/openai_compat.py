"""OpenAI-compatible chat-completions adapter (POST {base}/chat/completions).

For gateways that expose Gemini through the OpenAI wire format. The key travels
only in the Authorization header. Status and network errors map exactly as in
the Gemini adapter, so the service, breaker and retries behave the same.
"""

from __future__ import annotations

from .base import ProviderBadResponse
from .transport import Transport, check_status, post_json, read_reply, strip_fence, urllib_transport


class OpenAICompatProvider:
    name = "openai_compat"

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str,
        transport: Transport = urllib_transport,
        temperature: float = 0.2,
        max_tokens: int = 2048,
    ) -> None:
        self._api_key = api_key
        self.model = model.strip()
        self._url = f"{base_url.rstrip('/')}/chat/completions"
        self._transport = transport
        self._temperature = temperature
        self._max_tokens = max_tokens

    def __repr__(self) -> str:
        return f"OpenAICompatProvider(model={self.model!r})"

    def build_body(self, system: str, user: str) -> dict:
        # No response_format: not every gateway accepts it. The system prompt already
        # demands one JSON object, and a Markdown fence around it is stripped below.
        return {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": self._temperature,
            "max_tokens": self._max_tokens,
            "stream": False,
        }

    async def generate(self, system: str, user: str, timeout_s: float) -> str:
        # Explicit User-Agent: gateways behind Cloudflare commonly answer 403 to the
        # default "Python-urllib/x.y" agent even with a valid key.
        headers = {"Authorization": f"Bearer {self._api_key}", "User-Agent": "campus-assistant/0.1"}
        status, raw = await post_json(self._transport, self._url, headers, self.build_body(system, user), timeout_s)
        check_status(status)
        return read_reply(raw, _answer_text)


def _answer_text(data: dict) -> str:
    first = (data.get("choices") or [None])[0]
    if not isinstance(first, dict):
        raise ProviderBadResponse("no_choices")
    if first.get("finish_reason") not in (None, "stop"):
        raise ProviderBadResponse(f"finish_{str(first.get('finish_reason')).lower()}")
    text = (first.get("message") or {}).get("content") or ""
    if not isinstance(text, str) or not text.strip():
        raise ProviderBadResponse("empty")
    return strip_fence(text)
