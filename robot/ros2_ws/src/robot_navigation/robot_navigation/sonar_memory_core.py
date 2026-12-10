"""Blind-zone memory for the sonar guard (pure Python, no ROS).

Why it exists (robot/docs/sonar-perception.md section 4): an SR04T on a chassis corner
is blind closer than 0.20 m, and the firmware reports that exactly like "no echo". A
guard that only reads the latest echo (collision_monitor's Range source) therefore
loses an object in the last 0.2 m before the corner reaches it and lets the robot
drive on. Holding the last echo in the sensor frame does not help: that obstacle moves
with the robot and is never reached (offline sim 23/11: 0.09 m/s into the object).

So, per sonar: when a confirmed near echo (closer than ``hold_trigger``) is followed
by "no echo" while that echo's spot is still in front of the sonar (it got too close,
it did not leave the beam because the robot turned away), the arc of that last near
echo is HELD in the odom frame, where it stays put while the robot moves. Released only
on evidence:
- the same sonar, pointing at the held arc again (some held point within the same
  fov/2 + ``beam_margin`` window as when it was held; a single centre point is too
  touchy at 0.1 m, where a few cm sideways is 30 deg), reports a valid echo at least
  ``blind_clear_range`` long. An SR04T reports the first echo after its blanking time,
  so a long clean echo is taken as "nothing in front of it". That is an ASSUMPTION
  about the sensor, to be measured on the robot (sonar-perception.md section 8); 0
  disables it. A long echo seen while pointing elsewhere proves nothing (offline sim
  23/11: released during a recovery Spin, the robot then drove into the object);
- another sonar's valid echo passes through held points at a longer range, outside
  its own blind zone (those points only);
- the robot moved ``forget_radius`` away, a held point lies inside the real footprint
  (the body cannot share space with an object: localisation error), or the optional
  ``max_age`` (0 = never).
"No echo" never releases anything: it may be an object in the blind zone.

A near echo is confirmed when two measurements agree within ``confirm_range``
(single spurious echoes are not held). Repeated values are not new measurements:
the firmware re-measures each sonar every 0.29-0.42 s, with no counter on the wire,
and stm32_bridge republishes the last value with every FB frame (~40 Hz,
``sonar_publish_mode:=every_frame``) or only on a change plus a 0.2 s heartbeat
(``on_change``, what the sonar guard launch uses). A value is new when it changes; a
value unchanged for ``repeat_confirm`` (over one firmware cycle) has been measured
twice. That is checked on every repeat AND when the value changes: on the heartbeat
stream a repeat comes only at 0.2, 0.4, 0.6 s, and a value lost at 0.58 s (two equal
measurements 0.29 s apart, then an object in the blind zone) would otherwise never
count as confirmed.
"""

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

import yaml

Point = Tuple[float, float]
Pose = Tuple[float, float, float]   # x, y, yaw of the sensor (or robot) in odom


@dataclass
class MemoryConfig:
    hold_trigger: float = 0.40       # a confirmed echo closer than this arms the hold
    confirm_range: float = 0.10      # two near echoes this close in range confirm
    confirm_window: float = 1.0      # ... and this close in time (s)
    # 0 = off. On this robot the sonars are tilted down and always hear the floor (0.46-0.93 m,
    # robot 23-25/11/2026), so a long echo is not proof of a clear beam: a box inside the 0.2 m
    # blanking makes the SR04T report the floor behind it.
    blind_clear_range: float = 0.0   # the sonar's own echo this long releases its hold
    floor_jump: float = 0.15         # a confirmed near echo followed by one this much longer = blind zone
    # A hold that formed while the robot stood still came from something that came into the blind
    # zone: a pet that walks on, or a bag a visitor put down beside the parked robot. Nothing can
    # tell the two apart, so by default it is kept (0 = never let go).
    still_hold_timeout: float = 0.0
    still_move: float = 0.03         # "stood still": the sonar moved less than this (m) ...
    still_turn: float = math.radians(2.0)   # ... and turned less than this
    # A lost near echo is held only if odometry puts the object inside the blind zone now (closer
    # than this to the sonar). Farther, the object left the beam (the robot drove past it, or it
    # was taken away): the floor behind it is then the truth, nothing is held.
    blind_hold: float = 0.25
    clear_margin: float = 0.05       # another beam clears points this much short of its echo
    beam_margin: float = math.radians(10.0)   # "still in front": within fov/2 + this
    arc_step: float = math.radians(2.0)
    repeat_confirm: float = 0.45
    forget_radius: float = 1.5
    max_age: float = 0.0             # 0 = never
    half_length: float = 0.4010999755
    half_width: float = 0.2814


