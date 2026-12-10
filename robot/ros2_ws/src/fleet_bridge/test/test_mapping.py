"""Offline Tier 1 tests for the map scan from the web (ADR-0092): no ROS, no robot, no network."""

from __future__ import annotations

import array
import base64
import hashlib
import io
import json
import struct
import subprocess
import tempfile
import threading
import unittest
import uuid
import zipfile
import zlib
from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import ClassVar

from fleet_bridge.commands import (
    CommandExecutor,
    GoToCommand,
    LoadMapCommand,
    StartMappingCommand,
    StopMappingCommand,
    parse_poll_response,
)
from fleet_bridge.http_client import FleetCommandsHttpClient, HttpResponse, TransportFailure
from fleet_bridge.mapping import (
    IDLE,
    MAPPING,
    GridStore,
    MappingController,
    MappingPreviewWorker,
    RobotScriptMappingLauncher,
    check_saved_map,
    known_cells,
    occupancy_to_png,
    preview_factor,
    scan_prefix,
)
from fleet_bridge.worker import FleetSyncWorker, ReportState, WorkerConfig

SESSION = str(uuid.uuid4())
NOW = datetime(2026, 12, 9, 3, 0, tzinfo=timezone.utc)
LOCAL = datetime(2026, 12, 9, 10, 5)
TOPIC = '/robot_01/map'


def decode_png(png: bytes) -> tuple[int, int, list[list[int]]]:
    """Width, height and rows of an 8-bit grayscale PNG with filter 0, as the bridge writes it."""
    assert png[:8] == b'\x89PNG\r\n\x1a\n'
    pos, idat, width, height = 8, b'', 0, 0
    while pos < len(png):
        length, kind = struct.unpack('>I4s', png[pos:pos + 8])
        payload = png[pos + 8:pos + 8 + length]
        crc = struct.unpack('>I', png[pos + 8 + length:pos + 12 + length])[0]
        assert crc == zlib.crc32(kind + payload)
        if kind == b'IHDR':
            width, height, depth, colour = struct.unpack('>IIBB', payload[:10])
            assert (depth, colour) == (8, 0)
        elif kind == b'IDAT':
            idat += payload
        pos += 12 + length
    raw = zlib.decompress(idat)
    rows = []
    for r in range(height):
        line = raw[r * (width + 1):(r + 1) * (width + 1)]
        assert line[0] == 0
        rows.append(list(line[1:]))
    return width, height, rows


class FakeClock:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


class FakeLauncher:
    def __init__(self, log, nav_ok=True, start_ok=True, stop_ok=True, on_start=None):
        self.log, self.nav_ok, self.start_ok, self.stop_ok, self.on_start = log, nav_ok, start_ok, stop_ok, on_start

    def stop_nav(self):
        self.log.append('stop_nav')
        return self.nav_ok

    def start_map(self):
        self.log.append('start_map')
        if self.on_start:
            self.on_start()
        return self.start_ok

    def stop_map(self):
        self.log.append('stop_map')
        return self.stop_ok


class FakeUploader:
    def __init__(self, log, responses):
        self.log, self.responses, self.calls = log, list(responses), []

    def upload_map_package(self, session_id, filename, data):
        self.log.append('upload')
        self.calls.append((session_id, filename, data))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


def ok_upload(version_id='11111111-1111-1111-1111-111111111111'):
    return HttpResponse(200, {'success': True, 'data': {'mapVersionId': version_id, 'versionNumber': 1}})


def error(status, code):
    return HttpResponse(status, {'success': False, 'errors': {'code': code}})


class FakeSaver:
    """Stands in for `ros2 run nav2_map_server map_saver_cli`: writes what map_saver_cli writes."""

    def __init__(self, log, returncode=0, image=None, write=True, timeout=False):
        self.log, self.returncode, self.image, self.write, self.timeout = log, returncode, image, write, timeout
        self.argv = None

    def __call__(self, argv, **kwargs):
        self.log.append('save')
        self.argv = argv
        if self.timeout:
            raise subprocess.TimeoutExpired(argv, kwargs.get('timeout'))
        prefix = Path(argv[argv.index('-f') + 1])
        if self.write:
            prefix.with_name(prefix.name + '.pgm').write_bytes(b'P5\n4 3\n255\n' + bytes(12))
            image = self.image if self.image is not None else prefix.name + '.pgm'
            prefix.with_name(prefix.name + '.yaml').write_text(
                f'image: {image}\nmode: trinary\nresolution: 0.05\norigin: [-1, 0, 0]\nnegate: 0\n'
                'occupied_thresh: 0.65\nfree_thresh: 0.25\n')
        return subprocess.CompletedProcess(argv, self.returncode, 'out', 'err')


