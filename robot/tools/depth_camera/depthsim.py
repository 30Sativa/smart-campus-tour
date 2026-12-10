#!/usr/bin/env python3
"""Depth camera stand-in for the offline Nav2 sim (robot/tools/depth_camera/avoid_sim.sh, nav2_bench/sim/sonar).

Publishes /robot_01/camera/depth/points like the Astra driver: an organized 160 x 120 cloud in the optical
frame with NaN where nothing returns, ray-cast per pixel from the TRUE robot pose (depth_render.py): map walls
2 m tall, a glossy floor that returns only DEPTHSIM_FLOOR of its pixels, the box, the posts and the things of
sim/world.py (people with legs and shoes, low rollers, posts), occlusion, noise and dropout, nothing whose
depth along the optical axis is under 0.6 m. Camera at the CAD mount (0.394 m ahead, 0.273 m up), 12 Hz.

Env: DEPTHSIM_BOX "x0,y0,x1,y1,h" (a low box, world coordinates); DEPTHSIM_POSTS "x,y,r;..." (the NAVSIM_OBST
posts the LiDAR sees, 1.0 m tall); DEPTHSIM_REMOVE_AFTER s: remove the box once the robot has stood still that
long within DEPTHSIM_REMOVE_WITHIN m (default 2.5) of it; DEPTHSIM_OUT: JSON summary (closest footprint-box
gap, stops, removal), rewritten every second. DEPTHSIM_FLOOR: share of floor pixels that return (0 = glossy,
1 = matte; default 0.1 as measured 26/11/2026). DEPTHSIM_OBST: sim/world.py things (kind,x,y,r[,t_on[,t_off
[,vx,vy]]][,@d]; times after the first goal starts executing). NAVSIM_MAP: the map whose walls it draws (default
map2). DEPTHSIM_DROPOUT "t0,t1,nan|stop": between goal times t0 and t1 the camera returns nothing (all-NaN
frames: covered or blinded) or stops publishing (driver stall). DEPTHSIM_SEED. DEPTHSIM_CAM_YAW deg: an
uncalibrated mount (the camera looks that far left, the TF says straight). DEPTHSIM_STAMP_LATE s (0.125): each cloud is
stamped that much after the moment it shows, as the robot's Astra does (1/12/2026).
"""
import json, math, os, time
import numpy as np
import rclpy
from rclpy.node import Node
from action_msgs.msg import GoalStatus, GoalStatusArray
from geometry_msgs.msg import TransformStamped
from nav_msgs.msg import Odometry
from rclpy.qos import QoSProfile
from sensor_msgs.msg import PointCloud2, PointField
from tf2_ros import Buffer, StaticTransformBroadcaster, TransformListener
import yaml

import sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'nav2_bench', 'sim'))
import depth_render  # noqa: E402
import world  # noqa: E402

