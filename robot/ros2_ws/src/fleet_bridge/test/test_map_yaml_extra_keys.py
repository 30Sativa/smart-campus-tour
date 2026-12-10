"""Verification tests for map YAML packages with campustour_area and campustour_from_version."""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

from fleet_bridge.map_check import MapChecker
from fleet_bridge.map_load import extract_map_package

MAP_SERVER_BIN = Path('/opt/ros/humble/lib/nav2_map_server/map_server')
ISOLATED_DOMAIN_ID = '107'
STRIPPED_ROS_ENV_VARS = (
    'ROS_DISCOVERY_SERVER',
    'ROS_SUPER_CLIENT',
    'FASTRTPS_DEFAULT_PROFILES_FILE',
    'FASTDDS_DEFAULT_PROFILES_FILE',
)

PGM_BYTES = b'P5\n2 2\n255\n\x00\xff\xff\x00'

# Run rclpy in a child process so importing real rclpy never pollutes sys.modules
# for fleet_bridge's rclpy-free unit tests in the same test runner.
_LIFECYCLE_SCRIPT = """
import sys
try:
    import rclpy
    from lifecycle_msgs.msg import State, Transition
    from lifecycle_msgs.srv import ChangeState, GetState
    from rclpy.node import Node
except ImportError as exc:
    sys.stderr.write(f"ROS 2 Python dependencies unavailable: {exc}\\n")
    sys.exit(42)

rclpy.init()
node = Node('test_map_yaml_extra_keys_client')
try:
    change_client = node.create_client(ChangeState, '/map_server/change_state')
    if not change_client.wait_for_service(timeout_sec=5.0):
        raise RuntimeError('/map_server/change_state service did not appear')
    for transition_id, label in (
        (Transition.TRANSITION_CONFIGURE, 'CONFIGURE'),
        (Transition.TRANSITION_ACTIVATE, 'ACTIVATE'),
    ):
        req = ChangeState.Request()
        req.transition.id = transition_id
        future = change_client.call_async(req)
        rclpy.spin_until_future_complete(node, future, timeout_sec=5.0)
        if not future.done() or future.result() is None or not future.result().success:
            raise RuntimeError(f'{label} transition failed')
    state_client = node.create_client(GetState, '/map_server/get_state')
    if not state_client.wait_for_service(timeout_sec=5.0):
        raise RuntimeError('/map_server/get_state service did not appear')
    state_future = state_client.call_async(GetState.Request())
    rclpy.spin_until_future_complete(node, state_future, timeout_sec=5.0)
    if not state_future.done() or state_future.result() is None:
        raise RuntimeError('get_state call failed')
    actual = state_future.result().current_state.id
    if actual != State.PRIMARY_STATE_ACTIVE:
        raise RuntimeError(f'expected ACTIVE ({State.PRIMARY_STATE_ACTIVE}), got {actual}')
finally:
    node.destroy_node()
    if rclpy.ok():
        rclpy.shutdown()
"""


def _map_yaml_text(pgm_name: str = 'campus.pgm') -> str:
    return (
        f'image: {pgm_name}\n'
        'mode: trinary\n'
        'resolution: 0.05\n'
        'origin: [0.0, 0.0, 0.0]\n'
        'negate: 0\n'
        'occupied_thresh: 0.65\n'
        'free_thresh: 0.25\n'
        'campustour_area: testbeata\n'
        'campustour_from_version: 1\n'
    )


def _isolated_ros_env() -> dict[str, str]:
    env = os.environ.copy()
    env['ROS_DOMAIN_ID'] = ISOLATED_DOMAIN_ID
    env['ROS_LOCALHOST_ONLY'] = '1'
    for var in STRIPPED_ROS_ENV_VARS:
        env.pop(var, None)
    return env


class MapYamlExtraKeysTests(unittest.TestCase):
    def test_fleet_bridge_extract_and_check_accept_extra_campustour_keys(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            zip_path = root / 'map_pkg.zip'
            yaml_text = _map_yaml_text('campus.pgm')
            with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr('campus.yaml', yaml_text)
                archive.writestr('campus.pgm', PGM_BYTES)
            sha256 = hashlib.sha256(zip_path.read_bytes()).hexdigest()

            robot_maps_dir = root / 'robot_maps'
            rel_yaml = extract_map_package(zip_path, robot_maps_dir, 'testbeata-v1')
            self.assertEqual(rel_yaml, 'testbeata-v1/campus.yaml')

            loaded_yaml = robot_maps_dir / rel_yaml
            self.assertTrue(loaded_yaml.is_file())
            self.assertTrue((robot_maps_dir / 'testbeata-v1' / 'campus.pgm').is_file())
            self.assertIn('campustour_area: testbeata', loaded_yaml.read_text(encoding='utf-8'))
            self.assertIn('campustour_from_version: 1', loaded_yaml.read_text(encoding='utf-8'))

            checker = MapChecker(str(zip_path), sha256)
            self.assertIsNone(checker.check(str(loaded_yaml)))

    def test_nav2_map_server_loads_yaml_with_extra_campustour_keys(self):
        if not MAP_SERVER_BIN.is_file():
            self.skipTest(f'{MAP_SERVER_BIN} not installed')

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'campus.pgm').write_bytes(PGM_BYTES)
            yaml_path = root / 'campus.yaml'
            yaml_path.write_text(_map_yaml_text('campus.pgm'), encoding='utf-8')

            env = _isolated_ros_env()
            proc = subprocess.Popen(
                [str(MAP_SERVER_BIN), '--ros-args', '-p', f'yaml_filename:={yaml_path}'],
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )
            stderr_output = ''
            try:
                lifecycle = subprocess.run(
                    [sys.executable, '-c', _LIFECYCLE_SCRIPT],
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if lifecycle.returncode == 42:
                    self.skipTest(lifecycle.stderr.strip() or 'ROS 2 Python dependencies unavailable')
                self.assertEqual(
                    lifecycle.returncode,
                    0,
                    f'map_server lifecycle check failed: {lifecycle.stderr}\n{lifecycle.stdout}',
                )
            finally:
                proc.terminate()
                try:
                    _, stderr_output = proc.communicate(timeout=5.0)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    _, stderr_output = proc.communicate(timeout=5.0)

            self.assertNotIn('[ERROR]', stderr_output)
            self.assertNotIn('[FATAL]', stderr_output)
