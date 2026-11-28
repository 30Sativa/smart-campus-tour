"""depth_scan_core: the scan the camera-mode depth layers clear along, and which points they mark (depth_lidar_filter)."""
import math

import numpy as np
import pytest

from robot_navigation.depth_scan_core import (
    blind_bins, chain, dilate, edge_trim, is_level, low_scan, quat_matrix, staying, widen)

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


N_BINS = int(math.ceil((LEFT - RIGHT) / INC - 1e-9))


def test_a_low_thing_that_slid_into_the_blind_zone_blanks_the_bins_through_it():
    mem = {}
    face = np.array([[0.394 + 0.80, y] for y in np.arange(-0.10, 0.101, 0.02)])   # marked 0.80 m out
    m = blind_bins(mem, face, 1.0, (0.0, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)
    assert not m.any() and len(mem) > 0                     # still seen: the scan clears and marks as usual
    # the robot drives 0.3 m on: the face is 0.50 m from the camera, which no longer sees it
    m = blind_bins(mem, np.zeros((0, 2)), 1.5, (0.30, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)
    centre = bin_of(0.0)
    assert m[centre] and m[bin_of(8.0)] and m[bin_of(-8.0)]
    assert not m[bin_of(20.0)] and not m[bin_of(-20.0)]    # only the bins through it
    # it stays blanked while the robot waits there (no time limit inside the blind zone)
    assert blind_bins(mem, np.zeros((0, 2)), 100.0, (0.30, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)[centre]


def test_a_spot_the_camera_sees_again_without_the_thing_is_forgotten():
    mem = {}
    blind_bins(mem, np.array([[0.394 + 0.80, 0.0]]), 1.0, (0.0, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)
    # a low thing rolled on: the camera still sees the spot (0.80 m) and nothing is marked there
    m = blind_bins(mem, np.zeros((0, 2)), 1.1, (0.0, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)
    assert not m.any() and mem == {}


def test_a_remembered_spot_out_of_the_field_is_kept_a_while_then_forgotten():
    mem = {}
    blind_bins(mem, np.array([[0.394 + 0.80, 0.0]]), 1.0, (0.0, 0.0, 0.0), CAM, RIGHT, INC, N_BINS)
    turned = (0.0, 0.0, math.radians(90))                   # the robot turned away
    assert not blind_bins(mem, np.zeros((0, 2)), 5.0, turned, CAM, RIGHT, INC, N_BINS).any() and len(mem) == 1
    blind_bins(mem, np.zeros((0, 2)), 40.0, turned, CAM, RIGHT, INC, N_BINS)
    assert mem == {}
