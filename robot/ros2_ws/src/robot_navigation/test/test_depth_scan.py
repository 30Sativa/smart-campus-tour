"""depth_scan_core: the scan the camera-mode depth layers clear along, and which points they mark (depth_lidar_filter)."""
import math

import numpy as np
import pytest

from robot_navigation.depth_scan_core import (
    AttachedMarks, BlindWatch, chain, dilate, edge_trim, is_level, low_scan, no_data_share, quat_matrix,
    ray_ends, release_ranges, staying, widen)

# camera_link on the robot: 0.394 m ahead, 0.273 m above the floor, level (tf_static 26/11/2026)
CAM = (np.eye(3), np.array([0.394, 0.0, 0.273]))
RIGHT, LEFT, INC = -math.radians(27.1), math.radians(28.9), math.radians(0.5)


def at(r, deg, z):
    a = math.radians(deg)
    return [0.394 + r * math.cos(a), r * math.sin(a), z]


def bin_of(deg):
    return int(math.floor((math.radians(deg) - RIGHT) / INC))


def scan(points):
    return low_scan(np.asarray(points, float).reshape(-1, 3), CAM, 0.08, 1.2, RIGHT, LEFT, INC, 3.0)


def test_no_depth_data_in_a_bin_is_no_claim():
    # nothing returned at all (covered, blinded, dark patch): every bin NaN, Nav2 clears nothing
    r = scan(np.zeros((0, 3)))
    assert len(r) == 112 and np.isnan(r).all()          # 56 deg in 0.5 deg bins
    # one bin with data, the rest still no claim
    r = scan([at(2.0, 5.2, 2.0)])
    assert np.isnan(np.delete(r, bin_of(5.2))).all()


def test_a_bin_that_returned_nothing_low_is_free_up_to_its_farthest_return():
    # glossy floor (no return) under a wall seen above 1.2 m 2.5 m away: free up to the wall, not beyond
    r = scan([at(2.5, 5.2, 1.5), at(2.0, 5.2, 1.8)])
    assert r[bin_of(5.2)] == pytest.approx(2.5)
    # a floor return counts as data too
    assert scan([at(1.8, 5.2, 0.01)])[bin_of(5.2)] == pytest.approx(1.8)
    # far returns are capped just under range_max, which Nav2 would drop
    assert scan([at(4.5, 5.2, 2.0)])[bin_of(5.2)] == pytest.approx(2.99)


def test_a_low_thing_beyond_range_max_still_clears_up_to_range_max():
    # a corridor's end wall 5 m away is a low thing too; Nav2 would drop a 5 m range and clear nothing
    r = scan([at(5.0, 5.2, 0.5)])
    assert r[bin_of(5.2)] == pytest.approx(2.99)


def test_a_bin_ends_at_the_nearest_low_point_even_with_far_returns_behind():
    box, wall_above = at(1.1, 5.2, 0.12), at(3.5, 5.2, 0.9)
    assert scan([wall_above, box])[bin_of(5.2)] == pytest.approx(1.1)


def test_a_table_top_or_bar_in_the_band_stops_the_ray():
    assert scan([at(1.2, -4.8, 0.75), at(3.0, -4.8, 2.0)])[bin_of(-4.8)] == pytest.approx(1.2)


def test_points_outside_the_field_are_not_binned():
    r = scan([at(1.0, 40.0, 0.2), at(1.0, -35.0, 0.2), [0.394 - 0.5, 0.0, 0.2]])
    assert np.isnan(r).all()


def test_edge_trim_keeps_only_points_the_scan_crosses():
    pts = np.array([at(1.0, 28.5, 0.2), at(1.0, 27.0, 0.2), at(1.0, 0.0, 0.2), at(1.0, -26.0, 0.2), at(1.0, -25.0, 0.2)])
    keep = edge_trim(pts, CAM, RIGHT, LEFT, math.radians(1.5))
    assert keep.tolist() == [False, True, True, False, True]


