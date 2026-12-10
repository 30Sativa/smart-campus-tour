"""Unit tests for robot_navigation.sonar_memory_core (pure Python, no ROS)."""

import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from robot_navigation.sonar_memory_core import (  # noqa: E402
    MemoryConfig, SonarMemory, compose, corner_footprint, half_extents, lidar_explains, mount_in_base,
    pad_footprint, parse_footprint, path_turn, pose_at, reach_side, silent_topics)

FOV, MIN = 0.52, 0.20
FL = (0.3885, 0.2683, math.radians(45))       # sonar1 with the robot at the odom origin
ROBOT = (0.0, 0.0, 0.0)
NAN = float('nan')
# A sonar mounted level, which hears no floor: the semantics before the robot showed the tilted
# sonars always hear it (23-25/11/2026). The defaults are for the tilted mount.
LEVEL = MemoryConfig(blind_clear_range=0.60, floor_jump=0.0)


def ahead(d, pose=FL):
    """The sonar pose moved d metres along its own axis."""
    return (pose[0] + d * math.cos(pose[2]), pose[1] + d * math.sin(pose[2]), pose[2])


def obs(m, t, rng, pose=FL, sensor='s1'):
    return m.observe(sensor, t, rng, MIN, FOV, pose)


def approach_and_lose(m, sensor='s1', pose=FL):
    """An object 0.30 m out, seen twice while closing in, then lost in the blind zone."""
    obs(m, 0.0, 0.30, pose, sensor)
    obs(m, 0.35, 0.26, ahead(0.04, pose), sensor)
    return obs(m, 0.70, NAN, ahead(0.10, pose), sensor)


def test_nothing_is_held_while_echoes_are_live():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.26)
    assert m.points(0.5, ROBOT) == []


def test_a_confirmed_near_echo_then_no_echo_is_held_in_odom():
    m = SonarMemory()
    event = approach_and_lose(m)
    assert 'holding' in event
    pts = m.points(1.0, ROBOT)
    assert len(pts) == 16                      # the 0.52 rad arc, 2 deg apart
    # The arc of the LAST near echo (0.26 m from where the sonar was then), not of the
    # first one: points stay where the object was, in odom.
    sx, sy, _ = ahead(0.04)
    assert all(abs(math.hypot(x - sx, y - sy) - 0.26) < 1e-9 for x, y in pts)
    assert m.held_sensors() == ['s1']
    # Repeated "no echo" frames change nothing; it stays held indefinitely.
    obs(m, 0.725, NAN)
    assert len(m.points(600.0, ROBOT)) == 16


def test_a_single_near_echo_is_not_held():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, NAN)
    assert m.points(0.5, ROBOT) == []


def test_two_near_echoes_that_disagree_are_not_held():
    m = SonarMemory()
    obs(m, 0.0, 0.25)
    obs(m, 0.35, 0.38)                         # 0.13 m apart: not the same object
    obs(m, 0.70, NAN)
    assert m.points(0.8, ROBOT) == []


def test_a_value_held_longer_than_one_firmware_cycle_counts_twice():
    # 0.22 m: inside blind_hold, so only the repeat confirmation decides whether it is held
    m = SonarMemory()
    obs(m, 0.0, 0.22)
    obs(m, 0.22, 0.22)                         # republished frame: not new
    obs(m, 0.46, 0.22)                         # still the same after a full cycle
    obs(m, 0.80, NAN)
    assert len(m.points(0.9, ROBOT)) == 16


def test_a_repeat_on_the_on_change_heartbeat_stream_still_counts_twice():
    """stm32_bridge sonar_publish_mode:=on_change: a static 0.22 m comes again only
    every 0.2 s. Re-measured unchanged at 0.29 s, lost at 0.58 s (blind zone), before
    the 0.6 s heartbeat: as on the 40 Hz stream, that is two measurements, held."""
    frames = SonarMemory()
    for k in range(24):                        # every_frame: 0.000 .. 0.575 s
        obs(frames, k * 0.025, 0.22)
    obs(frames, 0.58, NAN)
    heartbeat = SonarMemory()
    for t in (0.0, 0.2, 0.4):
        obs(heartbeat, t, 0.22)
    obs(heartbeat, 0.58, NAN)
    assert len(frames.points(0.6, ROBOT)) == len(heartbeat.points(0.6, ROBOT)) == 16


