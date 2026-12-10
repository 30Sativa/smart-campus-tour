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
from fleet_bridge.map_load import MapLoadExecutor, MapLoadPaths, RobotScriptNavController, update_env_file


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
    def __init__(self, restart_ok: bool = True, stop_ok: bool = True, was_running: bool = True):
        self.restart_ok = restart_ok
        self.stop_ok = stop_ok
        self.was_running = was_running
        self.restarts = 0
        self.stops = 0

    def restart_nav(self):
        self.restarts += 1
        if not self.restart_ok:
            return None
        return 'up' if self.was_running else 'off'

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
                'navRunning': False,
                'navUp': False,
            })
            self.assertEqual(nav.restarts, 0)
            self.assertEqual(nav.stops, 1)
            self.assertTrue((paths.maps_dir / f'{sha}.zip').is_file())
            self.assertTrue((paths.robot_maps_dir / 'campus-v2' / 'campus.yaml').is_file())
            self.assertTrue((paths.robot_maps_dir / 'campus-v2' / 'campus.pgm').is_file())
            self.assertIn('MAP=campus-v2/campus.yaml', paths.runtime_env_path.read_text(encoding='utf-8'))
            fleet_text = paths.fleet_env_path.read_text(encoding='utf-8')
            self.assertIn('FLEET_ROBOT_CODE=amr_01', fleet_text)
            self.assertIn('FLEET_ROBOT_MAP_KEY=campus-v2', fleet_text)
            self.assertIn('FLEET_ROBOT_FRAME_ID=map', fleet_text)
            self.assertIn(f'FLEET_MAP_PACKAGE_SHA256={sha}', fleet_text)

    def test_load_with_nav_off_succeeds_leaves_nav_off_and_reports_nav_down(self):
        raw, sha = _make_map_zip()
        cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'betea-v2', 'map', sha)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            nav = _FakeNav(was_running=False)
            loaded: list[tuple[str, str]] = []
            infos: list[str] = []
            executor = MapLoadExecutor(_FakeDownloader(200, raw), nav, paths=paths,
                                       on_map_loaded=lambda k, f: loaded.append((k, f)), on_info=infos.append)

            outcome, reason, payload = executor.execute(cmd)

            self.assertEqual((outcome, reason), ('ARRIVED', None))
            self.assertIs(payload['navRunning'], False)
            self.assertIs(payload['navUp'], False)
            self.assertEqual(nav.restarts, 0)
            self.assertEqual(nav.stops, 1)
            self.assertEqual(infos, ['map betea-v2 installed; nav not running, start it with StartNav when ready.'])
            self.assertEqual(loaded, [('betea-v2', 'map')])
            self.assertIn('MAP=betea-v2/campus.yaml', paths.runtime_env_path.read_text(encoding='utf-8'))
            self.assertIn('FLEET_ROBOT_MAP_KEY=betea-v2', paths.fleet_env_path.read_text(encoding='utf-8'))

    def test_load_replaces_exported_map_lines_in_place_and_keeps_the_file_mode(self):
        raw, sha = _make_map_zip()
        cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'betea-v2', 'map', sha)
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            # As written by setup_fleet_sync.py / robot load-map: export-prefixed, plus a stale duplicate.
            paths.fleet_env_path.write_text(
                '# CampusTour Fleet Sync\n'
                'export FLEET_SYNC_URL=https://api.example/api/fleet/v1/sync\n'
                'export FLEET_ROBOT_CODE=amr_01\n'
                'export FLEET_ROBOT_MAP_KEY=tang-1-khu-1-v1\n'
                'export FLEET_ROBOT_FRAME_ID=map\n'
                'export FLEET_MAP_PACKAGE_PATH=/old/tang.zip\n'
                "export FLEET_MAP_PACKAGE_SHA256='" + 'b' * 64 + "'\n"
                'export FLEET_ROBOT_CREDENTIAL_FILE=/home/x/amr_01.credential\n'
                'FLEET_ROBOT_MAP_KEY=older-duplicate\n',
                encoding='utf-8')
            paths.fleet_env_path.chmod(0o600)
            paths.runtime_env_path.chmod(0o644)

            outcome, _, _ = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(), paths=paths).execute(cmd)

            self.assertEqual(outcome, 'ARRIVED')
            zip_path = paths.maps_dir / f'{sha}.zip'
            self.assertEqual(paths.fleet_env_path.read_text(encoding='utf-8').splitlines(), [
                '# CampusTour Fleet Sync',
                'export FLEET_SYNC_URL=https://api.example/api/fleet/v1/sync',
                'export FLEET_ROBOT_CODE=amr_01',
                'export FLEET_ROBOT_MAP_KEY=betea-v2',
                'export FLEET_ROBOT_FRAME_ID=map',
                f'export FLEET_MAP_PACKAGE_PATH={zip_path}',
                f'export FLEET_MAP_PACKAGE_SHA256={sha}',
                'export FLEET_ROBOT_CREDENTIAL_FILE=/home/x/amr_01.credential',
                f'FLEET_MAP_VERSION_ID={cmd.map_version_id}',
            ])
            self.assertEqual(paths.fleet_env_path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(paths.runtime_env_path.stat().st_mode & 0o777, 0o644)
            self.assertEqual(paths.runtime_env_path.read_text(encoding='utf-8'),
                             'ROBOT_ID=amr_01\nMAP=betea-v2/campus.yaml\n')

    def test_three_map_changes_leave_exactly_one_line_per_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            paths.fleet_env_path.write_text(
                'export FLEET_SYNC_URL=https://api.example/api/fleet/v1/sync\nexport FLEET_ROBOT_CODE=amr_01\n'
                'export FLEET_ROBOT_MAP_KEY=tang-1-khu-1-v1\nexport FLEET_ROBOT_FRAME_ID=map\n', encoding='utf-8')
            for key in ('betea-v1', 'betea-v2', 'tang-6-v1'):
                raw, sha = _make_map_zip(yaml_name=f'{key}.yaml', pgm_name=f'{key}.pgm')
                cmd = LoadMapCommand(str(uuid.uuid4()), str(uuid.uuid4()), key, 'map', sha)
                outcome, _, _ = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(), paths=paths).execute(cmd)
                self.assertEqual(outcome, 'ARRIVED')
            for env in (paths.fleet_env_path, paths.runtime_env_path):
                keys = [line.split('=', 1)[0].removeprefix('export ').strip()
                        for line in env.read_text(encoding='utf-8').splitlines() if '=' in line]
                self.assertEqual(len(keys), len(set(keys)), env.read_text(encoding='utf-8'))
            fleet_text = paths.fleet_env_path.read_text(encoding='utf-8')
            self.assertIn('export FLEET_ROBOT_MAP_KEY=tang-6-v1\n', fleet_text)
            self.assertEqual(fleet_text.count('FLEET_ROBOT_MAP_KEY='), 1)
            self.assertEqual(fleet_text.count('FLEET_ROBOT_FRAME_ID='), 1)
            self.assertEqual(fleet_text.count('FLEET_MAP_PACKAGE_PATH='), 1)
            self.assertEqual(fleet_text.count('FLEET_MAP_PACKAGE_SHA256='), 1)
            self.assertIn('MAP=tang-6-v1/tang-6-v1.yaml', paths.runtime_env_path.read_text(encoding='utf-8'))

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
            outcome, reason, _ = MapLoadExecutor(_FakeDownloader(200, raw), _FakeNav(stop_ok=False), paths=paths).execute(cmd)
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
            self.assertEqual(payload, {'mapVersionId': None, 'packageSha256': None, 'mapKey': None, 'frameId': None, 'navRunning': False, 'navUp': False})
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
            self.assertEqual(posted[1][1]['payload']['navRunning'], False)

    def test_map_mismatch_enters_awaiting_map_keeps_polling_and_resumes_telemetry_after_load(self):
        import threading
        from fleet_bridge.worker import FleetSyncWorker, ReportState, WorkerConfig

        raw, sha = _make_map_zip()
        cmd_id = str(uuid.uuid4())
        map_id = str(uuid.uuid4())
        sent_maps: list[str] = []
        states: list[tuple[str, str]] = []
        entered_awaiting = threading.Event()
        resumed_sent = threading.Event()

        class _SyncTransport:
            def post(self, body: str) -> HttpResponse:
                payload = json.loads(body)
                map_key = payload['mapKey']
                sent_maps.append(map_key)
                if map_key == 'tang-1-khu-1-v1':
                    return HttpResponse(409, {'errors': {'code': 'MAP_CONTEXT_MISMATCH'}}, None)
                resumed_sent.set()
                return HttpResponse(200, {'success': True, 'data': {'accepted': True, 'duplicate': False}}, None)

        def on_state(state: str, reason: str) -> None:
            states.append((state, reason))
            if state == 'awaiting_map':
                entered_awaiting.set()

        cfg = WorkerConfig(robot_code='amr_01', map_key='tang-1-khu-1-v1', frame_id='map', report_period_sec=0.05)
        report_state = ReportState(cfg)
        sync_worker = FleetSyncWorker(
            report_state,
            _SyncTransport(),
            lambda: {'pose': None, 'status': 'UNKNOWN'},
            on_state=on_state,
        )
        sync_worker.start()
        try:
            self.assertTrue(entered_awaiting.wait(2.0), 'Worker did not enter AWAITING_MAP on MAP_CONTEXT_MISMATCH')
            self.assertFalse(sync_worker.fatal_event.is_set(), 'Worker must not exit fatally on MAP_CONTEXT_MISMATCH')
            self.assertTrue(sync_worker.awaiting_map)
            self.assertEqual(sent_maps, ['tang-1-khu-1-v1'])
            self.assertIn(('awaiting_map', 'tang-1-khu-1-v1'), states)

            # While sync_worker is paused in AWAITING_MAP, command worker (in telemetry-only / map-load mode)
            # keeps polling and executes LoadMap(betea-v2).
            posted: list[tuple[str, dict]] = []

            class _CmdTransport:
                def poll(self, _body: str) -> HttpResponse:
                    return HttpResponse(200, {
                        'data': {
                            'command': {
                                'commandId': cmd_id,
                                'kind': 'LoadMap',
                                'mapVersionId': map_id,
                                'mapKey': 'betea-v2',
                                'frameId': 'map',
                                'packageSha256': sha,
                                'issuedAt': '2026-12-08T07:00:00Z',
                            }
                        }
                    }, None)

                def post_result(self, cid: str, body: str) -> HttpResponse:
                    posted.append((cid, json.loads(body)))
                    return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

            with tempfile.TemporaryDirectory() as tmp:
                paths = self._paths(Path(tmp))
                loader = MapLoadExecutor(
                    _FakeDownloader(200, raw),
                    _FakeNav(restart_ok=True),
                    paths=paths,
                    on_map_loaded=sync_worker.resume_with_map,
                )
                executor = CommandExecutor(
                    'tang-1-khu-1-v1', 'map', _FakeNavigator(),
                    wall_clock=lambda: datetime(2026, 12, 8, 7, 0, 1, tzinfo=timezone.utc),
                    goto_guard=lambda: 'COMMANDS_DISABLED',
                    map_loader=loader.execute,
                )
                cmd_worker = FleetCommandWorker(
                    CommandWorkerConfig(poll_period_sec=0.5),
                    executor,
                    _CmdTransport(),
                    lambda: report_state.stream_id,
                )
                self.assertTrue(cmd_worker.run_once())
                self.assertEqual([p[1]['phase'] for p in posted], ['ACCEPTED', 'TERMINAL'])
                self.assertEqual(posted[1][1]['outcome'], 'ARRIVED')

            self.assertTrue(resumed_sent.wait(2.0), 'Worker did not resume telemetry with betea-v2 after LoadMap')
            self.assertFalse(sync_worker.awaiting_map)
            self.assertFalse(sync_worker.fatal_event.is_set())
            self.assertIn('betea-v2', sent_maps)
        finally:
            sync_worker.stop()

    def test_minipc_on_map_a_web_assigns_map_b_bridge_stays_alive_and_resumes_on_b(self):
        """Live 08/12/2026: MiniPC on tang-1-khu-1-v1, web assigns betea-v2, telemetry-only bridge (nav off).

        409 MAP_CONTEXT_MISMATCH -> awaiting_map (no fatal) -> polls refused STREAM_NOT_CURRENT while no LoadMap
        is open (no exit) -> poll returns LoadMap(betea-v2) -> load succeeds with nav left off -> telemetry
        resumes on betea-v2. Both workers run on their own threads, as in the node."""
        import threading
        from fleet_bridge.lifecycle import spin_until_worker_fatal
        from fleet_bridge.worker import FleetSyncWorker, ReportState, WorkerConfig, awaiting_map_message

        raw, sha = _make_map_zip()
        cmd_id = str(uuid.uuid4())
        lock = threading.Lock()
        sent_maps: list[str] = []
        polls: list[str] = []
        posted: list[dict] = []
        logs: list[str] = []
        assigned = {'open_load_map': False}
        resumed = threading.Event()

        class _SyncTransport:
            def post(self, body: str) -> HttpResponse:
                map_key = json.loads(body)['mapKey']
                with lock:
                    sent_maps.append(map_key)
                if map_key != 'betea-v2':
                    return HttpResponse(409, {'errors': {'code': 'MAP_CONTEXT_MISMATCH', 'fields': {
                        'assignedMapKey': ['betea-v2'], 'assignedFrameId': ['map']}}}, None)
                resumed.set()
                return HttpResponse(200, {'success': True, 'data': {'accepted': True, 'duplicate': False}}, None)

        class _CmdTransport:
            def poll(self, _body: str) -> HttpResponse:
                with lock:
                    polls.append('poll')
                    # The first polls come before the web opened LoadMap: the backend refuses the stream.
                    if len(polls) >= 3:
                        assigned['open_load_map'] = True
                    open_load_map = assigned['open_load_map'] and not posted
                if not open_load_map:
                    return HttpResponse(409, {'errors': {'code': 'STREAM_NOT_CURRENT'}}, None)
                return HttpResponse(200, {'data': {'command': {
                    'commandId': cmd_id, 'kind': 'LoadMap', 'mapVersionId': str(uuid.uuid4()),
                    'mapKey': 'betea-v2', 'frameId': 'map', 'packageSha256': sha,
                    'issuedAt': '2026-12-08T08:24:30Z'}}}, None)

            def post_result(self, _cid: str, body: str) -> HttpResponse:
                with lock:
                    posted.append(json.loads(body))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        cfg = WorkerConfig(robot_code='amr_01', map_key='tang-1-khu-1-v1', frame_id='map', report_period_sec=0.05)
        report_state = ReportState(cfg)
        states: list[str] = []

        def on_state(state: str, reason: str) -> None:            # what FleetBridgeNode._on_worker_state logs
            if state == 'awaiting_map':
                states.append(awaiting_map_message(reason, report_state.assigned_map_hint))
        sync_worker = FleetSyncWorker(report_state, _SyncTransport(), lambda: {'pose': None, 'status': 'UNKNOWN'},
                                      on_state=on_state)

        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            nav = _FakeNav(was_running=False)
            holder: dict[str, CommandExecutor] = {}

            def on_map_loaded(map_key: str, frame_id: str) -> None:   # what FleetBridgeNode._on_map_loaded does
                holder['executor'].update_map_context(map_key, frame_id)
                sync_worker.resume_with_map(map_key, frame_id)

            loader = MapLoadExecutor(_FakeDownloader(200, raw), nav, paths=paths, on_map_loaded=on_map_loaded)
            # The node's map-load-only path (commands_enabled=False): GoTo is always refused.
            executor = CommandExecutor('tang-1-khu-1-v1', 'map', _FakeNavigator(),
                                       goto_guard=lambda: 'COMMANDS_DISABLED', map_loader=loader.execute)
            holder['executor'] = executor
            cmd_worker = FleetCommandWorker(CommandWorkerConfig(poll_period_sec=0.05, retry_max_sec=0.1), executor,
                                            _CmdTransport(), lambda: report_state.stream_id, logs.append)
            sync_worker.start()
            cmd_worker.start()
            spins: list[float] = []

            class _Executor:
                def spin_once(self, timeout_sec: float) -> None:
                    spins.append(timeout_sec)
                    resumed.wait(timeout_sec)

            deadline = threading.Event()
            timer = threading.Timer(5.0, deadline.set)
            timer.start()
            try:
                # main(): the process lives as long as the worker is not fatal.
                exit_code = spin_until_worker_fatal(
                    _Executor(), sync_worker.fatal_event, lambda: not resumed.is_set() and not deadline.is_set())
            finally:
                timer.cancel()
                cmd_worker.stop()
                sync_worker.stop()

            self.assertTrue(resumed.is_set(), f'telemetry never resumed on betea-v2: {sent_maps} {logs}')
            self.assertEqual(exit_code, 0)
            self.assertFalse(sync_worker.fatal_event.is_set())
            self.assertFalse(sync_worker.awaiting_map)
            self.assertEqual(sent_maps[0], 'tang-1-khu-1-v1')
            self.assertEqual(set(sent_maps), {'tang-1-khu-1-v1', 'betea-v2'})
            self.assertEqual(sent_maps[-1], 'betea-v2')
            self.assertIn('Poll refused: STREAM_NOT_CURRENT.', logs)
            self.assertEqual(states[0], 'Map on MiniPC (tang-1-khu-1-v1) differs from assigned map (betea-v2); '
                                        'waiting for LoadMap command.')
            self.assertGreaterEqual(len(polls), 3)
            self.assertEqual([p['phase'] for p in posted], ['ACCEPTED', 'TERMINAL'])
            self.assertEqual(posted[1]['outcome'], 'ARRIVED')
            self.assertIs(posted[1]['payload']['navRunning'], False)
            self.assertEqual(nav.restarts, 0)
            self.assertEqual(nav.stops, 1)
            self.assertIn('FLEET_ROBOT_MAP_KEY=betea-v2', paths.fleet_env_path.read_text(encoding='utf-8'))


    def test_fresh_minipc_with_identity_only_waits_for_load_map_then_starts_telemetry(self):
        """fleet-sync.env holds only the identity (as setup_fleet_sync.py writes it on a new MiniPC): the bridge
        starts in AWAITING_MAP, sends no report, polls (refused STREAM_NOT_CURRENT until the web assigns a map),
        receives LoadMap, loads it, and only then reports telemetry on that map."""
        import threading
        from fleet_bridge.lifecycle import spin_until_worker_fatal
        from fleet_bridge.map_load import read_map_context_from_env
        from fleet_bridge.worker import FleetSyncWorker, ReportState, WorkerConfig, awaiting_map_message

        raw, sha = _make_map_zip()
        cmd_id = str(uuid.uuid4())
        lock = threading.Lock()
        sent_maps: list[str] = []
        sent_before_load: list[str] = []
        polls: list[str] = []
        posted: list[dict] = []
        logs: list[str] = []
        loaded = threading.Event()
        reported = threading.Event()

        class _SyncTransport:
            def post(self, body: str) -> HttpResponse:
                map_key = json.loads(body)['mapKey']
                with lock:
                    sent_maps.append(map_key)
                    if not loaded.is_set():
                        sent_before_load.append(map_key)
                reported.set()
                return HttpResponse(200, {'success': True, 'data': {'accepted': True, 'duplicate': False}}, None)

        class _CmdTransport:
            def poll(self, _body: str) -> HttpResponse:
                with lock:
                    polls.append('poll')
                    # No map assigned on the web yet for the first polls.
                    open_load_map = len(polls) >= 3 and not posted
                if not open_load_map:
                    return HttpResponse(409, {'errors': {'code': 'STREAM_NOT_CURRENT'}}, None)
                return HttpResponse(200, {'data': {'command': {
                    'commandId': cmd_id, 'kind': 'LoadMap', 'mapVersionId': str(uuid.uuid4()),
                    'mapKey': 'betea-v2', 'frameId': 'map', 'packageSha256': sha,
                    'issuedAt': '2026-12-08T08:24:30Z'}}}, None)

            def post_result(self, _cid: str, body: str) -> HttpResponse:
                with lock:
                    posted.append(json.loads(body))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        with tempfile.TemporaryDirectory() as tmp:
            paths = self._paths(Path(tmp))
            identity = ("export FLEET_SYNC_URL='https://api.example/api/fleet/v1/sync'\n"
                        "export FLEET_ROBOT_CODE='amr_01'\n"
                        f"export FLEET_ROBOT_CREDENTIAL_FILE='{tmp}/amr_01.credential'\n")
            paths.fleet_env_path.write_text(identity, encoding='utf-8')
            map_key, frame_id = read_map_context_from_env(paths.fleet_env_path)
            self.assertEqual((map_key, frame_id), ('', 'map'))       # the node's defaults when the launcher passes none

            report_state = ReportState(WorkerConfig(robot_code='amr_01', map_key=map_key, frame_id=frame_id,
                                                    report_period_sec=0.05))
            states: list[str] = []

            def on_state(state: str, reason: str) -> None:            # what FleetBridgeNode._on_worker_state logs
                if state == 'awaiting_map':
                    states.append(awaiting_map_message(reason, report_state.assigned_map_hint))
            sync_worker = FleetSyncWorker(report_state, _SyncTransport(), lambda: {'pose': None, 'status': 'UNKNOWN'},
                                          on_state=on_state)
            self.assertTrue(sync_worker.awaiting_map)
            nav = _FakeNav(was_running=False)
            holder: dict[str, CommandExecutor] = {}

            def on_map_loaded(new_key: str, new_frame: str) -> None:   # what FleetBridgeNode._on_map_loaded does
                loaded.set()
                holder['executor'].update_map_context(new_key, new_frame)
                sync_worker.resume_with_map(new_key, new_frame)

            loader = MapLoadExecutor(_FakeDownloader(200, raw), nav, paths=paths, on_map_loaded=on_map_loaded)
            executor = CommandExecutor(map_key, frame_id, _FakeNavigator(),
                                       goto_guard=lambda: 'COMMANDS_DISABLED', map_loader=loader.execute)
            holder['executor'] = executor
            cmd_worker = FleetCommandWorker(CommandWorkerConfig(poll_period_sec=0.05, retry_max_sec=0.1), executor,
                                            _CmdTransport(), lambda: report_state.stream_id, logs.append)
            sync_worker.start()
            cmd_worker.start()

            class _Executor:
                def spin_once(self, timeout_sec: float) -> None:
                    reported.wait(timeout_sec)

            deadline = threading.Event()
            timer = threading.Timer(5.0, deadline.set)
            timer.start()
            try:
                exit_code = spin_until_worker_fatal(
                    _Executor(), sync_worker.fatal_event, lambda: not reported.is_set() and not deadline.is_set())
            finally:
                timer.cancel()
                cmd_worker.stop()
                sync_worker.stop()

            self.assertTrue(reported.is_set(), f'telemetry never started: {logs} {states}')
            self.assertEqual(exit_code, 0)
            self.assertFalse(sync_worker.fatal_event.is_set())
            self.assertEqual(states[0], 'No map configured; waiting for LoadMap command.')
            self.assertEqual(sent_before_load, [])                    # no report at all before the map
            self.assertEqual(set(sent_maps), {'betea-v2'})
            self.assertGreaterEqual(len(polls), 3)
            self.assertIn('Poll refused: STREAM_NOT_CURRENT.', logs)
            self.assertEqual([p['phase'] for p in posted], ['ACCEPTED', 'TERMINAL'])
            self.assertEqual(posted[1]['outcome'], 'ARRIVED')
            text = paths.fleet_env_path.read_text(encoding='utf-8')
            self.assertTrue(text.startswith(identity), text)          # identity lines kept as they were
            self.assertIn('FLEET_ROBOT_MAP_KEY=betea-v2', text)
            self.assertIn('FLEET_ROBOT_FRAME_ID=map', text)
            self.assertIn(f'FLEET_MAP_PACKAGE_SHA256={sha}', text)


