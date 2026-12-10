import tempfile
import unittest
from pathlib import Path

import json
from datetime import datetime, timezone

from fleet_bridge.bridge_version import BridgeVersion, find_provenance, parse_provenance, read_bridge_version
from fleet_bridge.http_client import HttpResponse
from fleet_bridge.protocol import build_report
from fleet_bridge.worker import ReportState, WorkerConfig

NOW = datetime(2026, 12, 10, 3, 0, 0, tzinfo=timezone.utc)
STREAM_ID = '90eb5a67-dfea-48b0-aea1-ef3ed6d98695'

RUNNING_ON_THE_MINIPC = """ref: 84adbfed
commit: 84adbfedde1234567890abcdef1234567890abcd
describe: robot-baseline-20261102-754-g84adbfed
built: 2026-12-09T00:07:00+07:00 on minipc
packages: fleet_bridge
"""


class ParseTests(unittest.TestCase):
    def test_an_existing_runtime_reports_its_commit_and_the_count_from_describe(self):
        self.assertEqual(BridgeVersion('84adbfedde', 754), parse_provenance(RUNNING_ON_THE_MINIPC))

    def test_the_build_line_wins_over_describe(self):
        text = RUNNING_ON_THE_MINIPC + 'build: 760\n'
        self.assertEqual(BridgeVersion('84adbfedde', 760), parse_provenance(text))

    def test_exactly_on_the_tag_is_build_zero(self):
        text = 'commit: 0123456789abcdef\ndescribe: robot-baseline-20261102\n'
        self.assertEqual(BridgeVersion('0123456789', 0), parse_provenance(text))

    def test_another_tag_or_a_bare_sha_gives_no_build(self):
        for describe in ('nav2-baseline-v2-12-gabcdef0', 'abcdef0', 'robot-baseline-20261102-x-gabc'):
            self.assertEqual(BridgeVersion('abcdef0123', None),
                             parse_provenance(f'commit: abcdef0123456789\ndescribe: {describe}\n'), describe)

    def test_no_or_bad_commit_reports_nothing(self):
        for text in ('', 'describe: robot-baseline-20261102-5-gabc\n', 'commit: not-a-sha\n', 'commit: ABC\n'):
            self.assertEqual(BridgeVersion(), parse_provenance(text), text)

    def test_an_absurd_build_is_dropped(self):
        self.assertEqual(BridgeVersion('abcdef0123', None), parse_provenance('commit: abcdef0123\nbuild: 99999999999\n'))


class FindTests(unittest.TestCase):
    def test_the_overlay_root_next_to_install_is_found_from_the_package(self):
        with tempfile.TemporaryDirectory() as root:
            overlay = Path(root) / 'sct-runtime' / '84adbfedde'
            package = overlay / 'install/fleet_bridge/lib/python3.10/site-packages/fleet_bridge'
            package.mkdir(parents=True)
            (overlay / 'PROVENANCE').write_text(RUNNING_ON_THE_MINIPC, encoding='utf-8')
            module = package / 'bridge_version.py'
            module.write_text('', encoding='utf-8')
            self.assertEqual(overlay / 'PROVENANCE', find_provenance(module))
            self.assertEqual(BridgeVersion('84adbfedde', 754), read_bridge_version(module))

    def test_a_checkout_without_provenance_reports_nothing(self):
        with tempfile.TemporaryDirectory() as root:
            module = Path(root) / 'robot/ros2_ws/install/fleet_bridge/fleet_bridge/bridge_version.py'
            module.parent.mkdir(parents=True)
            module.write_text('', encoding='utf-8')
            # A stray PROVENANCE without an install/ beside it is not an overlay.
            (Path(root) / 'robot' / 'PROVENANCE').write_text(RUNNING_ON_THE_MINIPC, encoding='utf-8')
            self.assertEqual(BridgeVersion(), read_bridge_version(module))


class TelemetryTests(unittest.TestCase):
    def test_the_report_carries_commit_and_build_only_when_known(self):
        report = build_report('robot_01', STREAM_ID, 1, NOW, 'tang-6', 'map', None, 'UNKNOWN',
                              bridge_commit='84adbfedde', bridge_build=754)
        self.assertEqual(('84adbfedde', 754), (report['bridgeCommit'], report['bridgeBuild']))
        commit_only = build_report('robot_01', STREAM_ID, 1, NOW, 'tang-6', 'map', None, 'UNKNOWN', bridge_commit='84adbfedde')
        self.assertNotIn('bridgeBuild', commit_only)
        # A build without a commit says nothing useful, and a checkout sends neither (the v1 fixture shape).
        bare = build_report('robot_01', STREAM_ID, 1, NOW, 'tang-6', 'map', None, 'UNKNOWN', bridge_build=754)
        self.assertNotIn('bridgeCommit', bare)
        self.assertNotIn('bridgeBuild', bare)

    def test_the_version_rides_with_the_host_identity_until_a_report_is_accepted(self):
        config = WorkerConfig('robot_01', 'tang-6', 'map', host_id='cafebabe', bridge_commit='84adbfedde', bridge_build=754)
        state = ReportState(config, STREAM_ID)
        snapshot = {'pose': None, 'status': 'UNKNOWN'}
        first = json.loads(state.prepare(snapshot, NOW, 0.0))
        self.assertEqual(('84adbfedde', 754), (first['bridgeCommit'], first['bridgeBuild']))
        state.handle_response(HttpResponse(200, {'success': True, 'data': {'accepted': True, 'duplicate': False}}), 0.5)
        later = json.loads(state.prepare(snapshot, NOW.replace(second=5), 5.0))
        self.assertNotIn('bridgeCommit', later)


if __name__ == '__main__':
    unittest.main()
