"""depth_lidar_filter: the depth points the LiDAR does not explain, for the camera-mode depth layers.

  camera/depth/points (Astra driver) + scan -> camera/depth/points_unexplained

A depth point within ``tol`` (m) of a LiDAR return, in the base frame, is dropped: the LiDAR sees
that thing (a wall, a post, a person's legs) and clears its own layer once it is gone. The depth
layer would keep its own marks of it, because it clears only against something taller than its
8 cm floor cut behind the mark (depth_filter_core.py). What is left is what the 0.47 m plane
misses: low boxes, table tops, bars. Points beyond ``grid_half`` (m) of the robot are kept.

No fresh scan (older than ``scan_max_age``) or no static TF yet: every point is passed on, the
camera-only behaviour. At most ``max_rate`` clouds per second. Mounts come from /tf_static only (a
Python listener decoding all of /tf costs ~20 % of a J5005 core). It never commands motion. If it
dies, the depth layers stop getting points, their old marks stay, LiDAR and RPP keep working.
robot/docs/depth-camera.md section 6.5.
"""
import time

import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from sensor_msgs.msg import LaserScan, PointCloud2
from sensor_msgs_py import point_cloud2
from tf2_msgs.msg import TFMessage

from robot_navigation.depth_filter_core import (
    chain, lidar_grid, quat_matrix, scan_points, unexplained)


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
        self.static = {}
        self.scan = None
        self.last = 0.0
        self.passed = self.dropped = 0
        latched = QoSProfile(depth=100, durability=DurabilityPolicy.TRANSIENT_LOCAL,
                             reliability=ReliabilityPolicy.RELIABLE)
        self.create_subscription(TFMessage, '/tf_static', self._on_static, latched)
        self.create_subscription(LaserScan, p('scan_topic', 'scan').value, self._on_scan,
                                 qos_profile_sensor_data)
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

    def _on_scan(self, msg):
        self.scan = (time.monotonic(), msg)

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
            scan = self.scan[1]
            lidar = chain(self.static, scan.header.frame_id, self.base)
            if lidar is not None:
                R, t = cam
                grid = lidar_grid(scan_points(lidar, scan.angle_min, scan.angle_increment, scan.ranges),
                                  self.res, self.tol, self.half)
                keep = unexplained(pts @ R.T + t, grid, self.res, self.half)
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
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