def test_one_measurement_on_the_heartbeat_stream_is_still_not_held():
    m = SonarMemory()
    for t in (0.0, 0.2, 0.4):                 # one measurement and its two heartbeats
        obs(m, t, 0.30)
    obs(m, 0.42, NAN)                          # the next measurement, 0.42 s later
    assert m.points(0.5, ROBOT) == []


def test_a_stale_near_echo_does_not_arm_the_hold():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.28)
    obs(m, 2.0, NAN)                           # lost 1.65 s later: not "just now"
    assert m.points(2.1, ROBOT) == []


def test_a_far_echo_ends_the_near_track():
    m = SonarMemory(LEVEL)
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.28)
    obs(m, 0.70, 0.90)
    obs(m, 1.05, NAN)
    assert m.points(1.1, ROBOT) == []


def test_only_a_long_clear_echo_from_the_same_sonar_releases_it():
    m = SonarMemory(LEVEL)
    approach_and_lose(m)
    stopped = ahead(0.12)
    assert obs(m, 1.0, 0.45, stopped) is None       # 0.45 m: not proof the blind zone is free
    assert len(m.points(1.1, ROBOT)) == 16
    event = obs(m, 1.4, 1.90, stopped)              # a long clean echo
    assert 'released' in event
    assert m.points(1.5, ROBOT) == []


def test_blind_clear_range_zero_never_releases_on_the_sonar_itself():
    m = SonarMemory(MemoryConfig(blind_clear_range=0.0))
    approach_and_lose(m)
    obs(m, 1.4, 1.90, ahead(0.12))
    assert len(m.points(1.5, ROBOT)) == 16


def test_another_sonar_sees_through_held_points_outside_its_blind_zone():
    m = SonarMemory()
    approach_and_lose(m)
    px, py = m.points(1.0, ROBOT)[8]           # the middle of the held arc
    # Right next to the points: inside the other sonar's blind zone, it cannot tell.
    m.observe('s2', 1.1, 1.0, MIN, FOV, (px - 0.1, py, 0.0))
    assert len(m.points(1.2, ROBOT)) == 16
    # 0.6 m back and looking through them at 1.0 m: the beam (+-0.16 m there) covers
    # the whole 0.13 m arc, so the hold is gone.
    m.observe('s2', 1.5, 1.01, MIN, FOV, (px - 0.6, py, 0.0))
    assert m.points(1.6, ROBOT) == []
    assert m.held_sensors() == []


def test_held_points_far_from_the_robot_or_inside_the_body_are_dropped():
    m = SonarMemory()
    approach_and_lose(m)
    assert m.points(1.0, (5.0, 0.0, 0.0)) == []
    m2 = SonarMemory()
    approach_and_lose(m2)
    px, py = m2.points(1.0, ROBOT)[0]
    assert len(m2.points(1.1, (px, py, 0.0))) < 16   # robot centred on part of the arc


def test_max_age_is_off_by_default_and_works_when_set():
    m = SonarMemory(MemoryConfig(max_age=5.0))
    approach_and_lose(m)
    assert m.points(4.0, ROBOT)
    assert m.points(6.0, ROBOT) == []


def test_sonars_are_independent_and_no_pose_is_harmless():
    m = SonarMemory()
    approach_and_lose(m, 's1')
    obs(m, 0.8, NAN, sensor='s3')
    assert obs(m, 0.9, 0.30, pose=None, sensor='s3') is None   # no TF yet
    assert m.held_sensors() == ['s1']


def test_needs_pose_only_for_new_values():
    m = SonarMemory()
    assert m.needs_pose('s1', 0.40, MIN)
    obs(m, 0.0, 0.40)
    assert not m.needs_pose('s1', 0.40, MIN)
    assert m.needs_pose('s1', 0.41, MIN)
    assert m.needs_pose('s1', NAN, MIN)              # valid -> no echo is a change too
    obs(m, 0.1, NAN)
    assert not m.needs_pose('s1', NAN, MIN)
    assert not m.needs_pose('s1', 0.15, MIN)         # below min_range = the same "no echo"
    assert m.needs_pose('s2', 0.40, MIN)


def turned(deg, pose=FL):
    return (pose[0], pose[1], pose[2] + math.radians(deg))


def test_an_echo_lost_because_the_robot_turned_away_is_not_held():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.29)
    assert obs(m, 0.70, NAN, turned(60)) is None    # the spot is now 60 deg off the beam
    assert m.points(0.8, ROBOT) == []


