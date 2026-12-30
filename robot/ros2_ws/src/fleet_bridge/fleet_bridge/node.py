"""ROS 2 Fleet Bridge: telemetry observer, plus an opt-in Nav2 command path; it never publishes velocity."""

from __future__ import annotations

import math
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import rclpy
from rclpy.duration import Duration
from rclpy.executors import SingleThreadedExecutor
from rclpy.node import Node
from rclpy.qos_event import SubscriptionEventCallbacks
from tf2_ros import (
    Buffer,
    ConnectivityException,
    ExtrapolationException,
    LookupException,
    TransformListener,
)

from .command_worker import CommandWorkerConfig, SupervisorDrain, create_command_path
from .credentials import read_credential
from .bridge_version import read_bridge_version
from .host_identity import read_host_identity
from .http_client import FleetCommandsHttpClient, FleetSyncHttpClient, commands_url_from_sync_url
from .last_pose import LastPoseRecorder, LastPoseStore
from .lifecycle import spin_until_worker_fatal
from .protocol import pose_from_transform
from .worker import FleetSyncWorker, ReportState, WorkerConfig, awaiting_map_message


class FleetBridgeNode(Node):
    def __init__(self):
        super().__init__('fleet_bridge')
        self.declare_parameter('backend_url', '')
        self.declare_parameter('robot_code', '')
        self.declare_parameter('map_key', '')
        self.declare_parameter('frame_id', 'map')
        self.declare_parameter('map_frame', 'map')
        self.declare_parameter('base_frame', 'base_footprint')
        self.declare_parameter('sample_period_sec', 0.2)
        self.declare_parameter('pose_stale_after_sec', 5.0)
        self.declare_parameter('report_period_sec', 2.0)
        self.declare_parameter('request_timeout_sec', 5.0)
        self.declare_parameter('max_report_age_sec', 30.0)
        self.declare_parameter('max_clock_floor_ahead_sec', 10.0)
        self.declare_parameter('retry_initial_sec', 1.0)
        self.declare_parameter('retry_max_sec', 30.0)
        self.declare_parameter('commands_enabled', False)
        self.declare_parameter('command_base_url', '')
        self.declare_parameter('command_poll_period_sec', 0.5)
        # ADR-0049 T_link and permit period; used only when commands_enabled is true.
        self.declare_parameter('motion_permit_link_timeout_sec', 1.5)
        self.declare_parameter('motion_permit_period_sec', 0.2)
        # ADR-0049 readiness; used only when commands_enabled is true. Limits are to be measured at GATE A.
        self.declare_parameter('readiness_odometry_topic', 'wheel/odom')
        self.declare_parameter('map_package_path', '')
        self.declare_parameter('map_package_sha256', '')
        self.declare_parameter('map_version_id', '')
        self.declare_parameter('nav_start_timeout_sec', 240.0)
        self.declare_parameter('map_server_name', 'map_server')
        self.declare_parameter('localized_max_tf_age_sec', 1.0)
        self.declare_parameter('localized_max_xy_variance', 0.09)
        self.declare_parameter('map_load_enabled', True)
        self.declare_parameter('localized_max_yaw_variance', 0.05)
        self.declare_parameter('localization_nudge_max', 10)
        self.declare_parameter('localization_nudge_period_sec', 1.0)
        self.declare_parameter('motion_ready_max_odom_age_sec', 0.5)
        # ADR-0045 Operator head buttons; off by default, independent of commands_enabled.
        self.declare_parameter('head_enabled', False)
        self.declare_parameter('head_base_url', '')
        self.declare_parameter('head_wait_ms', 1500)
        # POI head: the robot turns its head itself from the Nav2 goal result (front on a new goal, the POI's camera
        # preset on arrival). Needs head_enabled; the backend decides autoMotion. See poi_head.py.
        self.declare_parameter('head_poi_auto', True)
        self.declare_parameter('head_block_while_driving', True)
        self.declare_parameter('head_poi_radius_m', 0.75)
        self.declare_parameter('head_poi_refresh_sec', 5.0)
        self.declare_parameter('head_poi_nav_action', 'navigate_to_pose')
        # Mini PC diagnostics report (POST /api/fleet/v1/diagnostics): observation only, own HTTPS thread.
        self.declare_parameter('diagnostics_enabled', True)
        self.declare_parameter('diagnostics_url', '')
        self.declare_parameter('diagnostics_period_sec', 10.0)
        self.declare_parameter('diagnostics_disk_path', '/')
        self.declare_parameter('diagnostics_stale_after_sec', 3.0)
        self.declare_parameter('diagnostics_lidar_topic', 'scan')
        self.declare_parameter('diagnostics_odometry_topic', 'wheel/odom')
        self.declare_parameter('diagnostics_imu_topic', 'imu/data')
        self.declare_parameter('diagnostics_depth_topic', 'camera/depth/points')
        # ADR-0082: Nav2's planned path of the active goal, sent with each Fleet Sync report for the live map.
        self.declare_parameter('planned_path_enabled', True)
        self.declare_parameter('planned_path_topic', 'plan')
        self.declare_parameter('planned_path_nav_action', 'navigate_to_pose')
        self.declare_parameter('planned_path_min_spacing_m', 0.1)
        self.declare_parameter('planned_path_max_points', 50)
        self.declare_parameter('planned_path_resend_sec', 2.0)
        self.declare_parameter('planned_path_change_m', 0.1)
        # ADR-0092 map scan from the web (StartMapping/StopMapping); needs map_load_enabled or commands_enabled.
        self.declare_parameter('mapping_enabled', True)
        self.declare_parameter('mapping_map_topic', 'map')
        self.declare_parameter('mapping_start_timeout_sec', 60.0)
        self.declare_parameter('mapping_preview_interval_sec', 2.0)
        self.declare_parameter('mapping_save_timeout_sec', 30.0)
        self.declare_parameter('mapping_scan_dir', '')

        backend_url = str(self.get_parameter('backend_url').value).strip()
        robot_code = str(self.get_parameter('robot_code').value).strip()
        map_key = str(self.get_parameter('map_key').value).strip()
        frame_id = str(self.get_parameter('frame_id').value).strip() or 'map'
        map_load_enabled = bool(self.get_parameter('map_load_enabled').value)
        credential_path = os.environ.get('FLEET_ROBOT_CREDENTIAL_FILE', '').strip()
        if not backend_url or not robot_code or not credential_path:
            raise RuntimeError(
                'Configure FLEET_SYNC_URL, FLEET_ROBOT_CODE, '
                'and FLEET_ROBOT_CREDENTIAL_FILE before launch.')
        # ADR-0090: without a map the bridge starts in AWAITING_MAP and polls for LoadMap, so it needs map loading.
        if not map_key and not map_load_enabled:
            raise RuntimeError('map_key is empty and map_load_enabled is false: nothing could ever load a map.')
        if self.get_clock().ros_time_is_active:
            raise RuntimeError('Fleet Bridge requires system time; use_sim_time must be false.')

        self._map_frame = str(self.get_parameter('map_frame').value)
        self._base_frame = str(self.get_parameter('base_frame').value)
        if self._map_frame != frame_id:
            raise RuntimeError('Fleet Sync frame_id must match the configured TF map_frame.')
        self._pose_stale_after_sec = float(self.get_parameter('pose_stale_after_sec').value)
        sample_period_sec = float(self.get_parameter('sample_period_sec').value)
        report_period_sec = float(self.get_parameter('report_period_sec').value)
        request_timeout_sec = float(self.get_parameter('request_timeout_sec').value)
        self._request_timeout_sec = request_timeout_sec
        max_report_age_sec = float(self.get_parameter('max_report_age_sec').value)
        max_clock_floor_ahead_sec = float(
            self.get_parameter('max_clock_floor_ahead_sec').value)
        retry_initial_sec = float(self.get_parameter('retry_initial_sec').value)
        retry_max_sec = float(self.get_parameter('retry_max_sec').value)
        if min(self._pose_stale_after_sec, sample_period_sec, report_period_sec, request_timeout_sec,
               max_report_age_sec, max_clock_floor_ahead_sec, retry_initial_sec, retry_max_sec) <= 0:
            raise RuntimeError('Fleet Bridge timing parameters must be positive.')

        credential = read_credential(credential_path)
        self._host_identity = read_host_identity()
        bridge_version = read_bridge_version()
        self.get_logger().info(f'Bridge runtime commit {bridge_version.commit or "unknown (no PROVENANCE)"}, '
                               f'build {bridge_version.build if bridge_version.build is not None else "unknown"}.')
        transport = FleetSyncHttpClient(backend_url, robot_code, credential, request_timeout_sec)
        config = WorkerConfig(
            robot_code=robot_code,
            map_key=map_key,
            frame_id=frame_id,
            report_period_sec=report_period_sec,
            max_report_age_sec=max_report_age_sec,
            max_clock_floor_ahead_sec=max_clock_floor_ahead_sec,
            retry_initial_sec=retry_initial_sec,
            retry_max_sec=retry_max_sec,
            planned_path_resend_sec=float(self.get_parameter('planned_path_resend_sec').value),
            planned_path_change_m=float(self.get_parameter('planned_path_change_m').value),
            host_id=self._host_identity.host_id,
            hostname=self._host_identity.hostname,
            bridge_commit=bridge_version.commit,
            bridge_build=bridge_version.build,
        )

        self._observation_lock = threading.Lock()
        self._pose = None
        self._pose_age_sec = None
        self._pose_stale = True
        self._pose_reason = 'tf_not_sampled'
        self._last_logged_pose_reason = None
        self._amcl_pose = None
        self._amcl_stamp_ns = None
        self._amcl_received_ns = None
        self._amcl_condition = threading.Condition(self._observation_lock)
        self._map_version_id = str(self.get_parameter('map_version_id').value).strip() or None
        # ADR-0100 update: the last map pose, saved every 5 s while nav runs and offered back to the web after a restart.
        self._last_pose = LastPoseStore(on_log=self.get_logger().warning)
        self._last_pose_recorder = LastPoseRecorder(self._last_pose)
        self._mapping_active = False
        self._nav_was_active = False
        self._nav_active_since_ns = None
        self._last_pose_map_version_id = None
        self._last_pose_map_seen = False
        nav_start_timeout_sec = float(self.get_parameter('nav_start_timeout_sec').value)
        if nav_start_timeout_sec <= 0:
            raise RuntimeError('nav_start_timeout_sec must be positive.')

        self._tf_buffer = Buffer()
        self._tf_listener = TransformListener(self._tf_buffer, self, spin_thread=False)
        self._sample_timer = self.create_timer(sample_period_sec, self._sample_tf)

        from geometry_msgs.msg import PoseWithCovarianceStamped
        from lifecycle_msgs.srv import GetState
        from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy

        from .initial_pose import InitialPoseExecutor
        from .initial_pose_ros import create_initial_pose_publisher
        from .nav_control import NAV_ACTIVE_NODES, NavActivity, NavLifecycleController, RobotScriptNavLauncher

        latched = QoSProfile(depth=1, reliability=ReliabilityPolicy.RELIABLE,
                             durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(PoseWithCovarianceStamped, 'amcl_pose', self._on_amcl_pose, latched)
        self._initial_pose_executor = InitialPoseExecutor(
            create_initial_pose_publisher(self),
            nav_active_fn=self._is_nav_active,
            wait_for_update_fn=self._wait_for_amcl_update,
            on_log=self.get_logger().warning,
        )
        self._nav_launcher = RobotScriptNavLauncher(on_log=self.get_logger().warning)
        self._nav_activity = NavActivity()
        self._nav_state_clients = {name: self.create_client(GetState, f'{name}/get_state') for name in NAV_ACTIVE_NODES}
        self._nav_lifecycle_timer = self.create_timer(1.0, self._poll_nav_lifecycle)
        self._last_pose_timer = self.create_timer(1.0, self._tick_last_pose)
        self._nav_controller = NavLifecycleController(
            self._nav_launcher,
            self._lifecycle_active,
            nav_start_timeout_sec=nav_start_timeout_sec,
            on_log=self.get_logger().warning,
            on_info=self.get_logger().info,
        )

        report_state = ReportState(config)
        self._report_state = report_state
        self._worker = None
        self._commands = None
        self._command_worker = None
        commands_enabled = bool(self.get_parameter('commands_enabled').value)
        if commands_enabled and report_period_sec >= 2.0:
            raise RuntimeError('report_period_sec must be below the backend telemetry limit (2 s) '
                               'when commands_enabled is true; the fleet command profile uses 0.5.')

        self._readiness = None
        if commands_enabled:
            self._readiness = self._create_readiness_monitor()

        def create_navigator():
            from .nav2 import Nav2Navigator  # Nav2 types are needed only on this path.
            return Nav2Navigator(self, on_goal_id=self._readiness.goals.mark_own,
                                 prepare=self._create_gate_reset().prepare)

        def goto_guard():
            return self._readiness.view().goto_refusal

        def create_transport():
            base = str(self.get_parameter('command_base_url').value).strip() or commands_url_from_sync_url(backend_url)
            return FleetCommandsHttpClient(base, robot_code, credential, request_timeout_sec)

        def create_map_loader(cmd_transport):
            if not map_load_enabled:
                return None
            from .map_load import MapLoadExecutor, RobotScriptNavController
            return MapLoadExecutor(
                cmd_transport,
                RobotScriptNavController(),
                on_log=self.get_logger().warning,
                on_map_loaded=self._on_map_loaded,
                on_info=self.get_logger().info,
            ).execute

        self._mapping = None
        self._preview_worker = None

        def create_mapper(cmd_transport):
            """(execute, is_active) of the scan, or None; also builds the map subscription and the preview sender."""
            if not bool(self.get_parameter('mapping_enabled').value):
                return None
            self._mapping, self._preview_worker = self._create_mapping(cmd_transport)
            return self._mapping.execute, self._mapping.is_active

        link_timeout_sec = float(self.get_parameter('motion_permit_link_timeout_sec').value)
        permit_period_sec = float(self.get_parameter('motion_permit_period_sec').value)
        if commands_enabled and min(link_timeout_sec, permit_period_sec) <= 0:
            raise RuntimeError('Motion permit timing parameters must be positive.')
        path = create_command_path(
            commands_enabled, create_navigator, create_transport,
            CommandWorkerConfig(float(self.get_parameter('command_poll_period_sec').value), retry_max_sec,
                                link_timeout_sec),
            map_key, frame_id, lambda: report_state.stream_id, self.get_logger().warning, goto_guard,
            map_loader=create_map_loader, mapper_factory=create_mapper,
            nav_controller=self._nav_controller.execute,
            nav_transition_acquire=self._nav_controller.acquire_transition_lock,
            nav_transition_release=self._nav_launcher.release_transition_lock,
            arrived_pose_provider=self._arrived_pose,
            map_version_id=self._map_version_id,
            initial_pose_publisher=self._initial_pose_executor.execute)
        if path is not None:
            self._commands, self._command_worker = path
            # Imported only here: the telemetry-only bridge publishes nothing.
            from .motion_permit import MotionPermit
            from .motion_permit_ros import MotionPermitPublisher
            commands, command_worker = path
            self._readiness.attach_navigator(commands.navigator)
            self._motion_permit_publisher = MotionPermitPublisher(
                self,
                MotionPermit(link_timeout_sec, lambda: command_worker.last_poll_success, commands.has_active_leg,
                             lambda: commands.interrupt_leg('LOCAL_LINK_LOSS'),
                             allowed=lambda: self._readiness.view().permit_allowed),
                permit_period_sec)
        elif map_load_enabled:
            # ADR-0090: even when commands_enabled=False (telemetry-only / fresh MiniPC), poll for LoadMap commands.
            # GoTo is unconditionally refused by goto_guard so no movement can ever occur.
            from .commands import CommandExecutor
            from .command_worker import FleetCommandWorker
            cmd_transport = create_transport()
            loader = create_map_loader(cmd_transport)
            mapping = create_mapper(cmd_transport)

            class _NoOpNavigator:
                def send_goal(self, *_args, **_kwargs):
                    raise RuntimeError('GoTo is disabled in map-load-only mode')

                def cancel(self):
                    pass

            self._commands = CommandExecutor(
                map_key, frame_id, _NoOpNavigator(), on_log=self.get_logger().warning,
                goto_guard=lambda: 'COMMANDS_DISABLED', map_loader=loader,
                mapper=mapping[0] if mapping else None, mapping_active=mapping[1] if mapping else None,
                nav_controller=self._nav_controller.execute,
                nav_transition_acquire=self._nav_controller.acquire_transition_lock,
                nav_transition_release=self._nav_launcher.release_transition_lock,
                arrived_pose_provider=self._arrived_pose,
                map_version_id=self._map_version_id,
                initial_pose_publisher=self._initial_pose_executor.execute)
            self._command_worker = FleetCommandWorker(
                CommandWorkerConfig(float(self.get_parameter('command_poll_period_sec').value), retry_max_sec, 0.0),
                self._commands, cmd_transport, lambda: report_state.stream_id, self.get_logger().warning)

        if self._command_worker is not None:
            self._command_worker.drain = SupervisorDrain()

        self._head_worker = None
        self._poi_worker = None
        if bool(self.get_parameter('head_enabled').value):
            # Imported only here: the telemetry-only bridge needs no bus_interfaces.
            from .head_ros import create_ros_head
            from .head_worker import FleetHeadHttpClient, FleetHeadWorker, HeadWorkerConfig, head_url_from_sync_url
            head_base = str(self.get_parameter('head_base_url').value).strip() or head_url_from_sync_url(backend_url)
            wait_ms = int(self.get_parameter('head_wait_ms').value)
            if not 0 <= wait_ms <= 10_000 or request_timeout_sec * 1000 <= wait_ms:
                raise RuntimeError('head_wait_ms must be 0..10000 and below request_timeout_sec.')
            applier, head_state, head_actuator = create_ros_head(self, self.get_logger().warning)
            head_client = FleetHeadHttpClient(head_base, robot_code, credential, request_timeout_sec)
            self._head_worker = FleetHeadWorker(
                HeadWorkerConfig(wait_ms=wait_ms, retry_max_sec=min(retry_max_sec, 10.0)), applier,
                head_client, head_state.latest, self.get_logger().warning)
            poi_auto = bool(self.get_parameter('head_poi_auto').value)
            block_while_driving = bool(self.get_parameter('head_block_while_driving').value)
            if poi_auto or block_while_driving:
                # One Nav2 status subscription serves both: the POI presets (only with head_poi_auto, from the
                # backend's list) and the Operator lock while a goal is active.
                from .head_ros import subscribe_poi_head
                from .poi_head import PoiHeadDirector
                director = PoiHeadDirector(
                    head_actuator, float(self.get_parameter('head_poi_radius_m').value), self.get_logger().info)
                subscribe_poi_head(self, director, str(self.get_parameter('head_poi_nav_action').value),
                                   self._latest_pose)
                if block_while_driving:
                    applier.set_motion_guard(lambda: not director.driving())
                    director.set_on_departure(applier.release)
            if poi_auto:
                from .head_worker import PoiListWorker
                self._poi_worker = PoiListWorker(
                    head_client, director, float(self.get_parameter('head_poi_refresh_sec').value),
                    self.get_logger().warning)

        self._planned_path = None
        if bool(self.get_parameter('planned_path_enabled').value):
            # Imported only here: with the path off the telemetry bridge subscribes to nothing of Nav2's.
            from .planned_path import PlannedPathTracker
            from .planned_path_ros import subscribe_planned_path
            self._planned_path = PlannedPathTracker(
                frame_id, float(self.get_parameter('planned_path_min_spacing_m').value),
                int(self.get_parameter('planned_path_max_points').value))
            subscribe_planned_path(self, self._planned_path, str(self.get_parameter('planned_path_topic').value),
                                   str(self.get_parameter('planned_path_nav_action').value))

        self._diagnostics_worker = None
        if bool(self.get_parameter('diagnostics_enabled').value):
            self._diagnostics_worker = self._create_diagnostics_worker(
                backend_url, robot_code, credential, request_timeout_sec, retry_max_sec)

        self._worker = FleetSyncWorker(
            report_state,
            transport,
            self._snapshot,
            self._on_worker_state,
        )
        self._worker.start()
        if self._command_worker is not None:
            self._command_worker.start()
        if self._head_worker is not None:
            self._head_worker.start()
            self.get_logger().info('Fleet Head enabled: Operator head buttons reach stm32_bridge head/*.')
            if self._poi_worker is not None:
                self._poi_worker.start()
                self.get_logger().info('POI head enabled: the head turns to each POI\'s camera preset on arrival.')
        else:
            # Off by default: say so, otherwise "the head never turns at a POI" looks like a bug.
            self.get_logger().info('Fleet Head disabled (head_enabled: false): Operator head buttons and the '
                                   'POI camera presets do not reach this robot.')
        if self._diagnostics_worker is not None:
            self._diagnostics_worker.start()
            self.get_logger().info('Mini PC diagnostics report enabled.')
        if self._preview_worker is not None:
            self._preview_worker.start()
        self.get_logger().info(
            'Fleet Bridge started with commands enabled; do not run another goal sender on this robot.'
            if commands_enabled else
            'Fleet Bridge started in telemetry-only mode; HTTPS runs on a background thread.')

    def create_subscription(self, *args, event_callbacks=None, **kwargs):
        """Every subscription here, TF's included, skips rclpy's default incompatible-QoS handler.

        The Humble executor rebuilds its whole wait set on each wake-up and every handler is one more waitable in
        it: with ~24 subscriptions and ~200 messages/s that rebuild was most of this node's CPU on the J5005.
        rclcpp/rclpy publishers still log a mismatch with their own default handler (rcl_action status
        publishers have none; their QoS is fixed by rcl_action). A caller that passes event callbacks keeps them.
        """
        if event_callbacks is None:
            event_callbacks = SubscriptionEventCallbacks(use_default_callbacks=False)
        return super().create_subscription(*args, event_callbacks=event_callbacks, **kwargs)

    def _create_readiness_monitor(self):
        # Imported only here: the telemetry-only bridge keeps reporting null readiness.
        from .readiness import LocalizationNudge, ReadinessLimits
        from .readiness_ros import ReadinessMonitor, ReadinessSources

        limits = ReadinessLimits(
            tf_max_age_sec=float(self.get_parameter('localized_max_tf_age_sec').value),
            max_xy_variance=float(self.get_parameter('localized_max_xy_variance').value),
            max_yaw_variance=float(self.get_parameter('localized_max_yaw_variance').value),
            odom_max_age_sec=float(self.get_parameter('motion_ready_max_odom_age_sec').value),
        )
        sources = ReadinessSources(
            odometry_topic=str(self.get_parameter('readiness_odometry_topic').value).strip(),
            map_package_path=str(self.get_parameter('map_package_path').value).strip(),
            map_package_sha256=str(self.get_parameter('map_package_sha256').value).strip(),
            map_server_name=str(self.get_parameter('map_server_name').value).strip(),
        )
        nudge_max = int(self.get_parameter('localization_nudge_max').value)
        nudge = LocalizationNudge(float(self.get_parameter('localization_nudge_period_sec').value),
                                  nudge_max) if nudge_max > 0 else None
        return ReadinessMonitor(self, limits, sources, nudge=nudge)

    def _create_gate_reset(self):
        """A new leg clears a BOOT or PERMIT_LOST latch through mode_manager's own reset (ADR-0049 addendum)."""
        from std_srvs.srv import Trigger  # Imported only on the command path.

        from .motion_gate_reset import MotionGateReset

        def one_shot(period_sec, callback):
            timer = None

            def fire():
                self.destroy_timer(timer)
                callback()
            timer = self.create_timer(period_sec, fire)
            return _TimerHandle(lambda: self.destroy_timer(timer))

        return MotionGateReset(self.create_client(Trigger, 'motion_inhibit_reset'), Trigger.Request, one_shot,
                               lambda: self._readiness.view().latch_resettable, on_log=self.get_logger().warning)

    def _create_mapping(self, cmd_transport):
        """ADR-0092: the OccupancyGrid subscription, the scan controller and its preview sender."""
        # Imported only here: with mapping off the bridge subscribes to no map.
        from nav_msgs.msg import OccupancyGrid
        from rclpy.qos import QoSProfile, ReliabilityPolicy

        from .mapping import (
            GridStore,
            MappingController,
            MappingPreviewWorker,
            RobotScriptMappingLauncher,
            default_scan_dir,
        )

        start_timeout = float(self.get_parameter('mapping_start_timeout_sec').value)
        preview_interval = float(self.get_parameter('mapping_preview_interval_sec').value)
        save_timeout = float(self.get_parameter('mapping_save_timeout_sec').value)
        if min(start_timeout, preview_interval, save_timeout) <= 0:
            raise RuntimeError('mapping_*_sec parameters must be positive.')
        topic = str(self.get_parameter('mapping_map_topic').value).strip() or 'map'
        namespace = self.get_namespace().rstrip('/')
        full_topic = topic if topic.startswith('/') else f'{namespace}/{topic}'
        scan_dir = str(self.get_parameter('mapping_scan_dir').value).strip()
        grid = GridStore()
        # Volatile + reliable matches slam_toolbox (transient local) and map_server alike; only the newest is kept.
        self.create_subscription(
            OccupancyGrid, topic, lambda msg: grid.update(msg.info.width, msg.info.height, msg.data, msg.info.resolution,
                                                          msg.info.origin.position.x, msg.info.origin.position.y),
            QoSProfile(depth=1, reliability=ReliabilityPolicy.RELIABLE))
        controller = MappingController(
            RobotScriptMappingLauncher(on_log=self.get_logger().warning), grid, cmd_transport,
            scan_dir=Path(scan_dir).expanduser() if scan_dir else default_scan_dir(),
            map_topic=full_topic, start_timeout_sec=start_timeout, save_timeout_sec=save_timeout,
            on_mapping=self._on_mapping, on_log=self.get_logger().warning, on_info=self.get_logger().info)
        # The dot on the web's preview: the same map -> base TF the head uses, whatever its stamp's age (sim time).
        preview = MappingPreviewWorker(controller, grid, cmd_transport, preview_interval, self.get_logger().warning,
                                       pose_provider=self._latest_pose)
        return controller, preview

    def _on_mapping(self, active: bool) -> None:
        with self._observation_lock:
            self._mapping_active = active
        if self._worker is not None:
            self._worker.set_mapping(active)

    def _create_diagnostics_worker(self, backend_url, robot_code, credential, request_timeout_sec,
                                   retry_max_sec):
        # Imported only here: the ROS message packages are needed only on this path.
        from .diagnostics import (
            DiagnosticsWorkerConfig,
            FleetDiagnosticsHttpClient,
            FleetDiagnosticsWorker,
            MiniPcCollector,
            build_diagnostics_report,
            diagnostics_url_from_sync_url,
        )
        from .diagnostics_ros import RosSensorObserver, SensorLimits, SensorTopics

        period = float(self.get_parameter('diagnostics_period_sec').value)
        stale_after = float(self.get_parameter('diagnostics_stale_after_sec').value)
        # The backend treats a report older than 60 s as stale; stay well inside that.
        if not 1.0 <= period <= 30.0 or stale_after <= 0:
            raise RuntimeError('diagnostics_period_sec must be 1..30 and diagnostics_stale_after_sec positive.')
        url = str(self.get_parameter('diagnostics_url').value).strip() or diagnostics_url_from_sync_url(backend_url)
        topics = SensorTopics(
            lidar=str(self.get_parameter('diagnostics_lidar_topic').value).strip(),
            odometry=str(self.get_parameter('diagnostics_odometry_topic').value).strip(),
            imu=str(self.get_parameter('diagnostics_imu_topic').value).strip(),
            depth_camera=str(self.get_parameter('diagnostics_depth_topic').value).strip(),
        )
        observer = RosSensorObserver(self, topics, SensorLimits(stale_after_sec=stale_after))
        collector = MiniPcCollector(str(self.get_parameter('diagnostics_disk_path').value).strip() or '/')

        def report() -> dict:
            with self._observation_lock:
                tf_valid = None if self._pose_reason == 'tf_not_sampled' else not self._pose_stale
            # Node liveness and Nav2 state are not observed here: graph introspection is unreliable under
            # the Fast DDS Discovery Server, so the report lists no nodes rather than guessing.
            ros2 = {'middlewareStatus': 'OK', 'nodes': [], 'tfValid': tf_valid, 'nav2State': 'UNKNOWN'}
            return build_diagnostics_report(robot_code, datetime.now(timezone.utc), collector.collect(), ros2,
                                            observer.sensors(), host_id=self._host_identity.host_id,
                                            hostname=self._host_identity.hostname)

        return FleetDiagnosticsWorker(
            DiagnosticsWorkerConfig(report_period_sec=period, retry_max_sec=max(period, min(retry_max_sec, 60.0))),
            FleetDiagnosticsHttpClient(url, robot_code, credential, request_timeout_sec),
            report, self.get_logger().warning)

    def destroy_node(self):
        # First, before the workers below each wait for their own HTTPS call: a command polled during that wait would
        # otherwise still run in a bridge that can no longer report it (ADR-0094 update 2026-12-20).
        command_worker = getattr(self, '_command_worker', None)
        if command_worker is not None:
            command_worker.request_stop()
        preview_worker = getattr(self, '_preview_worker', None)
        if preview_worker is not None:
            preview_worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        diagnostics_worker = getattr(self, '_diagnostics_worker', None)
        if diagnostics_worker is not None:
            diagnostics_worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        poi_worker = getattr(self, '_poi_worker', None)
        if poi_worker is not None:
            poi_worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        head_worker = getattr(self, '_head_worker', None)
        if head_worker is not None:
            head_worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        command_worker = getattr(self, '_command_worker', None)
        if command_worker is not None:
            command_worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        worker = getattr(self, '_worker', None)
        if worker is not None:
            worker.stop(join_timeout_sec=self._request_timeout_sec + 1.0)
        nav_launcher = getattr(self, '_nav_launcher', None)
        if nav_launcher is not None:
            nav_launcher.release_transition_lock()
        return super().destroy_node()

    def _sample_tf(self):
        try:
            transform = self._tf_buffer.lookup_transform(
                self._map_frame,
                self._base_frame,
                rclpy.time.Time(),
                timeout=Duration(seconds=0.0),
            )
            if self._readiness is not None:
                self._readiness.note_tf_stamp(transform.header.stamp)
            observation = pose_from_transform(
                transform,
                datetime.now(timezone.utc),
                self._map_frame,
                self._base_frame,
                self._pose_stale_after_sec,
            )
        except (LookupException, ConnectivityException, ExtrapolationException):
            observation = pose_from_transform(
                None,
                datetime.now(timezone.utc),
                self._map_frame,
                self._base_frame,
                self._pose_stale_after_sec,
            )
        with self._observation_lock:
            self._pose = observation.pose
            self._pose_age_sec = observation.age_sec
            self._pose_stale = observation.stale
            self._pose_reason = observation.reason
        if observation.reason != self._last_logged_pose_reason:
            if observation.stale:
                age = '' if observation.age_sec is None else f' age={observation.age_sec:.2f}s'
                self.get_logger().warning(f'Fleet pose is unavailable or stale ({observation.reason}{age}).')
            else:
                self.get_logger().info('Fleet pose TF is fresh.')
            self._last_logged_pose_reason = observation.reason

    def _latest_pose(self) -> tuple[float, float, float] | None:
        """Map-frame (x, y, yaw) for the POI head: the latest valid map->base TF, whatever its stamp's age.

        It is read when Nav2 has just reported a goal SUCCEEDED, so localization was running; the wall-clock age
        check used for telemetry would refuse every pose in Gazebo, where TF carries simulation time.
        """
        with self._observation_lock:
            if self._pose is None:
                return None
            return float(self._pose['x']), float(self._pose['y']), float(self._pose['yaw'])

    def _on_amcl_pose(self, msg) -> None:
        pos = msg.pose.pose.position
        rot = msg.pose.pose.orientation
        x, y = float(pos.x), float(pos.y)
        qx, qy, qz, qw = float(rot.x), float(rot.y), float(rot.z), float(rot.w)
        if not all(math.isfinite(v) for v in (x, y, qx, qy, qz, qw)):
            return
        norm = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
        if norm < 1e-12:
            return
        qx, qy, qz, qw = qx / norm, qy / norm, qz / norm, qw / norm
        yaw = math.atan2(2.0 * (qw * qz + qx * qy), 1.0 - 2.0 * (qy * qy + qz * qz))
        frame_id = str(msg.header.frame_id or self._map_frame)
        with self._observation_lock:
            self._amcl_pose = (x, y, math.degrees(yaw), frame_id)
            self._amcl_stamp_ns = int(msg.header.stamp.sec) * 1_000_000_000 + int(msg.header.stamp.nanosec)
            self._amcl_received_ns = self.get_clock().now().nanoseconds
            self._amcl_condition.notify_all()

    def _is_nav_active(self) -> bool:
        """For SetInitialPose, outside the ROS executor: a bridge that just started first learns whether Nav2 runs."""
        with self._amcl_condition:
            self._amcl_condition.wait_for(lambda: self._nav_activity.value is not None, timeout=5.0)
            return self._nav_activity.value is True

    def _wait_for_amcl_update(self, stamp: object, timeout_sec: float) -> dict[str, object] | None:
        """Wait for the AMCL sample that answers the published initial pose; run outside the ROS executor thread."""
        from .initial_pose import is_amcl_update

        if not isinstance(stamp, tuple) or len(stamp) != 2:
            return None
        requested_stamp_ns = int(stamp[0]) * 1_000_000_000 + int(stamp[1])
        deadline = time.monotonic() + timeout_sec
        with self._amcl_condition:
            while True:
                if not self._nav_activity.value:
                    return {'error': 'NAV_OFF'}
                if (self._amcl_pose is not None
                        and is_amcl_update(requested_stamp_ns, self._amcl_stamp_ns, self._amcl_received_ns)):
                    x, y, yaw_deg, frame_id = self._amcl_pose
                    if frame_id == self._map_frame:
                        return {'x': x, 'y': y, 'yawDeg': yaw_deg, 'frameId': frame_id}
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return None
                self._amcl_condition.wait(remaining)

    def _arrived_pose(self) -> dict[str, object] | None:
        with self._observation_lock:
            if self._amcl_pose is not None:
                x, y, yaw_deg, frame_id = self._amcl_pose
            elif self._pose is not None:
                x = float(self._pose['x'])
                y = float(self._pose['y'])
                yaw_deg = math.degrees(float(self._pose['yaw']))
                frame_id = self._map_frame
            else:
                return None
        map_version_id = self._commands.map_version_id if self._commands is not None else self._map_version_id
        return {
            'x': x,
            'y': y,
            'yawDeg': yaw_deg,
            'frameId': frame_id,
            'mapVersionId': map_version_id,
        }

    def _poll_nav_lifecycle(self) -> None:
        from lifecycle_msgs.msg import State
        from lifecycle_msgs.srv import GetState

        if not self._nav_launcher.nav_process_alive():
            with self._amcl_condition:
                self._nav_activity.process_gone()
                self._amcl_condition.notify_all()
            return

        def report(name: str, active: bool | None) -> None:
            with self._amcl_condition:
                self._nav_activity.report(name, active)
                self._amcl_condition.notify_all()

        def query(name: str, client) -> None:
            if not client.service_is_ready():
                report(name, None)
                return

            def done(future) -> None:
                try:
                    active = future.result().current_state.id == State.PRIMARY_STATE_ACTIVE
                except Exception:  # noqa: BLE001
                    active = False
                if self._nav_launcher.nav_process_alive():
                    report(name, active)

            client.call_async(GetState.Request()).add_done_callback(done)

        for name, client in self._nav_state_clients.items():
            query(name, client)

    def _loaded_map_version_id(self) -> str | None:
        return self._commands.map_version_id if self._commands is not None else self._map_version_id

    def _tick_last_pose(self) -> None:
        """Every second: note when nav came on, forget the pose when the map changes, and save it (every 5 s)."""
        map_version_id = self._loaded_map_version_id()
        # LoadMap of another version, or an unload: the saved pose belongs to the old map (B4). Not at startup.
        if self._last_pose_map_seen and map_version_id != self._last_pose_map_version_id:
            if self._last_pose.forget_unless(map_version_id):
                self.get_logger().info('Map changed; the saved last pose of the previous map was deleted.')
        self._last_pose_map_version_id = map_version_id
        self._last_pose_map_seen = True
        with self._observation_lock:
            nav_active = self._nav_activity.value
            if nav_active is True and not self._nav_was_active:
                self._nav_active_since_ns = self.get_clock().now().nanoseconds
            self._nav_was_active = nav_active is True
            amcl_pose = self._amcl_pose
            amcl_received_ns = self._amcl_received_ns
            mapping = self._mapping_active
            since_ns = self._nav_active_since_ns
        self._last_pose_recorder.tick(
            monotonic_now=time.monotonic(), now=datetime.now(timezone.utc), nav_active=nav_active, mapping=mapping,
            amcl_pose=amcl_pose, amcl_received_ns=amcl_received_ns, nav_active_since_ns=since_ns,
            map_frame=self._map_frame, map_version_id=map_version_id)

    def _lifecycle_active(self) -> bool:
        with self._observation_lock:
            return self._nav_activity.value is True

    def _snapshot(self) -> dict[str, object]:
        with self._observation_lock:
            pose = dict(self._pose) if self._pose is not None else None
            nav_active = self._nav_activity.value
        planned_path = self._planned_path.current() if self._planned_path is not None else None
        last_saved_pose = self._last_pose.for_report(self._loaded_map_version_id())
        # Without the full command+readiness path there is no authoritative execution-state source or backend legId.
        if self._commands is None or self._readiness is None:
            return {'pose': pose, 'status': 'UNKNOWN', 'planned_path': planned_path, 'nav_active': nav_active,
                    'last_saved_pose': last_saved_pose}
        snapshot = {'pose': pose, 'planned_path': planned_path, 'nav_active': nav_active,
                    'last_saved_pose': last_saved_pose, **self._commands.snapshot()}
        readiness = self._readiness.view()
        # A goal nobody here owns may be moving the robot, so this bridge cannot claim to be idle.
        if snapshot['status'] == 'IDLE' and readiness.unowned_goal is not None:
            snapshot['status'] = 'UNKNOWN'
        snapshot.update(localized=readiness.localized, motion_ready=readiness.motion_ready,
                        fault_code=readiness.fault_code)
        return snapshot

    def _on_map_loaded(self, new_map_key: str, new_frame_id: str) -> None:
        with self._amcl_condition:
            # LoadMap stopped Nav2 before calling this. The lifecycle poll notices up to 1 s later, and until then the
            # old map's AMCL pose would pass for one on the new map (saved as its last pose, or reported on arrival).
            self._amcl_pose = self._amcl_stamp_ns = self._amcl_received_ns = None
            self._nav_activity.process_gone()
            self._nav_was_active = False
            self._amcl_condition.notify_all()
        if new_frame_id:
            self._map_frame = new_frame_id
        if self._commands is not None:
            self._commands.update_map_context(new_map_key, new_frame_id or self._map_frame)
        if self._worker is not None:
            if new_map_key:
                self._worker.resume_with_map(new_map_key, new_frame_id or self._map_frame)
                self.get_logger().info(
                    f'Map loaded ({new_map_key}, frame={new_frame_id or self._map_frame}); resuming Fleet Sync telemetry.')
            else:
                # No map now: the same AWAITING_MAP as a fresh MiniPC ("No map configured; ...").
                self._worker.resume_with_map('', new_frame_id or self._map_frame)
                self.get_logger().info('Map unloaded; Fleet Sync paused awaiting next LoadMap command.')

    def _on_worker_state(self, state: str, reason: str):
        if state == 'connected':
            self.get_logger().info(f'Fleet Sync acknowledged ({reason}).')
        elif state == 'mapping':
            self.get_logger().info('Mapping in progress (robot map): Fleet Sync pose paused, preview only.')
        elif state == 'awaiting_map':
            self.get_logger().warning(awaiting_map_message(reason, self._report_state.assigned_map_hint))
        elif state == 'retrying':
            self.get_logger().warning(
                f'Fleet Sync retry/recovery scheduled ({reason}); one-report buffer only.')
        elif state == 'waiting':
            self.get_logger().warning(
                f'Fleet Sync paused until the system clock catches up ({reason}).')
        else:
            self.get_logger().error(f'Fleet Sync stopped ({reason}); operator review is required.')


class _TimerHandle:
    def __init__(self, cancel):
        self.cancel = cancel


def main(args=None):
    rclpy.init(args=args)
    node = None
    executor = None
    exit_code = 0
    try:
        node = FleetBridgeNode()
        executor = SingleThreadedExecutor()
        executor.add_node(node)
        exit_code = spin_until_worker_fatal(
            executor,
            node._worker.fatal_event,
            rclpy.ok,
        )
    except KeyboardInterrupt:
        pass
    except (RuntimeError, ValueError) as error:
        print(f'[fleet_bridge] configuration error: {error}')
        exit_code = 2
    finally:
        if executor is not None and node is not None:
            executor.remove_node(node)
        if node is not None:
            node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
    return exit_code