def test_a_rotated_scan_frame_bins_in_its_own_frame():
    yaw = math.radians(10)
    rot = (quat_matrix(0, 0, math.sin(yaw / 2), math.cos(yaw / 2)), np.array([0.394, 0.0, 0.273]))
    r = low_scan(np.array([at(1.0, 10.2, 0.2)]), rot, 0.08, 1.2, RIGHT, LEFT, INC, 3.0)
    assert r[bin_of(0.2)] == pytest.approx(1.0)


def test_level_check():
    assert is_level(CAM)
    pitch = math.radians(5)
    assert not is_level((quat_matrix(0, math.sin(pitch / 2), 0, math.cos(pitch / 2)), np.zeros(3)))


def test_chain_follows_the_static_tree():
    static = {'camera_link': ('base_link', (np.eye(3), np.array([0.394, 0, 0.066]))),
              'base_link': ('base_footprint', (np.eye(3), np.array([0, 0, 0.207])))}
    R, t = chain(static, 'camera_link', 'base_footprint')
    assert np.allclose(t, [0.394, 0, 0.273])
    assert chain(static, 'lidar_link', 'base_footprint') is None


def test_dilate_widens_a_low_thing_by_the_margin_in_the_horizontal_plane():
    face = np.array([[1.5, y, 0.1] for y in np.arange(-0.1, 0.101, 0.01)])
    out = dilate(face, 0.05, (0.394, 0.0))
    assert out[:, 1].min() == pytest.approx(-0.15, abs=0.01) and out[:, 1].max() == pytest.approx(0.15, abs=0.01)
    assert out[:, 0].max() == pytest.approx(1.55, abs=0.01)  # wider sideways and behind ...
    assert np.allclose(out[:, 2], 0.1)                     # same height
    assert len(out) <= 6 * len(face)
    # ... never nearer the camera than what it saw: the layers clear only from 0.65 m
    cam = np.array([0.394, 0.0])
    for p in ([1.05, 0.0, 0.1], [1.0, 0.3, 0.1], [0.9, -0.4, 0.1]):
        d = dilate(np.array([p]), 0.05, cam)
        assert np.hypot(*(d[:, :2] - cam).T).min() >= np.hypot(*(np.array(p[:2]) - cam)) - 1e-9


def test_dilate_off_or_empty_is_unchanged():
    p = np.array([[1.0, 0.0, 0.1]])
    assert dilate(p, 0.0) is p
    assert len(dilate(np.zeros((0, 3)), 0.05)) == 0


def test_widen_gives_the_planner_a_disc_of_the_margin_around_a_low_thing():
    p = np.array([at(1.5, 0.0, 0.12)])
    w = widen(p, CAM, 0.20, 0.70, 2.99, RIGHT, LEFT)
    d = np.hypot(w[:, 0] - p[0, 0], w[:, 1] - p[0, 1])
    assert d.max() <= 0.20 + 0.04 * math.sqrt(2) and (w[:, 2] == 0.10).all()
    # a disc, not a ring: no cell of 4 cm left open inside it
    assert len(w) >= math.pi * (0.20 / 0.04) ** 2 * 0.9
    assert widen(p, CAM, 0.0, 0.70, 2.99, RIGHT, LEFT).shape == (0, 3) and widen(np.zeros((0, 3)), CAM, 0.2, 0.7, 2.99, RIGHT, LEFT).shape == (0, 3)


def test_widen_marks_only_where_the_scan_clears_again():
    # a box face 0.80 m out: the part of its disc nearer than 0.70 m (inside the camera's clear-from range,
    # where nothing would erase it once the box is gone) is left out, so is any part outside the field
    w = widen(np.array([at(0.80, 0.0, 0.12)]), CAM, 0.20, 0.70, 2.99, RIGHT, LEFT)
    r = np.hypot(w[:, 0] - 0.394, w[:, 1])
    assert r.min() >= 0.70 and r.max() > 0.95
    edge = widen(np.array([at(1.5, 27.0, 0.12)]), CAM, 0.20, 0.70, 2.99, RIGHT, LEFT)
    a = np.degrees(np.arctan2(edge[:, 1], edge[:, 0] - 0.394))
    assert a.max() <= math.degrees(LEFT) + 1e-6 and a.min() < 27.0
    far = widen(np.array([at(2.9, 0.0, 0.12)]), CAM, 0.20, 0.70, 2.99, RIGHT, LEFT)
    assert np.hypot(far[:, 0] - 0.394, far[:, 1]).max() <= 2.99          # nor beyond what the scan reaches


