"""ROS-free core of the low-band scan depth_lidar_filter publishes, so that the depth layers can clear.

The depth layers mark low things the 0.47 m LiDAR plane misses, but Nav2's ObstacleLayer clears a cell only
along a ray to a point it buffered, and the Astra returns nothing from a glossy floor: a passer-by's feet
stayed in the costmap after they had walked on and the robot kept recovering in front of them (robot 25 and
26/11/2026, robot/docs/depth-camera.md 6.6). Per azimuth bin of a level frame at the camera:
- the nearest point 0.08-1.2 m high: something low is there, the ray ends at it;
- else the farthest point the camera returned in that bin, at any height (a wall above, the floor, a
  ceiling), capped at range_max: the camera looked that way and saw nothing low before it. This takes a
  glossy floor that returns nothing as free, as the old rays to points did;
- no point at all in the bin (covered, blinded, or a dark patch): NaN, no claim, nothing is cleared.
A ray stops at the nearest low thing in its bin, so it never crosses a box's own cell.
"""
import math
from typing import Dict, Optional, Tuple

import numpy as np

Transform = Tuple[np.ndarray, np.ndarray]          # (3x3 rotation, translation)


def quat_matrix(x: float, y: float, z: float, w: float) -> np.ndarray:
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def chain(static: Dict[str, Tuple[str, Transform]], frame: str, base: str) -> Optional[Transform]:
    """base <- frame through a static tree {child: (parent, (R, t))}; None if not connected."""
    R, t = np.eye(3), np.zeros(3)
    seen = set()
    while frame != base:
        if frame in seen or frame not in static:
            return None
        seen.add(frame)
        parent, (Rp, tp) = static[frame]
        R, t = Rp @ R, Rp @ t + tp
        frame = parent
    return R, t


def low_scan(points_base: np.ndarray, scan: Transform, z_min: float, z_max: float, angle_min: float,
             angle_max: float, increment: float, range_max: float) -> np.ndarray:
    """Ranges of the bins angle_min..angle_max (scan frame, level, its pose in the base frame given): the
    nearest point with z_min <= z <= z_max (base frame), else the farthest point of any height, both capped at
    range_max - 0.01 (Nav2 drops ranges >= range_max), else NaN."""
    n = int(math.ceil((angle_max - angle_min) / increment - 1e-9))
    near = np.full(n, np.inf)
    far = np.full(n, -np.inf)
    if len(points_base):
        R, t = scan
        local = (points_base - t) @ R                # into the scan frame
        a = np.arctan2(local[:, 1], local[:, 0])
        ok = (a >= angle_min) & (a < angle_min + n * increment)
        k = np.floor((a[ok] - angle_min) / increment).astype(int)
        r = np.hypot(local[ok, 0], local[ok, 1])
        z = points_base[ok, 2]
        np.maximum.at(far, k, r)
        low = (z >= z_min) & (z <= z_max)
        np.minimum.at(near, k[low], r[low])
    # Nav2 (laser_geometry) drops ranges >= range_max: a low thing farther than that still means free up to it
    # (sim 27/11/2026: a corridor's end wall 5 m away left every bin along the corridor without a ray)
    cap = range_max - 0.01
    return np.where(np.isfinite(near), np.minimum(near, cap), np.where(np.isfinite(far), np.minimum(far, cap), np.nan))


def edge_trim(points_base: np.ndarray, scan: Transform, angle_min: float, angle_max: float, trim: float) -> np.ndarray:
    """Mask of the points at least `trim` inside the field angle_min..angle_max of the scan frame. A 5 cm cell
    marked by a point at the very edge of the field pokes out of it and no ray of the scan crosses it (26/11
    bag: 4 such cells kept for good): the layer marks only what the scan can clear."""
    R, t = scan
    local = (points_base - t) @ R
    a = np.arctan2(local[:, 1], local[:, 0])
    return (a >= angle_min + trim) & (a <= angle_max - trim)


def is_level(scan: Transform, tol_deg: float = 2.0) -> bool:
    """The scan frame's z axis is the base frame's (a scan is projected in its own plane)."""
    return math.degrees(math.acos(min(1.0, abs(float(scan[0][2, 2]))))) <= tol_deg


def dilate(points_base: np.ndarray, margin: float, voxel: float = 0.01) -> np.ndarray:
    """The points thinned to one per voxel, each with 8 copies at `margin` around it in the horizontal plane: a
    low thing only the camera sees is marked one cell (5 cm) larger. Nav2 lets the footprint's side touch a mark
    (the inscribed radius is the clearance), and a low box is seen face-on and through depth noise: in sim a
    robot passing a box in a 1.6 m corridor touched its side (27/11/2026). The copies nearer than the thing are
    cleared and marked again in each update while it is seen, and go with it when it leaves."""
    if margin <= 0 or not len(points_base):
        return points_base
    _, idx = np.unique(np.floor(points_base / voxel).astype(int), axis=0, return_index=True)
    p = points_base[np.sort(idx)]
    a = np.arange(8) * (math.pi / 4)
    ring = np.stack([np.cos(a) * margin, np.sin(a) * margin, np.zeros(8)], 1)
    return np.concatenate([p, (p[:, None, :] + ring[None, :, :]).reshape(-1, 3)])

