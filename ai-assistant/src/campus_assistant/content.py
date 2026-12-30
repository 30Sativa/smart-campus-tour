"""Approved content pack loading and context selection.

Rules and the selection order are documented in content/README.md; the file
format itself is in content_format.py, shared with scripts/check_content.py.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .content_format import PACK_BUDGET, PRIORITIES, FormatError, content_version, fields, split_frontmatter, visible
from .models import PoiSnapshot


@dataclass(frozen=True)
class ContentDoc:
    rel_path: str
    id: str
    title: str
    kind: str
    poi_id: str
    priority: int
    body: str


@dataclass(frozen=True)
class ContextItem:
    source: str
    text: str


def _parse(path: Path, root: Path) -> ContentDoc | None:
    try:
        frontmatter, raw_body = split_frontmatter(path.read_text(encoding="utf-8"))
    except FormatError:
        return None
    meta = {key: value for _, key, value, _ in fields(frontmatter) if value is not None}
    if meta.get("status") != "approved" or not meta.get("reviewedBy") or not meta.get("reviewedAt"):
        return None
    body = visible(raw_body)
    if not body:
        return None
    priority = meta.get("priority", "")
    return ContentDoc(
        rel_path=path.relative_to(root).as_posix(),
        id=meta.get("id", ""),
        title=meta.get("title", "") or meta.get("id", ""),
        kind=meta.get("kind", ""),
        poi_id=meta.get("poiId", "").lower(),
        priority=int(priority) if priority in PRIORITIES else 2,
        body=body,
    )


class ContentPack:
    """Approved documents only; drafts are never loaded."""

    def __init__(self, docs: list[ContentDoc], budget: int = PACK_BUDGET) -> None:
        self.docs = sorted(docs, key=lambda d: d.rel_path)
        self.budget = budget
        self.version = content_version((d.rel_path, d.body) for d in self.docs)
        self._pois = {d.poi_id: d for d in self.docs if d.kind == "poi" and d.poi_id}
        self._campus = sorted((d for d in self.docs if d.kind == "campus"), key=lambda d: (d.priority, d.rel_path))

    @classmethod
    def load(cls, root: Path, budget: int = PACK_BUDGET) -> ContentPack:
        files = sorted(p for p in root.rglob("*.md") if p.name != "README.md")
        return cls([d for p in files if (d := _parse(p, root))], budget)

    @property
    def chars(self) -> int:
        """Size of the approved pack (visible bodies), the number scripts/check_content.py prints."""
        return sum(len(d.body) for d in self.docs)

    def pinned(self, poi: PoiSnapshot | None) -> list[ContextItem]:
        """What every prompt starts with: the POI snapshot and the current POI's own approved file."""
        if poi is None:
            return []
        parts = [f"Tên: {poi.name}"]
        if poi.description:
            parts.append(f"Mô tả: {poi.description}")
        if poi.narration_text:
            parts.append(f"Thuyết minh: {poi.narration_text}")
        items = [ContextItem(poi.name, "Điểm tham quan hiện tại.\n" + "\n".join(parts))]
        own = self._pois.get(str(poi.id).lower())
        if own is not None:
            items.append(ContextItem(own.title, f"Thông tin thêm về điểm hiện tại ({poi.name}):\n{own.body}"))
        return items

    def select(self, poi: PoiSnapshot | None) -> list[ContextItem]:
        """Context in priority order, dropping lowest-priority items over budget."""
        items = self.pinned(poi)
        current = str(poi.id).lower() if poi is not None else None
        items += [ContextItem(d.title, d.body) for d in self._campus if d.priority == 1]
        items += [
            ContextItem(d.title, f"Điểm tham quan khác: {d.title}\n{d.body}")
            for d in self._pois.values()
            if d.poi_id != current
        ]
        items += [ContextItem(d.title, d.body) for d in self._campus if d.priority > 1]

        selected: list[ContextItem] = []
        used = 0
        for item in items:
            if selected and used + len(item.text) > self.budget:
                continue  # does not fit: skip it, smaller lower-priority items may still fit
            selected.append(item)
            used += len(item.text)
        return selected
