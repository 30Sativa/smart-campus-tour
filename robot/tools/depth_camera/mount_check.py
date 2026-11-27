#!/usr/bin/env python3
"""Does the depth camera's mount (TF base_footprint -> camera) agree with the LiDAR? From a bag, read-only.

  mount_check.py BAG_DIR [--from S] [--to S] [--ns /robot_01]

The bag needs /tf_static, <ns>/scan and <ns>/camera/depth/points while the robot stands still in front of
something both sensors see (walls, furniture, posts at 1-3.5 m). The depth points 2 cm around the LiDAR plane
(0.473 m) should lie on the LiDAR returns: it prints how far they are as mounted, and the camera yaw (and the
full yaw/pitch/roll/x/y/z correction) that makes them meet. Robot 26/11/2026: as mounted median 0.21 m,
yaw +8.25 deg -> 0.01 m (robot/docs/depth-camera.md section 6.6). A good mount: median < 0.02 m.
"""
import argparse
import glob
import math
import os
import sqlite3
import sys

import numpy as np

LIDAR_Z = 0.473
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'ros2_ws', 'src', 'robot_navigation'))


def rot(yaw, pitch, roll):
    cy, sy, cp, sp, cr, sr = (math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch),
                              math.cos(roll), math.sin(roll))
    Rz = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]])
    Ry = np.array([[cp, 0, sp], [0, 1, 0], [-sp, 0, cp]])
    Rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]])
    return Rz @ Ry @ Rx


class Field:
    """Distance to the nearest LiDAR return on a 2 cm grid (no scipy on the MiniPC)."""

    def __init__(self, lidar_xy, x0=-0.5, y0=-4.5, w=5.0, h=9.0, res=0.02):
        self.x0, self.y0, self.res = x0, y0, res
        self.nx, self.ny = int(w / res), int(h / res)
        pts = np.unique(np.round(lidar_xy / 0.01).astype(int), axis=0) * 0.01
        gx, gy = np.meshgrid(x0 + (np.arange(self.nx) + 0.5) * res, y0 + (np.arange(self.ny) + 0.5) * res,
                             indexing='ij')
        cells = np.stack([gx.ravel(), gy.ravel()], 1)
        d = np.full(len(cells), np.inf)
        for i in range(0, len(pts), 400):
            c = pts[i:i + 400]
            d = np.minimum(d, np.min(np.hypot(cells[:, None, 0] - c[None, :, 0],
                                              cells[:, None, 1] - c[None, :, 1]), 1))
        self.d = d.reshape(self.nx, self.ny)

    def __call__(self, xy):
        ix = np.clip(((xy[:, 0] - self.x0) / self.res).astype(int), 0, self.nx - 1)
        iy = np.clip(((xy[:, 1] - self.y0) / self.res).astype(int), 0, self.ny - 1)
        return self.d[ix, iy]


def corrected(points_cam, mount, v):
    """camera_link points -> base frame with the mount corrected by v = (yaw, pitch, roll, dx, dy, dz)."""
    R, t = mount
    return points_cam @ (R @ rot(*v[:3])).T + t + np.asarray(v[3:6])


def score(points_cam, mount, field, v, cap=0.15):
    b = corrected(points_cam, mount, v)
    sel = (np.abs(b[:, 2] - LIDAR_Z) < 0.02) & (np.hypot(b[:, 0], b[:, 1]) < 3.8)
    if sel.sum() < 50:
        return 1.0, int(sel.sum()), float('nan'), 0.0
    d = field(b[sel, :2])
    return float(np.mean(np.minimum(d, cap))), int(sel.sum()), float(np.median(d)), float(np.mean(d < 0.08))