@dataclass
class _Near:
    rng: float
    pose: Pose
    fov: float
    t: float
    confirmed: bool = False


@dataclass
class _Sensor:
    key: int = -2
    t_first: float = 0.0
    repeat_seen: bool = False
    near: Optional[_Near] = None
    held: List[Point] = field(default_factory=list)
    held_center: Optional[Point] = None
    held_since: float = 0.0
    held_still: bool = False


@dataclass
class SonarMemory:
    config: MemoryConfig = field(default_factory=MemoryConfig)

    def __post_init__(self):
        self._s: Dict[str, _Sensor] = {}
        self.holds = 0
        self.releases = 0

    # -- input ---------------------------------------------------------------
    def needs_pose(self, sensor: str, rng: float, min_range: float) -> bool:
        """Is this a new value, i.e. will observe() use the sensor pose?"""
        valid = math.isfinite(rng) and min_range <= rng
        s = self._s.get(sensor)
        return s is None or s.key != (int(round(rng * 1000)) if valid else -1)

    def observe(self, sensor: str, t: float, rng: float, min_range: float,
                fov: float, pose: Optional[Pose]) -> Optional[str]:
        """One Range message; returns a log line when a hold starts or ends."""
        c = self.config
        s = self._s.setdefault(sensor, _Sensor())
        valid = math.isfinite(rng) and min_range <= rng
        key = int(round(rng * 1000)) if valid else -1
        if key == s.key:
            if (valid and not s.repeat_seen and t - s.t_first >= c.repeat_confirm
                    and s.near is not None):
                s.repeat_seen = True
                s.near.confirmed = True
            return None
        # The old value stood until this frame: on the on_change stream this is the only
        # frame that can show it lasted repeat_confirm (see the module docstring).
        if (s.key >= 0 and not s.repeat_seen and t - s.t_first >= c.repeat_confirm
                and s.near is not None):
            s.near.confirmed = True
        s.key, s.t_first, s.repeat_seen = key, t, False
        if not valid:
            n = s.near
            s.near = None
            if n is None or not n.confirmed or t - n.t > c.confirm_window or s.held:
                return None
            center = self._arc(n.pose, n.rng, 0.0)[0]
            if pose is not None:
                d, bearing = _polar(pose, center)
                if abs(bearing) > n.fov / 2 + c.beam_margin or d >= c.blind_hold:
                    return None          # it left the beam (turn, driving past), not too close
            s.held, s.held_center, s.held_since = self._arc(n.pose, n.rng, n.fov), center, t
            s.held_still = self._stood_still(n.pose, pose)
            self.holds += 1
            return f'{sensor}: echo lost {n.rng:.2f} m out, holding that arc in odom (blind zone)'
        if pose is None:
            return None
        n = s.near
        if (c.floor_jump > 0.0 and n is not None and n.confirmed and not s.held
                and rng >= n.rng + c.floor_jump and t - n.t <= c.confirm_window):
            # The jump to the floor band right after a confirmed near echo, with that echo still in
            # the beam: the object came inside the blanking, the floor is the next echo.
            center = self._arc(n.pose, n.rng, 0.0)[0]
            d, bearing = _polar(pose, center)
            if abs(bearing) <= n.fov / 2 + c.beam_margin and d < c.blind_hold:
                s.near = None
                s.held, s.held_center, s.held_since = self._arc(n.pose, n.rng, n.fov), center, t
                s.held_still = self._stood_still(n.pose, pose)
                self.holds += 1
                return f'{sensor}: near echo {n.rng:.2f} m jumped to {rng:.2f} m (floor), holding that arc (blind zone)'
        event = None
        self._see_through(sensor, pose, rng, min_range, fov)
        if (s.held and c.blind_clear_range > 0.0 and rng >= c.blind_clear_range
                and any(abs(_polar(pose, p)[1]) <= fov / 2 + c.beam_margin for p in s.held)):
            s.held, s.held_center = [], None
            self.releases += 1
            event = f'{sensor}: hold released (clear echo at {rng:.2f} m)'
        if rng < c.hold_trigger:
            prev = s.near
            recent = prev is not None and t - prev.t <= c.confirm_window
            agrees = recent and abs(prev.rng - rng) <= c.confirm_range
            s.near = _Near(rng, pose, fov, t, agrees or (recent and prev.confirmed))
        else:
            s.near = None
        return event

    def _see_through(self, sensor: str, pose: Pose, rng: float, min_range: float, fov: float):
        """A valid echo at rng: held points of OTHER sonars that it passes are gone."""
        sx, sy, syaw = pose
        for name, other in self._s.items():
            if name == sensor or not other.held:
                continue
            keep = []
            for x, y in other.held:
                d, bearing = _polar(pose, (x, y))
                if abs(bearing) <= fov / 2 and min_range <= d <= rng - self.config.clear_margin:
                    continue
                keep.append((x, y))
            if not keep:
                self.releases += 1
                other.held_center = None
            other.held = keep

    def _stood_still(self, before: Pose, now: Optional[Pose]) -> bool:
        if now is None:
            return False
        c = self.config
        return (math.hypot(now[0] - before[0], now[1] - before[1]) < c.still_move
                and abs(_wrap(now[2] - before[2])) < c.still_turn)

    def _arc(self, pose: Pose, rng: float, fov: float) -> List[Point]:
        sx, sy, syaw = pose
        n = max(1, int(round(fov / self.config.arc_step)))
        return [(sx + rng * math.cos(syaw - fov / 2 + fov * k / n),
                 sy + rng * math.sin(syaw - fov / 2 + fov * k / n)) for k in range(n + 1)]

    # -- output --------------------------------------------------------------
    def points(self, t: float, robot: Optional[Pose]) -> List[Point]:
        c = self.config
        out: List[Point] = []
        for s in self._s.values():
            if not s.held:
                continue
            if ((c.max_age > 0.0 and t - s.held_since > c.max_age) or
                    (s.held_still and c.still_hold_timeout > 0.0 and t - s.held_since > c.still_hold_timeout)):
                s.held, s.held_center = [], None
                self.releases += 1
                continue
            keep = []
            for x, y in s.held:
                if robot is not None:
                    dx, dy = x - robot[0], y - robot[1]
                    if math.hypot(dx, dy) > c.forget_radius:
                        continue
                    co, si = math.cos(robot[2]), math.sin(robot[2])
                    if (abs(co * dx + si * dy) < c.half_length
                            and abs(-si * dx + co * dy) < c.half_width):
                        continue
                keep.append((x, y))
            s.held = keep
            if not keep:
                s.held_center = None
            out += keep
        return out

    def arc(self, pose: Pose, rng: float, fov: float) -> List[Point]:
        return self._arc(pose, rng, fov)

    def forget_near(self, sensor: str) -> None:
        """The near echo just seen is something the LiDAR sees too: do not track it."""
        s = self._s.get(sensor)
        if s is not None:
            s.near = None

    def held_sensors(self) -> List[str]:
        return sorted(name for name, s in self._s.items() if s.held)


