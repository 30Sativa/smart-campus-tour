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

    node.create_subscription(GoalStatusArray, f'{nav_action}/_action/status', on_status, latched)
    # Raw: rclpy would build a Python PoseStamped per pose of every replan; the tracker reads only x, y, and only
    # when a report asks for the path (see path_cdr).
    node.create_subscription(Path, plan_topic, tracker.on_plan_raw, 1, raw=True)