def test_an_echo_lost_while_backing_away_is_not_held():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.32)
    assert obs(m, 0.70, NAN, ahead(-0.30)) is None  # 0.62 m from the spot: not "too close"
    assert m.points(0.8, ROBOT) == []


def test_a_long_echo_while_pointing_elsewhere_does_not_release():
    # Offline sim 23/11: a recovery Spin swung the sonar past a wall 0.6 m away, the hold
    # was dropped, and the robot then drove into the object sitting in the blind zone.
    m = SonarMemory(LEVEL)
    approach_and_lose(m)
    spun = turned(70, ahead(0.12))
    assert obs(m, 1.0, 0.95, spun) is None
    assert len(m.points(1.1, ROBOT)) == 16
    event = obs(m, 1.5, 1.90, ahead(0.12))          # looking at the spot again, long echo
    assert 'released' in event
    assert m.points(1.6, ROBOT) == []


def test_footprint_parse_and_pad_match_nav2():
    fp = parse_footprint('[[0.4010999755, 0.281449967], [-0.4010999755, 0.281449967], '
                         '[-0.4010999755, -0.281350021], [0.4010999755, -0.281350021]]')
    padded = pad_footprint(fp, 0.05)
    assert padded[0] == pytest.approx((0.4510999755, 0.331449967))
    assert padded[2] == pytest.approx((-0.4510999755, -0.331350021))
    assert half_extents(fp) == pytest.approx((0.4010999755, 0.281449967))
    for bad in ('[]', '[[0, 0], [1, 1]]', '[[0, 0], [1], [1, 1]]', 'x', '[[0, .nan], [1, 0], [0, 1]]'):
        with pytest.raises(ValueError):
            parse_footprint(bad)


def test_sonar_mount_through_the_static_tree_and_odom_pose():
    static = {'base_link': ('base_footprint', (0.0, 0.0, 0.0)),
              'sonar1_link': ('base_link', (0.3885, 0.2683, math.radians(45))),
              'loop_a': ('loop_b', (0, 0, 0)), 'loop_b': ('loop_a', (0, 0, 0))}
    mount = mount_in_base(static, 'sonar1_link', 'base_footprint')
    assert mount == pytest.approx(FL)
    assert mount_in_base(static, 'sonar9_link', 'base_footprint') is None
    assert mount_in_base(static, 'loop_a', 'base_footprint') is None
    robot = (2.0, 1.0, math.pi / 2)
    x, y, yaw = compose(robot, mount)
    assert (x, y) == pytest.approx((2.0 - 0.2683, 1.0 + 0.3885))
    assert yaw == pytest.approx(math.pi / 2 + math.radians(45))
    hist = [(10.0, 0, 0, 0), (10.1, 1, 0, 0), (10.2, 2, 0, 0)]
    assert pose_at(hist, 10.12) == (1, 0, 0)
    assert pose_at(hist, 11.0) is None
    assert pose_at([], 10.0) is None


def test_released_after_creeping_on_a_curve_once_the_object_is_gone():
    # Offline sim 23/11: the robot crept on in the turn after the hold, so the held spot
    # ended ~17 deg off the beam axis; a strict +-15 deg check kept it held for 50 s.
    m = SonarMemory(LEVEL)
    approach_and_lose(m)
    stopped = turned(17, ahead(0.12))
    event = obs(m, 1.0, 1.89, stopped)
    assert 'released' in event
    assert m.points(1.1, ROBOT) == []


# -- tilted mount (the defaults): the floor is always the next echo -------------------------------

def approach_then_floor(m, floor=0.64, pose=FL):
    """An object 0.30 m out, seen twice while closing in, then the floor once it is in the blind zone."""
    obs(m, 0.0, 0.30, pose)
    obs(m, 0.35, 0.26, ahead(0.04, pose))
    return obs(m, 0.70, floor, ahead(0.10, pose))


def test_floor_right_after_a_confirmed_near_echo_holds_the_blind_zone():
    # Robot 25/11/2026: a box came within 0.14 m of s2 and s2 read 0.72-0.88 m, the floor.
    m = SonarMemory()
    event = approach_then_floor(m)
    assert 'jumped' in event and 'holding' in event
    assert len(m.points(0.8, ROBOT)) == 16


def test_the_floor_does_not_release_the_hold():
    m = SonarMemory()
    approach_then_floor(m)
    for k, floor in enumerate((0.61, 0.72, 0.58, 0.93)):
        assert obs(m, 1.0 + 0.35 * k, floor, ahead(0.12)) is None
    assert len(m.points(2.5, ROBOT)) == 16