def start_cmd(session=SESSION):
    return StartMappingCommand(str(uuid.uuid4()), session, 'tang-6-thu')


def stop_cmd(discard=False):
    return StopMappingCommand(str(uuid.uuid4()), SESSION, 'tang-6-thu', discard)


class ParseMappingTests(unittest.TestCase):
    def poll(self, command):
        return parse_poll_response({'success': True, 'data': {'command': command}})

    def test_parses_start_and_stop_mapping(self):
        cid = str(uuid.uuid4())
        start = self.poll({'commandId': cid, 'kind': 'StartMapping', 'mappingSessionId': SESSION,
                           'areaKey': 'tang-6-thu', 'issuedAt': '2026-12-09T03:00:00.000+00:00'})
        self.assertEqual(StartMappingCommand(cid, SESSION, 'tang-6-thu'), start)
        stop = self.poll({'commandId': cid, 'kind': 'StopMapping', 'mappingSessionId': SESSION,
                          'areaKey': 'tang-6-thu', 'discard': False, 'issuedAt': '2026-12-09T03:00:00.000+00:00'})
        self.assertEqual(StopMappingCommand(cid, SESSION, 'tang-6-thu', False), stop)
        discard = self.poll({'commandId': cid, 'kind': 'StopMapping', 'mappingSessionId': SESSION,
                             'areaKey': 'tang-6-thu', 'discard': True})
        self.assertTrue(discard.discard)

    def test_rejects_malformed_mapping_commands(self):
        cid = str(uuid.uuid4())
        for command in [
            {'commandId': cid, 'kind': 'StartMapping', 'mappingSessionId': 'nope', 'areaKey': 'a'},
            {'commandId': cid, 'kind': 'StartMapping', 'mappingSessionId': SESSION, 'areaKey': ''},
            {'commandId': cid, 'kind': 'StartMapping', 'mappingSessionId': SESSION},
            {'commandId': cid, 'kind': 'StartMapping', 'mappingSessionId': SESSION, 'areaKey': 'a\nb'},
            {'commandId': cid, 'kind': 'StopMapping', 'mappingSessionId': SESSION, 'areaKey': 'a', 'discard': 'yes'},
            {'commandId': cid, 'kind': 'Explore', 'mappingSessionId': SESSION, 'areaKey': 'a'},
        ]:
            with self.subTest(command=command), self.assertRaises(ValueError):
                self.poll(command)


class _NoNav:
    def send_goal(self, *_args, **_kwargs):
        raise AssertionError('a scan never sends a Nav2 goal')

    def cancel(self):
        pass


