"""The content file format (content/README.md): frontmatter, visible body and contentVersion.

Standard library only: the service and scripts/check_content.py both read files through this module, so a
file the checker accepts is a file the service loads, and both print the same contentVersion.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable, Iterator

PACK_BUDGET = 24_000  # characters of approved content that go into one prompt without retrieval
PRIORITIES = ("1", "2", "3")

_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)


class FormatError(ValueError):
    """The file has no usable frontmatter."""


def split_frontmatter(text: str) -> tuple[str, str]:
    """(frontmatter lines, body) of one file."""
    if not text.startswith("---\n"):
        raise FormatError("missing frontmatter starting with '---'")
    end = text.find("\n---\n", 4)
    if end < 0:
        raise FormatError("frontmatter is not closed with '---'")
    return text[4:end], text[end + 5:]


def fields(frontmatter: str) -> Iterator[tuple[int, str, str | None, str]]:
    """(line number in the file, key, value, line) of each non-blank line; the value is None without a colon."""
    for number, line in enumerate(frontmatter.splitlines(), start=2):
        if line.strip():
            key, sep, value = line.partition(":")
            yield number, key.strip(), value.split(" #", 1)[0].strip() if sep else None, line


def visible(body: str) -> str:
    """The body as the assistant sees it: reviewer-only HTML comments removed."""
    return _COMMENT.sub("", body).strip()


def content_version(docs: Iterable[tuple[str, str]]) -> str:
    """Version of the approved pack from its (path relative to content/, visible body) pairs."""
    h = hashlib.sha256()
    for rel_path, body in sorted(docs):
        h.update(rel_path.encode())
        h.update(b"\0")
        h.update(body.encode())
        h.update(b"\0")
    return h.hexdigest()[:12]
