import json
import math
import threading
import unittest
from datetime import datetime, timezone
from pathlib import Path

from fleet_bridge.commands import (
    CommandExecutor,
    GoToCommand,
    SetInitialPoseCommand,
    parse_poll_response,
)
from fleet_bridge.initial_pose import (
    RVIZ_XY_VARIANCE,
    RVIZ_YAW_VARIANCE,
    InitialPoseExecutor,
    build_initial_pose_data,
    is_amcl_update,
)

FIXTURES = Path(__file__).resolve().parent / 'fixtures/fleet-commands'
NOW = datetime(2026, 12, 13, 8, 0, 5, tzinfo=timezone.utc)
STREAM = '5b0f7d0e-2a51-4c55-9f43-7d3a6c1e9b10'


class AmclUpdateTests(unittest.TestCase):
    SEC = 1_000_000_000

    def test_scan_taken_just_before_the_request_still_answers_it(self):
        # Measured with real AMCL and a stationary robot: request at 3.08 s, the only amcl_pose stamped 3.03 s, arriving at 3.17 s.
        self.assertTrue(is_amcl_update(int(3.08 * self.SEC), int(3.03 * self.SEC), int(3.17 * self.SEC)))

    def test_earlier_arrival_and_old_latched_sample_do_not(self):
        self.assertFalse(is_amcl_update(10 * self.SEC, int(9.95 * self.SEC), int(9.99 * self.SEC)))
        self.assertFalse(is_amcl_update(10 * self.SEC, 5 * self.SEC, int(10.1 * self.SEC)))


class _FakeNavigator:
    def send_goal(self, x, y, yaw, frame_id, on_response, on_result):
        pass

    def cancel(self):
        pass


def _drain(executor):
    out = []
    while (item := executor.next_result()) is not None:
        out.append(json.loads(item.body))
        executor.acknowledge(item)
    return out