class ExecutorMappingTests(unittest.TestCase):
    def executor(self, mapper, active=lambda: False, run_async=None):
        self.jobs = []
        return CommandExecutor('', 'map', _NoNav(), wall_clock=lambda: NOW, goto_guard=lambda: 'COMMANDS_DISABLED',
                               mapper=mapper, mapping_active=active,
                               run_async=run_async or self.jobs.append)

    def drain(self, executor):
        out = []
        while (result := executor.next_result()) is not None:
            out.append(json.loads(result.body))
            executor.acknowledge(result)
        return out

    def test_accepted_goes_out_before_the_scan_ends_then_terminal_with_payload(self):
        payload = {'packageSha256': 'a' * 64, 'mapVersionId': 'v'}
        executor = self.executor(lambda command: ('ARRIVED', None, payload))
        command = stop_cmd()
        executor.handle(command, 'stream')
        accepted = self.drain(executor)
        self.assertEqual(['ACCEPTED'], [r['phase'] for r in accepted])
        self.assertIsNone(accepted[0]['legId'])
        self.assertEqual(1, len(self.jobs))
        executor.handle(start_cmd(), 'stream')                                 # one scan command at a time
        self.assertEqual(('REJECTED', 'BUSY'), (lambda r: (r['phase'], r['reason']))(self.drain(executor)[0]))
        self.jobs.pop()()
        terminal = self.drain(executor)
        self.assertEqual([('TERMINAL', 'ARRIVED', None)], [(r['phase'], r['outcome'], r['reason']) for r in terminal])
        self.assertEqual(payload, terminal[0]['payload'])
        self.assertEqual(command.command_id, terminal[0]['commandId'])

    def test_a_crashing_scan_still_reports_failed(self):
        def boom(command):
            raise RuntimeError('x')
        executor = self.executor(boom, run_async=lambda work: work())
        executor.handle(start_cmd(), 'stream')
        self.assertEqual(['ACCEPTED', 'TERMINAL'], [r['phase'] for r in self.drain(executor)][:2])
        executor.handle(stop_cmd(), 'stream')
        results = self.drain(executor)
        self.assertEqual(('FAILED', 'SAVE_FAILED'), (results[-1]['outcome'], results[-1]['reason']))

    def test_without_a_mapper_the_command_is_rejected(self):
        executor = CommandExecutor('', 'map', _NoNav(), wall_clock=lambda: NOW)
        executor.handle(start_cmd(), 'stream')
        self.assertEqual(('REJECTED', 'MAPPING_UNSUPPORTED'),
                         (lambda r: (r['phase'], r['reason']))(self.drain(executor)[0]))

    def test_goto_and_load_map_are_refused_while_scanning(self):
        executor = CommandExecutor('m', 'map', _NoNav(), wall_clock=lambda: NOW,
                                   mapper=lambda c: ('ARRIVED', None, None), mapping_active=lambda: True,
                                   map_loader=lambda c: ('ARRIVED', None, None))
        executor.handle(GoToCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'm', 'map', 0.0, 0.0, 0.0,
                                    datetime(2030, 1, 1, tzinfo=timezone.utc)), 'stream')
        executor.handle(LoadMapCommand(str(uuid.uuid4()), None, None, None, None), 'stream')
        self.assertEqual([('REJECTED', 'MAPPING'), ('REJECTED', 'BUSY')],
                         [(r['phase'], r['reason']) for r in self.drain(executor)])


class LauncherTests(unittest.TestCase):
    def run_with(self, results):
        calls = []

        def runner(argv, **kwargs):
            calls.append(argv)
            code, out = results.pop(0)
            return subprocess.CompletedProcess(argv, code, out, 'REFUSED: x')
        return RobotScriptMappingLauncher('/x/robot', runner=runner), calls

    def test_calls_nav_control_and_map_control_and_reads_their_state_lines(self):
        launcher, calls = self.run_with([(0, ''), (0, 'MAP_STATE=up\n'), (0, 'MAP_STATE=off\n')])
        self.assertTrue(launcher.stop_nav())
        self.assertTrue(launcher.start_map())
        self.assertTrue(launcher.stop_map())
        self.assertEqual([['/x/robot', 'nav-control', 'stop'], ['/x/robot', 'map-control', 'start'],
                          ['/x/robot', 'map-control', 'stop']], calls)

    def test_a_running_robot_map_means_nav_is_off_but_other_refusals_fail(self):
        launcher, _ = self.run_with([(2, 'WORKFLOW=map\n'), (2, 'WORKFLOW=manual\n'), (2, ''), (0, 'reused\n')])
        self.assertTrue(launcher.stop_nav())
        self.assertFalse(launcher.stop_nav())
        self.assertFalse(launcher.start_map())
        self.assertFalse(launcher.start_map())                                 # 0 without MAP_STATE=up

    def test_a_launcher_that_cannot_run_fails(self):
        def runner(argv, **kwargs):
            raise subprocess.TimeoutExpired(argv, 1)
        self.assertFalse(RobotScriptMappingLauncher('/x/robot', runner=runner).stop_map())


class ControllerCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.scan_dir = Path(self.tmp.name) / 'scans'
        self.clock = FakeClock()
        self.grid = GridStore(monotonic=self.clock, wall_clock=lambda: NOW)
        self.log: list[str] = []
        self.mapping_flags: list[bool] = []

    def tearDown(self):
        self.tmp.cleanup()

    def publish(self):
        self.clock.t += 0.5
        self.grid.update(4, 3, [-1, 0, 100, 0] * 3)

    def controller(self, launcher=None, uploader=None, saver=None, start_timeout=60.0):
        self.launcher = launcher or FakeLauncher(self.log, on_start=self.publish)
        self.uploader = uploader or FakeUploader(self.log, [ok_upload()])
        self.saver = saver or FakeSaver(self.log)
        return MappingController(self.launcher, self.grid, self.uploader, scan_dir=self.scan_dir, map_topic=TOPIC,
                                 start_timeout_sec=start_timeout, runner=self.saver, monotonic=self.clock,
                                 now_local=lambda: LOCAL, sleep=lambda s: self.log.append(f'sleep {s:g}'),
                                 on_mapping=self.mapping_flags.append)

    def started(self, **kwargs):
        controller = self.controller(**kwargs)
        self.assertEqual(('ARRIVED', None, None), controller.execute(start_cmd()))
        self.log.clear()
        return controller


class StartMappingTests(ControllerCase):
    def test_stops_nav_starts_robot_map_and_waits_for_the_map_topic(self):
        controller = self.controller()
        self.assertEqual(('ARRIVED', None, None), controller.execute(start_cmd()))
        self.assertEqual(['stop_nav', 'start_map'], self.log)
        self.assertEqual((MAPPING, SESSION), (controller.state, controller.session_id))
        self.assertEqual([True], self.mapping_flags)                           # Fleet Sync pose paused
        self.assertEqual(('ARRIVED', None, None), controller.execute(start_cmd()))  # same session again: still up

    def test_nav_that_does_not_stop_fails_without_starting_robot_map(self):
        controller = self.controller(launcher=FakeLauncher(self.log, nav_ok=False))
        self.assertEqual(('FAILED', 'NAV_STOP_FAILED', None), controller.execute(start_cmd()))
        self.assertEqual(['stop_nav'], self.log)
        self.assertEqual((IDLE, [True, False]), (controller.state, self.mapping_flags))

    def test_robot_map_that_does_not_start_is_launch_failed(self):
        controller = self.controller(launcher=FakeLauncher(self.log, start_ok=False))
        self.assertEqual(('FAILED', 'LAUNCH_FAILED', None), controller.execute(start_cmd()))
        self.assertEqual(IDLE, controller.state)

    def test_a_map_topic_that_never_comes_is_launch_failed_and_robot_map_is_stopped(self):
        self.grid.update(4, 3, [0] * 12)                                       # an old map (nav's) does not count
        controller = self.controller(launcher=FakeLauncher(self.log), start_timeout=0.01)
        self.assertEqual(('FAILED', 'LAUNCH_FAILED', None), controller.execute(start_cmd()))
        self.assertEqual(['stop_nav', 'start_map', 'stop_map'], self.log)
        self.assertEqual((IDLE, [True, False]), (controller.state, self.mapping_flags))

    def test_wait_returns_when_the_first_map_arrives_from_another_thread(self):
        grid = GridStore()
        threading.Timer(0.05, lambda: grid.update(1, 1, [0])).start()
        self.assertTrue(grid.wait_after(0.0, 5.0))