CAM = (0.394, 0.0, 0.2728)
FP = (0.4011, 0.2814)                  # footprint half length / half width
HFOV, VFOV, RMIN, RMAX = math.radians(29), math.radians(22.5), 0.6, 8.0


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
        f = os.environ.get('DEPTHSIM_FLOOR', '0.1')
        self.floor_p = float(f) if f else 0.1
        self.things = world.load(os.environ.get('DEPTHSIM_OBST', ''))
        # DEPTHSIM_CAM_YAW deg: the camera really looks that far left while the TF says straight (the robot's
        # mount, 26/11/2026: ~8 deg, robot/docs/depth-camera.md 6.6)
        self.cam_yaw = math.radians(float(os.environ.get('DEPTHSIM_CAM_YAW', '0') or 0))
        d = os.environ.get('DEPTHSIM_DROPOUT', '')
        self.dropout = (float(d.split(',')[0]), float(d.split(',')[1]), d.split(',')[2]) if d else None
        self.rng = np.random.default_rng(int(os.environ.get('DEPTHSIM_SEED', os.environ.get('NAVSIM_SEED', '0'))))
        mp = os.environ.get('NAVSIM_MAP') or os.path.expanduser('~/smart-campus-tour/robot/robot_maps/map2.yaml')
        meta = yaml.safe_load(open(mp))
        from PIL import Image
        img = np.array(Image.open(os.path.join(os.path.dirname(mp), meta['image'])).convert('L'), float)
        self.grid = depth_render.Grid(((255.0 - img) / 255.0 > meta['occupied_thresh'])[::-1],
                                      meta['resolution'], meta['origin'][:2])
        self.t_goal0 = None
        self.create_subscription(GoalStatusArray, '/robot_01/navigate_to_pose/_action/status', self.on_status, 10)
        self.tfb = Buffer(); TransformListener(self.tfb, self)
        # The robot model's own pose topic, newest message only. The TF listener shares this node's thread with the
        # renderer: on a loaded machine /tf queued up behind the frames and the newest pose it held was up to 3 s old.
        self.odom = None
        self.stamp_late = float(os.environ.get('DEPTHSIM_STAMP_LATE', '0.125'))
        self.create_subscription(Odometry, '/robot_01/odom', self.on_odom, QoSProfile(depth=1))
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
        self.create_timer(1 / 12, self.tick)
        self.create_timer(1.0, self.dump)

    def on_status(self, m):
        if self.t_goal0 is None and any(s.status == GoalStatus.STATUS_EXECUTING for s in m.status_list):
            self.t_goal0 = time.time()

    def tg(self):
        return None if self.t_goal0 is None else time.time() - self.t_goal0

    def on_odom(self, m):
        q = m.pose.pose.orientation
        self.odom = (m.pose.pose.position.x, m.pose.pose.position.y,
                     math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)), m.header.stamp)

    def pose(self):
        """(x, y, yaw, stamp): the newest robot pose (odom topic, else TF), with its own stamp."""
        if self.odom is not None:
            return self.odom
        try:
            t = self.tfb.lookup_transform('odom', 'base_footprint', rclpy.time.Time())
        except Exception:
            return None
        q = t.transform.rotation
        return (t.transform.translation.x, t.transform.translation.y,
                math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)), t.header.stamp)

    def tick(self):
        # The frame's moment is the pose's own stamp, so pose, people and stamp agree. Stamped "now" with a pose
        # seconds old (1/12/2026), a frame taken while the robot turned drew the walls 5-30 deg off and the filter
        # marked them in the corridor.
        p = self.pose()
        if p is None:
            return
        stamp_msg = p[3]; p = p[:3]
        t_frame = stamp_msg.sec + stamp_msg.nanosec * 1e-9
        now = time.time() - self.S['t0']
        if self.box:
            gap = box_gap(p, self.box)
            if self.S['min_gap'] is None or gap < self.S['min_gap']:
                self.S['min_gap'], self.S['min_gap_pose'] = round(gap, 3), [round(v, 3) for v in p]
            lp = self.S['last_pose']
            v = math.hypot(p[0] - lp[0], p[1] - lp[1]) * 12 if lp else 0.0
            if v < 0.01:
                if self.S['still_since'] is None:
                    self.S['still_since'] = now
                    if gap < self.remove_within:
                        self.S['stops'].append({'t': round(now, 1), 'gap': round(gap, 3)})
                if self.remove_after and gap < self.remove_within and now - self.S['still_since'] >= self.remove_after:
                    self.get_logger().info(f'removing the box at t={now:.1f} s, gap {gap:.2f} m')
                    self.S['removed_at'] = round(now, 1); self.box = None
            else:
                self.S['still_since'] = None
        self.S['last_pose'] = p
        if not self.S['path'] or math.hypot(p[0] - self.S['path'][-1][0], p[1] - self.S['path'][-1][1]) > 0.05:
            self.S['path'].append([round(v, 3) for v in p])
        tg = None if self.t_goal0 is None else t_frame - self.t_goal0
        stall = False
        parts = [('cyl', x, y, r, 0.0, 1.0) for x, y, r in self.posts]
        if self.box:
            x0, y0, x1, y1, h = self.box
            parts.append(('box', (x0 + x1) / 2, (y0 + y1) / 2, 0.0, (x1 - x0) / 2, (y1 - y0) / 2, 0.0, h))
        for th in self.things:
            parts += th.parts(tg, p)
        depth = depth_render.render(p, CAM, parts, self.grid, self.floor_p, self.rng, cam_yaw=self.cam_yaw)
        if self.dropout and tg is not None and self.dropout[0] <= tg < self.dropout[1]:
            if self.dropout[2] == 'stop':
                stall = True
            depth[:] = np.nan
        if stall:
            return
        # stamped late like the Astra (DEPTHSIM_STAMP_LATE s, 0.125 measured on the robot 1/12/2026)
        late = t_frame + self.stamp_late
        cloud = PointCloud2(); cloud.header.frame_id = 'sim_camera_optical'
        cloud.header.stamp.sec = int(math.floor(late)); cloud.header.stamp.nanosec = int((late - math.floor(late)) * 1e9)
        cloud.height, cloud.width = depth_render.H, depth_render.W
        cloud.fields = [PointField(name=k, offset=4 * i, datatype=7, count=1) for i, k in enumerate('xyz')]
        cloud.point_step, cloud.row_step, cloud.is_dense = 12, 12 * depth_render.W, False
        cloud.data = depth_render.optical_points(depth).tobytes()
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
