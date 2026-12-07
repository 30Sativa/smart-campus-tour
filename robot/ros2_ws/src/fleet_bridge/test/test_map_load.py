"""Offline Tier 1 unit tests for robot self-loading assigned maps (ADR-0090)."""

from __future__ import annotations

import hashlib
import io
import json
import tempfile
import unittest
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from fleet_bridge.command_worker import CommandWorkerConfig, FleetCommandWorker
from fleet_bridge.commands import CommandExecutor, LoadMapCommand, parse_poll_response
from fleet_bridge.http_client import HttpResponse
from fleet_bridge.map_load import MapLoadExecutor, MapLoadPaths


def _make_map_zip(yaml_name: str = 'campus.yaml', pgm_name: str = 'campus.pgm') -> tuple[bytes, str]:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(yaml_name, f'image: {pgm_name}\nresolution: 0.05\norigin: [0.0, 0.0, 0.0]\n')
        archive.writestr(pgm_name, b'P5\n2 2\n255\n\x00\xff\xff\x00')
    raw = buf.getvalue()
    return raw, hashlib.sha256(raw).hexdigest().lower()


class _FakeDownloader:
    def __init__(self, status: int, data: bytes, exc: Exception | None = None):
        self.status = status
        self.data = data
        self.exc = exc
        self.calls: list[str] = []

    def download_map_package(self, map_version_id: str) -> tuple[int, bytes]:
        self.calls.append(map_version_id)
        if self.exc is not None:
            raise self.exc
        return self.status, self.data


class _FakeNav:
    def __init__(self, restart_ok: bool = True, stop_ok: bool = True):
        self.restart_ok = restart_ok
        self.stop_ok = stop_ok
        self.restarts = 0
        self.stops = 0

    def restart_nav(self) -> bool:
        self.restarts += 1
        return self.restart_ok

    def stop_nav(self) -> bool:
        self.stops += 1
        return self.stop_ok


class _FakeNavigator:
    def send_goal(self, *_args, **_kwargs):
        raise AssertionError('LoadMap must not invoke Nav2 NavigateToPose')

    def cancel(self):
        pass


class ParseLoadMapTests(unittest.TestCase):
    def test_parses_assign_and_unload_load_map(self):
        cmd_id = str(uuid.uuid4())
        map_id = str(uuid.uuid4())
        sha = 'a' * 64
        parsed = parse_poll_response({
            'data': {
                'command': {
                    'commandId': cmd_id,
                    'kind': 'LoadMap',
                    'mapVersionId': map_id,
                    'mapKey': 'campus-v1',
                    'frameId': 'map',
                    'packageSha256': sha.upper(),
                    'issuedAt': '2026-12-07T10:00:00Z',
                }
            }
        })
        self.assertEqual(parsed, LoadMapCommand(cmd_id, map_id, 'campus-v1', 'map', sha))

        unload = parse_poll_response({
            'data': {
                'command': {
                    'commandId': cmd_id,
                    'kind': 'LoadMap',
                    'mapVersionId': None,
                    'mapKey': None,
                    'frameId': None,
                    'packageSha256': None,
                    'issuedAt': '2026-12-07T10:00:00Z',
                }
            }
        })
        self.assertEqual(unload, LoadMapCommand(cmd_id, None, None, None, None))

    def test_rejects_malformed_load_map(self):
        cmd_id = str(uuid.uuid4())
        with self.assertRaises(ValueError):
            parse_poll_response({
                'data': {
                    'command': {
                        'commandId': cmd_id,
                        'kind': 'LoadMap',
                        'mapVersionId': str(uuid.uuid4()),
                        'mapKey': 'campus-v1',
                        'frameId': 'map',
                        'packageSha256': 'not-a-sha',
                    }
                }
            })


