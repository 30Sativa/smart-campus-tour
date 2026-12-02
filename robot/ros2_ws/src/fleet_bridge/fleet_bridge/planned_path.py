"""rclpy-free Nav2 planned path for Fleet Sync (ADR-0082): telemetry only, it never sends or cancels a goal."""

from __future__ import annotations

import math
import threading
from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, timezone

from .protocol import utc_iso

# action_msgs/GoalStatus: ACCEPTED, EXECUTING, CANCELING. The rest are terminal or unknown.
ACTIVE_GOAL_STATUSES = frozenset({1, 2, 3})
# The backend accepts 2..100 points (ADR-0082).
MAX_POINTS_LIMIT = 100
MAX_ABS_COORDINATE_M = 10_000.0


def thin_path(points: Sequence[tuple[float, float]], min_spacing_m: float,
              max_points: int) -> list[tuple[float, float]] | None:
    """Keep the plan's shape in few points: drop points closer than min_spacing_m, then sample evenly down to
    max_points. Both ends are always kept. A plan with a bad coordinate is dropped whole, never repaired."""
    if len(points) < 2:
        return None
    for x, y in points:
        if not (math.isfinite(x) and math.isfinite(y)) or abs(x) > MAX_ABS_COORDINATE_M or abs(y) > MAX_ABS_COORDINATE_M:
            return None
    kept = [points[0]]
    for point in points[1:-1]:
        if math.hypot(point[0] - kept[-1][0], point[1] - kept[-1][1]) >= min_spacing_m:
            kept.append(point)
    last = points[-1]
    # The goal end is kept exactly; a kept point just before it would only add a stub.
    if len(kept) > 1 and math.hypot(last[0] - kept[-1][0], last[1] - kept[-1][1]) < min_spacing_m:
        kept[-1] = last
    else:
        kept.append(last)
    if len(kept) > max_points:
        step = (len(kept) - 1) / (max_points - 1)
        kept = [kept[round(index * step)] for index in range(max_points)]
    return kept


class PlannedPathTracker:
    """The latest Nav2 plan, reported only while a navigation goal is active.

    Nav2 publishes `plan` on every (re)plan and never clears it, so the goal status decides when it stops counting:
    the path is dropped when no goal is active any more. A plan that arrives just before its goal's status is kept
    and reported once the status says the goal is active.
    """

    def __init__(self, frame_id: str, min_spacing_m: float, max_points: int,
                 wall_clock: Callable[[], datetime] | None = None):
        if min_spacing_m < 0 or not 2 <= max_points <= MAX_POINTS_LIMIT:
            raise ValueError(f'planned path needs min spacing >= 0 and 2..{MAX_POINTS_LIMIT} points.')
        self._frame_id = frame_id
        self._min_spacing_m = min_spacing_m
        self._max_points = max_points
        self._wall_clock = wall_clock or (lambda: datetime.now(timezone.utc))
        self._lock = threading.Lock()
        self._active = False
        self._path: dict[str, object] | None = None

    def on_goal_status(self, statuses: Iterable[int]) -> None:
        active = any(int(status) in ACTIVE_GOAL_STATUSES for status in statuses)
        with self._lock:
            if self._active and not active:
                self._path = None
            self._active = active

    def on_plan(self, frame_id: str, points: Sequence[tuple[float, float]]) -> None:
        # capturedAt is when the bridge received the plan, on its own wall clock: Gazebo stamps plans in sim time.
        thinned = thin_path(points, self._min_spacing_m, self._max_points) if frame_id == self._frame_id else None
        path = None if thinned is None else {
            'capturedAt': utc_iso(self._wall_clock()),
            'points': [{'x': round(x, 3), 'y': round(y, 3)} for x, y in thinned],
        }
        with self._lock:
            self._path = path

    def current(self) -> dict[str, object] | None:
        with self._lock:
            if not self._active or self._path is None:
                return None
            return {'capturedAt': self._path['capturedAt'], 'points': [dict(p) for p in self._path['points']]}
