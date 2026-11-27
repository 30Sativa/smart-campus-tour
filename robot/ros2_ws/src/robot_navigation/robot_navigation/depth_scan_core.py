"""ROS-free core of depth_low_scan: the depth cloud as a scan of its low band, so that the depth layers can clear.

The depth layers mark low things the 0.47 m LiDAR plane misses, but Nav2's ObstacleLayer clears a cell only
along a ray to a point it buffered. The Astra returns nothing from a glossy floor or open space, so a mark
with only that behind it was never cleared: a person's feet stayed in the costmap after they had walked on
and the robot kept recovering in front of them (robot 25 and 26/11/2026, robot/docs/depth-camera.md 6.5).

Here, per azimuth bin of a level frame at the camera, the range of the nearest point of the band
z_min..z_max (base frame) is the scan; a bin with no such point is +inf, i.e. nothing low there up to the
scan's range_max: the camera does look at the whole band from 0.5 m on (0.273 m high, 45 deg vertical
field). Nav2 (inf_is_valid) clears along every bin up to that range; it marks nothing from it.
- A ray stops at the nearest low thing in its bin, so it never crosses a box's own cell, unlike a ray to
  the wall above and behind the box.
- Too few valid points (camera covered, blinded, or everything closer than 0.6 m): no scan, nothing is
  cleared, the marks stay.
"""
import math
from typing import Dict, Optional, Sequence, Tuple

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
             angle_max: float, increment: float, min_points: int, edge: float = math.radians(2.0)
             ) -> Optional[np.ndarray]:
    """Ranges of the bins angle_min..angle_max (scan frame, level, its pose in the base frame given) of the
    nearest point with z_min <= z <= z_max (base frame); +inf where none. None if fewer than min_points.
    Points up to `edge` past either limit count in the edge bin: the layer marks every point of the cloud,
    so a sliver past the last bin would be marked but never cleared."""
    if len(points_base) < min_points:
        return None
    R, t = scan
    band = points_base[(points_base[:, 2] >= z_min) & (points_base[:, 2] <= z_max)]
    n = int(math.ceil((angle_max - angle_min) / increment - 1e-9))
    ranges = np.full(n, np.inf)
    if len(band):
        local = (band - t) @ R                       # into the scan frame
        a = np.arctan2(local[:, 1], local[:, 0])
        ok = (a >= angle_min - edge) & (a <= angle_max + edge)
        k = np.clip(np.floor((a[ok] - angle_min) / increment).astype(int), 0, n - 1)
        np.minimum.at(ranges, k, np.hypot(local[ok, 0], local[ok, 1]))
    return ranges


def is_level(scan: Transform, tol_deg: float = 2.0) -> bool:
    """The scan frame's z axis is the base frame's (a scan is projected in its own plane)."""
    return math.degrees(math.acos(min(1.0, abs(float(scan[0][2, 2]))))) <= tol_deg
