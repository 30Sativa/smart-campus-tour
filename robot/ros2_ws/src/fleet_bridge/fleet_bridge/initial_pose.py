"""SetInitialPose payload builder and rclpy-free executor (ADR-0100).

Publishes a PoseWithCovarianceStamped matching RViz 2D Pose Estimate defaults:
  - frame_id: 'map' (or the command's frameId when provided)
  - position: (x, y, 0.0)
  - orientation: quaternion from planar yaw
  - covariance: diagonal x=0.25, y=0.25, yaw=0.068 (indexes 0, 7, 35)
"""

from __future__ import annotations

import math
from collections.abc import Callable

from .commands import SetInitialPoseCommand

RVIZ_XY_VARIANCE = 0.25
RVIZ_YAW_VARIANCE = 0.068

Result = tuple[str, 'str | None', 'dict[str, object] | None']


def build_initial_pose_data(x: float, y: float, yaw: float, frame_id: str = 'map') -> dict[str, object]:
    """Build a framework-free PoseWithCovarianceStamped payload dict."""
    if not all(math.isfinite(v) for v in (x, y, yaw)):
        raise ValueError('initial pose coordinates must be finite numbers')
    resolved_frame = frame_id.strip() if isinstance(frame_id, str) and frame_id.strip() else 'map'
    half_yaw = yaw * 0.5
    covariance = [0.0] * 36
    covariance[0] = RVIZ_XY_VARIANCE
    covariance[7] = RVIZ_XY_VARIANCE
    covariance[35] = RVIZ_YAW_VARIANCE
    return {
        'frame_id': resolved_frame,
        'x': float(x),
        'y': float(y),
        'z': 0.0,
        'qx': 0.0,
        'qy': 0.0,
        'qz': math.sin(half_yaw),
        'qw': math.cos(half_yaw),
        'covariance': covariance,
    }


class InitialPoseExecutor:
    """Executes SetInitialPoseCommand by invoking a publish callable."""

    def __init__(
        self,
        publish_fn: Callable[[dict[str, object]], None],
        on_log: Callable[[str], None] | None = None,
    ):
        self._publish = publish_fn
        self._log = on_log or (lambda message: None)

    def execute(self, command: SetInitialPoseCommand) -> Result:
        try:
            data = build_initial_pose_data(
                command.x, command.y, command.yaw, frame_id=command.frame_id or 'map'
            )
            self._publish(data)
            return 'ARRIVED', None, None
        except Exception as error:
            self._log(f'SetInitialPose {command.command_id} failed: {type(error).__name__}: {error}')
            return 'FAILED', 'INITIAL_POSE_FAILED', None
