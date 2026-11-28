"""A depth image like the Astra Pro's, ray-cast per pixel (pure numpy, for depthsim.py and its tests).

160 x 120 pixels, pinhole, 58.4 x 45.5 degree field (fx = fy = 143.1), camera_link level at the CAD mount.
The nearest surface along each pixel's ray wins (occlusion, a cylinder's back side, legs hiding each other):
- walls: the map's occupied cells, 2.0 m tall;
- floor: returns only with probability floor_p (a glossy floor reflects the projector away: robot 26/11/2026,
  most of the floor in view gave nothing), else that pixel is NaN, it does not see through;
- vertical cylinders and oriented boxes (sim/world.py parts, the avoid_sim box and posts).
Depth along the optical axis under 0.6 m or over 8 m: NaN, as are the pixels of the right-hand edge past
27.0 degrees (the IR projector's shadow side: the real cloud reaches only 27.0 deg there, 28.8 deg left).
Noise: sigma = 0.0015 * depth^2 m on the range; dropout: a random fraction of pixels is NaN.
"""
import math

import numpy as np

W, H = 160, 120
F = (W / 2) / math.tan(math.radians(29.2))
CX, CY = (W - 1) / 2.0, (H - 1) / 2.0
RMIN, RMAX, WALL_H = 0.6, 8.0, 2.0
RIGHT_EDGE = math.radians(27.0)

_u, _v = np.meshgrid(np.arange(W), np.arange(H))
XN = (_u - CX) / F                     # optical x (right) per unit depth
YN = (_v - CY) / F                     # optical y (down) per unit depth


class Grid:
    def __init__(self, occ, res, origin):
        self.occ, self.res, self.org = occ, res, origin

    def first_hit(self, ox, oy, dx, dy, tmax):
        """Per ray (ox, oy) + t (dx, dy), t in depth units: first t at an occupied cell, inf if none."""
        speed = np.hypot(dx, dy)
        dt = self.res * 0.5 / speed
        n = int(math.ceil(tmax / dt.min()))
        t = np.outer(dt, np.arange(1, n + 1))
        px, py = ox[:, None] + dx[:, None] * t, oy[:, None] + dy[:, None] * t
        ix = ((px - self.org[0]) / self.res).astype(int)
        iy = ((py - self.org[1]) / self.res).astype(int)
        ok = (ix >= 0) & (iy >= 0) & (ix < self.occ.shape[1]) & (iy < self.occ.shape[0]) & (t <= tmax)
        hit = np.zeros(ok.shape, bool)
        hit[ok] = self.occ[iy[ok], ix[ok]]
        first = np.where(hit.any(1), t[np.arange(len(dx)), hit.argmax(1)], np.inf)
        return first


def render(pose, cam, parts, grid=None, floor_p=1.0, rng=None, noise=True, dropout=0.02, cam_yaw=0.0):
    """Depth (H x W, NaN = no return) seen from robot pose (x, y, yaw); cam = (x, y, z) of camera_link in the
    base frame; parts: ('cyl', x, y, r, z0, z1) and ('box', x, y, yaw, half_l, half_w, z0, z1) in world.
    cam_yaw (rad): how far the camera really looks left of the base frame's x axis (a mount error the TF
    does not know about: the robot's Astra, 26/11/2026, ~ +8 deg)."""
    x, y, th = pose
    c, s = math.cos(th), math.sin(th)
    ox, oy, oz = x + c * cam[0] - s * cam[1], y + s * cam[0] + c * cam[1], cam[2]
    # ray per unit of depth in camera_link (forward 1, left -XN, up -YN), turned into the world
    c, s = math.cos(th + cam_yaw), math.sin(th + cam_yaw)
    dx, dy, dz = c - s * (-XN), s + c * (-XN), -YN
    t = np.full((H, W), np.inf)
    # floor
    tf = np.where(dz < 0, -oz / np.where(dz < 0, dz, -1), np.inf)
    t = np.minimum(t, tf)
    # walls: one 2D march per column, the height decides per pixel
    if grid is not None:
        tw = grid.first_hit(np.full(W, ox), np.full(W, oy), dx[0], dy[0], RMAX)[None, :].repeat(H, 0)
        zw = oz + tw * dz
        t = np.minimum(t, np.where((zw >= 0) & (zw <= WALL_H), tw, np.inf))
    for p in parts:
        if p[0] == 'cyl':
            _, cx, cy, r, z0, z1 = p
            fx, fy = ox - cx, oy - cy
            a = dx * dx + dy * dy
            b = 2 * (fx * dx + fy * dy)
            cc = fx * fx + fy * fy - r * r
            disc = b * b - 4 * a * cc
            tc = np.where(disc >= 0, (-b - np.sqrt(np.maximum(disc, 0))) / (2 * a), np.inf)
            zc = oz + tc * dz
            tc = np.where((tc > 0) & (zc >= z0) & (zc <= z1), tc, np.inf)
            if oz > z1:                                     # its top, seen from above
                tt = np.where(dz < 0, (z1 - oz) / np.where(dz < 0, dz, -1), np.inf)
                inside = np.hypot(ox + tt * dx - cx, oy + tt * dy - cy) <= r
                tc = np.minimum(tc, np.where(inside & (tt > 0), tt, np.inf))
            t = np.minimum(t, tc)
        else:
            _, bx, by, byaw, hl, hw, z0, z1 = p
            cb, sb = math.cos(byaw), math.sin(byaw)
            rx, ry = cb * (ox - bx) + sb * (oy - by), -sb * (ox - bx) + cb * (oy - by)
            ux, uy = cb * dx + sb * dy, -sb * dx + cb * dy
            lo = np.full((H, W), -np.inf); hi = np.full((H, W), np.inf)
            for o, d, mn, mx in ((rx, ux, -hl, hl), (ry, uy, -hw, hw), (oz, dz, z0, z1)):
                d = np.where(np.abs(d) < 1e-12, 1e-12, d)
                t1, t2 = (mn - o) / d, (mx - o) / d
                lo, hi = np.maximum(lo, np.minimum(t1, t2)), np.minimum(hi, np.maximum(t1, t2))
            t = np.minimum(t, np.where((hi >= lo) & (lo > 0), lo, np.inf))
    rng = rng or np.random.default_rng()
    floor_px = np.isfinite(tf) & np.isfinite(t) & (np.abs(np.where(np.isfinite(t), t, 0) - np.where(np.isfinite(tf), tf, 0)) < 1e-9)
    if floor_p < 1.0:
        t = np.where(floor_px & (rng.random((H, W)) >= floor_p), np.nan, t)
    t = np.where(np.isfinite(t) & (t >= RMIN) & (t <= RMAX), t, np.nan)
    t[:, np.arctan(XN[0]) > RIGHT_EDGE] = np.nan
    if noise:
        t = t + rng.normal(0.0, 1.0, (H, W)) * 0.0015 * t * t
    if dropout > 0:
        t = np.where(rng.random((H, W)) < dropout, np.nan, t)
    return t


def optical_points(depth):
    """(H*W, 3) float32 in the optical frame (x right, y down, z ahead), NaN where depth is NaN."""
    return np.stack([XN * depth, YN * depth, depth], axis=-1).reshape(-1, 3).astype(np.float32)