class InitialPoseTests(unittest.TestCase):
    def test_parse_poll_response_matches_shared_fixture(self):
        body = json.loads((FIXTURES / 'poll-response-setinitialpose.json').read_text(encoding='utf-8'))
        cmd = parse_poll_response(body)
        self.assertIsInstance(cmd, SetInitialPoseCommand)
        self.assertEqual(cmd.command_id, '90000000-0000-4000-8000-000000000001')
        self.assertEqual(cmd.map_key, 'room-a-v1')
        self.assertEqual(cmd.frame_id, 'map')
        self.assertAlmostEqual(cmd.x, 1.25)
        self.assertAlmostEqual(cmd.y, -0.5)
        self.assertAlmostEqual(cmd.yaw, 1.570796)

    def test_build_initial_pose_data_uses_map_frame_and_rviz_covariance(self):
        yaw = math.pi / 2.0
        data = build_initial_pose_data(1.25, -0.5, yaw, frame_id='map')
        self.assertEqual(data['frame_id'], 'map')
        self.assertAlmostEqual(data['x'], 1.25)
        self.assertAlmostEqual(data['y'], -0.5)
        self.assertEqual(data['z'], 0.0)
        self.assertEqual(data['qx'], 0.0)
        self.assertEqual(data['qy'], 0.0)
        self.assertAlmostEqual(data['qz'], math.sin(yaw / 2.0))
        self.assertAlmostEqual(data['qw'], math.cos(yaw / 2.0))
        cov = data['covariance']
        self.assertEqual(len(cov), 36)
        self.assertEqual(cov[0], RVIZ_XY_VARIANCE)
        self.assertEqual(cov[7], RVIZ_XY_VARIANCE)
        self.assertEqual(cov[35], RVIZ_YAW_VARIANCE)
        for idx, value in enumerate(cov):
            if idx not in (0, 7, 35):
                self.assertEqual(value, 0.0)

    def test_executor_publishes_and_reports_accepted_then_arrived(self):
        published = []
        actual_pose = {'x': 2.01, 'y': 3.02, 'yawDeg': 1.0, 'frameId': 'map'}
        pose_exec = InitialPoseExecutor(lambda data: published.append(data) or (10, 0),
                                        wait_for_update_fn=lambda stamp, timeout: actual_pose)
        executor = CommandExecutor(
            'room-a-v1',
            'map',
            _FakeNavigator(),
            wall_clock=lambda: NOW,
            initial_pose_publisher=pose_exec.execute,
        )
        cmd = SetInitialPoseCommand(
            '90000000-0000-4000-8000-000000000001', 'room-a-v1', 'map', 2.0, 3.0, 0.0
        )
        executor.handle(cmd, STREAM)
        res = _drain(executor)
        self.assertEqual([r['phase'] for r in res], ['ACCEPTED', 'TERMINAL'])
        self.assertEqual(res[1]['outcome'], 'ARRIVED')
        self.assertIsNone(res[1]['reason'])
        self.assertEqual(len(published), 1)
        self.assertEqual(published[0]['frame_id'], 'map')
        self.assertEqual(published[0]['covariance'][0], 0.25)
        self.assertEqual(published[0]['covariance'][7], 0.25)
        self.assertEqual(published[0]['covariance'][35], 0.0685)
        self.assertEqual(res[1]['arrivedPose'], actual_pose)

    def test_the_ros_thread_stays_free_to_deliver_the_amcl_answer(self):
        # The bridge has one ROS thread: the permit timer asks has_active_leg() on it, and amcl_pose arrives on it.
        asked, answered = threading.Event(), threading.Event()

        def wait_for_update(_stamp, timeout):
            asked.set()
            return {'x': 2.0, 'y': 3.0, 'yawDeg': 0.0, 'frameId': 'map'} if answered.wait(timeout) else None

        pose_exec = InitialPoseExecutor(lambda _data: (10, 0), wait_for_update_fn=wait_for_update, timeout_sec=2.0)
        executor = CommandExecutor('room-a-v1', 'map', _FakeNavigator(), wall_clock=lambda: NOW,
                                   initial_pose_publisher=pose_exec.execute)

        def ros_thread():
            asked.wait(5.0)
            executor.has_active_leg()
            answered.set()

        ros = threading.Thread(target=ros_thread, daemon=True)
        ros.start()
        executor.handle(SetInitialPoseCommand('90000000-0000-4000-8000-000000000005', 'room-a-v1', 'map', 2, 3, 0), STREAM)
        ros.join(5.0)
        self.assertEqual([('ACCEPTED', None, None), ('TERMINAL', 'ARRIVED', None)],
                         [(r['phase'], r['outcome'], r['reason']) for r in _drain(executor)])

    def test_executor_reports_no_amcl_update_after_timeout(self):
        pose_exec = InitialPoseExecutor(lambda _data: (10, 0),
                                        wait_for_update_fn=lambda _stamp, timeout: self.assertEqual(timeout, 5.0))
        command = SetInitialPoseCommand('90000000-0000-4000-8000-000000000003', 'room-a-v1', 'map', 2, 3, 0)
        self.assertEqual(pose_exec.execute(command), ('FAILED', 'NO_AMCL_UPDATE', None))

    def test_executor_refuses_when_nav_is_off(self):
        published = []
        pose_exec = InitialPoseExecutor(lambda data: published.append(data), nav_active_fn=lambda: False)
        command = SetInitialPoseCommand('90000000-0000-4000-8000-000000000004', 'room-a-v1', 'map', 2, 3, 0)
        self.assertEqual(pose_exec.execute(command), ('FAILED', 'NAV_OFF', None))
        self.assertEqual(published, [])

    def test_executor_rejects_set_initial_pose_when_busy_with_goto(self):
        published = []
        pose_exec = InitialPoseExecutor(lambda data: published.append(data))
        executor = CommandExecutor(
            'room-a-v1',
            'map',
            _FakeNavigator(),
            wall_clock=lambda: NOW,
            initial_pose_publisher=pose_exec.execute,
        )
        goto_cmd = GoToCommand(
            '0d6c2f4a-8f0e-4b8c-9a51-2c7e4f1a3b01',
            '7a3e9c12-4b6d-4f1e-8c2a-9d0b1e2f3a41',
            'room-a-v1',
            'map',
            1.0,
            2.0,
            0.0,
            datetime(2026, 12, 13, 8, 1, 0, tzinfo=timezone.utc),
        )
        executor.handle(goto_cmd, STREAM)
        cmd = SetInitialPoseCommand(
            '90000000-0000-4000-8000-000000000002', 'room-a-v1', 'map', 2.0, 3.0, 0.0
        )
        executor.handle(cmd, STREAM)
        res = _drain(executor)
        self.assertEqual(res[0]['phase'], 'REJECTED')
        self.assertEqual(res[0]['reason'], 'BUSY')
        self.assertEqual(published, [])


if __name__ == '__main__':
    unittest.main()