def test_floor_echoes_alone_hold_nothing():
    m = SonarMemory()
    for k, floor in enumerate((0.60, 0.48, 0.77, 0.55, 0.64)):
        obs(m, 0.35 * k, floor)
    assert m.points(2.0, ROBOT) == []


def test_one_near_echo_then_the_floor_holds_nothing():
    m = SonarMemory()
    obs(m, 0.0, 0.30)                                # a single echo is not confirmed
    obs(m, 0.35, 0.64, ahead(0.04))
    assert m.points(0.4, ROBOT) == []


def test_the_floor_after_the_object_left_the_beam_holds_nothing():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.26, ahead(0.04))
    obs(m, 0.70, 0.64, turned(70, ahead(0.06)))      # the robot turned away: it left the beam
    assert m.points(0.8, ROBOT) == []


def test_a_hold_formed_while_standing_still_is_kept_by_default():
    # Something came to 0.22 m of the parked robot and into the blind zone: a pet that walks on, or a
    # bag a visitor put down. The sonar cannot tell them apart, so the hold stays (the robot waits).
    m = SonarMemory()
    obs(m, 0.0, 0.26)
    obs(m, 0.35, 0.22)
    assert 'holding' in obs(m, 0.70, 0.64)            # same pose all along
    assert len(m.points(60.0, ROBOT)) == 16
    timed = SonarMemory(MemoryConfig(still_hold_timeout=5.0))   # opt-in, not the default
    obs(timed, 0.0, 0.26)
    obs(timed, 0.35, 0.22)
    obs(timed, 0.70, 0.64)
    assert len(timed.points(5.0, ROBOT)) == 16 and timed.points(5.8, ROBOT) == []
    moving = SonarMemory(MemoryConfig(still_hold_timeout=5.0))
    approach_then_floor(moving)                        # formed while moving: never timed out
    assert len(moving.points(30.0, ROBOT)) == 16


CAD = [(0.4011, 0.2814), (-0.4011, 0.2814), (-0.4011, -0.2814), (0.4011, -0.2814)]


def _inside(poly, p):
    """Ray casting, as collision_monitor's Polygon::isPointInside."""
    x, y, res, j = p[0], p[1], False, len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            res = not res
        j = i
    return res


def test_corner_footprint_reaches_out_only_along_the_corner_diagonals():
    poly = corner_footprint(CAD, 0.05, 0.25)
    assert len(poly) == 12
    tip = 0.25 / math.sqrt(2)
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        assert (sx * (0.4011 + tip), sy * (0.2814 + tip)) in [pytest.approx(v) for v in poly]
    # along sonar1's axis: inside at 0.22 m, outside at 0.30 m (the sonar sees 0.20 m and more)
    assert _inside(poly, ahead(0.22)[:2]) and not _inside(poly, ahead(0.30)[:2])
    # beside the middle of a side or ahead of the middle of the front: only the 0.05 m padding
    assert _inside(poly, (0.0, 0.2814 + 0.04)) and not _inside(poly, (0.0, 0.2814 + 0.10))
    assert _inside(poly, (0.4011 + 0.04, 0.0)) and not _inside(poly, (0.4011 + 0.10, 0.0))
    # a box 0.20 m beside the side, abreast of the front sonar: not inside
    assert not _inside(poly, (0.45, 0.2814 + 0.20))
    assert corner_footprint(CAD, 0.05, 0.0) == pad_footprint(CAD, 0.05)


LIDAR = (-0.0014, 0.0, 0.0)


def scan_with(points, n=720):
    """A 360 deg scan (from LIDAR) with returns at the given base-frame points, nothing else."""
    inc = 2 * math.pi / n
    ranges = [math.inf] * n
    for x, y in points:
        a = math.atan2(y - LIDAR[1], x - LIDAR[0])
        i = int(round((a + math.pi) / inc)) % n
        ranges[i] = math.hypot(x - LIDAR[0], y - LIDAR[1])
    return -math.pi, inc, ranges


def test_an_echo_the_lidar_also_sees_is_explained():
    # a door post on sonar1's axis 0.27 m out: the LiDAR sees it, Nav2 handles it
    post = ahead(0.27)[:2]
    assert lidar_explains(FL, 0.27, FOV, LIDAR, *scan_with([post]))