def path_turn(points: Sequence[Point], ahead: float = 1.0, min_turn: float = math.radians(30.0),
              settle: float = 0.10) -> int:
    """+1 (left) / -1 (right) when the path, from its start, changes heading by more than min_turn
    within `ahead` m, else 0.

    RPP's received_global_plan starts at the robot (odom frame), so this says which front corner is
    about to swing into what its sonar sees: an object beside a straight path is safe, the same
    object on the inside of a turn is not."""
    h0, walked = None, 0.0
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        step = math.hypot(x1 - x0, y1 - y0)
        if step < 1e-6:
            continue
        walked += step
        h = math.atan2(y1 - y0, x1 - x0)
        if h0 is None:
            if walked >= settle:
                h0 = h
            continue
        turn = _wrap(h - h0)
        if abs(turn) > min_turn:
            return 1 if turn > 0.0 else -1
        if walked >= ahead:
            break
    return 0


def silent_topics(last_seen: Dict[str, float], now: float, timeout: float) -> List[str]:
    """The topics without a message for longer than timeout (last_seen: topic -> receive time).

    collision_monitor reads only sonar_memory's cloud, which keeps coming (empty) when the sonars
    stop, so it cannot tell that the sonars are gone: this is what says so (offline 29/11,
    `silent`: the guard went quietly off). stm32_bridge republishes every sonar, a dead one
    included, at least every 0.2 s (on_change heartbeat) while FB frames arrive."""
    return sorted(k for k, t in last_seen.items() if now - t > timeout)


