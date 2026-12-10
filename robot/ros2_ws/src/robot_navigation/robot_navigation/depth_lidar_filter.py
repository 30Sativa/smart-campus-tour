"""depth_lidar_filter: what the camera-mode depth layers mark, and the scan they clear along.

  camera/depth/points (Astra driver) + scan + odom -> camera/depth/points_unexplained   (marking)
                                                    -> camera/depth/scan_low            (clearing)
                                                    -> camera/depth/points_unexplained_wide (planner)

Marking: a depth point within ``tol`` (m, 0.15) of where the LiDAR saw something from ``window`` s before to
``ahead`` s after the cloud's stamp is dropped (odom frame, from the EKF odom, so a walking person's whole track
counts): the LiDAR sees that
thing (a wall, a person's legs) and clears its own layer once it is gone. What is left is what the 0.47 m
plane misses: low boxes, table tops, bars. Points within ``edge_trim_deg`` of the field's edge are dropped
too, so that every marked cell is crossed by the scan. What is left is widened by ``margin`` (5 cm) to the sides of
each point and away from the camera, in the horizontal plane (depth_scan_core.dilate). No fresh scan or no static TF yet: every point is
passed on. No odom: only the latest scan, in the base frame.

Planner: the marks of low things that stay put for ``wide_hold`` (1 s), widened by ``wide_margin`` (0.20 m), as
``camera/depth/points_unexplained_wide``, for the global costmap only, and only where the scan can clear them
(``wide_min_range`` 0.70 m out, inside the field). No odom: none.

Clearing: per azimuth bin, the nearest depth point 0.08-1.2 m high, else the farthest point the camera
returned there, else nothing (NaN: no data, no claim); depth_scan_core.py. Nav2 clears along it. A bin that
looks through the spot of a low thing marked earlier and now in the camera's blind zone (closer than
``blind_depth``, 0.62 m) claims nothing either (depth_scan_core.blind_bins). No odom: no such memory.

Releasing: a mark within ``attach_radius`` (0.45 m) of a LiDAR return when made came with that thing (a person's
shoes beside their legs); once no LiDAR return has been near it for ``attach_release`` (1 s) it is cleared along rays
from the camera, sent as the clouds of their ends on ``camera/depth/points_release`` (and a wider fan on ``..._wide``
for the planner's marks), which the depth layers clear along from 0 m. Without it a person who stood close left shoe
marks nearer than the camera sees, and the robot stood still for minutes (robot 1/12/2026).
depth_scan_core.AttachedMarks. 0 disables it. Clouds, not scans: a second LaserScan in a layer made Nav2's shared
laser projector corrupt the planner's heap (depth_scan_core.ray_ends).

Degraded mode: when the camera is blind (no cloud, or nothing returned in the centre of the view, for
``blind_after`` s; depth_scan_core.BlindWatch), Nav2's controller is asked for ``blind_speed_percent`` (50 %) of
its speed on ``speed_limit`` (nav2_msgs/SpeedLimit, what the controller server listens to), until the camera has
seen for ``blind_recover`` s. Low things the LiDAR misses are not seen meanwhile: half the speed gives the camera
twice the time to come back before the robot reaches one, and RPP then checks the full carrot ahead (min speed x
its time to collision). 0 disables it.

At most ``max_rate`` clouds per second. Mounts come from /tf_static only (a Python listener decoding all of
/tf costs ~20 % of a J5005 core). It never commands motion. If it dies, the depth layers neither mark nor
clear: their old marks stay, LiDAR and RPP keep working. robot/docs/depth-camera.md section 6.6.
"""
import collections
import math
import time

import numpy as np
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from nav_msgs.msg import Odometry
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from nav2_msgs.msg import SpeedLimit
from sensor_msgs.msg import LaserScan, PointCloud2
from std_msgs.msg import Header
from sensor_msgs_py import point_cloud2
from tf2_msgs.msg import TFMessage

from robot_navigation.depth_filter_core import (
    agreement, chain, lidar_grid, pose_at, quat_matrix, scan_points, to_odom, unexplained)