class StopMappingTests(ControllerCase):
    def test_save_check_zip_upload_then_stop_and_report_the_sha(self):
        controller = self.started()
        outcome, reason, payload = controller.execute(stop_cmd())
        self.assertEqual(('ARRIVED', None), (outcome, reason))
        self.assertEqual(['save', 'upload', 'stop_map'], self.log)             # save first, stop after
        prefix = self.scan_dir / 'tang-6-thu-20261209-1005'
        self.assertEqual(['ros2', 'run', 'nav2_map_server', 'map_saver_cli', '-f', str(prefix), '--ros-args', '-r',
                          f'map:={TOPIC}'], self.saver.argv[:9])
        raw = prefix.with_name(prefix.name + '.zip').read_bytes()
        self.assertEqual({'packageSha256': hashlib.sha256(raw).hexdigest(),
                          'mapVersionId': '11111111-1111-1111-1111-111111111111'}, payload)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            self.assertEqual(sorted(['tang-6-thu-20261209-1005.yaml', 'tang-6-thu-20261209-1005.pgm']),
                             sorted(archive.namelist()))
        self.assertEqual((SESSION, 'tang-6-thu-20261209-1005.zip', raw), self.uploader.calls[0])
        self.assertEqual((IDLE, [True, False]), (controller.state, self.mapping_flags))  # AWAITING_MAP, no nav
        self.assertNotIn('start_nav', self.log)

    def test_the_same_minute_twice_gets_its_own_files(self):
        self.scan_dir.mkdir()
        (self.scan_dir / 'tang-6-thu-20261209-1005.zip').write_bytes(b'old')
        self.assertEqual(self.scan_dir / 'tang-6-thu-20261209-1005-2', scan_prefix(self.scan_dir, 'tang-6-thu', LOCAL))
        self.assertEqual(self.scan_dir / 'a_b-20261209-1005', scan_prefix(self.scan_dir, '../a b', LOCAL))

    def failing_stop(self, code, **kwargs):
        controller = self.started(**kwargs)
        self.assertEqual(('FAILED', code, None), controller.execute(stop_cmd()))
        self.assertEqual('stop_map', self.log[-1])                             # robot map is always stopped
        self.assertEqual(IDLE, controller.state)
        return controller

    def test_map_saver_failure_is_save_failed(self):
        self.failing_stop('SAVE_FAILED', saver=FakeSaver(self.log, returncode=1, write=False))
        self.assertNotIn('upload', self.log)

    def test_map_saver_timeout_is_save_failed(self):
        self.failing_stop('SAVE_FAILED', saver=FakeSaver(self.log, timeout=True))

    def test_map_saver_that_wrote_nothing_is_save_failed(self):
        self.failing_stop('SAVE_FAILED', saver=FakeSaver(self.log, write=False))

    def test_a_yaml_naming_another_image_is_package_invalid_and_the_files_stay(self):
        self.failing_stop('PACKAGE_INVALID', saver=FakeSaver(self.log, image='other.pgm'))
        self.assertTrue((self.scan_dir / 'tang-6-thu-20261209-1005.yaml').is_file())
        self.assertTrue((self.scan_dir / 'tang-6-thu-20261209-1005.pgm').is_file())
        self.assertNotIn('upload', self.log)

    def test_a_silent_map_topic_is_map_topic_silent(self):
        controller = self.controller()
        controller.execute(start_cmd())
        self.grid._latest = None                                               # nothing received during the scan
        self.log.clear()
        self.assertEqual(('FAILED', 'MAP_TOPIC_SILENT', None), controller.execute(stop_cmd()))
        self.assertEqual(['stop_map'], self.log)

    def test_backend_refusals_map_to_their_codes(self):
        for response, code in [(error(422, 'MAP_PACKAGE_INVALID'), 'PACKAGE_INVALID'),
                               (error(409, 'MAP_PACKAGE_DUPLICATE'), 'UPLOAD_FAILED'),
                               (error(409, 'MAPPING_SESSION_NOT_SAVING'), 'UPLOAD_FAILED'),
                               (error(404, 'MAPPING_SESSION_NOT_FOUND'), 'UPLOAD_FAILED'),
                               (HttpResponse(200, {'success': True, 'data': {}}), 'UPLOAD_FAILED')]:
            with self.subTest(code=response.status):
                self.log.clear()
                self.failing_stop(code, uploader=FakeUploader(self.log, [response]))
                self.assertEqual(1, self.log.count('upload'))                  # definitive: no retry

    def test_network_and_5xx_are_retried_then_upload_failed(self):
        self.failing_stop('UPLOAD_FAILED', uploader=FakeUploader(
            self.log, [TransportFailure('URLError'), error(503, 'x'), error(500, 'x')]))
        self.assertEqual(3, self.log.count('upload'))
        self.assertEqual(['sleep 2', 'sleep 4'], [x for x in self.log if x.startswith('sleep')])

    def test_a_retry_that_succeeds_is_arrived(self):
        controller = self.started(uploader=FakeUploader(self.log, [TransportFailure('URLError'), ok_upload()]))
        self.assertEqual('ARRIVED', controller.execute(stop_cmd())[0])

    def test_discard_stops_robot_map_without_saving_or_uploading(self):
        controller = self.started()
        self.assertEqual(('CANCELLED', 'DISCARDED', None), controller.execute(stop_cmd(discard=True)))
        self.assertEqual(['stop_map'], self.log)
        self.assertFalse(self.scan_dir.exists())
        self.assertEqual((IDLE, [True, False]), (controller.state, self.mapping_flags))

    def test_discard_on_a_bridge_that_is_not_scanning_is_cancelled(self):
        controller = self.controller()
        self.assertEqual(('CANCELLED', 'DISCARDED', None), controller.execute(stop_cmd(discard=True)))
        self.assertEqual(['stop_map'], self.log)                               # no-op when nothing runs