def reach_side(v: float, w: float, plan_side: int, turn_min_angular: float = 0.15,
               turn_max_radius: float = 1.0, min_forward: float = 0.02) -> int:
    """Which front corner gets the corner reach for the command (v, w): +1 front-left, -1
    front-right, 0 none (the padded footprint only).

    A corner SR04T looks out along its corner's diagonal (sensors.xacro: 45 deg, ~10 deg off the
    radius from the centre), so whatever it can measure (0.20 m and more) lies farther from the
    centre than any part of the padded body (the plain approach check is then exact):
    - turning on the spot (|v| < min_forward), and when stopped or reversing: the body sweeps the
      circle through its corners and reaches none of it (on the robot 25/11/2026, the reach on all
      four corners stopped the first turn of a goal for a low thing 0.22 m out of a front sonar,
      0.68 m from the centre, outside the 0.56 m swept circle);
    - a forward arc: only the INNER front corner moves towards what its sonar sees. The outer
      front corner and both rear corners move across or away from their diagonals.
    On a forward arc tighter than turn_max_radius, the command's side; driving straight (or a wide
    curve) towards a turn RPP's plan has within plan_ahead, the plan's side (plan_side)."""
    if v < min_forward:
        return 0
    if abs(w) >= turn_min_angular and abs(v / w) < turn_max_radius:
        return 1 if w > 0.0 else -1
    return plan_side


def lidar_explains(sonar: Pose, rng: float, fov: float, lidar: Pose, angle_min: float,
                   angle_increment: float, ranges: Sequence[float], tol: float = 0.05,
                   margin: float = math.radians(10.0)) -> bool:
    """True when the LiDAR has a return inside the sonar's beam no farther than rng + tol from it.

    Both poses in the same (base) frame. The sonar's first echo is then something the LiDAR plane
    (0.47 m) sees as well: a wall, a door post, a person's legs, which Nav2 already plans around
    and RPP checks. A low box in front of a wall echoes first and stays unexplained, and so does a
    low base sticking out of a post (the sonar hears the base, the LiDAR the post behind it): tol
    is the sensors' own noise (~2 cm each), not a margin."""
    lx, ly, lyaw = lidar
    for i, d in enumerate(ranges):
        if not math.isfinite(d) or d <= 0.0:
            continue
        a = lyaw + angle_min + i * angle_increment
        dist, bearing = _polar(sonar, (lx + d * math.cos(a), ly + d * math.sin(a)))
        # the SR04T hears wider than its nominal +-15 deg: look as wide as the hold test does
        if abs(bearing) <= fov / 2 + margin and dist <= rng + tol:
            return True
    return False


def _wrap(a: float) -> float:
    return math.atan2(math.sin(a), math.cos(a))


def _polar(pose: Pose, point: Point) -> Tuple[float, float]:
    """(distance, bearing) of point as seen from pose (x, y, yaw)."""
    dx, dy = point[0] - pose[0], point[1] - pose[1]
    return math.hypot(dx, dy), _wrap(math.atan2(dy, dx) - pose[2])


# -- poses ----------------------------------------------------------------------

