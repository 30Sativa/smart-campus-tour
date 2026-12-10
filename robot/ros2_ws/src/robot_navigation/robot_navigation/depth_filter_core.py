"""ROS-free core of depth_lidar_filter: which depth points the LiDAR already explains.

The depth layer cannot clear what it marked unless something taller than its 8 cm floor cut is
visible behind the mark, and its marks of a person (shins, feet) stay after the person has left: the
LiDAR clears its own layer, never the depth layer (robot 25/11/2026: the robot kept recovering in
front of marks nothing saw any more). A depth point within ``tol`` of where the LiDAR saw
something in the last fraction of a second (odom frame, so a walking person's whole track counts) is
something the LiDAR sees and clears itself; only the rest, what the 0.47 m plane misses (low boxes,
table tops, bars), goes to the depth layer.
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



def agreement(points_base: np.ndarray, scan_xy: np.ndarray, z_lidar: float, band: float = 0.03, tol: float = 0.05,
              max_range: float = 3.5, res: float = 0.02):
    """(share, n): of the depth points within band of the LiDAR plane's height z_lidar and max_range of the base,
    the share within tol of a LiDAR return. Both sensors see the same walls there: a well mounted camera gives a
    high share, one turned 8 deg off (the robot, 26/11/2026) almost none. n is how many points were compared."""
    if not len(points_base) or not len(scan_xy):
        return float('nan'), 0
    sel = (np.abs(points_base[:, 2] - z_lidar) <= band) & (np.hypot(points_base[:, 0], points_base[:, 1]) <= max_range)
    n = int(sel.sum())
    if n == 0:
        return float('nan'), 0
    grid = lidar_grid(scan_xy, res, tol, max_range + tol)
    return float(1.0 - unexplained(points_base[sel], grid, res, max_range + tol).mean()), n

def scan_points(lidar: Transform, angle_min: float, increment: float, ranges: Sequence[float],
                range_min: float = 0.05) -> np.ndarray:
    """LiDAR returns as Nx2 in the base frame."""
    r = np.asarray(ranges, float)
    a = angle_min + np.arange(len(r)) * increment
    ok = np.isfinite(r) & (r > range_min)
    pts = np.stack([r[ok] * np.cos(a[ok]), r[ok] * np.sin(a[ok]), np.zeros(ok.sum())], axis=1)
    R, t = lidar
    return (pts @ R.T + t)[:, :2]


def pose_at(history: Sequence[Tuple[float, float, float, float]], t: float, max_gap: float = 0.2):
    """(x, y, yaw) from [(stamp, x, y, yaw)] nearest to t, or None if none within max_gap s."""
    best = None
    for stamp, x, y, yaw in history:
        if best is None or abs(stamp - t) < abs(best[0] - t):
            best = (stamp, x, y, yaw)
    return best[1:] if best is not None and abs(best[0] - t) <= max_gap else None


def to_odom(pose: Tuple[float, float, float], xy: np.ndarray) -> np.ndarray:
    """Base-frame Nx2 points to odom with the robot at pose (x, y, yaw)."""
    c, s = math.cos(pose[2]), math.sin(pose[2])
    return np.stack([pose[0] + c * xy[:, 0] - s * xy[:, 1], pose[1] + s * xy[:, 0] + c * xy[:, 1]], axis=1)
