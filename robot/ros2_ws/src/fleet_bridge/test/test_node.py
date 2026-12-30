"""FleetBridgeNode's own methods, tested offline: stub ROS packages, no constructor (it needs a live ROS graph)."""

import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest import mock

from fleet_bridge.commands import CommandExecutor, LoadMapCommand
from fleet_bridge.last_pose import LastPoseRecorder, LastPoseStore
from fleet_bridge.nav_control import NAV_ACTIVE_NODES, NavActivity

from test_executor_load import FakeNode, import_with_stubs

STREAM = '5b0f7d0e-2a51-4c55-9f43-7d3a6c1e9b10'
MAP_A = '7b1f4a62-0c55-4d2a-9a43-5d1c2a8f0a11'
MAP_B = '0e9d2f7c-3b1a-4c8e-8f20-6a5b4c3d2e10'


class NodeTestCase(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        module = import_with_stubs('fleet_bridge.node')
        self.node = module.FleetBridgeNode.__new__(module.FleetBridgeNode)
        FakeNode.__init__(self.node)
        self.node.get_logger = mock.Mock()


class MapChangeTests(NodeTestCase):
    """The last pose is offered back on the web ("Dùng lại"): one from another map would localize the robot wrongly."""

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        node = self.node
        self.now_ns = 1_000
        node.get_clock = lambda: types.SimpleNamespace(now=lambda: types.SimpleNamespace(nanoseconds=self.now_ns))
        node._observation_lock = threading.Lock()
        node._amcl_condition = threading.Condition(node._observation_lock)
        node._map_frame = 'map'
        node._amcl_pose = node._amcl_stamp_ns = node._amcl_received_ns = None
        node._worker = None
        node._mapping_active = False
        node._nav_was_active = False
        node._nav_active_since_ns = None
        node._last_pose_map_version_id = None
        node._last_pose_map_seen = False
        node._nav_activity = NavActivity()
        node._last_pose = LastPoseStore(Path(folder.name) / 'last_pose.json')
        node._last_pose_recorder = LastPoseRecorder(node._last_pose, period_sec=0.0)
        node._commands = CommandExecutor('map-a', 'map', None, map_loader=self.load, map_version_id=MAP_A)

    def load(self, command):
        # As MapLoadExecutor does: Nav2 is stopped first, then the node is told about the new map.
        self.node._on_map_loaded(command.map_key, command.frame_id)
        return 'ARRIVED', None, {'mapVersionId': command.map_version_id, 'mapKey': command.map_key, 'frameId': 'map'}

    def nav_comes_up(self):
        for name in NAV_ACTIVE_NODES:
            self.node._nav_activity.report(name, True)

    def amcl(self, x):
        position = types.SimpleNamespace(x=x, y=2.0)
        orientation = types.SimpleNamespace(x=0.0, y=0.0, z=0.0, w=1.0)
        header = types.SimpleNamespace(frame_id='map', stamp=types.SimpleNamespace(sec=0, nanosec=self.now_ns))
        self.node._on_amcl_pose(types.SimpleNamespace(
            header=header, pose=types.SimpleNamespace(pose=types.SimpleNamespace(position=position,
                                                                                orientation=orientation))))

    def second(self):
        self.now_ns += 1_000
        self.node._tick_last_pose()

    def drive_on_map_a(self):
        self.nav_comes_up()
        self.second()
        self.amcl(41.0)
        self.second()
        self.assertEqual((41.0, MAP_A), self.saved())

    def saved(self):
        pose = self.node._last_pose.current()
        return None if pose is None else (pose['x'], pose['mapVersionId'])

    def load_map_b(self):
        self.node._commands.handle(
            LoadMapCommand('90000000-0000-4000-8000-000000000001', MAP_B, 'map-b', 'map', '0' * 64), STREAM)

    def test_the_old_maps_pose_is_never_saved_as_the_new_maps(self):
        self.drive_on_map_a()
        self.load_map_b()
        # The 1 s lifecycle poll has not noticed yet that Nav2 was stopped.
        self.second()
        self.second()
        self.assertIsNone(self.saved())

    def test_an_arrival_reported_after_the_change_does_not_carry_the_old_maps_amcl_pose(self):
        self.drive_on_map_a()
        self.load_map_b()
        self.node._pose = None
        self.assertIsNone(self.node._arrived_pose())

    def test_the_pose_on_the_new_map_is_saved_once_nav_runs_there(self):
        self.drive_on_map_a()
        self.load_map_b()
        self.nav_comes_up()
        self.second()
        self.assertIsNone(self.saved())
        self.amcl(3.0)
        self.second()
        self.assertEqual((3.0, MAP_B), self.saved())


class LocalizationNudgeWiringTests(NodeTestCase):
    """The nudge was written and tested, then a merge dropped the line that hands it to the monitor (12/2026)."""

    PARAMETERS = {
        'localized_max_tf_age_sec': 1.0, 'localized_max_xy_variance': 0.3, 'localized_max_yaw_variance': 0.1,
        'motion_ready_max_odom_age_sec': 0.5, 'readiness_odometry_topic': 'wheel/odom', 'map_package_path': '',
        'map_package_sha256': '', 'map_server_name': 'map_server',
        'localization_nudge_max': 2, 'localization_nudge_period_sec': 0.0,
    }

    def requests_while_stopped(self, variance, **parameters):
        """No-motion updates asked of AMCL over five readiness refreshes of a robot standing still."""
        values = {**self.PARAMETERS, **parameters}
        clients = {}
        self.node.get_parameter = lambda name: types.SimpleNamespace(value=values[name])
        self.node.count_publishers = lambda _topic: 0
        self.node.create_client = lambda _type, name: clients.setdefault(name, mock.Mock())
        monitor = self.node._create_readiness_monitor()
        covariance = [0.0] * 36
        covariance[0] = covariance[7] = variance
        monitor._on_amcl(types.SimpleNamespace(pose=types.SimpleNamespace(covariance=covariance)))
        refresh = next(callback for _period, callback in self.node.timers if callback == monitor._refresh)
        for _ in range(5):
            refresh()
        nomotion = clients.get('request_nomotion_update')
        return 0 if nomotion is None else nomotion.call_async.call_count

    def test_a_robot_stopped_and_not_localized_asks_amcl_as_configured(self):
        self.assertEqual(2, self.requests_while_stopped(1.57))

    def test_a_localized_robot_asks_nothing(self):
        self.assertEqual(0, self.requests_while_stopped(0.18))

    def test_zero_turns_it_off(self):
        self.assertEqual(0, self.requests_while_stopped(1.57, localization_nudge_max=0))


if __name__ == '__main__':
    unittest.main()
