"""depth_low_scan: the depth cloud's low band as a LaserScan, for the camera-mode depth layers to clear.

  camera/depth/points (Astra driver) -> camera/depth/scan_low (frame camera_link)

Per bin, the nearest depth point 0.08-1.2 m above the floor; +inf where there is none (depth_scan_core.py).
The depth layers clear along it (inf_is_valid) and mark from the cloud itself. No scan while the cloud has
fewer than min_points valid points: nothing is cleared, the marks stay. Mounts come from /tf_static only.
At most max_rate scans per second. It never commands motion; if it dies, the depth layers keep marking
but no longer clear, and their marks stay. robot/docs/depth-camera.md section 6.6.
"""
import math

import numpy as np
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from sensor_msgs.msg import LaserScan, PointCloud2
from sensor_msgs_py import point_cloud2
from tf2_msgs.msg import TFMessage

from robot_navigation.depth_scan_core import chain, is_level, low_scan, quat_matrix


class DepthLowScan(Node):

    def __init__(self):
        super().__init__('depth_low_scan')
        p = self.declare_parameter
        self.base = p('base_frame', 'base_footprint').value
        self.frame = p('scan_frame', 'camera_link').value
        self.z_min = float(p('min_height', 0.08).value)
        self.z_max = float(p('max_height', 1.2).value)
        # the Astra's measured field (robot 26/11/2026, optical azimuths -28.8..+27.0 deg): 28.9 deg to
        # the robot's left, 27.1 deg to its right. The scan reaches extend_deg further: a 5 cm cell
        # marked by a point at the edge pokes out of the field, and a ray inside it would miss that
        # cell for good (26/11 bag: 4 such cells kept at 0 extension, none at 1 deg).
        ext = float(p('extend_deg', 1.5).value)
        self.angle_min = -math.radians(float(p('fov_right_deg', 27.1).value) + ext)
        self.angle_max = math.radians(float(p('fov_left_deg', 28.9).value) + ext)
        self.increment = math.radians(float(p('increment_deg', 0.5).value))
        self.range_max = float(p('range_max', 3.0).value)
        # 0 valid points = the camera is covered, blinded or has something under 0.6 m filling its view
        # (robot 25/11/2026: 122/122 such frames); an open view over a glossy floor still has hundreds
        self.min_points = int(p('min_points', 10).value)
        self.period = 1.0 / float(p('max_rate', 10.0).value)
        self.static = {}
        self.last = None
        self.counts = {'scans': 0, 'blind': 0, 'empty_bins': 0, 'bins': 0}
        latched = QoSProfile(depth=100, durability=DurabilityPolicy.TRANSIENT_LOCAL,
                             reliability=ReliabilityPolicy.RELIABLE)
        self.create_subscription(TFMessage, '/tf_static', self._on_static, latched)
        self.create_subscription(PointCloud2, p('input', 'camera/depth/points').value, self._on_cloud,
                                 qos_profile_sensor_data)
        self.pub = self.create_publisher(LaserScan, p('output', 'camera/depth/scan_low').value,
                                         qos_profile_sensor_data)
        self.create_timer(30.0, self._report)

    def _on_static(self, msg):
        for t in msg.transforms:
            q, v = t.transform.rotation, t.transform.translation
            self.static[t.child_frame_id] = (t.header.frame_id, (quat_matrix(q.x, q.y, q.z, q.w),
                                                                 np.array([v.x, v.y, v.z])))

    def _on_cloud(self, msg):
        stamp = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        if self.last is not None and 0.0 <= stamp - self.last < self.period:
            return
        cam = chain(self.static, msg.header.frame_id, self.base)
        scan = chain(self.static, self.frame, self.base)
        if cam is None or scan is None:
            missing = msg.header.frame_id if cam is None else self.frame
            self.get_logger().warn(f'no static TF {missing} -> {self.base} yet; no scan, the depth layers do '
                                   'not clear', throttle_duration_sec=30.0)
            return
        if not is_level(scan):
            self.get_logger().error(f'{self.frame} is not level; no scan', throttle_duration_sec=30.0)
            return
        self.last = stamp
        pts = np.asarray(point_cloud2.read_points_numpy(msg, field_names=('x', 'y', 'z'), skip_nans=True),
                         float).reshape(-1, 3)
        ranges = low_scan(pts @ cam[0].T + cam[1] if len(pts) else pts, scan, self.z_min, self.z_max,
                          self.angle_min, self.angle_max, self.increment, self.min_points)
        if ranges is None:
            self.counts['blind'] += 1
            return
        out = LaserScan()
        out.header.stamp = msg.header.stamp
        out.header.frame_id = self.frame
        out.angle_min = self.angle_min
        out.angle_increment = self.increment
        out.angle_max = out.angle_min + (len(ranges) - 1) * self.increment
        out.range_min = 0.0
        out.range_max = self.range_max
        out.ranges = ranges.astype(np.float32).tolist()
        self.pub.publish(out)
        self.counts['scans'] += 1
        self.counts['bins'] += len(ranges)
        self.counts['empty_bins'] += int(np.isinf(ranges).sum())

    def _report(self):
        c = self.counts
        if c['scans'] or c['blind']:
            self.get_logger().info(f'low scans {c["scans"]}, skipped (camera blind) {c["blind"]}, bins with '
                                   f'nothing low {c["empty_bins"] / max(1, c["bins"]):.0%} in 30 s')
        self.counts = {k: 0 for k in c}


def main():
    rclpy.init()
    node = DepthLowScan()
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
