"""depth_lidar_filter: the depth points the LiDAR does not explain, for the camera-mode depth layers.

  camera/depth/points (Astra driver) + scan -> camera/depth/points_unexplained

A depth point within ``tol`` (m) of where the LiDAR saw something in the last ``window`` s is dropped
(both in the odom frame, from the EKF odom: a walking person's whole track counts, not only where the
legs were in the latest scan): the LiDAR sees that thing (a wall, a post, a person's legs) and clears
its own layer once it is gone. The depth
layer would keep its own marks of it, because it clears only against something taller than its
8 cm floor cut behind the mark (depth_filter_core.py). What is left is what the 0.47 m plane
misses: low boxes, table tops, bars. Points beyond ``grid_half`` (m) of the robot are kept.

No fresh scan (older than ``scan_max_age``) or no static TF yet: every point is passed on, the
camera-only behaviour. No odom: only the latest scan, in the base frame. At most ``max_rate`` clouds per second. Mounts come from /tf_static only (a
Python listener decoding all of /tf costs ~20 % of a J5005 core). It never commands motion. If it
dies, the depth layers stop getting points, their old marks stay, LiDAR and RPP keep working.
robot/docs/depth-camera.md section 6.5.
"""
import collections
import time

import numpy as np
import rclpy
from rclpy.node import Node
from nav_msgs.msg import Odometry
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from sensor_msgs.msg import LaserScan, PointCloud2
from sensor_msgs_py import point_cloud2
from tf2_msgs.msg import TFMessage

from robot_navigation.depth_filter_core import (
    chain, lidar_grid, pose_at, quat_matrix, scan_points, to_odom, unexplained)


def _stamp(header):
    return header.stamp.sec + header.stamp.nanosec * 1e-9


def _yaw(q):
    import math
    return math.atan2(2.0 * (q.w * q.z + q.x * q.y), 1.0 - 2.0 * (q.y * q.y + q.z * q.z))


class DepthLidarFilter(Node):

    def __init__(self):
        super().__init__('depth_lidar_filter')
        p = self.declare_parameter
        self.base = p('base_frame', 'base_footprint').value
        self.tol = float(p('tol', 0.08).value)
        self.res = float(p('grid_resolution', 0.04).value)
        self.half = float(p('grid_half', 4.0).value)
        self.scan_max_age = float(p('scan_max_age', 0.3).value)
        self.period = 1.0 / float(p('max_rate', 10.0).value)
        self.window = float(p('window', 0.4).value)
        self.static = {}
        self.scan = None
        self.odom = collections.deque(maxlen=60)          # ~2 s of the 30 Hz EKF
        self.tracks = collections.deque()                 # (receive time, Nx2 LiDAR returns in odom)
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
        self.create_timer(30.0, self._report)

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
        self.scan = (now, msg)
        lidar = chain(self.static, msg.header.frame_id, self.base)
        pose = pose_at(self.odom, _stamp(msg.header))
        if lidar is not None and pose is not None:
            self.tracks.append((now, to_odom(pose, scan_points(lidar, msg.angle_min, msg.angle_increment,
                                                                msg.ranges))))
        while self.tracks and now - self.tracks[0][0] > self.window:
            self.tracks.popleft()

    def _on_cloud(self, msg):
        now = time.monotonic()
        if now - self.last < self.period:
            return
        self.last = now
        pts = point_cloud2.read_points_numpy(msg, field_names=('x', 'y', 'z'), skip_nans=True)
        pts = np.asarray(pts, float).reshape(-1, 3)
        keep = np.ones(len(pts), bool)
        cam = chain(self.static, msg.header.frame_id, self.base)
        if len(pts) and cam is not None and self.scan is not None and now - self.scan[0] <= self.scan_max_age:
            R, t = cam
            base = pts @ R.T + t
            pose = pose_at(self.odom, _stamp(msg.header))
            if pose is not None and self.tracks:
                centre = np.array(pose[:2])
                seen = np.concatenate([xy for _, xy in self.tracks]) - centre
                grid = lidar_grid(seen, self.res, self.tol, self.half)
                here = np.concatenate([to_odom(pose, base[:, :2]) - centre, base[:, 2:]], axis=1)
                keep = unexplained(here, grid, self.res, self.half)
            else:
                scan = self.scan[1]
                lidar = chain(self.static, scan.header.frame_id, self.base)
                if lidar is not None:
                    grid = lidar_grid(scan_points(lidar, scan.angle_min, scan.angle_increment, scan.ranges),
                                      self.res, self.tol, self.half)
                    keep = unexplained(base, grid, self.res, self.half)
        self.passed += int(keep.sum())
        self.dropped += int((~keep).sum())
        self.pub.publish(point_cloud2.create_cloud_xyz32(msg.header, pts[keep].astype(np.float32)))

    def _report(self):
        total = self.passed + self.dropped
        if total:
            self.get_logger().info(f'depth points the LiDAR explains (dropped): {self.dropped / total:.0%} '
                                   f'of {total} in 30 s')
        self.passed = self.dropped = 0


def main():
    rclpy.init()
    node = DepthLidarFilter()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