def test_only_a_low_thing_that_stays_put_for_the_hold_counts_as_staying():
    box, rolling, hist = np.array([[3.0, 0.02]]), [], []
    for k in range(16):                                    # 10 Hz for 1.5 s
        t = 100.0 + 0.1 * k
        ball = np.array([[2.8, -1.0 + 0.3 * (t - 100.0)]])  # rolls across at 0.3 m/s
        m = staying(np.concatenate([box, ball]), t, hist, 1.0)
        rolling.append(m[1])
        assert m[0] == (t - 100.0 >= 1.0 - 1e-9), (t, m)   # the box, once it has been there 1 s
    assert not any(rolling)
    assert hist[0][0] >= 100.0 + 1.5 - 1.5 - 1e-9 and len(hist) <= 16
    assert staying(np.zeros((0, 2)), 200.0, [], 1.0).shape == (0,)


def test_no_data_share_counts_only_the_centre():
    inc = math.radians(0.5)
    angles = math.radians(-27.0) + inc * np.arange(112)
    ranges = np.where(np.abs(angles) > math.radians(20.0), np.nan, 1.5)    # empty edges (IR shadow)
    assert no_data_share(ranges, angles[0], inc, math.radians(20.0)) == 0.0
    ranges[np.abs(angles) <= math.radians(10.0)] = np.nan
    assert 0.45 < no_data_share(ranges, angles[0], inc, math.radians(20.0)) < 0.55
    assert no_data_share(np.full(112, np.nan), angles[0], inc, math.radians(20.0)) == 1.0


def _feed(w, t0, t1, no_data, rate=10.0):
    t = t0
    while t < t1:
        w.cloud(t, no_data)
        w.update(t)
        t += 1.0 / rate


def test_blind_watch_decides_from_the_start_and_recovers_only_after_good_clouds():
    w = BlindWatch(0.0)
    assert w.update(0.5) is None                       # undecided
    _feed(w, 0.0, 2.1, 0.2)
    assert w.update(2.1) is False                      # 2 s of a centre with data: seeing
    # the camera stalls: blind after 1 s without a cloud
    assert w.update(2.9) is False and w.update(3.3) is True
    # clouds again, but sees only after 2 s of them
    _feed(w, 5.0, 6.5, 0.2)
    assert w.update(6.5) is True
    _feed(w, 6.5, 7.2, 0.2)
    assert w.update(7.2) is False


def test_blind_watch_a_dark_view_is_blind_and_short_gaps_are_not():
    w = BlindWatch(0.0)
    _feed(w, 0.0, 3.0, 0.2)
    _feed(w, 3.0, 3.8, 1.0)                            # 0.8 s all NaN: not yet
    assert w.update(3.8) is False
    _feed(w, 3.8, 4.4, 1.0)                            # past 1 s: blind (covered lens, box under 0.6 m)
    assert w.update(4.4) is True
    w2 = BlindWatch(0.0)
    assert w2.update(1.5) is True                      # no camera at all from the start
    w3 = BlindWatch(0.0)
    _feed(w3, 0.0, 3.0, 0.28)                          # the worst of the robot bag 26/11: seeing
    assert w3.update(3.0) is False



# a person 1 m ahead: legs seen by the LiDAR around (1.25, 0), shoes 0.3 m in front of them (robot 1/12/2026)
LEGS = np.array([[1.25, -0.12], [1.25, 0.12], [1.27, -0.10], [1.27, 0.10]])
SHOES = np.array([[0.95, -0.10], [0.95, 0.10], [0.97, -0.05]])