class CheckSavedMapTests(unittest.TestCase):
    def test_an_image_path_to_the_same_file_is_rewritten_to_the_bare_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            prefix = Path(tmp) / 'scan'
            (Path(tmp) / 'scan.pgm').write_bytes(b'P5\n# c\n2 2\n255\n' + bytes(4))
            (Path(tmp) / 'scan.yaml').write_text(f'image: {tmp}/scan.pgm\nmode: trinary\n')
            check_saved_map(prefix)
            self.assertEqual('image: scan.pgm\nmode: trinary\n', (Path(tmp) / 'scan.yaml').read_text())

    def test_an_empty_image_is_package_invalid(self):
        with tempfile.TemporaryDirectory() as tmp:
            prefix = Path(tmp) / 'scan'
            (Path(tmp) / 'scan.pgm').write_bytes(b'P5\n0 2\n255\n')
            (Path(tmp) / 'scan.yaml').write_text('image: scan.pgm\n')
            with self.assertRaises(Exception) as caught:
                check_saved_map(prefix)
            self.assertEqual('PACKAGE_INVALID', caught.exception.code)


class PreviewPngTests(unittest.TestCase):
    def test_gray_values_and_the_vertical_flip(self):
        # OccupancyGrid row 0 is the bottom: unknown, free, occupied, and the in-between (unknown, like the pgm).
        width, height, rows = decode_png(occupancy_to_png(4, 2, [-1, 0, 100, 50, 25, 65, 0, -1]))
        self.assertEqual((4, 2), (width, height))
        self.assertEqual([[255, 0, 255, 127], [127, 255, 0, 127]], rows)
        # As rclpy delivers OccupancyGrid.data.
        self.assertEqual(occupancy_to_png(4, 2, [-1, 0, 100, 50, 25, 65, 0, -1]),
                         occupancy_to_png(4, 2, array.array('b', [-1, 0, 100, 50, 25, 65, 0, -1])))

    def test_a_large_map_shrinks_to_512_and_keeps_a_one_cell_wall(self):
        width, height = 2000, 900
        data = bytearray([0]) * (width * height)                               # all free
        for y in range(height):
            data[y * width + 1001] = 100                                       # a wall one cell wide
        for x in range(width):
            data[(height - 1) * width + x] = 255                               # top row unknown (-1 as int8)
        w, h, rows = decode_png(occupancy_to_png(width, height, bytes(data)))
        self.assertEqual((500, 225), (w, h))                                   # factor 4, longest side <= 512
        self.assertTrue(all(row[250] == 0 for row in rows))                    # occupied wins over free
        self.assertEqual({255}, set(rows[0]) - {0})                            # free wins over unknown
        self.assertEqual({255}, set(rows[-1]) - {0})


class FakePreviewTransport:
    def __init__(self, responses=None):
        self.bodies, self.responses = [], list(responses or [])

    def post_mapping_preview(self, body):
        self.bodies.append(json.loads(body))
        return self.responses.pop(0) if self.responses else HttpResponse(200, {'data': {'accepted': True}})