def test_a_low_box_in_front_of_a_wall_is_not_explained():
    # the sonar hears the box at 0.27 m, the LiDAR plane passes over it to a wall 1.0 m out
    wall = ahead(1.0)[:2]
    assert not lidar_explains(FL, 0.27, FOV, LIDAR, *scan_with([wall]))


def test_a_lidar_return_outside_the_beam_explains_nothing():
    beside = (FL[0] + 0.25, FL[1] - 0.05)            # ~ -11 deg from the heading, 56 deg off the axis
    assert not lidar_explains(FL, 0.27, FOV, LIDAR, *scan_with([beside]))
    assert not lidar_explains(FL, 0.27, FOV, LIDAR, -math.pi, 0.01, [math.nan] * 629)


def test_forget_near_stops_a_wall_echo_from_arming_a_hold():
    m = SonarMemory()
    obs(m, 0.0, 0.30)
    obs(m, 0.35, 0.26, ahead(0.04))
    m.forget_near('s1')                               # the LiDAR explained it: a wall
    assert obs(m, 0.70, 0.64, ahead(0.10)) is None
    assert m.points(0.8, ROBOT) == []


def test_driving_past_a_box_beside_the_path_holds_nothing():
    # The box slid out of the beam towards the side as the robot drove on: by odometry it is still
    # 0.3 m or more from the sonar, so the floor that follows is the truth, not the blind zone.
    m = SonarMemory()
    straight = lambda d: (FL[0] + d, FL[1], FL[2])     # the robot drives along x, sonar at 45 deg
    obs(m, 0.0, 0.32, straight(0.0))
    obs(m, 0.35, 0.29, straight(0.07))
    assert obs(m, 0.70, 0.64, straight(0.30)) is None
    assert m.points(0.8, ROBOT) == []


def test_a_lost_echo_far_from_the_blind_zone_holds_nothing():
    m = SonarMemory()
    obs(m, 0.0, 0.38)
    obs(m, 0.35, 0.36)
    assert obs(m, 0.70, 0.70) is None                 # parked, the object 0.36 m away was taken away
    assert m.points(0.8, ROBOT) == []


def _line(points, step=0.05):
    out = []
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        out += [(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n) for k in range(n)]
    return out + [points[-1]]


def test_the_plan_turning_soon_gives_the_side_of_the_turn():
    assert path_turn(_line([(0, 0), (3, 0)])) == 0                       # straight
    assert path_turn(_line([(0, 0), (0.6, 0), (0.6, 2)])) == 1           # left 90 deg, 0.6 m ahead
    assert path_turn(_line([(0, 0), (0.6, 0), (0.6, -2)])) == -1         # right
    assert path_turn(_line([(0, 0), (1.6, 0), (1.6, 2)])) == 0           # the turn is 1.6 m away
    assert path_turn(_line([(0, 0), (1.0, 0.25)])) == 0                  # a gentle 14 deg line
    assert path_turn([(0, 0)]) == 0 and path_turn([]) == 0


def test_the_corner_reach_is_on_the_inner_front_corner_of_a_forward_arc_only():
    assert reach_side(0.0, -0.45, 0) == 0          # turning on the spot (the first turn of a goal)
    assert reach_side(0.0, 0.45, -1) == 0          # ... even when the plan turns too
    assert reach_side(0.01, 0.40, 1) == 0          # creeping while turning = on the spot
    assert reach_side(0.20, 0.30, 0) == 1          # left arc, R 0.67 m: front-left
    assert reach_side(0.20, -0.30, 0) == -1        # right arc: front-right
    assert reach_side(0.20, 0.10, 0) == 0          # wide curve (R 2 m) and no turn ahead
    assert reach_side(0.20, 0.0, 1) == 1           # straight towards a left turn in the plan
    assert reach_side(0.20, 0.30, -1) == 1         # the command's own arc wins
    assert reach_side(-0.10, 0.30, 1) == 0         # reversing (never autonomous): padding only
    assert reach_side(0.0, 0.0, 1) == 0            # stopped


def test_corner_footprint_can_reach_out_of_one_corner_only():
    poly = corner_footprint(CAD, 0.05, 0.25, ((1, 1),))
    assert len(poly) == 6
    # front-left: as with all four corners
    assert _inside(poly, ahead(0.22)[:2]) and not _inside(poly, ahead(0.30)[:2])
    # front-right and the rear: the plain padded corner
    fr = (0.3884, -0.2684, -math.pi / 4)
    assert not _inside(poly, ahead(0.22, fr)[:2])
    assert (0.4011 + 0.05, -(0.2814 + 0.05)) in [pytest.approx(v) for v in poly]
    assert corner_footprint(CAD, 0.05, 0.25, ()) == pad_footprint(CAD, 0.05)


