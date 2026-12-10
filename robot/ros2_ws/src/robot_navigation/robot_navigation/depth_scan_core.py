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


def no_data_share(ranges: np.ndarray, angle_min: float, increment: float, half: float) -> float:
    """Share of the scan_low bins within +-half of straight ahead (rad) where the camera returned nothing
    (NaN). 1.0 for an empty scan."""
    angles = angle_min + increment * np.arange(len(ranges))
    centre = np.abs(angles) <= half
    return float(np.isnan(np.asarray(ranges)[centre]).mean()) if centre.any() else 1.0


class BlindWatch:
    """Is the camera blind (degraded mode)? Pure, tested.

    Blind: no cloud whose centre had data (no_data_share < share) for longer than `after` s, from the start
    too: no clouds, a covered or dazzled camera, a box closer than the Astra's 0.6 m minimum filling the view.
    Seeing again: such clouds without a gap for `recover` s. Undecided (None) until one of the two holds.
    On the robot bag 26/11/2026 (1825 clouds, a person walking across) the centre +-20 deg was at most 28 %
    without data; 25/11/2026 17:57, when the camera saw nothing within 4 m, it was 100 %."""

    def __init__(self, start: float, after: float = 1.0, recover: float = 2.0, share: float = 0.8):
        self.after, self.recover, self.share = after, recover, share
        self.last_good = start
        self.good_since = None
        self.blind = None

    def cloud(self, now: float, no_data: float) -> None:
        if no_data < self.share:
            if self.good_since is None or now - self.last_good > self.after:
                self.good_since = now
            self.last_good = now
        else:
            self.good_since = None

    def update(self, now: float):
        """The state now; it changes only here."""
        if now - self.last_good > self.after:
            self.good_since = None
            self.blind = True
        elif self.good_since is not None and now - self.good_since >= self.recover:
            self.blind = False
        return self.blind



