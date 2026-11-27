#!/usr/bin/env python3
"""Depth camera stand-in for the offline Nav2 sim (robot/tools/depth_camera/avoid_sim.sh).

Publishes /robot_01/camera/depth/points like the Astra driver (optical frame, 160x120 density is not
modelled: surfaces sampled every 2 cm) for obstacles the LiDAR does not see, from the TRUE robot pose
(fakebot2 publishes odom -> base_footprint = true pose). The camera is where the CAD mount puts it
(0.394 m ahead of the centre, 0.273 m above the floor), 58 x 45 degree field of view, nothing with a
depth (distance along the optical axis) under 0.6 m. No occlusion model.

Env: DEPTHSIM_BOX "x0,y0,x1,y1,h" (a low box, world coordinates); DEPTHSIM_POSTS "x,y,r;..." (the
NAVSIM_OBST posts the LiDAR sees, drawn 1.0 m tall so the depth rays can clear cells in front of them);
DEPTHSIM_REMOVE_AFTER s: remove the box once the robot has stood still that long within
DEPTHSIM_REMOVE_WITHIN m (default 2.5) of it;
DEPTHSIM_OUT: JSON summary (closest footprint-box gap, stops, removal), rewritten every second.
DEPTHSIM_FLOOR=1: also the floor the camera sees (0.66-3.0 m ahead, 5 cm grid), hidden behind obstacles
taller than the ray there. DEPTHSIM_OBST: obstacles in sonarsim's format "kind,x,y,r[,t_on[,t_off[,vx,
vy]]];..." (kind low = 0.15 m tall, tall = a person, 1.0 m), times in seconds after the first goal starts
executing (navigate_to_pose status), drawn as cylinders.
"""
import json, math, os, time
import numpy as np
import rclpy
from rclpy.node import Node
from action_msgs.msg import GoalStatus, GoalStatusArray
from geometry_msgs.msg import TransformStamped
from sensor_msgs.msg import PointCloud2, PointField
from tf2_ros import Buffer, StaticTransformBroadcaster, TransformListener

CAM = (0.394, 0.0, 0.2728)
FP = (0.4011, 0.2814)                  # footprint half length / half width
HFOV, VFOV, RMIN, RMAX = math.radians(29), math.radians(22.5), 0.6, 8.0


def surface_box(x0, y0, x1, y1, h, s=0.02):
    pts = []
    for x in np.arange(x0, x1 + 1e-9, s):
        for z in np.arange(0.0, h + 1e-9, s):
            pts += [(x, y0, z), (x, y1, z)]
    for y in np.arange(y0, y1 + 1e-9, s):
        for z in np.arange(0.0, h + 1e-9, s):
            pts += [(x0, y, z), (x1, y, z)]
        for x in np.arange(x0, x1 + 1e-9, s):
            pts.append((x, y, h))
    return np.array(pts)


def surface_post(cx, cy, r, h=1.0, s=0.03):
    a = np.arange(0, 2 * math.pi, s / r)
    z = np.arange(0.0, h + 1e-9, s)
    A, Z = np.meshgrid(a, z)
    return np.stack([cx + r * np.cos(A).ravel(), cy + r * np.sin(A).ravel(), Z.ravel()], axis=1)


def facing(pts, ox, oy, cam_xy):
    """The points of a cylinder's surface (centre ox, oy) whose outward normal faces the camera."""
    if not len(pts):
        return pts
    nx, ny = pts[:, 0] - ox, pts[:, 1] - oy
    return pts[nx * (cam_xy[0] - pts[:, 0]) + ny * (cam_xy[1] - pts[:, 1]) > 0.0]


def box_gap(pose, box):
    """Smallest distance between the footprint rectangle and the box rectangle (0 = touching)."""
    x, y, th = pose
    c, s = math.cos(th), math.sin(th)
    fp = [(x + c * dx - s * dy, y + s * dx + c * dy) for dx, dy in
          ((FP[0], FP[1]), (-FP[0], FP[1]), (-FP[0], -FP[1]), (FP[0], -FP[1]))]
    x0, y0, x1, y1 = box[:4]
    bx = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

    def seg_d(p, a, b):
        ax, ay = a; vx, vy = b[0] - ax, b[1] - ay
        u = max(0.0, min(1.0, ((p[0] - ax) * vx + (p[1] - ay) * vy) / (vx * vx + vy * vy)))
        return math.hypot(p[0] - ax - u * vx, p[1] - ay - u * vy)

    def inside(p, poly):
        sign = None
        for a, b in zip(poly, poly[1:] + poly[:1]):
            cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
            if sign is None:
                sign = cr > 0
            elif (cr > 0) != sign:
                return False
        return True

    if any(inside(p, bx) for p in fp) or any(inside(p, fp) for p in bx):
        return 0.0
    return min(min(seg_d(p, a, b) for p in fp for a, b in zip(bx, bx[1:] + bx[:1])),
               min(seg_d(p, a, b) for p in bx for a, b in zip(fp, fp[1:] + fp[:1])))


