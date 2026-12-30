"""What the REST adapters share: the HTTP call, its error mapping and reply clean-up.

One place decides what a timeout, a refused connection or a status code means, so every provider looks the
same to the service's retry rule and circuit breaker. Errors carry only a short reason, never bodies or keys.
Uses the standard library HTTP client in a worker thread; the transport is injectable for tests.
"""

from __future__ import annotations

import asyncio
import json
import re
import urllib.error
import urllib.request
from collections.abc import Callable
from typing import Any

from .base import ProviderBadResponse, ProviderTimeout, ProviderUnavailable

# (url, headers, body, timeout_s) -> (status, body)
Transport = Callable[[str, dict[str, str], bytes, float], tuple[int, bytes]]

_FENCE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.DOTALL)


def urllib_transport(url: str, headers: dict[str, str], body: bytes, timeout_s: float) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


async def post_json(
    transport: Transport, url: str, headers: dict[str, str], payload: dict, timeout_s: float
) -> tuple[int, bytes]:
    """POST ``payload`` and return (status, body); raises ProviderTimeout or ProviderUnavailable."""
    body = json.dumps(payload, ensure_ascii=False).encode()
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(transport, url, {"Content-Type": "application/json", **headers}, body, timeout_s),
            timeout=timeout_s + 1,
        )
    except TimeoutError as exc:  # socket.timeout is the same class
        raise ProviderTimeout("timeout") from exc
    except OSError as exc:  # includes URLError, which wraps a connect timeout in its reason
        if isinstance(getattr(exc, "reason", None), TimeoutError):
            raise ProviderTimeout("timeout") from exc
        raise ProviderUnavailable("connection_error") from exc


def check_status(status: int) -> None:
    """Raise for every status but 200. Only 5xx is worth a retry: a quota or a bad key will not clear in seconds."""
    if status == 200:
        return
    if status in (401, 403):
        raise ProviderUnavailable(f"auth_error_{status}", retryable=False)
    if status == 429:
        raise ProviderUnavailable("rate_limited", retryable=False)
    raise ProviderUnavailable(f"http_{status}", retryable=status >= 500)


def read_reply(raw: bytes, extract: Callable[[Any], str]) -> str:
    """``extract`` applied to the JSON body; a body of another shape is an unusable answer, not an internal error."""
    try:
        return extract(json.loads(raw))
    except (ValueError, TypeError, AttributeError, LookupError) as exc:
        raise ProviderBadResponse("invalid_json") from exc


def strip_fence(text: str) -> str:
    """The JSON inside a Markdown code fence, or the text itself."""
    fenced = _FENCE.match(text)
    return fenced.group(1) if fenced else text