def compose(a, b):
    """Pose a * pose b, both (x, y, yaw)."""
    c, s = math.cos(a[2]), math.sin(a[2])
    return a[0] + c * b[0] - s * b[1], a[1] + s * b[0] + c * b[1], a[2] + b[2]


def mount_in_base(static, frame, base):
    """(x, y, yaw) of frame in base through the static tree {child: (parent, pose)}, or None."""
    pose, seen = (0.0, 0.0, 0.0), set()
    while frame != base:
        if frame not in static or frame in seen:
            return None
        seen.add(frame)
        parent, p = static[frame]
        pose = compose(p, pose)
        frame = parent
    return pose


def pose_at(history, t, max_gap=0.25):
    """The odom pose closest to time t from [(t, x, y, yaw)], if one is within max_gap."""
    best = min(history, key=lambda h: abs(h[0] - t), default=None)
    return best[1:] if best is not None and abs(best[0] - t) <= max_gap else None


# -- padded footprint for collision_monitor's approach polygon -----------------

def parse_footprint(text: str) -> List[Point]:
    """'[[x, y], ...]' (the Nav2 footprint string) -> [(x, y), ...]; >= 3 points."""
    pts = yaml.safe_load(text)
    if (not isinstance(pts, list) or len(pts) < 3
            or any(not isinstance(p, list) or len(p) != 2 for p in pts)):
        raise ValueError(f'not a footprint polygon: {text!r}')
    out = [(float(x), float(y)) for x, y in pts]
    if any(not (math.isfinite(x) and math.isfinite(y)) for x, y in out):
        raise ValueError(f'footprint has a non-finite point: {text!r}')
    return out


def pad_footprint(points: Sequence[Point], padding: float) -> List[Point]:
    """nav2_costmap_2d::padFootprint: every vertex moves |padding| out on each axis."""
    def sign0(v: float) -> float:
        return 1.0 if v > 0.0 else (-1.0 if v < 0.0 else 0.0)
    return [(x + sign0(x) * padding, y + sign0(y) * padding) for x, y in points]


ALL_CORNERS = ((1, -1), (1, 1), (-1, 1), (-1, -1))   # (x sign, y sign) CCW: FR, FL, RL, RR


def corner_footprint(points: Sequence[Point], padding: float, reach: float,
                     corners: Sequence[Tuple[int, int]] = ALL_CORNERS,
                     inset: float = 0.05) -> List[Point]:
    """The footprint padded by `padding`, with a point `reach` m out of each of `corners` (signs
    as in ALL_CORNERS) along the corner's diagonal, where the SR04T look (sensors.xacro: 45 deg out
    of the four corners). The other corners keep the plain padding.

    collision_monitor's approach polygon then stops the robot while a corner object is still about
    `reach` from the sonar, outside its 0.2 m blind zone, so the sonar still sees it and the robot
    moves on once it is gone. The sides keep `padding`, so passing beside a low object does not
    stop the robot. reach <= 0 or no corners: plain padding (nav2 padFootprint)."""
    if reach <= 0.0 or not corners:
        return pad_footprint(points, padding)
    hl, hw = half_extents(points)
    d = reach / math.sqrt(2.0)
    out: List[Point] = []
    for sx, sy in ALL_CORNERS:
        x_edge, y_edge = sx * (hl + padding), sy * (hw + padding)
        if (sx, sy) not in corners:
            out.append((x_edge, y_edge))
            continue
        tip = (sx * (hl + d), sy * (hw + d))
        if sx * sy > 0:      # FL, RR: arrive along the x edge, leave along the y edge
            out += [(x_edge, sy * (hw - inset)), tip, (sx * (hl - inset), y_edge)]
        else:                # FR, RL: arrive along the y edge, leave along the x edge
            out += [(sx * (hl - inset), y_edge), tip, (x_edge, sy * (hw - inset))]
    return out


def half_extents(points: Sequence[Point]) -> Tuple[float, float]:
    """Half length / width of the footprint's bounding box (the body test above)."""
    return max(abs(x) for x, _ in points), max(abs(y) for _, y in points)