def test_shoes_beside_legs_are_released_once_the_person_has_gone():
    m = AttachedMarks(radius=0.45, release=1.0)
    m.mark(0.0, SHOES, LEGS)
    assert len(m.cells) == 3
    # the person stands there: nothing is released
    for t in (0.5, 1.0, 5.0):
        assert len(m.update(t, LEGS)) == 0
    # they walk off: the LiDAR sees nothing near the shoes; released 1 s after they were last near
    assert len(m.update(5.5, np.zeros((0, 2)))) == 0
    out = m.update(6.1, np.zeros((0, 2)))
    assert len(out) == 3 and np.allclose(sorted(out[:, 0]), [0.925, 0.925, 0.975], atol=0.03)
    assert not m.cells


def test_a_low_thing_beside_a_wall_or_a_post_is_never_released():
    m = AttachedMarks()
    post = np.array([[2.0, 0.5]])
    m.mark(0.0, np.array([[1.8, 0.5]]), post)
    for t in range(1, 30):
        assert len(m.update(float(t), post)) == 0
    assert len(m.cells) == 1


def test_a_low_thing_on_its_own_is_never_tracked():
    m = AttachedMarks()
    m.mark(0.0, np.array([[1.0, 0.0]]), np.array([[3.0, 0.0]]))   # nothing the LiDAR sees within 0.45 m
    assert not m.cells and len(m.update(10.0, np.zeros((0, 2)))) == 0


def test_tracked_cells_far_behind_the_robot_are_forgotten_not_released():
    m = AttachedMarks(keep_within=4.0)
    m.mark(0.0, SHOES, LEGS)
    assert len(m.update(9.0, np.zeros((0, 2)), robot_xy=(6.0, 0.0))) == 0 and not m.cells


def test_release_rays_reach_past_the_cell_on_every_beam_within_the_pad():
    n, inc = 720, math.radians(0.5)
    r = release_ranges(np.array([[0.53, 0.0]]), -math.pi, inc, n, pad=0.10, beyond=0.12)
    hit = np.nonzero(np.isfinite(r))[0]
    angles = -math.pi + hit * inc
    # +-atan(0.10 / 0.53) = +-10.7 deg around straight ahead, each ray 0.65 m long
    assert math.degrees(angles.min()) == pytest.approx(-10.7, abs=0.6)
    assert math.degrees(angles.max()) == pytest.approx(10.7, abs=0.6)
    assert np.allclose(r[hit], 0.65)
    # two points in one beam: the ray reaches past the farther; beams behind wrap round
    r = release_ranges(np.array([[0.5, 0.0], [1.0, 0.0], [-0.5, 0.0]]), -math.pi, inc, n, pad=0.0, beyond=0.1)
    assert np.nanmax(r) == pytest.approx(1.1) and np.isfinite(r[0])
    assert np.isnan(release_ranges(np.zeros((0, 2)), -math.pi, inc, n, 0.1, 0.1)).all()


def test_release_rays_go_as_the_cloud_of_their_ends():
    """What Nav2 would project the release scan to: one point per beam with a ray, at its range, z 0; none when
    nothing is released (an empty cloud, so the last clearing observation stops clearing)."""
    n, inc = 720, math.radians(0.5)
    r = release_ranges(np.array([[0.53, 0.0], [0.0, -0.8]]), -math.pi, inc, n, pad=0.10, beyond=0.12)
    ends = ray_ends(r, -math.pi, inc)
    hit = np.flatnonzero(np.isfinite(r))
    assert ends.shape == (len(hit), 3) and len(hit) > 0 and np.all(ends[:, 2] == 0.0)
    assert np.allclose(np.hypot(ends[:, 0], ends[:, 1]), r[hit])
    assert np.allclose(np.arctan2(ends[:, 1], ends[:, 0]), np.angle(np.exp(1j * (-math.pi + hit * inc))))
    # the ray past the point straight ahead ends 0.65 m out on the x axis; the one to the right 0.92 m out on -y
    assert np.min(np.hypot(ends[:, 0] - 0.65, ends[:, 1])) < 1e-6
    assert np.min(np.hypot(ends[:, 0], ends[:, 1] + 0.92)) < 1e-6
    assert ray_ends(np.full(n, np.nan), -math.pi, inc).shape == (0, 3)