def fit(points_cam, mount, field, free, starts=(0.0, math.radians(8), math.radians(-8), math.radians(14))):
    """Coordinate descent with shrinking steps over the free components of (yaw, pitch, roll, dx, dy, dz)."""
    best, best_c = np.zeros(6), score(points_cam, mount, field, np.zeros(6))[0]
    for s0 in starts:
        v = np.zeros(6)
        if 0 in free:
            v[0] = s0
        c = score(points_cam, mount, field, v)[0]
        steps = np.array([math.radians(2), math.radians(1), math.radians(1), 0.03, 0.03, 0.02])
        for _ in range(8):
            better = True
            while better:
                better = False
                for i in free:
                    for sign in (1, -1):
                        u = v.copy()
                        u[i] += sign * steps[i]
                        cu = score(points_cam, mount, field, u)[0]
                        if cu < c - 1e-6:
                            v, c, better = u, cu, True
            steps /= 2
        if c < best_c:
            best, best_c = v, c
    return best


def main():
    from rclpy.serialization import deserialize_message
    from rosidl_runtime_py.utilities import get_message
    from sensor_msgs_py import point_cloud2
    from robot_navigation.depth_filter_core import chain, quat_matrix, scan_points
    ap = argparse.ArgumentParser()
    ap.add_argument('bag')
    ap.add_argument('--from', dest='t0', type=float, default=0.0)
    ap.add_argument('--to', dest='t1', type=float, default=1e9)
    ap.add_argument('--ns', default='/robot_01')
    a = ap.parse_args()
    con = sqlite3.connect(sorted(glob.glob(os.path.join(a.bag, '*.db3')) or
                                 glob.glob(os.path.join(a.bag, 'bag', '*.db3')))[0])
    top = {n: (i, t) for i, n, t in con.execute('select id,name,type from topics')}

    def rows(n):
        i, t = top[n]
        c = get_message(t)
        for ts, bl in con.execute('select timestamp,data from messages where topic_id=? order by timestamp', (i,)):
            yield ts * 1e-9, deserialize_message(bl, c)
    start = con.execute('select min(timestamp) from messages').fetchone()[0] * 1e-9
    static = {}
    for _, m in rows('/tf_static'):
        for tr in m.transforms:
            q, p = tr.transform.rotation, tr.transform.translation
            static[tr.child_frame_id] = (tr.header.frame_id, (quat_matrix(q.x, q.y, q.z, q.w), np.array([p.x, p.y, p.z])))
    scans = [m for t, m in rows(a.ns + '/scan') if a.t0 <= t - start <= a.t1]
    lidar = chain(static, scans[0].header.frame_id, 'base_footprint')
    lid = np.concatenate([scan_points(lidar, s.angle_min, s.angle_increment, s.ranges) for s in scans[::6]])
    field = Field(lid[np.hypot(lid[:, 0], lid[:, 1]) < 4.0])
    clouds = []
    for k, (t, m) in enumerate(rows(a.ns + '/camera/depth/points')):
        if k % 6 == 0 and a.t0 <= t - start <= a.t1:
            p = np.asarray(point_cloud2.read_points_numpy(m, field_names=('x', 'y', 'z'), skip_nans=True),
                           float).reshape(-1, 3)
            to_link = chain(static, m.header.frame_id, 'camera_link')
            clouds.append(p[::3] @ to_link[0].T + to_link[1])
    pts = np.concatenate(clouds)
    mount = chain(static, 'camera_link', 'base_footprint')
    yaw_now = math.degrees(math.atan2(mount[0][1, 0], mount[0][0, 0]))
    print(f'{len(lid)} LiDAR returns, {len(pts)} depth points; camera_link yaw in the TF {yaw_now:+.2f} deg')
    for name, free in (('as mounted', ()), ('yaw only', (0,)), ('yaw, pitch, roll, x, y, z', (0, 1, 2, 3, 4, 5))):
        v = fit(pts, mount, field, free) if free else np.zeros(6)
        _, n, med, w8 = score(pts, mount, field, v)
        print(f'{name:26s}: yaw {math.degrees(v[0]):+6.2f} pitch {math.degrees(v[1]):+5.2f} roll {math.degrees(v[2]):+5.2f}'
              f' deg, shift ({v[3]:+.3f},{v[4]:+.3f},{v[5]:+.3f}) m | {n} pts, median {med:.3f} m, within 8 cm {100 * w8:.0f} %')
        if free == (0,):
            print(f'{"":26s}  -> camera_yaw := {math.radians(yaw_now) + v[0]:.3f} rad')


if __name__ == '__main__':
    main()