class AwaitingMapMessageTests(unittest.TestCase):
    def test_says_no_map_is_configured_when_the_minipc_has_none(self):
        from fleet_bridge.worker import awaiting_map_message
        self.assertEqual(awaiting_map_message('', None), 'No map configured; waiting for LoadMap command.')
        self.assertEqual(awaiting_map_message('', 'betea-v2'), 'No map configured; waiting for LoadMap command.')

    def test_names_the_assigned_map_only_when_the_backend_sent_it(self):
        from fleet_bridge.http_client import HttpResponse as Response
        from fleet_bridge.worker import ReportState, WorkerConfig, awaiting_map_message

        state = ReportState(WorkerConfig(robot_code='amr_01', map_key='tang-1-khu-1-v1', frame_id='map'))
        outcome = state.handle_response(Response(409, {'errors': {'code': 'MAP_CONTEXT_MISMATCH', 'fields': {
            'assignedMapKey': ['betea-v2'], 'assignedFrameId': ['map']}}}, None), 0.0)
        self.assertEqual(outcome.action, 'awaiting_map')
        self.assertEqual(awaiting_map_message('tang-1-khu-1-v1', state.assigned_map_hint),
                         'Map on MiniPC (tang-1-khu-1-v1) differs from assigned map (betea-v2); waiting for LoadMap command.')
        # A backend from before the hint: same state, the line without the new key.
        state.handle_response(Response(409, {'errors': {'code': 'MAP_CONTEXT_MISMATCH'}}, None), 0.0)
        self.assertIsNone(state.assigned_map_hint)
        self.assertEqual(awaiting_map_message('tang-1-khu-1-v1', state.assigned_map_hint),
                         'Map on MiniPC (tang-1-khu-1-v1) differs from assigned map; waiting for LoadMap command.')