from robot_navigation.depth_scan_core import (
    AttachedMarks, BlindWatch, dilate, edge_trim, is_level, low_scan, no_data_share, ray_ends, release_ranges,
    staying, widen)


def _stamp(header):
    return header.stamp.sec + header.stamp.nanosec * 1e-9


def _yaw(q):
    return math.atan2(2.0 * (q.w * q.z + q.x * q.y), 1.0 - 2.0 * (q.y * q.y + q.z * q.z))


class DepthLidarFilter(Node):

    def __init__(self):
        super().__init__('depth_lidar_filter')
        p = self.declare_parameter
        self.base = p('base_frame', 'base_footprint').value
        # 0.15 m: with the camera mount calibrated, 91-100 % of the depth points of people walking past were
        # within 15 cm of the LiDAR's returns of the last 0.4 s, 77-85 % within 8 cm (robot bag 26/11/2026;
        # shoes and shins lead the knees the LiDAR sees). Sim 27/11: 8 cm left a standing person's shoes marked
        # and the robot never moved on; 25 cm let a low base 0.2 m in front of a post be passed 5 cm away.
        self.tol = float(p('tol', 0.15).value)
        self.res = float(p('grid_resolution', 0.04).value)
        self.half = float(p('grid_half', 4.0).value)
        self.scan_max_age = float(p('scan_max_age', 0.3).value)
        self.period = 1.0 / float(p('max_rate', 10.0).value)
        self.window = float(p('window', 0.4).value)
        self.scan_frame = p('scan_frame', 'camera_link').value
        # the Astra's measured field (robot 26/11/2026, optical azimuths -28.8..+27.0 deg): 28.9 deg to the
        # robot's left, 27.1 deg to its right
        self.angle_min = -math.radians(float(p('fov_right_deg', 27.1).value))
        self.angle_max = math.radians(float(p('fov_left_deg', 28.9).value))
        self.increment = math.radians(float(p('increment_deg', 0.5).value))
        self.trim = math.radians(float(p('edge_trim_deg', 1.5).value))
        self.z_min = float(p('min_height', 0.08).value)
        self.z_max = float(p('max_height', 1.2).value)
        self.range_max = float(p('range_max', 3.0).value)
        self.margin = float(p('margin', 0.05).value)
        # the planner's copy (global costmap) of the same marks: 0.20 m = the footprint's circumscribed minus its
        # inscribed radius, only where the scan clears it again (depth_scan_core.widen)
        self.wide_margin = float(p('wide_margin', 0.20).value)
        self.wide_min_range = float(p('wide_min_range', 0.70).value)
        # ... and only for what stays put for 1 s (depth_scan_core.staying)
        self.wide_hold = float(p('wide_hold', 1.0).value)
        self.low_history = []
        # bins looking through a low thing's spot the camera no longer sees do not clear (blind_bins)
        self.blind_depth = float(p('blind_depth', 0.62).value)
        self.blind_memory = {}
        self.static = {}
        self.scan = None
        self.odom = collections.deque(maxlen=60)          # ~2 s of the 30 Hz EKF
        self.ahead = float(p('ahead', 0.15).value)
        self.cloud_delay = float(p('cloud_delay', 0.125).value)   # s the camera's stamp is late
        self.tracks = collections.deque()                 # (scan stamp, Nx2 LiDAR returns in odom)
        self.last = 0.0
        self.passed = self.dropped = 0
        latched = QoSProfile(depth=100, durability=DurabilityPolicy.TRANSIENT_LOCAL,
                             reliability=ReliabilityPolicy.RELIABLE)
        self.create_subscription(TFMessage, '/tf_static', self._on_static, latched)
        self.create_subscription(LaserScan, p('scan_topic', 'scan').value, self._on_scan,
                                 qos_profile_sensor_data)
        self.create_subscription(Odometry, p('odom_topic', 'odom').value, self._on_odom, 20)
        self.create_subscription(PointCloud2, p('input', 'camera/depth/points').value, self._on_cloud,
                                 qos_profile_sensor_data)
        self.pub = self.create_publisher(PointCloud2, p('output', 'camera/depth/points_unexplained').value,
                                         qos_profile_sensor_data)
        self.scan_pub = self.create_publisher(LaserScan, p('scan_output', 'camera/depth/scan_low').value,
                                              qos_profile_sensor_data)
        self.wide_pub = self.create_publisher(PointCloud2, p('wide_output', 'camera/depth/points_unexplained_wide').value,
                                              qos_profile_sensor_data)
        self.scans = self.no_data_bins = self.bins = 0
        # health, in the 30 s report: how old a cloud is when handled and how long handling takes (a busy CPU
        # delays the marks RPP stops on), whether clouds and scans still arrive, and whether the camera still
        # agrees with the LiDAR at the LiDAR's height (a turned camera mount, robot 26/11/2026)
        self.received = 0
        self.unfiltered = self.latest_only = 0     # clouds not compared with the LiDAR / only with its latest scan
        self.ages, self.durations = [], []
        self.align = []
        self.align_low = 0       # consecutive 30 s reports with a low agreement
        self.lidar_z = float(p('lidar_height', 0.473).value)
        self.last_cloud = self.last_scan = None
        self.create_timer(30.0, self._report)
        self.create_timer(1.0, self._watch)
        self.blind_percent = float(p('blind_speed_percent', 50.0).value)
        self.blind_half = math.radians(float(p('blind_half_deg', 20.0).value))
        self.blind = BlindWatch(time.monotonic(), float(p('blind_after', 1.0).value),
                                float(p('blind_recover', 2.0).value), float(p('blind_share', 0.8).value))
        self.blind_since = None
        self.blind_published = 0.0
        if self.blind_percent > 0.0:
            self.speed_pub = self.create_publisher(SpeedLimit, p('speed_limit_topic', 'speed_limit').value, 10)
            self.create_timer(0.2, self._degraded)
        # Marks that came with something the LiDAR sees (a person's shoes) are cleared once it has gone
        # (depth_scan_core.AttachedMarks): rays from the camera through them, on their own clearing scans the depth
        # layers take from 0 m, for `release_hold` s; the wide marks the planner sees get a wider fan.
        self.attach_radius = float(p('attach_radius', 0.45).value)
        self.attached = AttachedMarks(self.attach_radius, float(p('attach_release', 1.0).value))
        self.release_hold = float(p('release_hold', 1.0).value)
        self.releases = collections.deque()               # (until stamp, Nx2 odom points to clear)
        self.released = 0
        if self.attach_radius > 0.0:
            self.release_pub = self.create_publisher(
                PointCloud2, p('release_output', 'camera/depth/points_release').value, qos_profile_sensor_data)
            self.release_wide_pub = self.create_publisher(
                PointCloud2, p('release_wide_output', 'camera/depth/points_release_wide').value,
                qos_profile_sensor_data)
            self.create_timer(0.2, self._publish_release)

    def _on_static(self, msg):
        for t in msg.transforms:
            q, v = t.transform.rotation, t.transform.translation
            self.static[t.child_frame_id] = (t.header.frame_id, (quat_matrix(q.x, q.y, q.z, q.w),
                                                                 np.array([v.x, v.y, v.z])))

    def _on_odom(self, msg):
        q = msg.pose.pose
        self.odom.append((_stamp(msg.header), q.position.x, q.position.y, _yaw(q.orientation)))

    def _on_scan(self, msg):
        now = time.monotonic()
        self.last_scan = now
        self.scan = (now, msg)
        stamp = _stamp(msg.header)
        lidar = chain(self.static, msg.header.frame_id, self.base)
        pose = pose_at(self.odom, stamp)
        if lidar is not None and pose is not None:
            self.tracks.append((stamp, to_odom(pose, scan_points(lidar, msg.angle_min, msg.angle_increment,
                                                                  msg.ranges))))
            if self.attach_radius > 0.0:
                gone = self.attached.update(stamp, self.tracks[-1][1], pose[:2])
                if len(gone):
                    self.releases.append((stamp + self.release_hold, gone))
                    self.released += len(gone)
        while self.tracks and stamp - self.tracks[0][0] > self.window + self.ahead + 1.0:
            self.tracks.popleft()

    def _on_cloud(self, msg):
        now = time.monotonic()
        self.last_cloud = now
        self.received += 1
        if now - self.last < self.period:
            return
        self.last = now
        self.ages.append(self.get_clock().now().nanoseconds * 1e-9 - _stamp(msg.header))
        # The Astra stamps a cloud ~0.125 s after it took it (robot 1/12/2026, turning on the spot: the depth points
        # met the LiDAR returns 37 % with the pose at their stamp, 70 % 0.125 s earlier; driving straight it hardly
        # matters). Turning at 0.45 rad/s that drew walls 3 deg aside, 6-11 cm off where the LiDAR saw them, and the
        # layers marked them beside the robot, where the camera cannot clear them. Everything here, and every output,
        # uses the capture time.
        cap = _stamp(msg.header) - self.cloud_delay
        hdr = Header(frame_id=msg.header.frame_id)
        hdr.stamp.sec = int(math.floor(cap))
        hdr.stamp.nanosec = int((cap - math.floor(cap)) * 1e9)
        pts = point_cloud2.read_points_numpy(msg, field_names=('x', 'y', 'z'), skip_nans=True)
        pts = np.asarray(pts, float).reshape(-1, 3)
        keep = np.ones(len(pts), bool)
        cam = chain(self.static, msg.header.frame_id, self.base)
        frame = chain(self.static, self.scan_frame, self.base)
        base = pts @ cam[0].T + cam[1] if cam is not None and len(pts) else np.zeros((0, 3))
        ranges = None
        if cam is not None and frame is not None and is_level(frame):
            self._publish_scan(hdr.stamp, low_scan(base, frame, self.z_min, self.z_max, self.angle_min,
                                                          self.angle_max, self.increment, self.range_max))
            if len(base):
                keep &= edge_trim(base, frame, self.angle_min, self.angle_max, self.trim)
        else:
            self.get_logger().warn(f'no level static TF {self.scan_frame} -> {self.base} (or none for the cloud); '
                                   'no scan: the depth layers do not clear', throttle_duration_sec=30.0)
        if len(pts) and cam is not None and self.scan is not None and now - self.scan[0] <= self.scan_max_age:
            stamp = cap
            pose = pose_at(self.odom, stamp)
            # the scans stamped within window before and `ahead` after the cloud: matched by stamp, so a cloud
            # handled late (a busy CPU) is still compared with what the LiDAR saw when the camera did
            near = [xy for t, xy in self.tracks if -self.window <= t - stamp <= self.ahead]
            if pose is not None and near:
                centre = np.array(pose[:2])
                seen = np.concatenate(near) - centre
                grid = lidar_grid(seen, self.res, self.tol, self.half)
                here = np.concatenate([to_odom(pose, base[:, :2]) - centre, base[:, 2:]], axis=1)
                keep &= unexplained(here, grid, self.res, self.half)
                if self.attach_radius > 0.0 and keep.any():
                    self.attached.mark(stamp, here[keep, :2] + centre, seen + centre, centre)
            else:
                self.latest_only += 1
                scan = self.scan[1]
                lidar = chain(self.static, scan.header.frame_id, self.base)
                if lidar is not None:
                    grid = lidar_grid(scan_points(lidar, scan.angle_min, scan.angle_increment, scan.ranges),
                                      self.res, self.tol, self.half)
                    keep &= unexplained(base, grid, self.res, self.half)
        elif len(pts):
            self.unfiltered += 1
        self.passed += int(keep.sum())
        self.dropped += int((~keep).sum())
        out = pts[keep]
        if self.margin > 0 and cam is not None and len(out):
            # widen in the base frame (horizontal), back into the cloud's own frame
            out = (dilate(base[keep], self.margin, cam[1][:2]) - cam[1]) @ cam[0]
        self.pub.publish(point_cloud2.create_cloud_xyz32(hdr, out.astype(np.float32)))
        wide = np.zeros((0, 3))
        pose = pose_at(self.odom, cap)
        if cam is not None and frame is not None and pose is not None:
            low = base[keep] if len(base) else base
            low = low[(low[:, 2] >= self.z_min) & (low[:, 2] <= self.z_max)]
            low = low[staying(to_odom(pose, low[:, :2]), cap, self.low_history, self.wide_hold)]
            wide = widen(low, frame, self.wide_margin, self.wide_min_range, self.range_max - 0.01,
                         self.angle_min + self.trim, self.angle_max - self.trim)
            wide = (wide - cam[1]) @ cam[0]
        self.wide_pub.publish(point_cloud2.create_cloud_xyz32(hdr, wide.astype(np.float32)))
        if len(self.ages) % 30 == 1 and len(base) and self.scan is not None:
            scan = self.scan[1]
            lidar = chain(self.static, scan.header.frame_id, self.base)
            if lidar is not None:
                share, n = agreement(base, scan_points(lidar, scan.angle_min, scan.angle_increment, scan.ranges),
                                     self.lidar_z)
                if n >= 200:
                    self.align.append(share)
        self.durations.append(time.monotonic() - now)

    def _publish_release(self):
        """The clearing rays' ends for the released marks still within release_hold; an empty cloud otherwise, so
        that the layers' last clearing observation never keeps clearing."""
        if not self.odom:
            return
        stamp, x, y, yaw = self.odom[-1]
        while self.releases and self.releases[0][0] < stamp:
            self.releases.popleft()
        frame = chain(self.static, self.scan_frame, self.base)
        if frame is None:
            return
        n, inc = 720, math.radians(0.5)
        pts = np.concatenate([p for _, p in self.releases]) if self.releases else np.zeros((0, 2))
        if len(pts):
            c, s_ = math.cos(yaw), math.sin(yaw)
            d = pts - (x, y)
            base = np.stack([c * d[:, 0] + s_ * d[:, 1], -s_ * d[:, 0] + c * d[:, 1]], axis=1)
            fyaw = math.atan2(frame[0][1, 0], frame[0][0, 0])
            d = base - frame[1][:2]
            cf, sf = math.cos(fyaw), math.sin(fyaw)
            pts = np.stack([cf * d[:, 0] + sf * d[:, 1], -sf * d[:, 0] + cf * d[:, 1]], axis=1)
        hdr = Header(frame_id=self.scan_frame)
        hdr.stamp.sec = int(stamp)
        hdr.stamp.nanosec = int((stamp - hdr.stamp.sec) * 1e9)
        for pub, pad, beyond in ((self.release_pub, self.margin + 0.05, self.margin + 0.07),
                                 (self.release_wide_pub, self.wide_margin + 0.05, self.wide_margin + 0.07)):
            ends = ray_ends(release_ranges(pts, -math.pi, inc, n, pad, beyond), -math.pi, inc)
            pub.publish(point_cloud2.create_cloud_xyz32(hdr, ends.astype(np.float32)))

    def _publish_scan(self, stamp, ranges):
        out = LaserScan()
        out.header.stamp = stamp
        out.header.frame_id = self.scan_frame
        out.angle_min = self.angle_min
        out.angle_increment = self.increment
        out.angle_max = self.angle_min + (len(ranges) - 1) * self.increment
        out.range_min = 0.0
        out.range_max = self.range_max
        out.ranges = ranges.astype(np.float32).tolist()
        self.scan_pub.publish(out)
        self.scans += 1
        self.bins += len(ranges)
        self.no_data_bins += int(np.isnan(ranges).sum())
        self.blind.cloud(time.monotonic(), no_data_share(ranges, self.angle_min, self.increment, self.blind_half))

    def _degraded(self):
        now = time.monotonic()
        was = self.blind.blind
        blind = self.blind.update(now)
        if blind is None:
            return
        if blind != was:
            if blind:
                self.blind_since = now
                self.get_logger().warn(
                    f'camera blind (no depth, or nothing in the centre of the view, for {self.blind.after:.1f} s): '
                    f'speed limited to {self.blind_percent:.0f} %, low things the LiDAR misses are not seen')
            elif was is None:
                self.get_logger().info('camera sees: no speed limit')
            else:
                lasted = '' if self.blind_since is None else f' after {now - self.blind_since:.1f} s'
                self.get_logger().info(f'camera sees again{lasted}: speed limit off')
        # on a change, and again every second while blind (a restarted controller forgets it)
        if blind != was or (blind and now - self.blind_published >= 1.0):
            msg = SpeedLimit()
            msg.header.stamp = self.get_clock().now().to_msg()
            msg.percentage = True
            msg.speed_limit = self.blind_percent if blind else 0.0
            self.speed_pub.publish(msg)
            self.blind_published = now

    def _watch(self):
        now = time.monotonic()
        if self.last_cloud is not None and now - self.last_cloud > 2.0:
            self.get_logger().warn(f'no depth cloud for {now - self.last_cloud:.0f} s: camera mode marks and clears '
                                   'nothing new, low things the LiDAR misses are not seen', throttle_duration_sec=10.0)
        if self.last_scan is not None and now - self.last_scan > 2.0:
            self.get_logger().warn(f'no LiDAR scan for {now - self.last_scan:.0f} s: every depth point is marked '
                                   '(people too)', throttle_duration_sec=10.0)

    def _watch(self):
        now = time.monotonic()
        if self.last_cloud is not None and now - self.last_cloud > 2.0:
            self.get_logger().warn(f'no depth cloud for {now - self.last_cloud:.0f} s: camera mode marks and clears '
                                   'nothing new, low things the LiDAR misses are not seen', throttle_duration_sec=10.0)
        if self.last_scan is not None and now - self.last_scan > 2.0:
            self.get_logger().warn(f'no LiDAR scan for {now - self.last_scan:.0f} s: every depth point is marked '
                                   '(people too)', throttle_duration_sec=10.0)

    def _report(self):
        total = self.passed + self.dropped
        if total or self.scans:
            self.get_logger().info(f'depth points marked {self.passed} of {total} in 30 s (dropped: LiDAR sees '
                                   f'them, or at the field edge); {self.scans} low scans, '
                                   f'{self.no_data_bins / max(1, self.bins):.0%} of bins without depth data; '
                                   f'{self.released} marks cleared after what they came with had gone, '
                                   f'{len(self.attached.cells)} still with it')
            self.released = 0
        if self.ages:
            age, dur = np.array(self.ages) * 1e3, np.array(self.durations) * 1e3
            self.get_logger().info(
                f'clouds: {len(age)} handled of {self.received} received; age when handled median {np.median(age):.0f} '
                f'max {age.max():.0f} ms; handling median {np.median(dur):.0f} max {dur.max():.0f} ms; '
                f'{self.unfiltered} not compared with the LiDAR (no scan within {self.scan_max_age} s), '
                f'{self.latest_only} with its latest scan only (no odom track)')
        if self.align:
            # One low report happens when a person walks right in front (sim 29/11: 3-79 % once, then 100 %).
            # Two in a row (a minute) is the mount: 8.25 deg off gave 0 % and 0-34 %, 4 deg 0 % then 52-58 %
            # (4 deg still passed every sim test, 8.25 deg did not).
            share = float(np.median(self.align))
            self.align_low = self.align_low + 1 if share < 0.5 else 0
            msg = (f'camera vs LiDAR at {self.lidar_z:.2f} m: {share:.0%} of the depth points within 5 cm of a LiDAR '
                   f'return ({len(self.align)} checks)')
            if self.align_low >= 2:
                self.get_logger().warn(msg + ' for a minute: the camera mount (camera_yaw) may be off, run '
                                       'robot/tools/depth_camera/mount_check.py')
            else:
                self.get_logger().info(msg)
        self.passed = self.dropped = 0
        self.scans = self.no_data_bins = self.bins = 0
        self.received = self.unfiltered = self.latest_only = 0
        self.ages, self.durations, self.align = [], [], []


def main():
    rclpy.init()
    node = DepthLidarFilter()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