# sensors.xacro sonar1-4 (x, y, yaw) and the padded body (padding 0.05) of nav2_params_v3.yaml
MOUNTS = {'FL': (0.3885, 0.2683, math.pi / 4), 'FR': (0.3884, -0.2684, -math.pi / 4),
          'RL': (-0.3885, 0.2684, 3 * math.pi / 4), 'RR': (-0.3885, -0.2684, -3 * math.pi / 4)}
PAD_L, PAD_W = 0.4011 + 0.05, 0.2814 + 0.05


def _beam(mount, ranges=(0.20, 0.25, 0.30, 0.35, 0.40), half=math.radians(25.0), n=11):
    # every spot a sonar can put an echo: from its 0.20 m blanking to the 0.40 m live range, as
    # wide as sonar_memory looks for a held echo (fov/2 + beam_margin)
    x, y, yaw = mount
    return [(x + r * math.cos(yaw - half + 2 * half * k / (n - 1)),
             y + r * math.sin(yaw - half + 2 * half * k / (n - 1))) for r in ranges for k in range(n)]


def _swept_clearance(point, v, w, horizon=6.0, dt=0.05):
    # smallest distance (box metric) from the padded body to a fixed point while the robot drives
    # (v, w) from the origin, up to half a turn; <= 0: the body reaches the point
    x = y = th = t = 0.0
    best = float('inf')
    while t < horizon and abs(th) < math.pi:
        dx, dy = point[0] - x, point[1] - y
        c, s = math.cos(th), math.sin(th)
        best = min(best, max(abs(c * dx + s * dy) - PAD_L, abs(-s * dx + c * dy) - PAD_W))
        x, y, th, t = x + v * math.cos(th) * dt, y + v * math.sin(th) * dt, th + w * dt, t + dt
    return best


def test_turning_on_the_spot_never_reaches_what_a_corner_sonar_can_see():
    # why reach_side has no corner reach on the spot: the padded body sweeps the circle through
    # its corners (0.56 m), every echo of a corner sonar is at least 0.64 m from the centre
    body = math.hypot(PAD_L, PAD_W)
    for name, mount in MOUNTS.items():
        assert min(math.hypot(*p) for p in _beam(mount)) > body + 0.08, name


def test_on_a_forward_arc_only_the_inner_front_sonar_sees_what_the_body_reaches():
    for radius in (0.4, 0.5, 0.75, 1.0):
        for side in (1, -1):
            inner = 'FL' if side > 0 else 'FR'
            for name, mount in MOUNTS.items():
                worst = min(_swept_clearance(p, 0.2, side * 0.2 / radius) for p in _beam(mount))
                if name == inner:
                    assert worst < 0.0, (radius, side, name)
                else:
                    assert worst > 0.0, (radius, side, name, worst)
    # straight ahead: no corner sonar sees the lane the body drives through
    for name, mount in MOUNTS.items():
        assert min(_swept_clearance(p, 0.2, 0.0) for p in _beam(mount)) > 0.0, name


def test_a_low_base_sticking_out_of_a_post_is_not_explained():
    # The LiDAR plane sees the post 0.30 m out on sonar1's axis; its base sticks out 8 cm under the
    # plane and the sonar hears that first, at 0.22 m: sonar-only, the guard must see it.
    post = ahead(0.30)[:2]
    assert not lidar_explains(FL, 0.22, FOV, LIDAR, *scan_with([post]))
    assert lidar_explains(FL, 0.28, FOV, LIDAR, *scan_with([post]))      # same surface, noise


def test_a_wall_at_the_beam_edge_still_explains_its_echo():
    # the SR04T heard the wall 18 deg off its axis, wider than the nominal 15 deg
    a = FL[2] + math.radians(18)
    wall = (FL[0] + 0.30 * math.cos(a), FL[1] + 0.30 * math.sin(a))
    assert lidar_explains(FL, 0.30, FOV, LIDAR, *scan_with([wall]))


def test_sonars_without_a_message_are_named():
    seen = {'s1': 10.0, 's2': 9.0, 's3': 7.9, 's4': 10.0}
    assert silent_topics(seen, 10.0, 1.5) == ['s3']
    assert silent_topics(seen, 9.4, 1.5) == []
    assert silent_topics({}, 10.0, 1.5) == []

