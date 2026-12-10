"""rclpy-free Nav2 planned path for Fleet Sync (ADR-0082): telemetry only, it never sends or cancels a goal."""

from __future__ import annotations

import math
import threading
from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, timezone

from .path_cdr import decode_path_xy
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

    `on_plan_raw` only keeps the serialized plan and when it arrived; it is read when a report asks for it, so the
    replans Nav2 publishes between two reports are never decoded.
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
        # The latest serialized plan not read yet, with its arrival time.
        self._raw_plan: tuple[bytes, datetime] | None = None

    def on_goal_status(self, statuses: Iterable[int]) -> None:
        active = any(int(status) in ACTIVE_GOAL_STATUSES for status in statuses)
        with self._lock:
            if self._active and not active:
                self._path = None
                self._raw_plan = None
            self._active = active

    def on_plan(self, frame_id: str, points: Sequence[tuple[float, float]]) -> None:
        # capturedAt is when the bridge received the plan, on its own wall clock: Gazebo stamps plans in sim time.
        path = self._build(frame_id, points, self._wall_clock())
        with self._lock:
            self._path = path
            self._raw_plan = None

    def on_plan_raw(self, raw: bytes) -> None:
        """A serialized nav_msgs/Path, kept as it is until `current` needs it."""
        received = self._wall_clock()
        with self._lock:
            self._raw_plan = (bytes(raw), received)

    def current(self) -> dict[str, object] | None:
        with self._lock:
            if not self._active:
                return None
            if self._raw_plan is not None:
                raw, received = self._raw_plan
                self._raw_plan = None
                try:
                    frame_id, points = decode_path_xy(raw)
                except ValueError:
                    frame_id, points = '', []  # an unreadable plan clears the path, like a bad coordinate
                self._path = self._build(frame_id, points, received)
            if self._path is None:
                return None
            return {'capturedAt': self._path['capturedAt'], 'points': [dict(p) for p in self._path['points']]}

    def _build(self, frame_id: str, points: Sequence[tuple[float, float]],
               received: datetime) -> dict[str, object] | None:
        thinned = thin_path(points, self._min_spacing_m, self._max_points) if frame_id == self._frame_id else None
        return None if thinned is None else {
            'capturedAt': utc_iso(received),
            'points': [{'x': round(x, 3), 'y': round(y, 3)} for x, y in thinned],
        }


def follows_path(held: Sequence[dict], current: Sequence[dict], tolerance_m: float) -> bool:
    """Whether `current` is still the plan `held` drew: the same goal end, and every point on the held line.

    Nav2 replans from where the robot is now, so a plan the robot keeps following starts further along the same
    line; only a detour or a new goal moves a point off it.
    """
    if len(held) < 2 or len(current) < 2:
        return False
    if math.hypot(held[-1]['x'] - current[-1]['x'], held[-1]['y'] - current[-1]['y']) > tolerance_m:
        return False
    return all(_distance_to_line(point, held) <= tolerance_m for point in current)


def _distance_to_line(point: dict, line: Sequence[dict]) -> float:
    best = math.inf
    for start, end in zip(line, line[1:]):
        dx, dy = end['x'] - start['x'], end['y'] - start['y']
        length_sq = dx * dx + dy * dy
        t = 0.0 if length_sq == 0 else max(0.0, min(1.0, ((point['x'] - start['x']) * dx
                                                            + (point['y'] - start['y']) * dy) / length_sq))
        best = min(best, math.hypot(point['x'] - (start['x'] + t * dx), point['y'] - (start['y'] + t * dy)))
    return best


class PlannedPathPacing:
    """Whether a report carries the planned path, or leaves out one the backend already holds (ADR-0082).

    The backend keeps the last path while the reports of one stream stay NAVIGATING on one leg. A report can then
    leave out a plan that still follows the held path, until `resend_sec` after the held path was sent: the resend
    renews its capturedAt before the backend's freshness window ends. What the backend holds is learnt only from
    acknowledged reports and forgotten on anything uncertain, so the next report sends the path again.
    `resend_sec` 0 sends the path with every report.
    """

    def __init__(self, resend_sec: float, change_m: float):
        if resend_sec < 0 or change_m <= 0:
            raise ValueError('planned path resend needs resend_sec >= 0 and change_m > 0.')
        self._resend_sec = resend_sec
        self._change_m = change_m
        # (leg id, points, monotonic time the report that sent them was built)
        self._held: tuple[str, list[dict], float] | None = None

    def include(self, status: str, leg_id: str | None, path: dict | None, monotonic_now: float) -> bool:
        if path is None:
            return False
        held = self._held
        return not (
            self._resend_sec > 0
            and held is not None
            and status == 'NAVIGATING'
            and leg_id == held[0]
            and monotonic_now - held[2] < self._resend_sec
            and follows_path(held[1], path['points'], self._change_m)
        )

    def acknowledged(self, status: str, leg_id: str | None, sent_path: dict | None, sent_monotonic: float) -> None:
        """The backend stored a report: hold what its carry-over now holds."""
        if status != 'NAVIGATING' or not leg_id:
            self._held = None
        elif sent_path is not None:
            self._held = (leg_id, [dict(point) for point in sent_path['points']], sent_monotonic)
        elif self._held is not None and self._held[0] != leg_id:
            self._held = None

    def forget(self) -> None:
        self._held = None
