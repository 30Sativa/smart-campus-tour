"""Remember the robot's last map pose across a power cycle (ADR-0100 update, 17/12/2026).

While navigation runs and AMCL has a valid pose on the loaded map, the bridge writes
``{x, y, yawDeg, mapVersionId, savedAt}`` to ``~/.config/campustour/last_pose.json`` every 5 s (temp file then rename,
so a power cut leaves the old file or the new one, never half of one). Nothing is written while mapping or with
navigation off. The pose is only offered back: Fleet Sync carries it as ``lastSavedPose`` when its map version is the
one loaded, and a person presses "Dùng lại" on the web. The bridge never publishes it on its own. Loading another map
or unloading deletes the file.
"""

from __future__ import annotations

import json
import math
import os
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

SAVE_PERIOD_SEC = 5.0


def default_last_pose_path() -> Path:
    base = os.environ.get('XDG_CONFIG_HOME', '').strip()
    root = Path(base) if base else Path.home() / '.config'
    return root / 'campustour' / 'last_pose.json'


def _utc_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def _valid(pose: object) -> dict[str, object] | None:
    """The saved pose as written, or None when the file holds anything else (a hand edit, an older layout)."""
    if not isinstance(pose, dict):
        return None
    try:
        x, y, yaw = float(pose['x']), float(pose['y']), float(pose['yawDeg'])
        map_version_id = str(uuid.UUID(str(pose['mapVersionId'])))
        saved_at = datetime.fromisoformat(str(pose['savedAt']).replace('Z', '+00:00'))
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(v) for v in (x, y, yaw)) or max(abs(x), abs(y)) > 10_000 or abs(yaw) > 360:
        return None
    if saved_at.tzinfo is None:
        return None
    return {'x': x, 'y': y, 'yawDeg': yaw, 'mapVersionId': map_version_id, 'savedAt': _utc_iso(saved_at)}


class LastPoseStore:
    """The file and an in-memory copy, so each telemetry report reads memory, not the disk."""

    def __init__(self, path: Path | None = None, on_log: Callable[[str], None] | None = None):
        self._path = path or default_last_pose_path()
        self._log = on_log or (lambda _message: None)
        self._lock = threading.Lock()
        self._pose = self._read()

    @property
    def path(self) -> Path:
        return self._path

    def _read(self) -> dict[str, object] | None:
        try:
            return _valid(json.loads(self._path.read_text(encoding='utf-8')))
        except FileNotFoundError:
            return None
        except (OSError, ValueError) as error:
            self._log(f'Ignoring unreadable {self._path}: {error}')
            return None

    def current(self) -> dict[str, object] | None:
        with self._lock:
            return dict(self._pose) if self._pose is not None else None

    def save(self, x: float, y: float, yaw_deg: float, map_version_id: str, saved_at: datetime) -> bool:
        pose = _valid({'x': x, 'y': y, 'yawDeg': yaw_deg, 'mapVersionId': map_version_id, 'savedAt': _utc_iso(saved_at)})
        if pose is None:
            return False
        body = json.dumps(pose, ensure_ascii=True, separators=(',', ':'))
        with self._lock:
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                handle, temp_name = tempfile.mkstemp(prefix='.last_pose.', suffix='.tmp', dir=self._path.parent)
                try:
                    with os.fdopen(handle, 'w', encoding='utf-8') as temp:
                        temp.write(body)
                        temp.flush()
                        os.fsync(temp.fileno())
                    os.replace(temp_name, self._path)
                except BaseException:
                    Path(temp_name).unlink(missing_ok=True)
                    raise
            except OSError as error:
                self._log(f'Could not save the last pose to {self._path}: {error}')
                return False
            self._pose = pose
            return True

    def clear(self) -> None:
        with self._lock:
            self._pose = None
            try:
                self._path.unlink(missing_ok=True)
            except OSError as error:
                self._log(f'Could not delete {self._path}: {error}')

    def for_report(self, loaded_map_version_id: str | None) -> dict[str, object] | None:
        """``lastSavedPose`` for Fleet Sync: only a pose saved on the map version now loaded."""
        pose = self.current()
        if pose is None or not loaded_map_version_id:
            return None
        try:
            loaded = str(uuid.UUID(str(loaded_map_version_id)))
        except ValueError:
            return None
        return pose if pose['mapVersionId'] == loaded else None

    def forget_unless(self, loaded_map_version_id: str | None) -> bool:
        """After LoadMap: keep the pose only for the same map version; another map or an unload deletes it."""
        pose = self.current()
        if pose is not None and self.for_report(loaded_map_version_id) is None:
            self.clear()
            return True
        return False


class LastPoseRecorder:
    """Decides each tick whether to write: nav on, not mapping, an AMCL pose on the map frame received since nav came on."""

    def __init__(self, store: LastPoseStore, period_sec: float = SAVE_PERIOD_SEC):
        self._store = store
        self._period_sec = period_sec
        self._last_saved_monotonic: float | None = None

    def tick(self, *, monotonic_now: float, now: datetime, nav_active: bool | None, mapping: bool,
             amcl_pose: tuple[float, float, float, str] | None, amcl_received_ns: int | None,
             nav_active_since_ns: int | None, map_frame: str, map_version_id: str | None) -> bool:
        if nav_active is not True or mapping or amcl_pose is None or not map_version_id:
            return False
        # A pose cached from before navigation was turned off is not where the robot is now.
        if amcl_received_ns is None or nav_active_since_ns is None or amcl_received_ns < nav_active_since_ns:
            return False
        x, y, yaw_deg, frame_id = amcl_pose
        if frame_id != map_frame:
            return False
        if self._last_saved_monotonic is not None and monotonic_now - self._last_saved_monotonic < self._period_sec:
            return False
        if not self._store.save(x, y, yaw_deg, map_version_id, now):
            return False
        self._last_saved_monotonic = monotonic_now
        return True
