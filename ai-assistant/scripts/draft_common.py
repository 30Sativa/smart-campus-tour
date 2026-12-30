"""What the two draft tools share: text clean-up, the check before a draft is written and the Gemini client."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

import check_content as cc  # also puts src/ on the import path

if TYPE_CHECKING:
    from campus_assistant.providers.gemini import GeminiProvider

ROOT = cc.ROOT
MAX_BODY = 3500  # leaves room under cc.FILE_BUDGET for the reviewer's additions

Generate = Callable[[str, str], str]  # (system, user) -> model text


def clean(value: object) -> str:
    return " ".join(str(value or "").split())


def unaccented(text: str) -> bool:
    """A sentence of four or more words with no non-ASCII letter is Vietnamese written without accents."""
    return len(text.split()) >= 4 and text.isascii()


def body_problem(text: str) -> str | None:
    """Why this draft file must not be written, or None."""
    body = cc.visible(text.split("\n---\n", 1)[1])
    if cc.EMAIL.search(body) or cc.PHONE.search(body):
        return "contains an email address or phone number"
    if len(body) > MAX_BODY:
        return f"body is {len(body)} characters (max {MAX_BODY})"
    return None


def model_json(raw: str) -> dict:
    """The model's JSON object, with or without a Markdown code fence around it."""
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`").removeprefix("json").strip()
    return json.loads(text)


def gemini_from_env(env_file: Path, model: str = "", hint: str = "", **options: object) -> GeminiProvider:
    """Gemini with GEMINI_API_KEY / GEMINI_MODEL from ``env_file``; ``model`` replaces the latter.

    Imported here, not at the top: the tools run without the service's dependencies until they call the model.
    """
    from campus_assistant.config import load_dotenv
    from campus_assistant.providers.gemini import GeminiProvider

    env = load_dotenv(env_file)
    key, model = env.get("GEMINI_API_KEY", "").strip(), model or env.get("GEMINI_MODEL", "").strip()
    if not key or not model:
        raise SystemExit(f"GEMINI_API_KEY and GEMINI_MODEL must be set in {env_file}{hint}.")
    return GeminiProvider(key, model, thinking_level=env.get("GEMINI_THINKING_LEVEL", "low"), **options)
