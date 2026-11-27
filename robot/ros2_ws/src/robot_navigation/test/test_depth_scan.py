"""depth_scan_core: the depth cloud's low band as a scan the camera-mode depth layers clear along (depth_low_scan)."""
import math

import numpy as np
import pytest

from robot_navigation.depth_scan_core import chain, is_level, low_scan, quat_matrix

# camera_link on the robot: 0.394 m ahead, 0.273 m above the floor, level (tf_static 26/11/2026)
CAM = (np.eye(3), np.array([0.394, 0.0, 0.273]))
RIGHT, LEFT, INC = -math.radians(27.1), math.radians(28.9), math.radians(0.5)


def bin_of(x, y):
    return int(math.floor((math.atan2(y, x - 0.394) - RIGHT) / INC))


def scan(points, min_points=1):
    return low_scan(np.asarray(points, float).reshape(-1, 3), CAM, 0.08, 1.2, RIGHT, LEFT, INC, min_points)


def test_nothing_low_is_inf_so_the_layer_clears_the_whole_bin():
    # only far, high returns (a wall above 1.2 m) and a glossy floor that returns nothing
    r = scan([[4.0, 0.0, 2.0], [4.0, 0.5, 1.5]])
    assert len(r) == 112 and np.isinf(r).all()          # 56 deg in 0.5 deg bins


def test_a_bin_ends_at_the_nearest_low_point():
    box, wall = [1.5, 0.0, 0.12], [3.0, 0.0, 0.5]
    r = scan([wall, box])
    k = bin_of(1.5, 0.0)
    assert r[k] == pytest.approx(1.5 - 0.394)
    # the wall behind the box does not extend the ray through the box
    assert np.isinf(np.delete(r, k)).all()


def test_floor_and_too_high_points_are_not_obstacles():
    r = scan([[1.5, 0.0, 0.02], [1.5, 0.0, 1.5], [1.5, 0.0, -0.1]])
    assert np.isinf(r).all()


def test_a_table_top_or_bar_in_the_band_stops_the_ray():
    r = scan([[1.2, 0.1, 0.75]])
    assert r[bin_of(1.2, 0.1)] == pytest.approx(math.hypot(1.2 - 0.394, 0.1))


def test_points_just_past_the_measured_field_count_in_the_edge_bin():
    # the layer marks every point of the cloud: a sliver past the last bin would never be cleared
    a = LEFT + math.radians(0.5)
    r = scan([[0.394 + math.cos(a), math.sin(a), 0.2]])
    assert r[-1] == pytest.approx(1.0) and np.isinf(r[:-1]).all()
    a = RIGHT - math.radians(0.5)
    r = scan([[0.394 + math.cos(a), math.sin(a), 0.2]])
    assert r[0] == pytest.approx(1.0)


def test_points_outside_the_field_of_view_are_ignored():
    r = scan([[0.6, 1.0, 0.2], [0.394 - 0.5, 0.0, 0.2]])        # 78 deg to the side, behind
    assert np.isinf(r).all()


def test_a_blind_camera_gives_no_scan_so_nothing_is_cleared():
    assert scan(np.zeros((0, 3)), min_points=50) is None
    assert scan([[2.0, 0.0, 0.5]] * 49, min_points=50) is None
    assert scan([[2.0, 0.0, 0.5]] * 50, min_points=50) is not None


def test_a_rotated_scan_frame_bins_in_its_own_frame():
    yaw = math.radians(10)
    rot = (quat_matrix(0, 0, math.sin(yaw / 2), math.cos(yaw / 2)), np.array([0.394, 0.0, 0.273]))
    r = low_scan(np.array([[0.394 + math.cos(yaw), math.sin(yaw), 0.2]]), rot, 0.08, 1.2, RIGHT, LEFT, INC, 1)
    assert r[int(math.floor(-RIGHT / INC))] == pytest.approx(1.0)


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
