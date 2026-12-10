"""depth_filter_core: which depth points the LiDAR already explains (depth_lidar_filter)."""
import math
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from robot_navigation.depth_filter_core import (  # noqa: E402
    agreement, chain, lidar_grid, pose_at, quat_matrix, scan_points, to_odom, unexplained)

RES, HALF, TOL = 0.04, 4.0, 0.08
IDENT = (np.eye(3), np.zeros(3))
LIDAR = (np.eye(3), np.array([-0.0014, 0.0, 0.2665]))


def scan_with(points, n=720):
    """A 360 deg scan from LIDAR with returns at base-frame (x, y) points."""
    inc = 2 * math.pi / n
    ranges = [math.inf] * n
    for x, y in points:
        dx, dy = x - LIDAR[1][0], y - LIDAR[1][1]
        ranges[int(round((math.atan2(dy, dx) + math.pi) / inc)) % n] = math.hypot(dx, dy)
    return -math.pi, inc, ranges


def keep_mask(depth_points, lidar_points):
    grid = lidar_grid(scan_points(LIDAR, *scan_with(lidar_points)), RES, TOL, HALF)
    return unexplained(np.array(depth_points, float), grid, RES, HALF)


def test_legs_the_lidar_sees_are_dropped_a_low_box_is_kept():
    legs = [(1.0, 0.10), (1.0, -0.10)]                       # the LiDAR plane hits both shins
    depth = [(1.0, 0.10, 0.15), (1.01, -0.09, 0.30),          # depth points on the same legs
             (1.6, 0.0, 0.10)]                                # a low box the plane passes over
    assert keep_mask(depth, legs).tolist() == [False, False, True]


def test_a_low_box_in_front_of_a_wall_is_kept():
    wall = [(2.0, y) for y in np.arange(-1.0, 1.0, 0.02)]
    depth = [(1.85, 0.0, 0.12), (1.99, 0.0, 0.50)]            # box 15 cm before the wall, the wall
    assert keep_mask(depth, wall).tolist() == [True, False]


def test_without_lidar_returns_everything_is_kept_and_off_grid_points_too():
    assert keep_mask([(1.0, 0.0, 0.2), (5.0, 0.0, 0.2)], []).tolist() == [True, True]
    assert unexplained(np.zeros((0, 3)), np.zeros((4, 4), bool), RES, HALF).tolist() == []


def test_static_chain_composes_the_optical_frame():
    # base_footprint -> base_link (z 0.2068) -> camera_link (0.394, 0, 0.066) -> optical
    optical = quat_matrix(-0.5, 0.5, -0.5, 0.5)
    static = {'base_link': ('base_footprint', (np.eye(3), np.array([0.0, 0.0, 0.2068]))),
              'camera_link': ('base_link', (np.eye(3), np.array([0.394, 0.0, 0.066]))),
              'optical': ('camera_link', (optical, np.zeros(3)))}
    R, t = chain(static, 'optical', 'base_footprint')
    # 1 m straight ahead along the optical z axis lands 1 m ahead of the camera, at its height
    assert (R @ np.array([0.0, 0.0, 1.0]) + t) == pytest.approx([1.394, 0.0, 0.2728])
    assert chain(static, 'nowhere', 'base_footprint') is None
    loop = {'a': ('b', IDENT), 'b': ('a', IDENT)}
    assert chain(loop, 'a', 'base_footprint') is None


def test_a_walking_persons_recent_track_explains_the_depth_points_behind_it():
    # the LiDAR saw the legs at y 0.0, 0.05, 0.10 over three scans (odom frame); the depth frame came
    # after the last one, with points where the legs were two scans ago: still the person's
    track = np.array([[1.0, 0.00], [1.0, 0.05], [1.0, 0.10]])
    grid = lidar_grid(track, RES, TOL, HALF)
    assert unexplained(np.array([[1.0, 0.0, 0.2], [1.6, 0.0, 0.1]]), grid, RES, HALF).tolist() == [False, True]


def test_odom_poses_and_transform():
    hist = [(10.0, 0.0, 0.0, 0.0), (10.1, 0.02, 0.0, 0.0), (10.2, 0.04, 0.0, math.pi / 2)]
    assert pose_at(hist, 10.12) == (0.02, 0.0, 0.0)
    assert pose_at(hist, 11.0) is None and pose_at([], 10.0) is None
    assert to_odom((1.0, 2.0, math.pi / 2), np.array([[1.0, 0.0]])) == pytest.approx(np.array([[1.0, 3.0]]))


def test_agreement_tells_a_turned_camera_from_a_well_mounted_one():
    # a wall 2 m ahead, 2 m wide, seen by the LiDAR and by the camera at the LiDAR's height
    wall_xy = np.array([[2.0, y] for y in np.arange(-1.0, 1.001, 0.01)])
    pts = np.column_stack([wall_xy, np.full(len(wall_xy), 0.473)])
    share, n = agreement(pts, wall_xy, 0.473)
    assert n == len(wall_xy) and share > 0.95
    a = math.radians(8.25)                                         # the robot's mount error, 26/11/2026
    R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    turned = np.column_stack([pts[:, :2] @ R.T, pts[:, 2]])
    share_t, _ = agreement(turned, wall_xy, 0.473)
    assert share_t < 0.5
    # points off the LiDAR's height are not compared
    assert agreement(np.column_stack([wall_xy, np.full(len(wall_xy), 0.2)]), wall_xy, 0.473) == (pytest.approx(float('nan'), nan_ok=True), 0)
