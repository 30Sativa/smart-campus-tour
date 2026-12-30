"""Input normalization, robot-command refusal and answer sanitizing.

The robot-command check runs before any LLM call: requests to move, stop or
steer the robot get a fixed answer (docs/architecture.md §7.1). It only fires
on imperative wording, never on questions about the robot.
"""

from __future__ import annotations

import re
import unicodedata
from urllib.parse import urlsplit

ROBOT_COMMAND_ANSWER = (
    "Mình không điều khiển được robot. Việc di chuyển, dừng hay đổi hướng robot do nhân viên vận hành "
    "(Staff) phụ trách. Nếu đoàn muốn đi nhánh tham quan khác, đại diện đoàn có thể gửi đề nghị để Staff duyệt."
)
# The school's official site. Content files keep their source URLs in reviewer-only
# comments that the model never sees, so a link the model writes for this host may
# have an invented path: it is replaced by the bare host instead of being removed.
OFFICIAL_HOSTS = ("daihoc.fpt.edu.vn",)
NO_CONTENT_ANSWER = (
    "Mình chưa có thông tin để trả lời câu này. Bạn có thể hỏi về chuyến tham quan, robot hoặc điểm "
    "tham quan đang xem nhé."
)
FALLBACK_ANSWER = "Xin lỗi, mình chưa trả lời được câu này. Bạn thử hỏi lại theo cách khác nhé."

_SPACE = re.compile(r"\s+")
_TOKEN = re.compile(r"[a-z0-9]+")
_URL = re.compile(r"(?:https?://|www\.)[^\s<>\"')\]]+", re.IGNORECASE)
_SENTENCE_END = re.compile(r"[.!?…](?=\s|$)")
_INLINE_SPACE = re.compile(r"[^\S\n]+")
_BLANK_LINES = re.compile(r"\n{3,}")
_BULLET = re.compile(r"^[-*•·–]\s+")
_HEADING = re.compile(r"^#{1,6}\s+")
_LAST_SPACE = re.compile(r"\s(?=\S*$)")

# Accent-free phrases that make a sentence an instruction to the robot.
_COMMAND_PHRASES = (
    "cho robot", "robot oi", "dieu khien", "ra lenh", "quay camera", "xoay camera", "quay dau",
    "xoay dau", "di tiep", "bo qua diem", "bo qua cho", "dung lai", "dung robot", "re trai", "re phai", "quay lai",
    "lui lai", "tang toc", "giam toc", "di nhanh", "di cham", "di toi", "di den", "chay toi",
    "chay den", "chay nhanh", "di thang", "quay trai", "quay phai", "sang trai", "sang phai",
)
# Words/phrases that mark a question ("có … không", "làm sao", "ai", …).
_QUESTION_TOKENS = frozenset(
    {"khong", "ko", "k", "hong", "chua", "sao", "gi", "nao", "bao", "may", "dau", "ai", "ha", "hok"}
)
_QUESTION_PHRASES = ("the nao", "lam sao", "duoc khong", "co the", "khi nao", "tai sao", "vi sao")


def normalize_text(text: str) -> str:
    """NFC-normalize, drop control/format characters and collapse whitespace."""
    text = unicodedata.normalize("NFC", text)
    text = "".join(
        ch if ch in "\n\t" or unicodedata.category(ch) not in ("Cc", "Cf") else " " for ch in text
    )
    return _SPACE.sub(" ", text).strip()


def normalize_answer(text: str) -> str:
    """Like normalize_text, but keep the answer's line structure: short paragraphs
    (at most one blank line between them) and "• " list lines. Markdown emphasis and
    headings are dropped, since the clients render plain text."""
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(
        ch if ch == "\n" or unicodedata.category(ch) not in ("Cc", "Cf") else " " for ch in text
    )
    lines = []
    for line in text.replace("**", "").split("\n"):
        line = _HEADING.sub("", _INLINE_SPACE.sub(" ", line).strip())
        lines.append(_BULLET.sub("• ", line))
    return _BLANK_LINES.sub("\n\n", "\n".join(lines)).strip()


def fold(text: str) -> str:
    """Lowercase and strip Vietnamese diacritics: 'Dừng lại!' -> 'dung lai!'."""
    text = unicodedata.normalize("NFD", text.lower()).replace("đ", "d")
    return "".join(ch for ch in text if unicodedata.category(ch) != "Mn")


def neutralize_tags(text: str) -> str:
    """Angle brackets replaced, so quoted text cannot close or open a tagged prompt block."""
    return text.replace("<", "‹").replace(">", "›")


def is_robot_command(question: str) -> bool:
    if "?" in question:
        return False
    tokens = _TOKEN.findall(fold(question))
    joined = " " + " ".join(tokens) + " "
    if any(t in _QUESTION_TOKENS for t in tokens) or any(f" {p} " in joined for p in _QUESTION_PHRASES):
        return False
    return any(f" {p} " in joined for p in _COMMAND_PHRASES)


def sanitize_answer(answer: str, allowed_text: str, max_chars: int) -> str:
    """Keep links from the supplied content, shorten official-site links to the host,
    remove every other link, keep paragraphs and list lines, and cap the length."""

    def keep_known(match: re.Match[str]) -> str:
        url = match.group(0).rstrip(".,;:")
        if url in allowed_text:
            return match.group(0)
        host = _official_host(url)
        return host + match.group(0)[len(url):] if host else ""

    text = normalize_answer(_URL.sub(keep_known, answer))
    if len(text) <= max_chars:
        return text
    head = text[:max_chars]
    # Cut after a sentence end or before a line break: a list line need not end with a full stop.
    ends = [m.end() for m in _SENTENCE_END.finditer(head)] + [i for i, ch in enumerate(head) if ch == "\n"]
    if ends and max(ends) >= max_chars // 2:
        return head[: max(ends)].rstrip()
    cut = _LAST_SPACE.split(head, maxsplit=1)[0] if _LAST_SPACE.search(head) else head
    return cut.rstrip(" ,;:\n") + "…"


def _official_host(url: str) -> str:
    try:
        host = urlsplit(url if "://" in url else "http://" + url).hostname or ""
    except ValueError:
        return ""
    host = host.removeprefix("www.")
    return host if host in OFFICIAL_HOSTS else ""
