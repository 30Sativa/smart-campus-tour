"""SetInitialPose payload builder and rclpy-free executor (ADR-0100).

Publishes a PoseWithCovarianceStamped matching RViz 2D Pose Estimate defaults:
  - frame_id: 'map' (or the command's frameId when provided)
  - position: (x, y, 0.0)
  - orientation: quaternion from planar yaw
  - covariance: diagonal x=0.25, y=0.25, yaw=0.0685 (indexes 0, 7, 35)
"""

from __future__ import annotations

import math
from collections.abc import Callable

from .commands import SetInitialPoseCommand

RVIZ_XY_VARIANCE = 0.25
RVIZ_YAW_VARIANCE = 0.0685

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


AMCL_SCAN_AGE_NS = 1_000_000_000


def is_amcl_update(requested_ns: int, stamp_ns: int, received_ns: int) -> bool:
    """Whether an amcl_pose answers the initial pose published at requested_ns.

    It carries the stamp of the laser scan it was computed from, which may have been taken just before the request, and a
    stationary robot gets no second one: the arrival decides, and the stamp only rules out an old latched sample.
    """
    return received_ns > requested_ns and stamp_ns > requested_ns - AMCL_SCAN_AGE_NS


class InitialPoseExecutor:
    """Publishes the requested pose and waits for a later localization observation."""

    def __init__(
        self,
        publish_fn: Callable[[dict[str, object]], object],
        nav_active_fn: Callable[[], bool] | None = None,
        wait_for_update_fn: Callable[[object, float], dict[str, object] | None] | None = None,
        on_log: Callable[[str], None] | None = None,
        timeout_sec: float = 5.0,
    ):
        self._publish = publish_fn
        self._nav_active = nav_active_fn or (lambda: True)
        self._wait_for_update = wait_for_update_fn or (lambda _stamp, _timeout: None)
        self._log = on_log or (lambda message: None)
        self._timeout_sec = timeout_sec

    def execute(self, command: SetInitialPoseCommand) -> Result:
        if not self._nav_active():
            return 'FAILED', 'NAV_OFF', None
        try:
            data = build_initial_pose_data(
                command.x, command.y, command.yaw, frame_id=command.frame_id or 'map'
            )
            stamp = self._publish(data)
            pose = self._wait_for_update(stamp, self._timeout_sec)
            if pose is not None and pose.get('error') == 'NAV_OFF':
                return 'FAILED', 'NAV_OFF', None
            if pose is None:
                return 'FAILED', 'NO_AMCL_UPDATE', None
            return 'ARRIVED', None, pose
        except Exception as error:
            self._log(f'SetInitialPose {command.command_id} failed: {type(error).__name__}: {error}')
            return 'FAILED', 'INITIAL_POSE_FAILED', None