class AttachedMarks:
    """Marks that came with something the LiDAR sees, released to be cleared once it has gone. Pure, tested.

    A person standing in front of the robot: the LiDAR plane (0.47 m) sees their legs, the camera also their
    shoes, 0.25-0.40 m from the nearest LiDAR return (robot 1/12/2026), and marks them. When the person goes, the
    marks the camera can no longer see (nearer than its 0.6 m) stay, and the robot stood still for minutes.
    Each marked cell within `radius` of a LiDAR return is kept here with the last time that was so; once no LiDAR
    return has been within `radius` for `release` s it is released and forgotten. A low thing beside a wall, a post
    or a table leg never loses its neighbour and is never released. Only marks within `track_within` of the robot
    are tracked (farther ones the camera's own scan clears), and tracked cells farther than `keep_within` are
    forgotten. Marks and LiDAR returns are taken per `cell`, so the cost stays small (a filter that took 3 times
    longer marked boxes late, sim 2/12/2026)."""

    def __init__(self, radius: float = 0.45, release: float = 1.0, cell: float = 0.05,
                 track_within: float = 1.5, keep_within: float = 2.0):
        self.radius, self.release, self.cell = radius, release, cell
        self.track_within, self.keep_within = track_within, keep_within
        self.cells = {}                                   # key -> [x, y, last time a LiDAR return was near]

    def _cells(self, xy: np.ndarray):
        """(keys, centres) of the distinct cells of the points."""
        ij = np.floor(np.asarray(xy, float).reshape(-1, 2) / self.cell).astype(np.int64)
        keys, first = np.unique(ij[:, 0] * 1_000_003 + ij[:, 1], return_index=True)
        return keys, (ij[first] + 0.5) * self.cell

    def _near(self, xy: np.ndarray, lidar_xy: np.ndarray) -> np.ndarray:
        out = np.zeros(len(xy), bool)
        if not len(xy) or not len(lidar_xy):
            return out
        lo, hi = xy.min(0) - self.radius, xy.max(0) + self.radius
        lidar_xy = lidar_xy[((lidar_xy >= lo) & (lidar_xy <= hi)).all(1)]
        if not len(lidar_xy):
            return out
        _, lidar_xy = self._cells(lidar_xy)
        r2 = self.radius ** 2
        for i in range(0, len(xy), 128):
            d2 = ((xy[i:i + 128, None, :] - lidar_xy[None, :, :]) ** 2).sum(-1)
            out[i:i + 128] = (d2 <= r2).any(1)
        return out

    def mark(self, now: float, marked_xy: np.ndarray, lidar_xy: np.ndarray, robot_xy=None) -> None:
        """The points one cloud marked (odom, Nx2) and the LiDAR returns (odom, Mx2) around its stamp."""
        if not len(marked_xy):
            return
        keys, xy = self._cells(marked_xy)
        if robot_xy is not None:
            close = np.hypot(*(xy - np.asarray(robot_xy, float)).T) <= self.track_within
            keys, xy = keys[close], xy[close]
        for k, p, near in zip(keys.tolist(), xy, self._near(xy, np.asarray(lidar_xy, float).reshape(-1, 2))):
            if near:
                self.cells[k] = [float(p[0]), float(p[1]), now]

    def update(self, now: float, lidar_xy: np.ndarray, robot_xy=None) -> np.ndarray:
        """One scan's LiDAR returns (odom, Mx2): the cells released now (odom, Nx2)."""
        if not self.cells:
            return np.zeros((0, 2))
        keys = list(self.cells)
        xy = np.array([self.cells[k][:2] for k in keys])
        near = self._near(xy, np.asarray(lidar_xy, float).reshape(-1, 2))
        far = (np.hypot(*(xy - np.asarray(robot_xy, float)).T) > self.keep_within if robot_xy is not None
               else np.zeros(len(keys), bool))
        out = []
        for k, p, n, f in zip(keys, xy, near, far):
            if f:
                del self.cells[k]
            elif n:
                self.cells[k][2] = now
            elif now - self.cells[k][2] >= self.release:
                out.append(p)
                del self.cells[k]
        return np.array(out, float).reshape(-1, 2)


def release_ranges(points_xy: np.ndarray, angle_min: float, increment: float, n: int, pad: float,
                   beyond: float) -> np.ndarray:
    """Ranges (NaN = no ray) of a LaserScan whose rays clear the cells around `points_xy` (the scan's own frame):
    every beam within `pad` m to either side of a point reaches `beyond` m past it (the farthest point when a beam
    has several). Nav2 clears a ray's cells but not the one it ends in."""
    out = np.full(n, np.nan)
    for x, y in np.asarray(points_xy, float).reshape(-1, 2):
        r = math.hypot(x, y)
        if r < 1e-3:
            continue
        half = math.atan2(pad, r)
        lo = int(math.floor((math.atan2(y, x) - half - angle_min) / increment))
        hi = int(math.ceil((math.atan2(y, x) + half - angle_min) / increment))
        for i in range(lo, hi + 1):
            j = i % n
            out[j] = r + beyond if np.isnan(out[j]) else max(out[j], r + beyond)
    return out


def ray_ends(ranges: np.ndarray, angle_min: float, increment: float) -> np.ndarray:
    """The end points (N x 3, z 0, the scan's own frame) of a scan's beams that have a ray (a finite range): the
    cloud Nav2 would project the scan to. The release rays go to the costmap as this cloud, not as a scan: a layer
    projects all its LaserScan sources with one laser projector it does not lock, the TF thread and the executor
    run two of them at once, and two scan geometries in a layer corrupted the planner's heap (sim 2/12/2026)."""
    r = np.asarray(ranges, float)
    i = np.flatnonzero(np.isfinite(r))
    a = angle_min + i * increment
    return np.stack([r[i] * np.cos(a), r[i] * np.sin(a), np.zeros(len(i))], axis=1)