class MapLoadExecutorTests(unittest.TestCase):
    def _paths(self, root: Path) -> MapLoadPaths:
        fleet_env = root / 'fleet-sync.env'
        fleet_env.write_text('FLEET_SYNC_URL=https://api.example/api/fleet/v1/sync\nFLEET_ROBOT_CODE=amr_01\n', encoding='utf-8')
        runtime_env = root / 'runtime.env'
        runtime_env.write_text('ROBOT_ID=amr_01\nMAP=old.yaml\n', encoding='utf-8')
        return MapLoadPaths(
            maps_dir=root / 'maps',
            robot_maps_dir=root / 'robot_maps',
            fleet_env_path=fleet_env,
            runtime_env_path=runtime_env,
        )

    def test_load_success_verifies_sha_extracts_writes_envs_and_restarts_nav(self):
        raw, sha = _make_map_zip()
        cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'campus-v2', 'map', sha)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            downloader = _FakeDownloader(200, raw)
            nav = _FakeNav(restart_ok=True)
            executor = MapLoadExecutor(downloader, nav, paths=paths)

            outcome, reason, payload = executor.execute(cmd)

            self.assertEqual(outcome, 'ARRIVED')
            self.assertIsNone(reason)
            self.assertEqual(payload, {
                'mapVersionId': cmd.map_version_id,
                'packageSha256': sha,
                'mapKey': 'campus-v2',
                'frameId': 'map',
                'navUp': True,
            })
            self.assertEqual(nav.restarts, 1)
            self.assertTrue((paths.maps_dir / f'{sha}.zip').is_file())
            self.assertTrue((paths.robot_maps_dir / 'campus-v2' / 'campus.yaml').is_file())
            self.assertTrue((paths.robot_maps_dir / 'campus-v2' / 'campus.pgm').is_file())
            self.assertIn('MAP=campus-v2/campus.yaml', paths.runtime_env_path.read_text(encoding='utf-8'))
            fleet_text = paths.fleet_env_path.read_text(encoding='utf-8')
            self.assertIn('FLEET_ROBOT_CODE=amr_01', fleet_text)
            self.assertIn('FLEET_ROBOT_MAP_KEY=campus-v2', fleet_text)
            self.assertIn('FLEET_ROBOT_FRAME_ID=map', fleet_text)
            self.assertIn(f'FLEET_MAP_PACKAGE_SHA256={sha}', fleet_text)

    def test_download_failed_and_checksum_mismatch_preserve_existing_config(self):
        raw, sha = _make_map_zip()
        cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'campus-v2', 'map', sha)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            nav = _FakeNav()

            # 1. HTTP 403 -> DOWNLOAD_FAILED
            outcome, reason, payload = MapLoadExecutor(_FakeDownloader(403, b''), nav, paths=paths).execute(cmd)
            self.assertEqual((outcome, reason, payload), ('FAILED', 'DOWNLOAD_FAILED', None))
            self.assertEqual(nav.restarts, 0)

            # 2. Wrong SHA256 -> CHECKSUM_MISMATCH
            wrong_cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'campus-v2', 'map', '0' * 64)
            outcome, reason, payload = MapLoadExecutor(_FakeDownloader(200, raw), nav, paths=paths).execute(wrong_cmd)
            self.assertEqual((outcome, reason, payload), ('FAILED', 'CHECKSUM_MISMATCH', None))
            self.assertIn('MAP=old.yaml', paths.runtime_env_path.read_text(encoding='utf-8'))

    def test_nav_start_failed_and_config_write_failed_return_exact_codes(self):
        raw, sha = _make_map_zip()
        cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'campus-v2', 'map', sha)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))

            # NAV_START_FAILED
            outcome, reason, _ = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(restart_ok=False), paths=paths).execute(cmd)
            self.assertEqual((outcome, reason), ('FAILED', 'NAV_START_FAILED'))

            # CONFIG_WRITE_FAILED
            with mock.patch('fleet_bridge.map_load.os.replace', side_effect=OSError('disk full')):
                outcome, reason, _ = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(), paths=paths).execute(cmd)
                self.assertEqual((outcome, reason), ('FAILED', 'CONFIG_WRITE_FAILED'))

    def test_unload_clears_map_env_and_stops_nav(self):
        cmd = LoadMapCommand(str(uuid.uuid4()), None, None, None, None)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            paths.fleet_env_path.write_text(
                'FLEET_ROBOT_CODE=amr_01\nFLEET_ROBOT_MAP_KEY=old\nFLEET_ROBOT_FRAME_ID=map\n',
                encoding='utf-8',
            )
            nav = _FakeNav(stop_ok=True)
            outcome, reason, payload = MapLoadExecutor(_FakeDownloader(200, b''), nav, paths=paths).execute(cmd)
            self.assertEqual(outcome, 'ARRIVED')
            self.assertIsNone(reason)
            self.assertEqual(payload, {'mapVersionId': None, 'packageSha256': None, 'mapKey': None, 'frameId': None, 'navUp': False})
            self.assertEqual(nav.stops, 1)
            fleet_text = paths.fleet_env_path.read_text(encoding='utf-8')
            self.assertIn('FLEET_ROBOT_CODE=amr_01', fleet_text)
            self.assertNotIn('FLEET_ROBOT_MAP_KEY', fleet_text)

    def test_worker_polls_load_map_and_posts_accepted_and_terminal_immediately(self):
        raw, sha = _make_map_zip()
        cmd_id = str(uuid.uuid4())
        map_id = str(uuid.uuid4())
        stream_id = str(uuid.uuid4())
        posted: list[tuple[str, dict]] = []

        class _StubTransport:
            def poll(self, _body: str) -> HttpResponse:
                return HttpResponse(200, {
                    'data': {
                        'command': {
                            'commandId': cmd_id,
                            'kind': 'LoadMap',
                            'mapVersionId': map_id,
                            'mapKey': 'campus-v2',
                            'frameId': 'map',
                            'packageSha256': sha,
                            'issuedAt': '2026-12-07T10:00:00Z',
                        }
                    }
                }, None)

            def post_result(self, cid: str, body: str) -> HttpResponse:
                posted.append((cid, json.loads(body)))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            loader = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(restart_ok=True), paths=paths)
            executor = CommandExecutor(
                'old-map', 'map', _FakeNavigator(),
                wall_clock=lambda: datetime(2026, 12, 7, 10, 0, 1, tzinfo=timezone.utc),
                map_loader=loader.execute,
            )
            worker = FleetCommandWorker(CommandWorkerConfig(), executor, _StubTransport(), lambda: stream_id)
            self.assertTrue(worker.run_once())
            self.assertEqual(len(posted), 2)
            self.assertEqual(posted[0][1]['phase'], 'ACCEPTED')
            self.assertIsNone(posted[0][1]['legId'])
            self.assertEqual(posted[1][1]['phase'], 'TERMINAL')
            self.assertEqual(posted[1][1]['outcome'], 'ARRIVED')
            self.assertEqual(posted[1][1]['payload']['navUp'], True)


if __name__ == '__main__':
    unittest.main()
