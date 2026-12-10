"""Which fleet_bridge runtime is running (ADR-0096), read from the overlay's PROVENANCE (pure Python, no ROS).

robot/scripts/stage-runtime writes PROVENANCE at the overlay root, next to install/:
``commit: <sha>``, ``describe: robot-baseline-20261102-<n>-g<sha>`` and, from ADR-0096 on, ``build: <n>``.
``build`` is the number of commits since the baseline tag, which only grows along main, so the backend
can say "older than the server needs" without git. A bridge run from a source checkout has no
PROVENANCE and reports nothing. Never raises: a missing or odd file only means "unknown".
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

BASELINE_TAG = 'robot-baseline-20261102'
COMMIT_LEN = 10
_SHA = re.compile(r'[0-9a-f]{7,40}')
_DESCRIBE = re.compile(re.escape(BASELINE_TAG) + r'(?:-(\d+)-g[0-9a-f]+)?')
MAX_BUILD = 2**31 - 1


@dataclass(frozen=True)
class BridgeVersion:
    commit: str | None = None
    build: int | None = None


def find_provenance(start: Path | None = None) -> Path | None:
    """The PROVENANCE of the overlay this package was installed into: the nearest parent holding it and install/."""
    here = (start or Path(__file__)).resolve()
    for parent in here.parents:
        candidate = parent / 'PROVENANCE'
        if candidate.is_file() and (parent / 'install').is_dir():
            return candidate
    return None


def parse_provenance(text: str) -> BridgeVersion:
    fields: dict[str, str] = {}
    for line in text.splitlines():
        key, sep, value = line.partition(':')
        if sep and key.strip() in ('commit', 'describe', 'build'):
            fields.setdefault(key.strip(), value.strip())
    commit = fields.get('commit', '').lower()
    if not _SHA.fullmatch(commit):
        return BridgeVersion()
    build = _build(fields.get('build'), fields.get('describe'))
    return BridgeVersion(commit[:COMMIT_LEN], build)


def read_bridge_version(start: Path | None = None) -> BridgeVersion:
    path = find_provenance(start)
    if path is None:
        return BridgeVersion()
    try:
        return parse_provenance(path.read_text(encoding='utf-8'))
    except (OSError, UnicodeDecodeError):
        return BridgeVersion()


def _build(build: str | None, describe: str | None) -> int | None:
    if build is not None and build.isdigit():
        value = int(build)
    elif describe is not None and (match := _DESCRIBE.fullmatch(describe)):
        # Exactly on the tag: zero commits since it.
        value = int(match.group(1) or 0)
    else:
        return None
    return value if value <= MAX_BUILD else None
