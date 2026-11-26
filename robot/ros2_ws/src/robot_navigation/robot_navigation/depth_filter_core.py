"""ROS-free core of depth_lidar_filter: which depth points the LiDAR already explains.

The depth layer cannot clear what it marked unless something taller than its 8 cm floor cut is
visible behind the mark, and its marks of a person (shins, feet) stay after the person has left: the
LiDAR clears its own layer, never the depth layer (robot 25/11/2026: the robot kept recovering in
front of marks nothing saw any more). A depth point within ``tol`` of a LiDAR return, in the
LiDAR's own plane footprint, is something the LiDAR sees and clears itself; only the rest, what the
0.47 m plane misses (low boxes, table tops, bars), goes to the depth layer.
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


def lidar_grid(scan_xy: np.ndarray, res: float, tol: float, half: float) -> np.ndarray:
    """Boolean grid (base frame, centred, +-half m, res m cells): cells within tol of a LiDAR return."""
    n = int(math.ceil(2 * half / res))
    grid = np.zeros((n, n), bool)
    if len(scan_xy):
        ij = np.floor((scan_xy + half) / res).astype(int)
        ok = (ij >= 0).all(1) & (ij < n).all(1)
        grid[ij[ok, 1], ij[ok, 0]] = True
    k = int(math.ceil(tol / res))
    out = grid.copy()
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            if dx * dx + dy * dy > k * k:
                continue
            out |= np.roll(np.roll(grid, dy, 0), dx, 1)
    return out


def unexplained(points_base: np.ndarray, grid: np.ndarray, res: float, half: float) -> np.ndarray:
    """Mask of the points (Nx3, base frame) NOT in a LiDAR cell; points off the grid are kept."""
    if not len(points_base):
        return np.zeros(0, bool)
    n = grid.shape[0]
    ij = np.floor((points_base[:, :2] + half) / res).astype(int)
    inside = (ij >= 0).all(1) & (ij < n).all(1)
    keep = np.ones(len(points_base), bool)
    keep[inside] = ~grid[ij[inside, 1], ij[inside, 0]]
    return keep


def scan_points(lidar: Transform, angle_min: float, increment: float, ranges: Sequence[float],
                range_min: float = 0.05) -> np.ndarray:
    """LiDAR returns as Nx2 in the base frame."""
    r = np.asarray(ranges, float)
    a = angle_min + np.arange(len(r)) * increment
    ok = np.isfinite(r) & (r > range_min)
    pts = np.stack([r[ok] * np.cos(a[ok]), r[ok] * np.sin(a[ok]), np.zeros(ok.sum())], axis=1)
    R, t = lidar
    return (pts @ R.T + t)[:, :2]
