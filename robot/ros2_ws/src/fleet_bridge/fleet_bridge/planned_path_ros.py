"""ROS side of the Fleet Sync planned path (ADR-0082): two read-only subscriptions in the robot namespace."""

from __future__ import annotations

from action_msgs.msg import GoalStatusArray
from nav_msgs.msg import Path
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy

from .planned_path import PlannedPathTracker


def subscribe_planned_path(node, tracker: PlannedPathTracker, plan_topic: str, nav_action: str) -> None:
    """Nav2's planner_server publishes `plan` (reliable, volatile, depth 1) on every plan of the active goal."""
    # Goal status is latched (transient local), so a bridge started mid-goal learns at once that a goal is active.
    latched = QoSProfile(depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL)

    def on_status(msg) -> None:
        tracker.on_goal_status(int(item.status) for item in msg.status_list)

    def on_plan(msg) -> None:
        tracker.on_plan(msg.header.frame_id,
                        [(float(stamped.pose.position.x), float(stamped.pose.position.y)) for stamped in msg.poses])

    node.create_subscription(GoalStatusArray, f'{nav_action}/_action/status', on_status, latched)
    node.create_subscription(Path, plan_topic, on_plan, 1)
