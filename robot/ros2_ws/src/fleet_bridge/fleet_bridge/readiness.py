"""rclpy-free readiness rules (docs/decisions/0049-m2-3-robot-local-safety.md, Decisions 3 to 5).

A source that has no data gives None, which the backend treats as a failure. The fault code names
the root cause first: a latched gate is a consequence, so it never hides what tripped it.
"""

from __future__ import annotations

from dataclasses import dataclass

MAP_CONTENT_MISMATCH = 'MAP_CONTENT_MISMATCH'
MAP_EVIDENCE_MISSING = 'MAP_EVIDENCE_MISSING'
ALLOWED_MODE = 'explore'
# Latches a new leg may clear (ADR-0049 addendum): one exists only because nobody has asked for motion since boot or
# since a link loss. The Operator's next leg is that request. Any other latch (ESTOP) still needs a local reset.
RESETTABLE_LATCHES = frozenset({'LATCHED:BOOT', 'LATCHED:PERMIT_LOST'})


@dataclass(frozen=True)
class ReadinessLimits:
    tf_max_age_sec: float = 1.0
    max_xy_variance: float = 0.09
    max_yaw_variance: float = 0.05
    odom_max_age_sec: float = 0.5
    gate_max_age_sec: float = 1.5


@dataclass(frozen=True)
class Observations:
    amcl_covariance: tuple[float, float, float] | None = None  # xx, yy, yaw
    tf_age_sec: float | None = None
    emergency_stop: bool | None = None
    mode: str | None = None
    gate_state: str | None = None
    gate_age_sec: float | None = None
    odom_age_sec: float | None = None
    nav2_ready: bool | None = None
    unowned_goal: str | None = None
    map_fault: str | None = MAP_EVIDENCE_MISSING


@dataclass(frozen=True)
class Readiness:
    localized: bool | None = None
    motion_ready: bool | None = None
    fault_code: str | None = None
    unowned_goal: str | None = None
    permit_allowed: bool = False
    goto_refusal: str | None = 'NOT_MOTION_READY'
    # The gate holds a latch that the next GoTo clears just before its goal is sent.
    latch_resettable: bool = False


def _localized(obs: Observations, limits: ReadinessLimits) -> bool | None:
    if obs.amcl_covariance is None:
        return None
    if obs.tf_age_sec is None or obs.tf_age_sec > limits.tf_max_age_sec:
        return False
    xx, yy, yaw = obs.amcl_covariance
    return bool(xx <= limits.max_xy_variance and yy <= limits.max_xy_variance and yaw <= limits.max_yaw_variance)


def _combine(conditions: list[bool | None]) -> bool | None:
    if any(value is None for value in conditions):
        return None
    return all(conditions)


def _fault(obs: Observations, gate: str | None, odom_fresh: bool, tf_fresh: bool) -> str | None:
    if obs.emergency_stop:
        return 'ESTOP_ENGAGED'
    if obs.unowned_goal is not None:
        return obs.unowned_goal
    if obs.map_fault is not None:
        return obs.map_fault
    if gate == 'DISABLED':
        return 'MOTION_GATE_DISABLED'
    if not odom_fresh:
        return 'STM32_LINK_STALE'
    if obs.nav2_ready is not True:
        return 'NAV2_UNAVAILABLE'
    if not tf_fresh:
        return 'TF_STALE'
    if gate is not None and gate.startswith('LATCHED') and gate not in RESETTABLE_LATCHES:
        return 'MOTION_GATE_LATCHED'
    return None


def evaluate(obs: Observations, limits: ReadinessLimits) -> Readiness:
    localized = _localized(obs, limits)
    gate = obs.gate_state if obs.gate_age_sec is not None and obs.gate_age_sec <= limits.gate_max_age_sec else None
    odom_fresh = obs.odom_age_sec is not None and obs.odom_age_sec <= limits.odom_max_age_sec
    tf_fresh = obs.tf_age_sec is not None and obs.tf_age_sec <= limits.tf_max_age_sec
    motion_ready = _combine([
        None if obs.emergency_stop is None else not obs.emergency_stop,
        None if obs.mode is None else obs.mode == ALLOWED_MODE,
        None if gate is None else gate == 'OPEN' or gate in RESETTABLE_LATCHES,
        True if odom_fresh else None,
        obs.nav2_ready,
        obs.unowned_goal is None,
        None if obs.map_fault == MAP_EVIDENCE_MISSING else obs.map_fault is None,
    ])
    fault = _fault(obs, gate, odom_fresh, tf_fresh)
    if obs.map_fault is not None:
        refusal = 'MAP_MISMATCH'
    elif localized is not True:
        refusal = 'NOT_LOCALIZED'
    elif motion_ready is not True:
        refusal = fault or 'NOT_MOTION_READY'
    else:
        refusal = None
    # Missing map evidence refuses new goals above. It must not stop a robot already moving (ADR-0049, Decision 1).
    permit_allowed = odom_fresh and obs.unowned_goal is None and obs.map_fault != MAP_CONTENT_MISMATCH
    return Readiness(localized, motion_ready, fault, obs.unowned_goal, permit_allowed, refusal,
                     latch_resettable=gate in RESETTABLE_LATCHES)


def covariance_too_large(obs: Observations, limits: ReadinessLimits) -> bool:
    """AMCL has a pose but is not sure enough of it (TF problems are not something an AMCL update fixes)."""
    if obs.amcl_covariance is None:
        return False
    xx, yy, yaw = obs.amcl_covariance
    return xx > limits.max_xy_variance or yy > limits.max_xy_variance or yaw > limits.max_yaw_variance


class LocalizationNudge:
    """When to ask AMCL for a no-motion update (std_srvs/Empty request_nomotion_update).

    AMCL updates only after the robot moved update_min_d / update_min_a, so a robot that stopped at a POI keeps the
    covariance it arrived with and every next leg is refused NOT_LOCALIZED. khu1 corridor 5/12/2026: 1.57 m2 along the
    corridor on arrival at A1, 0.18 m2 after a few more scans there. Only while stopped (no goal active), at most every
    period_sec, and at most max_per_stop times until the robot drives again or is localized: repeated updates on the
    same scan add no information, so a place that cannot pin the pose stays NOT_LOCALIZED (set the pose by hand)."""

    def __init__(self, period_sec: float = 1.0, max_per_stop: int = 10):
        self.period_sec = period_sec
        self.max_per_stop = max_per_stop
        self.count = 0
        self._last: float | None = None

    def due(self, now: float, too_uncertain: bool, goal_active: bool) -> bool:
        if not too_uncertain or goal_active:
            self.count = 0
            return False
        if self.count >= self.max_per_stop or (self._last is not None and now - self._last < self.period_sec):
            return False
        self.count += 1
        self._last = now
        return True