class RobotScriptNavControllerTests(unittest.TestCase):
    def _controller(self, returncode: int, stdout: str):
        calls: list[list[str]] = []

        def runner(argv, **_kwargs):
            calls.append(argv)
            return mock.Mock(returncode=returncode, stdout=stdout, stderr='')
        return RobotScriptNavController(robot_bin='/x/robot', runner=runner), calls

    def test_restart_reports_whether_nav_runs_after_the_launcher_call(self):
        nav, calls = self._controller(0, 'robot nav is not running: left off\nNAV_STATE=off\n')
        self.assertEqual(nav.restart_nav(), 'off')
        self.assertEqual(calls, [['/x/robot', 'nav-control', 'restart']])
        nav, _ = self._controller(0, 'NAV_STATE=up\n')
        self.assertEqual(nav.restart_nav(), 'up')
        nav, _ = self._controller(0, '')          # older launcher: restart always started nav
        self.assertEqual(nav.restart_nav(), 'up')
        nav, _ = self._controller(2, 'NAV_STATE=off\n')
        self.assertIsNone(nav.restart_nav())

    def test_stop_and_runner_errors(self):
        nav, calls = self._controller(0, '')
        self.assertTrue(nav.stop_nav())
        self.assertEqual(calls, [['/x/robot', 'nav-control', 'stop']])
        nav, _ = self._controller(1, '')
        self.assertFalse(nav.stop_nav())

        def broken(*_args, **_kwargs):
            raise FileNotFoundError('robot')
        nav = RobotScriptNavController(robot_bin='/x/robot', runner=broken)
        self.assertFalse(nav.stop_nav())
        self.assertIsNone(nav.restart_nav())


class UpdateEnvFileTests(unittest.TestCase):
    def test_new_file_mode_follows_private(self):
        with tempfile.TemporaryDirectory() as tmp:
            private = Path(tmp) / 'a.env'
            update_env_file(private, {'A': '1'}, private=True)
            self.assertEqual(private.stat().st_mode & 0o777, 0o600)
            public = Path(tmp) / 'b.env'
            update_env_file(public, {'A': '1', 'B': None})
            self.assertEqual(public.stat().st_mode & 0o777, 0o644)
            self.assertEqual(public.read_text(encoding='utf-8'), 'A=1\n')

    def test_removal_drops_every_copy_with_or_without_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'fleet-sync.env'
            path.write_text('export KEEP=1\nexport GONE=a\nGONE=b\n', encoding='utf-8')
            update_env_file(path, {'GONE': None}, private=True)
            self.assertEqual(path.read_text(encoding='utf-8'), 'export KEEP=1\n')
            self.assertEqual(list(Path(tmp).iterdir()), [path])            # no temp file left behind


if __name__ == '__main__':
    unittest.main()
