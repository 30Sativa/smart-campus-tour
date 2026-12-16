"""Publishes AMCL initial pose from the web initial-pose command (ADR-0100)."""

from __future__ import annotations

from typing import Callable


def create_initial_pose_publisher(node) -> Callable[[dict[str, object]], None]:
    """Create a publisher on relative topic 'initialpose' matching AMCL and initialpose_guard."""
    from geometry_msgs.msg import PoseWithCovarianceStamped

    pub = node.create_publisher(PoseWithCovarianceStamped, 'initialpose', 10)

    def publish(data: dict[str, object]) -> tuple[int, int]:
        msg = PoseWithCovarianceStamped()
        msg.header.stamp = node.get_clock().now().to_msg()
        msg.header.frame_id = str(data['frame_id'])
        msg.pose.pose.position.x = float(data['x'])
        msg.pose.pose.position.y = float(data['y'])
        msg.pose.pose.position.z = float(data['z'])
        msg.pose.pose.orientation.x = float(data['qx'])
        msg.pose.pose.orientation.y = float(data['qy'])
        msg.pose.pose.orientation.z = float(data['qz'])
        msg.pose.pose.orientation.w = float(data['qw'])
        msg.pose.covariance = [float(v) for v in data['covariance']]
        pub.publish(msg)
        return msg.header.stamp.sec, msg.header.stamp.nanosec

    return publish
