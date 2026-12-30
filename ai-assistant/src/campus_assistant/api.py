"""Internal HTTP API: POST /v1/answer and GET /health (docs/architecture.md §7.1).

Only the backend calls this service, on a private network. Logs never contain
question text, answers, recent turns, keys or provider bodies.
"""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import json
import logging
import time
from collections.abc import AsyncIterator

from pydantic import ValidationError
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .config import Settings
from .models import AnswerRequest
from .retrieval import Retriever
from .service import AnswerService, AssistantTimeout, AssistantUnavailable

log = logging.getLogger("campus_assistant")


def _error(status: int, code: str, **extra: object) -> JSONResponse:
    return JSONResponse({"error": code, **extra}, status_code=status)


def create_app(settings: Settings, svc: AnswerService) -> Starlette:
    expected = f"Bearer {settings.service_key}".encode()

    def authorized(request: Request) -> bool:
        given = request.headers.get("authorization", "").encode()
        return hmac.compare_digest(given, expected)

    async def handle(request: Request, entry: dict[str, object]) -> JSONResponse:
        if not authorized(request):
            return _error(401, "unauthorized")
        declared = request.headers.get("content-length", "")
        if declared.isdigit() and int(declared) > settings.max_body_bytes:
            return _error(413, "too_large")
        body = await request.body()
        if len(body) > settings.max_body_bytes:
            return _error(413, "too_large")
        try:
            req = AnswerRequest.model_validate_json(body)
        except ValidationError as exc:
            # Only locations and error types: pydantic messages may echo user input.
            fields = [{"loc": ".".join(str(p) for p in e["loc"]), "type": e["type"]} for e in exc.errors()]
            return _error(400, "invalid_request", fields=fields)
        entry.update(requestId=str(req.request_id), turns=len(req.recent_turns), hasPoi=req.poi is not None)
        try:
            outcome = await asyncio.wait_for(svc.answer(req), timeout=settings.request_budget_s + 1)
        except (AssistantTimeout, TimeoutError):
            entry["error"] = "timeout"
            return _error(504, "timeout")
        except AssistantUnavailable as exc:
            entry["error"] = exc.reason
            return _error(503, "unavailable")
        entry.update(path=outcome.path, attempts=outcome.attempts, outOfScope=outcome.response.out_of_scope)
        if outcome.retrieval:
            entry["retrieval"] = outcome.retrieval
        return JSONResponse(outcome.response.model_dump(by_alias=True))

    async def answer(request: Request) -> JSONResponse:
        started = time.monotonic()
        entry: dict[str, object] = {"event": "answer"}
        try:
            response = await handle(request, entry)
        except Exception as exc:  # never leak internals or user text
            entry["error"] = type(exc).__name__
            response = _error(500, "internal")
        entry["status"] = response.status_code
        entry["latencyMs"] = round((time.monotonic() - started) * 1000)
        log.info(json.dumps(entry))
        return response

    async def health(_: Request) -> JSONResponse:
        return JSONResponse({"status": "ok", "contentVersion": svc.pack.version, "approvedDocs": len(svc.pack.docs)})

    async def not_found(_: Request, __: Exception) -> JSONResponse:
        return _error(404, "not_found")

    async def method_not_allowed(_: Request, __: Exception) -> JSONResponse:
        return _error(405, "method_not_allowed")

    @contextlib.asynccontextmanager
    async def lifespan(_: Starlette) -> AsyncIterator[None]:
        # Build the vector index in the background: startup and /health never wait for the
        # embedding provider, and a failure only means BM25-only answers until a later retry.
        task = asyncio.create_task(_warm(svc.retriever)) if svc.retriever.mode == "hybrid" else None
        yield
        if task is not None and not task.done():
            task.cancel()

    return Starlette(
        lifespan=lifespan,
        routes=[Route("/v1/answer", answer, methods=["POST"]), Route("/health", health, methods=["GET"])],
        exception_handlers={404: not_found, 405: method_not_allowed},
    )


async def _warm(retriever: Retriever) -> None:
    try:
        ready = await retriever.warm()
    except Exception as exc:  # the first question retries; never crash startup
        log.warning(json.dumps({"event": "retrieval_index", "ready": False, "error": type(exc).__name__}))
        return
    log.info(json.dumps({"event": "retrieval_index", "ready": ready}))