class PreviewWorkerTests(ControllerCase):
    def worker(self, controller, transport, waits=None):
        return MappingPreviewWorker(controller, self.grid, transport, 2.0,
                                    wait=waits.append if waits is not None else None)

    def test_nothing_is_sent_before_the_scan_runs(self):
        transport = FakePreviewTransport()
        self.publish()
        self.assertFalse(self.worker(self.controller(), transport).run_once())
        self.assertEqual([], transport.bodies)

    def test_each_new_frame_is_sent_once_with_the_session_and_a_bounded_png(self):
        controller = self.started()
        transport = FakePreviewTransport()
        worker = self.worker(controller, transport)
        self.assertTrue(worker.run_once())
        self.assertFalse(worker.run_once())                                    # same frame: not again
        self.publish()
        self.assertTrue(worker.run_once())
        body = transport.bodies[-1]
        self.assertEqual({'mappingSessionId', 'capturedAt', 'png'}, set(body))
        self.assertEqual((SESSION, '2026-12-09T03:00:00.000000Z'), (body['mappingSessionId'], body['capturedAt']))
        w, h, _ = decode_png(base64.b64decode(body['png']))
        self.assertEqual((4, 3), (w, h))

    def test_the_loop_waits_the_preview_interval(self):
        controller = self.started()
        waits: list[float] = []
        worker = self.worker(controller, FakePreviewTransport(), waits)
        worker.wait = lambda seconds: waits.append(seconds) or len(waits) >= 3
        worker.run()
        self.assertEqual([2.0, 2.0, 2.0], waits)

    def test_no_preview_once_the_stop_begins(self):
        controller = self.started()
        transport = FakePreviewTransport()
        controller.execute(stop_cmd(discard=True))
        self.publish()
        self.assertFalse(self.worker(controller, transport).run_once())

    def test_400_drops_a_frame_and_404_or_409_end_the_session_previews(self):
        controller = self.started()
        transport = FakePreviewTransport([error(400, 'PREVIEW_INVALID'), error(409, 'MAPPING_SESSION_NOT_RUNNING')])
        worker = self.worker(controller, transport)
        self.assertFalse(worker.run_once())
        self.publish()
        self.assertFalse(worker.run_once())
        self.publish()
        self.assertFalse(worker.run_once())
        self.assertEqual(2, len(transport.bodies))

    def test_a_network_error_waits_for_the_next_frame(self):
        controller = self.started()

        class Down:
            def post_mapping_preview(self, body):
                raise TransportFailure('URLError')
        self.assertFalse(self.worker(controller, Down()).run_once())

    def test_the_grid_geometry_and_known_cells_go_with_the_frame(self):
        controller = self.started()
        transport = FakePreviewTransport()
        self.grid.update(4, 3, [-1, 0, 100, 0] * 3, resolution=0.05, origin_x=-10.0, origin_y=-7.5)
        self.assertTrue(self.worker(controller, transport).run_once())
        self.assertEqual({'width': 4, 'height': 3, 'resolution': 0.05, 'originX': -10.0, 'originY': -7.5,
                          'cellsPerPixel': 1, 'knownCells': 9}, transport.bodies[-1]['grid'])

    def test_cells_per_pixel_follows_the_shrink_actually_used(self):
        controller = self.started()
        transport = FakePreviewTransport()
        width, height = 2000, 900
        self.grid.update(width, height, bytes(width * height), resolution=0.05)
        self.assertTrue(self.worker(controller, transport).run_once())
        body = transport.bodies[-1]
        w, h, _ = decode_png(base64.b64decode(body['png']))
        self.assertEqual((500, 225), (w, h))
        self.assertEqual(4, body['grid']['cellsPerPixel'])
        self.assertEqual(width * height, body['grid']['knownCells'])

    def test_a_publisher_without_resolution_sends_no_grid(self):
        controller = self.started()
        transport = FakePreviewTransport()
        self.assertTrue(self.worker(controller, transport).run_once())
        self.assertNotIn('grid', transport.bodies[-1])

    def test_the_robot_pose_goes_with_the_frame_and_is_left_out_without_a_tf(self):
        controller = self.started()
        transport = FakePreviewTransport()
        poses = [(1.5, -2.0, 0.25), None]
        worker = MappingPreviewWorker(controller, self.grid, transport, 2.0, pose_provider=lambda: poses.pop(0))
        self.assertTrue(worker.run_once())
        self.assertEqual({'x': 1.5, 'y': -2.0, 'yaw': 0.25}, transport.bodies[-1]['robotPose'])
        self.publish()
        self.assertTrue(worker.run_once())
        self.assertNotIn('robotPose', transport.bodies[-1])

    def test_a_broken_pose_never_costs_the_frame(self):
        controller = self.started()
        transport = FakePreviewTransport()

        def broken():
            raise RuntimeError('tf buffer gone')
        self.assertTrue(MappingPreviewWorker(controller, self.grid, transport, 2.0, pose_provider=broken).run_once())
        self.publish()
        nan = MappingPreviewWorker(controller, self.grid, transport, 2.0, pose_provider=lambda: (float('nan'), 0.0, 0.0))
        self.assertTrue(nan.run_once())
        self.assertTrue(all('robotPose' not in body for body in transport.bodies))
        self.assertEqual(2, len(transport.bodies))


