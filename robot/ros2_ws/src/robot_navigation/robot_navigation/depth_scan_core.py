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


def dilate(points_base: np.ndarray, margin: float, origin_xy=(0.0, 0.0), voxel: float = 0.01) -> np.ndarray:
    """The points thinned to one per voxel, each with 5 copies at `margin` around it in the horizontal plane, to
    its sides and away from origin_xy (the camera), never towards it: a low thing only the camera sees is marked
    one cell (5 cm) wider. Nav2 lets the footprint's side touch a mark (the inscribed radius is the clearance),
    and a low box is seen face-on and through depth noise: in sim a robot passing a box in a 1.6 m corridor
    touched its side (27/11/2026). Not towards the camera: the depth layers clear only from 0.65 m, and a copy
    nearer than what was seen stayed there once a low thing had rolled by 0.69 m in front of the stopped robot,
    which then never moved on (sim 28/11/2026)."""
    if margin <= 0 or not len(points_base):
        return points_base
    _, idx = np.unique(np.floor(points_base / voxel).astype(int), axis=0, return_index=True)
    p = points_base[np.sort(idx)]
    out = np.arctan2(p[:, 1] - origin_xy[1], p[:, 0] - origin_xy[0])          # away from the camera
    a = out[:, None] + np.array([-math.pi / 2, -math.pi / 4, 0.0, math.pi / 4, math.pi / 2])[None, :]
    ring = np.stack([np.cos(a) * margin, np.sin(a) * margin, np.zeros(a.shape)], -1)
    return np.concatenate([p, (p[:, None, :] + ring).reshape(-1, 3)])

def widen(points_base: np.ndarray, scan: Transform, margin: float, min_range: float, max_range: float,
          angle_min: float, angle_max: float, z: float = 0.10, cell: float = 0.04) -> np.ndarray:
    """What the planner gets of a low thing only the camera sees: every 4 cm cell within `margin` of a point
    (horizontal disc), at height z, kept only where the scan can clear it again (min_range..max_range from the
    scan frame, inside angle_min..angle_max). The planner (Smac 2D) keeps a path's centre the inscribed radius
    (0.28 m) from a mark, while the 0.80 x 0.56 m footprint sweeps out to 0.49 m when it turns: in a 1.6 m
    corridor it planned round a low box through a gap the robot could not take, RPP stopped it 0.5 m from the
    box, in the camera's blind zone, and the robot could not see the box go (sim 28/11/2026)."""
    if margin <= 0 or not len(points_base):
        return np.zeros((0, 3))
    R, t = scan
    r = np.hypot(*((points_base - t) @ R)[:, :2].T)
    points_base = points_base[r <= max_range + margin]
    if not len(points_base):
        return np.zeros((0, 3))
    k = int(math.ceil(margin / cell))
    ij = np.floor(points_base[:, :2] / cell).astype(int)
    lo = ij.min(0) - k
    grid = np.zeros(tuple(ij.max(0) + k + 1 - lo), bool)
    grid[ij[:, 0] - lo[0], ij[:, 1] - lo[1]] = True
    out = np.zeros_like(grid)
    n0, n1 = grid.shape
    core = grid[k:n0 - k, k:n1 - k]
    for dx in range(-k, k + 1):
        for dy in range(-k, k + 1):
            if math.hypot(dx, dy) * cell <= margin + 1e-9:
                out[k + dx:n0 - k + dx, k + dy:n1 - k + dy] |= core
    xy = (np.argwhere(out) + lo + 0.5) * cell
    pts = np.column_stack([xy, np.full(len(xy), z)])
    local = (pts - t) @ R
    rr = np.hypot(local[:, 0], local[:, 1])
    a = np.arctan2(local[:, 1], local[:, 0])
    keep = (rr >= min_range) & (rr <= max_range) & (a >= angle_min) & (a <= angle_max)
    return pts[keep]


