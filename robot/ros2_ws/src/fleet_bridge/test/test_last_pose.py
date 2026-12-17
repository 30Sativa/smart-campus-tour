"""ADR-0100 update (17/12/2026): the last map pose is saved while nav runs, offered only for the loaded map version,
and deleted when the map changes. The bridge never publishes it itself."""

import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from fleet_bridge.last_pose import LastPoseRecorder, LastPoseStore, default_last_pose_path
from fleet_bridge.protocol import build_report

MAP_A = '7b1f4a62-0c55-4d2a-9a43-5d1c2a8f0a11'
MAP_B = '0e9d2f7c-3b1a-4c8e-8f20-6a5b4c3d2e10'
NOW = datetime(2026, 12, 17, 1, 30, 0, tzinfo=timezone.utc)
STREAM_ID = '90eb5a67-dfea-48b0-aea1-ef3ed6d98695'


class LastPoseTestCase(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.path = Path(self._dir.name) / 'campustour' / 'last_pose.json'

    def tearDown(self):
        self._dir.cleanup()

    def tick(self, recorder, *, at=10.0, nav_active=True, mapping=False, pose=(1.5, -2.25, 90.0, 'map'),
             received_ns=2_000, since_ns=1_000, map_version_id=MAP_A):
        return recorder.tick(monotonic_now=at, now=NOW, nav_active=nav_active, mapping=mapping, amcl_pose=pose,
                             amcl_received_ns=received_ns, nav_active_since_ns=since_ns, map_frame='map',
                             map_version_id=map_version_id)


class StoreTests(LastPoseTestCase):
    def test_save_writes_the_file_atomically_and_a_new_store_reads_it_back(self):
        store = LastPoseStore(self.path)
        self.assertTrue(store.save(1.5, -2.25, 90.0, MAP_A, NOW))

        saved = json.loads(self.path.read_text(encoding='utf-8'))
        self.assertEqual(saved, {'x': 1.5, 'y': -2.25, 'yawDeg': 90.0, 'mapVersionId': MAP_A,
                                 'savedAt': '2026-12-17T01:30:00.000Z'})
        self.assertEqual([p.name for p in self.path.parent.iterdir()], ['last_pose.json'])
        self.assertEqual(LastPoseStore(self.path).current(), saved)

    def test_a_failed_rename_keeps_the_previous_file_and_leaves_no_temp_file(self):
        store = LastPoseStore(self.path)
        store.save(1.0, 1.0, 0.0, MAP_A, NOW)
        with mock.patch('fleet_bridge.last_pose.os.replace', side_effect=OSError('disk full')):
            self.assertFalse(store.save(9.0, 9.0, 0.0, MAP_A, NOW))
        self.assertEqual(json.loads(self.path.read_text())['x'], 1.0)
        self.assertEqual([p.name for p in self.path.parent.iterdir()], ['last_pose.json'])

    def test_a_corrupt_file_is_ignored(self):
        self.path.parent.mkdir(parents=True)
        self.path.write_text('{"x": 1', encoding='utf-8')
        self.assertIsNone(LastPoseStore(self.path).current())

    def test_telemetry_carries_the_pose_only_for_the_loaded_map_version(self):
        store = LastPoseStore(self.path)
        store.save(1.5, -2.25, 90.0, MAP_A, NOW)
        self.assertEqual(store.for_report(MAP_A)['mapVersionId'], MAP_A)
        self.assertEqual(store.for_report(MAP_A.upper())['x'], 1.5)
        self.assertIsNone(store.for_report(MAP_B))
        self.assertIsNone(store.for_report(None))

        report = build_report('amr_ready', STREAM_ID, 1, NOW, 'map', 'map', None, 'IDLE',
                              last_saved_pose=store.for_report(MAP_A))
        self.assertEqual(report['lastSavedPose']['yawDeg'], 90.0)
        without = build_report('amr_ready', STREAM_ID, 1, NOW, 'map', 'map', None, 'IDLE',
                               last_saved_pose=store.for_report(MAP_B))
        self.assertNotIn('lastSavedPose', without)

    def test_loading_another_map_or_unloading_deletes_the_file_and_the_same_map_keeps_it(self):
        store = LastPoseStore(self.path)
        store.save(1.5, -2.25, 90.0, MAP_A, NOW)
        self.assertFalse(store.forget_unless(MAP_A))
        self.assertTrue(self.path.exists())
        self.assertTrue(store.forget_unless(MAP_B))
        self.assertFalse(self.path.exists())
        self.assertIsNone(store.current())

        store.save(1.5, -2.25, 90.0, MAP_A, NOW)
        self.assertTrue(store.forget_unless(None))
        self.assertFalse(self.path.exists())

    def test_default_path_is_under_the_user_config(self):
        with mock.patch.dict(os.environ, {'XDG_CONFIG_HOME': ''}):
            self.assertEqual(default_last_pose_path(), Path.home() / '.config' / 'campustour' / 'last_pose.json')


class RecorderTests(LastPoseTestCase):
    def test_writes_while_nav_runs_then_every_five_seconds(self):
        recorder = LastPoseRecorder(LastPoseStore(self.path))
        self.assertTrue(self.tick(recorder, at=10.0))
        self.assertFalse(self.tick(recorder, at=12.0, pose=(3.0, 3.0, 0.0, 'map')))
        self.assertTrue(self.tick(recorder, at=15.0, pose=(3.0, 3.0, 0.0, 'map')))
        self.assertEqual(json.loads(self.path.read_text())['x'], 3.0)

    def test_does_not_write_while_mapping(self):
        recorder = LastPoseRecorder(LastPoseStore(self.path))
        self.assertFalse(self.tick(recorder, mapping=True))
        self.assertFalse(self.path.exists())

    def test_does_not_write_with_nav_off_or_without_a_pose_or_a_map(self):
        recorder = LastPoseRecorder(LastPoseStore(self.path))
        self.assertFalse(self.tick(recorder, nav_active=False))
        self.assertFalse(self.tick(recorder, nav_active=None))
        self.assertFalse(self.tick(recorder, pose=None))
        self.assertFalse(self.tick(recorder, pose=(1.0, 1.0, 0.0, 'odom')))
        self.assertFalse(self.tick(recorder, map_version_id=None))
        self.assertFalse(self.path.exists())

    def test_an_amcl_pose_from_before_nav_came_on_again_is_not_saved(self):
        store = LastPoseStore(self.path)
        store.save(1.5, -2.25, 90.0, MAP_A, NOW)
        recorder = LastPoseRecorder(store)
        self.assertFalse(self.tick(recorder, pose=(0.0, 0.0, 0.0, 'map'), received_ns=500, since_ns=1_000))
        self.assertEqual(json.loads(self.path.read_text())['x'], 1.5)


if __name__ == '__main__':
    unittest.main()