class DepthSim(Node):
    def __init__(self):
        super().__init__('depthsim')
        spec = os.environ.get('DEPTHSIM_BOX', '')
        self.box = [float(v) for v in spec.split(',')] if spec else None
        self.posts = [tuple(float(v) for v in p.split(',')) for p in filter(None, os.environ.get('DEPTHSIM_POSTS', '').split(';'))]
        self.remove_after = float(os.environ.get('DEPTHSIM_REMOVE_AFTER', '0') or 0)
        self.remove_within = float(os.environ.get('DEPTHSIM_REMOVE_WITHIN', '2.5'))
        self.out = os.environ.get('DEPTHSIM_OUT')
        self.box_pts = surface_box(*self.box) if self.box else np.zeros((0, 3))
        self.floor = os.environ.get('DEPTHSIM_FLOOR', '0') == '1'
        self.obst = []
        for spec in filter(None, os.environ.get('DEPTHSIM_OBST', '').split(';')):
            f = spec.split(',')
            g = [float(v) if v else None for v in f[1:]] + [None] * 7
            self.obst.append(dict(h=0.15 if f[0].strip() == 'low' else 1.0, x=g[0], y=g[1], r=g[2],
                                  on=g[3] if g[3] is not None else -1e9, off=g[4] if g[4] is not None else 1e9,
                                  vx=g[5] or 0.0, vy=g[6] or 0.0))
        self.t_goal0 = None
        self.create_subscription(GoalStatusArray, '/robot_01/navigate_to_pose/_action/status', self.on_status, 10)
        self.tfb = Buffer(); TransformListener(self.tfb, self)
        t = TransformStamped(); t.header.frame_id, t.child_frame_id = 'base_footprint', 'sim_camera_optical'
        t.transform.translation.x, t.transform.translation.y, t.transform.translation.z = CAM
        t.transform.rotation.x, t.transform.rotation.y, t.transform.rotation.z, t.transform.rotation.w = -0.5, 0.5, -0.5, 0.5
        # and a level camera_link at the same place, as on the robot (depth_low_scan's scan frame)
        lv = TransformStamped(); lv.header.frame_id, lv.child_frame_id = 'base_footprint', 'camera_link'
        lv.transform.translation.x, lv.transform.translation.y, lv.transform.translation.z = CAM
        lv.transform.rotation.w = 1.0
        self.stb = StaticTransformBroadcaster(self); self.stb.sendTransform([t, lv])
        self.pub = self.create_publisher(PointCloud2, '/robot_01/camera/depth/points', 5)
        self.S = dict(min_gap=None, min_gap_pose=None, removed_at=None, stops=[], moving=True,
                      still_since=None, t0=time.time(), last_pose=None, path=[])
        self.create_timer(1 / 15, self.tick)
        self.create_timer(1.0, self.dump)

    def on_status(self, m):
        if self.t_goal0 is None and any(s.status == GoalStatus.STATUS_EXECUTING for s in m.status_list):
            self.t_goal0 = time.time()

    def obstacles_now(self):
        """[(x, y, r, h)] of the DEPTHSIM_OBST cylinders present now (goal time)."""
        tg = None if self.t_goal0 is None else time.time() - self.t_goal0
        out = []
        for o in self.obst:
            if tg is None:
                if o['on'] < 0:
                    out.append((o['x'], o['y'], o['r'], o['h']))
            elif o['on'] <= tg < o['off']:
                dt = tg - max(o['on'], 0.0)
                out.append((o['x'] + o['vx'] * dt, o['y'] + o['vy'] * dt, o['r'], o['h']))
        return out

    def pose(self):
        try:
            t = self.tfb.lookup_transform('odom', 'base_footprint', rclpy.time.Time())
        except Exception:
            return None
        q = t.transform.rotation
        return (t.transform.translation.x, t.transform.translation.y,
                math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)))

    def tick(self):
        p = self.pose()
        if p is None:
            return
        now = time.time() - self.S['t0']
        if self.box:
            gap = box_gap(p, self.box)
            if self.S['min_gap'] is None or gap < self.S['min_gap']:
                self.S['min_gap'], self.S['min_gap_pose'] = round(gap, 3), [round(v, 3) for v in p]
            lp = self.S['last_pose']
            v = math.hypot(p[0] - lp[0], p[1] - lp[1]) * 15 if lp else 0.0
            if v < 0.01:
                if self.S['still_since'] is None:
                    self.S['still_since'] = now
                    if gap < self.remove_within:
                        self.S['stops'].append({'t': round(now, 1), 'gap': round(gap, 3)})
                if self.remove_after and gap < self.remove_within and now - self.S['still_since'] >= self.remove_after:
                    self.get_logger().info(f'removing the box at t={now:.1f} s, gap {gap:.2f} m')
                    self.S['removed_at'] = round(now, 1); self.box = None; self.box_pts = np.zeros((0, 3))
            else:
                self.S['still_since'] = None
        self.S['last_pose'] = p
        if not self.S['path'] or math.hypot(p[0] - self.S['path'][-1][0], p[1] - self.S['path'][-1][1]) > 0.05:
            self.S['path'].append([round(v, 3) for v in p])
        cyl = self.obstacles_now()
        # a cylinder (person, post, low roller) shows the camera only its near half: until 27/11/2026 its back
        # was drawn too, which no LiDAR return explains (depth_lidar_filter kept ~half of a person's points)
        c0, s0 = math.cos(p[2]), math.sin(p[2])
        cam_xy = (p[0] + c0 * CAM[0], p[1] + s0 * CAM[0])
        extra = [facing(surface_post(x, y, r, h), x, y, cam_xy) for x, y, r, h in cyl]
        posts = [facing(surface_post(x, y, r, 1.0), x, y, cam_xy) for x, y, r in self.posts]
        pts = np.concatenate([self.box_pts] + posts + extra)
        pts = pts if len(pts) else None
        cloud = PointCloud2(); cloud.header.stamp = self.get_clock().now().to_msg(); cloud.header.frame_id = 'sim_camera_optical'
        cloud.height = 1; cloud.fields = [PointField(name=k, offset=4 * i, datatype=7, count=1) for i, k in enumerate('xyz')]
        cloud.point_step, cloud.is_dense = 12, True
        data = b''
        if pts is not None:
            c, s = math.cos(p[2]), math.sin(p[2])
            cx, cy = p[0] + c * CAM[0], p[1] + s * CAM[0]
            dx, dy, dz = pts[:, 0] - cx, pts[:, 1] - cy, pts[:, 2] - CAM[2]
            fx, fy = c * dx + s * dy, -s * dx + c * dy          # camera body frame: x ahead, y left, z up
            rng = np.sqrt(fx * fx + fy * fy + dz * dz)
            # the Astra's 0.6 m is depth along the optical axis, not the 3D distance: a low box 0.55 m
            # ahead returns nothing even though its top is farther than 0.6 m from the lens
            ok = (fx >= RMIN) & (np.abs(np.arctan2(fy, fx)) <= HFOV) & (np.abs(np.arctan2(dz, fx)) <= VFOV) & (rng <= RMAX)
            sel = np.stack([-fy[ok], -dz[ok], fx[ok]], axis=1).astype('<f4')   # optical: x right, y down, z ahead
            data = sel.tobytes()
        if self.floor:
            data += self.floor_points(p, cyl).astype('<f4').tobytes()
        cloud.width = len(data) // 12; cloud.row_step = len(data); cloud.data = data
        self.pub.publish(cloud)

    def floor_points(self, p, cyl):
        """Floor the camera sees (optical frame), minus what the box, posts and cylinders hide."""
        fx, fy = np.meshgrid(np.arange(0.66, 3.0, 0.05), np.arange(-1.7, 1.7, 0.05))
        fx, fy = fx.ravel(), fy.ravel()
        keep = np.abs(np.arctan2(fy, fx)) <= HFOV
        fx, fy = fx[keep], fy[keep]
        c, s = math.cos(p[2]), math.sin(p[2])
        cx, cy = p[0] + c * CAM[0], p[1] + s * CAM[0]
        hidden = np.zeros(fx.shape, bool)
        blockers = list(cyl) + [(x, y, r, 1.0) for x, y, r in self.posts]
        if self.box:
            x0, y0, x1, y1, h = self.box
            blockers.append(((x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0) / 2, h))
        for ox, oy, r, h in blockers:
            bx, by = c * (ox - cx) + s * (oy - cy), -s * (ox - cx) + c * (oy - cy)   # camera body frame
            dist = np.hypot(fx, fy)
            along = (fx * bx + fy * by) / dist
            off = np.abs(fx * by - fy * bx) / dist
            ray_h = CAM[2] * (1.0 - np.clip(along - r, 0.0, None) / dist)        # ray height at its front
            hidden |= (off <= r) & (along > 0) & (along < dist) & (ray_h <= h)
        fx, fy = fx[~hidden], fy[~hidden]
        dz = np.full(fx.shape, -CAM[2])
        return np.stack([-fy, -dz, fx], axis=1)

    def dump(self):
        if self.out:
            keep = {k: v for k, v in self.S.items() if k not in ('last_pose', 'still_since', 't0', 'moving')}
            json.dump(keep, open(self.out, 'w'))


def main():
    rclpy.init(); n = DepthSim()
    try:
        rclpy.spin(n)
    except KeyboardInterrupt:
        pass
    finally:
        n.dump()


if __name__ == '__main__':
    main()