def staying(xy_odom: np.ndarray, stamp: float, history: list, hold: float, cell: float = 0.10) -> np.ndarray:
    """Mask of the points (odom frame) in a `cell` square that was also marked in a frame stamped `hold` to
    hold + 0.5 s earlier: a low thing that stays put, which the planner may route around. A thing that moves
    is left to RPP's stop and wait: planned round at 1 Hz it led the robot across a low thing rolling over its
    path (0.3 m/s), RPP saw it late and it rolled by inside the camera's 0.65 m, leaving marks nothing could
    clear (sim 28/11/2026). `history` is a list of (stamp, cell keys) the caller keeps; this frame is added
    and frames older than hold + 0.5 s are dropped."""
    ij = np.floor(xy_odom / cell).astype(np.int64)
    keys = ij[:, 0] * 1_000_003 + ij[:, 1]
    history.append((stamp, np.unique(keys)))
    while history and stamp - history[0][0] > hold + 0.5:
        history.pop(0)
    old = [k for t, k in history if stamp - t >= hold]
    if not old:
        return np.zeros(len(keys), bool)
    return np.isin(keys, np.concatenate(old))


def blind_bins(memory: dict, marked_odom: np.ndarray, stamp: float, pose, scan: Transform, angle_min: float,
               increment: float, n_bins: int, blind_depth: float = 0.62, range_max: float = 3.0,
               cell: float = 0.05, unseen_s: float = 30.0) -> np.ndarray:
    """Mask of the scan bins that must not clear: they look through a spot where a low thing was marked and
    which the camera cannot see any more (closer than blind_depth along its axis). Nav2 starts a clearing ray
    a whole number of cells out, up to ~0.1 m short of raytrace_min_range: a thin low box that slid into the
    blind zone in front of a wall lost its mark to the rays to that wall and the robot crept 0.16 m towards it
    (stop_sim 28/11/2026). Such a bin claims nothing, like a bin without depth data.

    memory {(ix, iy): stamp last marked} (odom, `cell` squares) is the caller's; marked_odom (N x 2) are this
    frame's marked low points in odom, pose the robot's (x, y, yaw) there, scan the scan frame in the base
    frame. A remembered spot the camera can see again (in the field, blind_depth..range_max) and that is not
    marked now is forgotten; one out of the field is forgotten after unseen_s."""
    for k in map(tuple, np.unique(np.floor(np.asarray(marked_odom).reshape(-1, 2) / cell).astype(int), axis=0)):
        memory[k] = stamp
    mask = np.zeros(n_bins, bool)
    if not memory:
        return mask
    keys = np.array(list(memory.keys()))
    seen = np.array(list(memory.values()))
    xy = (keys + 0.5) * cell - np.array(pose[:2])
    c, s = math.cos(pose[2]), math.sin(pose[2])
    base = np.column_stack([c * xy[:, 0] + s * xy[:, 1], -s * xy[:, 0] + c * xy[:, 1], np.zeros(len(xy))])
    R, t = scan
    local = (base - t) @ R
    r = np.hypot(local[:, 0], local[:, 1])
    a = np.arctan2(local[:, 1], local[:, 0])
    in_field = (local[:, 0] > 0) & (a >= angle_min) & (a < angle_min + n_bins * increment)
    blind = in_field & (local[:, 0] < blind_depth)
    now = seen == stamp
    forget = (in_field & ~blind & (r <= range_max) & ~now) | (~in_field & (stamp - seen > unseen_s)) | (r > range_max + 1.0)
    for k in map(tuple, keys[forget]):
        del memory[k]
    if blind.any():
        half = np.arctan2(cell * 0.71, np.maximum(r[blind], cell))       # the cell's angular half-width
        lo = np.floor((a[blind] - half - angle_min) / increment).astype(int)
        hi = np.floor((a[blind] + half - angle_min) / increment).astype(int)
        for i, j in zip(np.clip(lo, 0, n_bins - 1), np.clip(hi, 0, n_bins - 1)):
            mask[i:j + 1] = True
    return mask