class KnownCellsTests(unittest.TestCase):
    def test_counts_every_cell_but_unknown(self):
        self.assertEqual(3, known_cells(array.array('b', [-1, 0, 50, 100, -1])))
        self.assertEqual(0, known_cells(bytes([255, 255])))                     # -1 as raw int8 bytes
        self.assertEqual(4, preview_factor(2000, 900))
        self.assertEqual(1, preview_factor(4, 3))


class FleetSyncPausedWhileMappingTests(unittest.TestCase):
    def test_no_pose_report_while_mapping_and_reports_resume_after(self):
        class Transport:
            def __init__(self):
                self.posts = 0

            def post(self, body):
                self.posts += 1
                return HttpResponse(200, {'success': True, 'data': {'accepted': True}})

        transport = Transport()
        states = []
        worker = FleetSyncWorker(ReportState(WorkerConfig('amr_05', 'campus', 'map', report_period_sec=0.01)),
                                 transport, lambda: {'pose': None, 'status': 'UNKNOWN'},
                                 lambda state, reason: states.append(state))
        worker.set_mapping(True)
        worker.start()
        try:
            threading.Event().wait(0.3)
            self.assertEqual(0, transport.posts)
            self.assertIn('mapping', states)
            worker.set_mapping(False)
            for _ in range(100):
                if transport.posts:
                    break
                threading.Event().wait(0.02)
            self.assertGreater(transport.posts, 0)
        finally:
            worker.stop()

    def test_after_a_scan_a_robot_without_a_map_is_awaiting_map(self):
        states = []
        worker = FleetSyncWorker(ReportState(WorkerConfig('amr_05', '', 'map')), None, dict,
                                 lambda state, reason: states.append(state))
        worker.set_mapping(True)
        worker.start()
        try:
            threading.Event().wait(0.3)
            worker.set_mapping(False)
            threading.Event().wait(0.6)
        finally:
            worker.stop()
        self.assertEqual(['mapping', 'awaiting_map'], states[-2:])


class UploadBackend(BaseHTTPRequestHandler):
    received: ClassVar[list] = []

    def do_POST(self):
        length = int(self.headers['Content-Length'])
        body = self.rfile.read(length)
        UploadBackend.received.append((self.path, dict(self.headers), body))
        reply = json.dumps({'success': True, 'data': {'mapVersionId': 'v1', 'accepted': True}}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

    def log_message(self, *args):
        pass


class MappingHttpTests(unittest.TestCase):
    def setUp(self):
        UploadBackend.received = []
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), UploadBackend)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{self.server.server_port}/api/fleet/commands/v1'
        self.client = FleetCommandsHttpClient(base, 'amr_05', 'secret', 5.0)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_upload_is_multipart_with_the_session_and_the_zip(self):
        response = self.client.upload_map_package(SESSION, 'tang-6-thu-20261209-1005.zip', b'PK\x03\x04zip')
        self.assertEqual((200, 'v1'), (response.status, response.body['data']['mapVersionId']))
        path, headers, body = UploadBackend.received[0]
        self.assertEqual('/api/fleet/maps/v1/packages', path)
        self.assertEqual(('Bearer secret', 'amr_05'), (headers['Authorization'], headers['X-Robot-Code']))
        message = BytesParser(policy=policy.HTTP).parsebytes(
            f'Content-Type: {headers["Content-Type"]}\r\n\r\n'.encode() + body)
        self.assertEqual('multipart/form-data', message.get_content_type())
        fields = {part.get_param('name', header='content-disposition'): part.get_payload(decode=True)
                  for part in message.iter_parts()}
        self.assertEqual({'mappingSessionId': SESSION.encode(), 'package': b'PK\x03\x04zip'}, fields)
        self.assertIn(b'filename="tang-6-thu-20261209-1005.zip"', body)
        self.assertIn(b'Content-Type: application/zip', body)

    def test_preview_posts_json_to_the_mapping_endpoint(self):
        self.assertEqual(200, self.client.post_mapping_preview('{"png":""}').status)
        path, headers, body = UploadBackend.received[0]
        self.assertEqual(('/api/fleet/mapping/v1/preview', 'application/json', b'{"png":""}'),
                         (path, headers['Content-Type'], body))


if __name__ == '__main__':
    unittest.main()
