"""mount_check: the camera yaw fit finds a mount error from synthetic LiDAR / depth data."""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mount_check import Field, fit, rot, score  # noqa: E402

MOUNT = (np.eye(3), np.array([0.394, 0.0, 0.273]))


def scene():
    # walls and posts the LiDAR sees, as 2D returns and as 3D surfaces 0.4-0.55 m high
    xs = np.linspace(1.5, 3.4, 120)
    wall = np.stack([np.full_like(xs, 3.4), np.linspace(-1.5, 1.5, 120)], 1)
    side = np.stack([xs, np.full_like(xs, 1.2)], 1)
    ang = np.linspace(0, 2 * math.pi, 40)
    post = np.stack([2.0 + 0.1 * np.cos(ang), -0.6 + 0.1 * np.sin(ang)], 1)
    lidar = np.concatenate([wall, side, post])
    z = np.linspace(0.40, 0.55, 8)
    pts = np.array([(x, y, zz) for x, y in lidar for zz in z])
    return lidar, pts


def test_a_yawed_camera_is_found_and_corrected():
    lidar, world = scene()
    field = Field(lidar)
    true_yaw = math.radians(8.0)
    # the camera really looks 8 deg left; its points, in its own camera_link frame:
    R = MOUNT[0] @ rot(true_yaw, 0, 0)
    cam = (world - MOUNT[1]) @ R
    _, _, med0, _ = score(cam, MOUNT, field, np.zeros(6))
    assert med0 > 0.1
    v = fit(cam, MOUNT, field, (0,))
    assert abs(math.degrees(v[0]) - 8.0) < 0.6
    _, _, med, w8 = score(cam, MOUNT, field, v)
    assert med < 0.02 and w8 > 0.95


def test_a_good_mount_needs_no_correction():
    lidar, world = scene()
    field = Field(lidar)
    cam = world - MOUNT[1]
    _, _, med, w8 = score(cam, MOUNT, field, np.zeros(6))
    assert med < 0.015 and w8 > 0.95
    assert abs(math.degrees(fit(cam, MOUNT, field, (0,))[0])) < 0.6
