"""Host identity helper, diagnostics payload fields, and first-sync lifecycle tests."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fleet_bridge.diagnostics import (
    DiagnosticsWorkerConfig,
    FleetDiagnosticsWorker,
    build_diagnostics_report,
)
from fleet_bridge.host_identity import (
    HostIdentity,
    read_host_id,
    read_host_identity,
    read_hostname,
)
from fleet_bridge.http_client import HttpResponse, TransportFailure
from fleet_bridge.protocol import build_report
from fleet_bridge.worker import FleetSyncWorker, ReportState, WorkerConfig

NOW = datetime(2026, 12, 9, 8, 30, 0, tzinfo=timezone.utc)
STREAM_ID = '90eb5a67-dfea-48b0-aea1-ef3ed6d98695'
PACKAGE_ROOT = Path(__file__).resolve().parents[1]


def _accepted(duplicate: bool = False) -> HttpResponse:
    return HttpResponse(200, {
        'success': True,
        'data': {'accepted': True, 'duplicate': duplicate, 'commands': []},
    })


def _make_state(
    *,
    host_id: str | None = 'a1b2c3d4',
    hostname: str | None = 'minipc-robot-01',
    max_age: float = 30.0,
) -> ReportState:
    config = WorkerConfig(
        'robot_01',
        'campus-floor-a-v1',
        'map',
        report_period_sec=2.0,
        max_report_age_sec=max_age,
        retry_initial_sec=1.0,
        retry_max_sec=8.0,
        host_id=host_id,
        hostname=hostname,
    )
    return ReportState(config, STREAM_ID)


def test_read_host_identity_computes_exact_8_char_lowercase_sha256_and_hostname(tmp_path):
    raw_machine_id = '9f8e7d6c5b4a3210fedcba9876543210'
    machine_id_file = tmp_path / 'machine-id'
    machine_id_file.write_text(f'  {raw_machine_id}\n\t', encoding='utf-8')

    expected_host_id = hashlib.sha256(raw_machine_id.encode('utf-8')).hexdigest()[:8]
    identity = read_host_identity(
        machine_id_path=machine_id_file,
        hostname_fn=lambda: '  minipc-campus-01 \n',
    )

    assert identity == HostIdentity(host_id=expected_host_id, hostname='minipc-campus-01')
    assert len(identity.host_id) == 8
    assert identity.host_id == identity.host_id.lower()
    assert all(ch in '0123456789abcdef' for ch in identity.host_id)


def test_read_host_identity_missing_empty_or_unreadable_machine_id_degrades_gracefully(tmp_path):
    missing = tmp_path / 'does-not-exist'
    assert read_host_identity(machine_id_path=missing, hostname_fn=lambda: 'minipc-01') == HostIdentity(
        host_id=None, hostname='minipc-01'
    )

    empty = tmp_path / 'empty-id'
    empty.write_text('', encoding='utf-8')
    assert read_host_id(empty) is None

    whitespace = tmp_path / 'ws-id'
    whitespace.write_text('  \n\t  \n', encoding='utf-8')
    assert read_host_id(whitespace) is None

    directory = tmp_path / 'subdir'
    directory.mkdir()
    assert read_host_id(directory) is None

    bad_utf8 = tmp_path / 'bad-utf8'
    bad_utf8.write_bytes(b'\xff\xfe\xfd')
    assert read_host_id(bad_utf8) is None


def test_read_host_id_uses_fallback_path_when_primary_missing_or_empty(tmp_path):
    missing = tmp_path / 'etc-machine-id'
    empty = tmp_path / 'empty-machine-id'
    empty.write_text('   \n', encoding='utf-8')
    fallback = tmp_path / 'dbus-machine-id'
    fallback.write_text('abcdef0123456789abcdef0123456789\n', encoding='utf-8')

    expected = hashlib.sha256(b'abcdef0123456789abcdef0123456789').hexdigest()[:8]
    assert read_host_id([missing, empty, fallback]) == expected


def test_read_hostname_handles_empty_errors_and_truncates_over_128_chars():
    assert read_hostname(lambda: '') is None
    assert read_hostname(lambda: '   \n\t ') is None

    def failing_hostname() -> str:
        raise OSError('hostname unavailable')

    assert read_hostname(failing_hostname) is None

    long_name = 'x' * 200
    assert read_hostname(lambda: f'  {long_name}  ') == 'x' * 128


def test_diagnostics_report_includes_host_id_and_hostname_when_available():
    report = build_diagnostics_report(
        'robot_01',
        NOW,
        {'cpuPercent': 12.5},
        {'middlewareStatus': 'OK', 'nodes': [], 'tfValid': True, 'nav2State': 'UNKNOWN'},
        {'lidar': {'status': 'OK', 'message': None, 'rateHz': 10.0, 'lastValidAt': None}},
        host_id='deadbeef',
        hostname='minipc-02',
    )

    assert report['hostId'] == 'deadbeef'
    assert report['hostname'] == 'minipc-02'

    without_host = build_diagnostics_report('robot_01', NOW, None, None, None)
    assert 'hostId' not in without_host
    assert 'hostname' not in without_host


def test_diagnostics_worker_sends_host_identity_on_every_report(tmp_path):
    machine_id_file = tmp_path / 'machine-id'
    machine_id_file.write_text('minipc-hw-42\n', encoding='utf-8')
    identity = read_host_identity(machine_id_path=machine_id_file, hostname_fn=lambda: 'minipc-hw-42')

    posted: list[dict] = []

    class FakeTransport:
        def post(self, body: str) -> HttpResponse:
            posted.append(json.loads(body))
            return HttpResponse(200, {'success': True})

    worker = FleetDiagnosticsWorker(
        DiagnosticsWorkerConfig(report_period_sec=10.0, retry_max_sec=60.0),
        FakeTransport(),
        lambda: build_diagnostics_report(
            'robot_01', NOW, None, None, None, host_id=identity.host_id, hostname=identity.hostname
        ),
    )

    assert worker.run_once() is True
    assert worker.run_once() is True
    assert len(posted) == 2
    for payload in posted:
        assert payload['hostId'] == identity.host_id
        assert payload['hostname'] == 'minipc-hw-42'


def test_build_report_includes_optional_host_identity_only_when_provided():
    with_host = build_report(
        'robot_01', STREAM_ID, 1, NOW, 'campus-floor-a-v1', 'map', None, 'UNKNOWN',
        host_id='1234abcd', hostname='minipc-01',
    )
    assert with_host['hostId'] == '1234abcd'
    assert with_host['hostname'] == 'minipc-01'

    without_host = build_report(
        'robot_01', STREAM_ID, 2, NOW, 'campus-floor-a-v1', 'map', None, 'UNKNOWN',
    )
    assert 'hostId' not in without_host
    assert 'hostname' not in without_host


def test_first_fleet_sync_sends_host_identity_keeps_it_across_failures_and_omits_after_ack():
    state = _make_state(host_id='cafebabe', hostname='minipc-alpha', max_age=5.0)
    snapshot = {'pose': None, 'status': 'UNKNOWN'}

    # First attempt carries hostId & hostname.
    attempt1 = json.loads(state.prepare(snapshot, NOW, 0.0))
    assert attempt1['hostId'] == 'cafebabe'
    assert attempt1['hostname'] == 'minipc-alpha'

    # Network failure: retry keeps exact body with hostId & hostname.
    assert state.handle_transport_failure(TransportFailure('URLError')).action == 'retry'
    attempt2 = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=1), 1.0))
    assert attempt2['hostId'] == 'cafebabe'
    assert attempt2['hostname'] == 'minipc-alpha'

    # Non-2xx (503) and malformed/unaccepted 200 keep hostId & hostname.
    assert state.handle_response(HttpResponse(503, None), 1.5).action == 'retry'
    assert state.handle_response(HttpResponse(200, {'success': True, 'data': {'accepted': False}}), 2.0).action == 'retry'
    attempt3 = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=2), 2.5))
    assert attempt3['hostId'] == 'cafebabe'
    assert attempt3['hostname'] == 'minipc-alpha'

    # Pending report expires and rotates stream before ever being acknowledged:
    # the newly built seq=1 report MUST still carry hostId & hostname!
    state.expire_pending()
    attempt4 = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=6), 6.0))
    assert attempt4['seq'] == 1
    assert attempt4['hostId'] == 'cafebabe'
    assert attempt4['hostname'] == 'minipc-alpha'

    # Validation repair (400) before first acceptance: rebuilt report STILL carries hostId & hostname.
    assert state.handle_response(HttpResponse(400, {'success': False, 'errors': {}}), 6.1).action == 'repair'
    attempt5 = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=7), 7.0))
    assert attempt5['hostId'] == 'cafebabe'
    assert attempt5['hostname'] == 'minipc-alpha'

    # Map context mismatch (409) + map load before first acceptance: resumed report STILL carries hostId & hostname.
    mismatch = HttpResponse(409, {'success': False, 'errors': {'code': 'MAP_CONTEXT_MISMATCH'}})
    assert state.handle_response(mismatch, 7.1).action == 'awaiting_map'
    state.update_map_context('campus-floor-b-v2', 'map')
    attempt6 = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=8), 8.0))
    assert attempt6['hostId'] == 'cafebabe'
    assert attempt6['hostname'] == 'minipc-alpha'

    # Backend finally accepts!
    assert state.handle_response(_accepted(), 8.1).action == 'acknowledged'

    # Subsequent Fleet Sync payloads omit hostId & hostname.
    next_report = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=10), 10.0))
    assert next_report['seq'] == 2
    assert 'hostId' not in next_report
    assert 'hostname' not in next_report

    assert state.handle_response(_accepted(), 10.1).action == 'acknowledged'
    third_report = json.loads(state.prepare(snapshot, NOW + timedelta(seconds=12), 12.0))
    assert third_report['seq'] == 3
    assert 'hostId' not in third_report
    assert 'hostname' not in third_report


def test_fleet_sync_worker_end_to_end_retries_then_drops_host_identity_after_accept(tmp_path):
    machine_id_file = tmp_path / 'machine-id'
    machine_id_file.write_text('minipc-unit-test-id\n', encoding='utf-8')
    identity = read_host_identity(machine_id_path=machine_id_file, hostname_fn=lambda: 'minipc-beta')

    state = _make_state(host_id=identity.host_id, hostname=identity.hostname)
    outcomes = [
        TransportFailure('TimeoutError'),
        HttpResponse(503, None),
        HttpResponse(200, {'success': False}),
        _accepted(duplicate=True),
        _accepted(),
    ]
    sent_payloads: list[dict] = []
    monotonic = [0.0]

    class FakeTransport:
        def post(self, body: str) -> HttpResponse:
            sent_payloads.append(json.loads(body))
            outcome = outcomes.pop(0)
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

    def wait(_delay: float) -> bool:
        monotonic[0] += 2.0
        return len(sent_payloads) >= 5

    worker = FleetSyncWorker(
        state,
        FakeTransport(),
        lambda: {'pose': None, 'status': 'UNKNOWN'},
        wall_clock=lambda: NOW + timedelta(seconds=monotonic[0]),
        monotonic_clock=lambda: monotonic[0],
        wait=wait,
        random_source=lambda: 0.5,
    )
    worker.run()

    assert not worker.fatal_event.is_set()
    assert len(sent_payloads) == 5
    # Attempts 1..4 (3 failures + 1 accepted retry) all carry hostId and hostname.
    for payload in sent_payloads[:4]:
        assert payload['hostId'] == identity.host_id
        assert payload['hostname'] == 'minipc-beta'
    # Attempt 5 (first sync after acceptance) omits both.
    assert 'hostId' not in sent_payloads[4]
    assert 'hostname' not in sent_payloads[4]


def test_node_wires_host_identity_into_fleet_sync_and_diagnostics():
    node_source = (PACKAGE_ROOT / 'fleet_bridge/node.py').read_text(encoding='utf-8')
    assert 'from .host_identity import read_host_identity' in node_source
    assert 'read_host_identity()' in node_source
    assert 'host_id=self._host_identity.host_id' in node_source
    assert 'hostname=self._host_identity.hostname' in node_source
