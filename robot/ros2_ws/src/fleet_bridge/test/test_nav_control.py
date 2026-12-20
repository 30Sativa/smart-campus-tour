"""Offline Tier 1 unit tests for nav_control (StartNav / StopNav, nav-transition.lock)."""

from __future__ import annotations

import fcntl
import json
import os
import subprocess
import tempfile
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from fleet_bridge.command_worker import CommandWorkerConfig, FleetCommandWorker, SupervisorDrain
from fleet_bridge.commands import (
    CommandExecutor,
    LoadMapCommand,
    StartMappingCommand,
    StartNavCommand,
    StopMappingCommand,
    StopNavCommand,
)
from fleet_bridge.http_client import HttpResponse
from fleet_bridge.nav_control import (
    MAP_COMMAND_WORK_SEC,
    NavActivity,
    NavLifecycleController,
    RobotScriptNavLauncher,
)


class _FakeLauncher:
    def __init__(self, *, start_ok: bool = True, stop_ok: bool = True, alive_seq: list[bool] | None = None,
                 log_tail: str = 'last line\n'):
        self.start_ok = start_ok
        self.stop_ok = stop_ok
        self.alive_seq = list(alive_seq) if alive_seq is not None else [True]
        self.log_tail = log_tail
        self.starts = 0
        self.stops = 0
        self.transition_locks = 0
        self.transition_unlocks = 0

    def start_nav(self) -> bool:
        self.starts += 1
        return self.start_ok

    def stop_nav(self) -> bool:
        self.stops += 1
        return self.stop_ok

    def nav_process_alive(self) -> bool:
        if len(self.alive_seq) > 1:
            return self.alive_seq.pop(0)
        return self.alive_seq[0]

    def tail_log(self, lines: int = 20) -> str:
        return self.log_tail

    def acquire_transition_lock(self, work_sec: float = 0.0) -> None:
        self.transition_locks += 1
        self.transition_work_sec = work_sec

    def release_transition_lock(self) -> None:
        self.transition_unlocks += 1


class RobotScriptNavLauncherTests(unittest.TestCase):
    def test_start_and_stop_parse_stdout_and_returncode(self):
        calls = []

        def fake_run(argv, **_kwargs):
            calls.append(argv)
            if argv[-1] == 'start':
                return subprocess.CompletedProcess(argv, 0, stdout='starting\nNAV_STATE=up\n', stderr='')
            return subprocess.CompletedProcess(argv, 0, stdout='NAV_STATE=off\n', stderr='')

        launcher = RobotScriptNavLauncher(robot_bin='/usr/local/bin/robot', runner=fake_run)
        self.assertTrue(launcher.start_nav())
        self.assertTrue(launcher.stop_nav())
        self.assertEqual(calls, [['/usr/local/bin/robot', 'nav-control', 'start'],
                                 ['/usr/local/bin/robot', 'nav-control', 'stop']])

        fail_launcher = RobotScriptNavLauncher(
            robot_bin='/usr/local/bin/robot',
            runner=lambda argv, **_kw: subprocess.CompletedProcess(argv, 2, stdout='', stderr='err'),
        )
        self.assertFalse(fail_launcher.start_nav())
        self.assertFalse(fail_launcher.stop_nav())

    def test_nav_process_alive_checks_flock_workflow_fleet_and_pid(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = Path(tmp)
            launcher = RobotScriptNavLauncher(state_dir=state_dir)
            self.assertFalse(launcher.nav_process_alive())

            lock_path = state_dir / 'workflow.lock'
            fd = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o644)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                os.write(fd, json.dumps({'workflow': 'nav', 'fleet': True, 'pid': os.getpid()}).encode())
                self.assertTrue(launcher.nav_process_alive())

                # Wrong workflow or fleet=False -> False
                os.lseek(fd, 0, os.SEEK_SET)
                os.ftruncate(fd, 0)
                os.write(fd, json.dumps({'workflow': 'map', 'fleet': True, 'pid': os.getpid()}).encode())
                self.assertFalse(launcher.nav_process_alive())

                os.lseek(fd, 0, os.SEEK_SET)
                os.ftruncate(fd, 0)
                os.write(fd, json.dumps({'workflow': 'nav', 'fleet': False, 'pid': os.getpid()}).encode())
                self.assertFalse(launcher.nav_process_alive())
            finally:
                os.close(fd)
            # Unlocked -> False
            self.assertFalse(launcher.nav_process_alive())

    def test_tail_log_returns_last_n_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = Path(tmp)
            launcher = RobotScriptNavLauncher(state_dir=state_dir)
            self.assertEqual(launcher.tail_log(20), '')
            (state_dir / 'nav-control.log').write_text('\n'.join(f'line-{i}' for i in range(30)), encoding='utf-8')
            tail = launcher.tail_log(20).splitlines()
            self.assertEqual(len(tail), 20)
            self.assertEqual(tail[0], 'line-10')
            self.assertEqual(tail[-1], 'line-29')

    def test_transition_lock_writes_ttl_and_releases(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_dir = Path(tmp)
            launcher = RobotScriptNavLauncher(state_dir=state_dir)
            with mock.patch.dict(os.environ, {'SCT_NAV_TRANSITION_MAX_SEC': '90'}):
                launcher.acquire_transition_lock()
            lock_path = state_dir / 'nav-transition.lock'
            self.assertTrue(lock_path.is_file())
            payload = json.loads(lock_path.read_text(encoding='utf-8'))
            self.assertEqual(payload['pid'], os.getpid())
            self.assertAlmostEqual(payload['expiresAt'] - payload['startedAt'], 90.0, delta=0.5)

            # Held exclusively: non-blocking probe fails
            probe_fd = os.open(lock_path, os.O_RDONLY)
            try:
                with self.assertRaises(BlockingIOError):
                    fcntl.flock(probe_fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
            finally:
                os.close(probe_fd)

            launcher.release_transition_lock()
            probe_fd = os.open(lock_path, os.O_RDONLY)
            try:
                fcntl.flock(probe_fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
                fcntl.flock(probe_fd, fcntl.LOCK_UN)
            finally:
                os.close(probe_fd)


    def test_transition_lock_covers_the_nav2_wait_and_is_renewed_for_the_next_command(self):
        with tempfile.TemporaryDirectory() as tmp:
            launcher = RobotScriptNavLauncher(state_dir=tmp)
            with mock.patch.dict(os.environ, {'SCT_NAV_TRANSITION_MAX_SEC': '90'}):
                launcher.acquire_transition_lock(240.0)
                lock_path = Path(tmp) / 'nav-transition.lock'
                first = json.loads(lock_path.read_text(encoding='utf-8'))
                self.assertAlmostEqual(first['expiresAt'] - first['startedAt'], 330.0, delta=0.5)
                # The supervisor removed the lock file meanwhile: the next command must hold the file it will look at.
                lock_path.unlink()
                launcher.acquire_transition_lock()
            probe_fd = os.open(lock_path, os.O_RDONLY)
            try:
                with self.assertRaises(BlockingIOError):
                    fcntl.flock(probe_fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
            finally:
                os.close(probe_fd)
                launcher.release_transition_lock()

    def test_transition_lock_survives_a_concurrent_supervisor_probe(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock_path = Path(tmp) / 'nav-transition.lock'
            lock_path.touch()
            probe_fd = os.open(lock_path, os.O_RDONLY)
            fcntl.flock(probe_fd, fcntl.LOCK_SH)
            logs: list[str] = []
            launcher = RobotScriptNavLauncher(state_dir=tmp, on_log=logs.append, sleep=lambda _dt: os.close(probe_fd))
            launcher.acquire_transition_lock()
            self.assertEqual(json.loads(lock_path.read_text(encoding='utf-8'))['pid'], os.getpid())
            self.assertEqual(logs, [])
            launcher.release_transition_lock()

    def test_transition_lock_held_elsewhere_is_logged(self):
        with tempfile.TemporaryDirectory() as tmp:
            holder = RobotScriptNavLauncher(state_dir=tmp)
            holder.acquire_transition_lock()
            logs: list[str] = []
            RobotScriptNavLauncher(state_dir=tmp, on_log=logs.append, sleep=lambda _dt: None).acquire_transition_lock()
            holder.release_transition_lock()
            self.assertEqual(len(logs), 1)


class NavActivityTests(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        self.activity = NavActivity(discovery_sec=15.0, monotonic=lambda: self.now)

    def test_active_with_controller_and_amcl_without_any_pose_or_planner(self):
        self.activity.report('controller_server', True)
        self.activity.report('amcl', True)
        self.assertIs(self.activity.value, True)

    def test_bridge_restarted_beside_running_nav_never_reports_false_while_discovering(self):
        self.assertIsNone(self.activity.value)
        self.activity.report('controller_server', None)
        self.activity.report('amcl', None)
        self.assertIsNone(self.activity.value)
        self.activity.report('amcl', True)
        self.assertIsNone(self.activity.value)
        self.activity.report('controller_server', True)
        self.assertIs(self.activity.value, True)

    def test_unreachable_services_become_false_after_the_discovery_window(self):
        self.activity.report('amcl', None)
        self.now = 15.0
        self.activity.report('amcl', None)
        self.assertIs(self.activity.value, False)

    def test_inactive_node_lost_service_and_gone_process_are_false(self):
        self.activity.report('amcl', False)
        self.assertIs(self.activity.value, False)
        self.activity.report('amcl', True)
        self.activity.report('controller_server', True)
        self.activity.report('controller_server', None)
        self.assertIs(self.activity.value, False)
        self.activity.report('controller_server', True)
        self.activity.process_gone()
        self.assertIs(self.activity.value, False)
        self.activity.report('amcl', True)
        self.assertIs(self.activity.value, False)


class NavLifecycleControllerTests(unittest.TestCase):
    def test_start_nav_succeeds_once_lifecycle_active(self):
        launcher = _FakeLauncher()
        checks = [False, False, True]
        now = [0.0]

        def monotonic():
            return now[0]

        def sleep(dt):
            now[0] += dt

        ctrl = NavLifecycleController(
            launcher,
            lifecycle_active=lambda: checks.pop(0) if checks else True,
            nav_start_timeout_sec=10.0,
            poll_interval_sec=0.5,
            sleep=sleep,
            monotonic=monotonic,
        )
        outcome, reason, payload = ctrl.execute(StartNavCommand(str(uuid.uuid4())))
        self.assertEqual((outcome, reason, payload), ('ARRIVED', None, {'navActive': True}))
        self.assertEqual(launcher.starts, 1)
        self.assertEqual(launcher.stops, 0)

    def test_start_nav_launch_failed_stops_and_returns_log_tail(self):
        launcher = _FakeLauncher(start_ok=False, log_tail='boom')
        ctrl = NavLifecycleController(launcher, lifecycle_active=lambda: False)
        outcome, reason, payload = ctrl.execute(StartNavCommand(str(uuid.uuid4())))
        self.assertEqual(outcome, 'FAILED')
        self.assertEqual(reason, 'NAV_LAUNCH_FAILED')
        self.assertEqual(payload, {'navActive': False, 'logTail': 'boom'})
        self.assertEqual(launcher.stops, 1)

    def test_start_nav_early_exit_returns_launch_failed(self):
        launcher = _FakeLauncher(alive_seq=[True, False], log_tail='crashed')
        now = [0.0]
        ctrl = NavLifecycleController(
            launcher,
            lifecycle_active=lambda: False,
            sleep=lambda dt: now.__setitem__(0, now[0] + dt),
            monotonic=lambda: now[0],
        )
        outcome, reason, payload = ctrl.execute(StartNavCommand(str(uuid.uuid4())))
        self.assertEqual((outcome, reason, payload), ('FAILED', 'NAV_LAUNCH_FAILED', {'navActive': False, 'logTail': 'crashed'}))
        self.assertEqual(launcher.stops, 1)

    def test_start_nav_timeout_stops_nav_and_returns_nav_timeout(self):
        launcher = _FakeLauncher(log_tail='still booting')
        now = [0.0]
        ctrl = NavLifecycleController(
            launcher,
            lifecycle_active=lambda: False,
            nav_start_timeout_sec=2.0,
            poll_interval_sec=0.5,
            sleep=lambda dt: now.__setitem__(0, now[0] + dt),
            monotonic=lambda: now[0],
        )
        outcome, reason, payload = ctrl.execute(StartNavCommand(str(uuid.uuid4())))
        self.assertEqual((outcome, reason, payload), ('FAILED', 'NAV_TIMEOUT', {'navActive': False, 'logTail': 'still booting'}))
        self.assertEqual(launcher.stops, 1)

    def test_start_nav_waits_for_the_backend_timeout_and_240_s_without_one(self):
        for command, expected in ((StartNavCommand(str(uuid.uuid4()), 300.0), 300.0),
                                  (StartNavCommand(str(uuid.uuid4())), 240.0)):
            now = [0.0]
            ctrl = NavLifecycleController(
                _FakeLauncher(),
                lifecycle_active=lambda: False,
                sleep=lambda dt, now=now: now.__setitem__(0, now[0] + dt),
                monotonic=lambda now=now: now[0],
            )
            self.assertEqual(ctrl.execute(command)[1], 'NAV_TIMEOUT')
            self.assertEqual(now[0], expected)

    def test_stop_nav_arrived_and_failed(self):
        ok_launcher = _FakeLauncher(stop_ok=True)
        self.assertEqual(
            NavLifecycleController(ok_launcher, lifecycle_active=lambda: False).execute(StopNavCommand(str(uuid.uuid4()))),
            ('ARRIVED', None, {'navActive': False}),
        )
        bad_launcher = _FakeLauncher(stop_ok=False, log_tail='stuck')
        self.assertEqual(
            NavLifecycleController(bad_launcher, lifecycle_active=lambda: False).execute(StopNavCommand(str(uuid.uuid4()))),
            ('FAILED', 'NAV_STOP_FAILED', {'navActive': False, 'logTail': 'stuck'}),
        )


class TransitionLockIntegrationTests(unittest.TestCase):
    def test_transition_lock_held_until_terminal_result_acknowledged(self):
        cmd_id = str(uuid.uuid4())
        stream_id = str(uuid.uuid4())
        launcher = _FakeLauncher()
        posted: list[dict] = []

        class _NoOpNav:
            def send_goal(self, *_args, **_kwargs):
                raise AssertionError('unexpected')

            def cancel(self):
                pass

        class _Transport:
            def __init__(self):
                self.polled = False

            def poll(self, _body: str) -> HttpResponse:
                if not self.polled:
                    self.polled = True
                    return HttpResponse(200, {'data': {'command': {
                        'commandId': cmd_id,
                        'kind': 'StartNav',
                        'issuedAt': '2026-12-09T10:00:00Z',
                    }}}, None)
                return HttpResponse(200, {'data': {'command': None}}, None)

            def post_result(self, _cid: str, body: str) -> HttpResponse:
                posted.append(json.loads(body))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        ctrl = NavLifecycleController(launcher, lifecycle_active=lambda: True)
        executor = CommandExecutor(
            'map-1', 'map', _NoOpNav(),
            wall_clock=lambda: datetime(2026, 12, 9, 10, 0, 1, tzinfo=timezone.utc),
            run_async=lambda fn: fn(),
            nav_controller=ctrl.execute,
            nav_transition_acquire=ctrl.acquire_transition_lock,
            nav_transition_release=launcher.release_transition_lock,
        )
        worker = FleetCommandWorker(CommandWorkerConfig(), executor, _Transport(), lambda: stream_id)
        # First run_once polls StartNav, runs it inline, queues ACCEPTED + TERMINAL; lock is held until next flush.
        worker.run_once()
        self.assertEqual(launcher.transition_locks, 1)
        self.assertEqual(launcher.transition_work_sec, 240.0)
        self.assertEqual(launcher.transition_unlocks, 0)
        # Second run_once flushes ACCEPTED and TERMINAL; acknowledge(TERMINAL) releases the lock.
        worker.run_once()
        self.assertEqual([p['phase'] for p in posted], ['ACCEPTED', 'TERMINAL'])
        self.assertEqual(posted[1]['outcome'], 'ARRIVED')
        self.assertEqual(posted[1]['payload'], {'navActive': True})
        self.assertEqual(launcher.transition_unlocks, 1)


class StoppingBridgeTakesNoCommandTests(unittest.TestCase):
    """ADR-0094 update 2026-12-20 (amr_02, 20/12 17:35): fleet_service restarted the bridge after a map load and the
    dying bridge still ran the StartNav it had just polled; Nav2 came up but its answer was never sent."""

    def _bridge(self, command_id: str, stream_id: str, posted: list[dict]):
        launcher = _FakeLauncher()

        class _NoOpNav:
            def send_goal(self, *_args, **_kwargs):
                raise AssertionError('unexpected')

            def cancel(self):
                pass

        class _Transport:
            def poll(self, _body: str) -> HttpResponse:
                # The backend keeps answering with the open StartNav (redelivered to whichever stream polls).
                return HttpResponse(200, {'data': {'command': {
                    'commandId': command_id, 'kind': 'StartNav', 'issuedAt': '2026-12-20T10:35:52Z'}}}, None)

            def post_result(self, _cid: str, body: str) -> HttpResponse:
                posted.append(json.loads(body))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        ctrl = NavLifecycleController(launcher, lifecycle_active=lambda: True)
        executor = CommandExecutor(
            'map-1', 'map', _NoOpNav(),
            wall_clock=lambda: datetime(2026, 12, 20, 10, 35, 53, tzinfo=timezone.utc),
            run_async=lambda fn: fn(),
            nav_controller=ctrl.execute,
            nav_transition_acquire=ctrl.acquire_transition_lock,
            nav_transition_release=launcher.release_transition_lock,
        )
        logs: list[str] = []
        worker = FleetCommandWorker(CommandWorkerConfig(), executor, _Transport(), lambda: stream_id, on_log=logs.append)
        return launcher, worker, logs

    def test_a_command_polled_while_stopping_is_left_for_the_next_bridge_which_runs_it(self):
        command_id = str(uuid.uuid4())
        posted: list[dict] = []
        old_launcher, old_worker, logs = self._bridge(command_id, str(uuid.uuid4()), posted)

        old_worker.request_stop()      # SIGTERM: destroy_node stops taking commands first
        old_worker.run_once()          # the poll already in flight still returns the StartNav

        self.assertEqual(old_launcher.starts, 0)
        self.assertEqual(old_launcher.transition_locks, 0)
        self.assertEqual(posted, [])
        self.assertTrue(any('left for the next bridge' in line for line in logs))

        new_stream = str(uuid.uuid4())
        new_launcher, new_worker, _ = self._bridge(command_id, new_stream, posted)
        new_worker.run_once()          # the restarted bridge gets the redelivered StartNav and runs it
        new_worker.run_once()          # then reports it on its own stream
        self.assertEqual(new_launcher.starts, 1)
        self.assertEqual([(p['phase'], p['streamId']) for p in posted], [('ACCEPTED', new_stream), ('TERMINAL', new_stream)])
        self.assertEqual(posted[1]['outcome'], 'ARRIVED')

    def test_a_running_bridge_ignores_the_redelivery_of_a_command_it_already_took(self):
        command_id = str(uuid.uuid4())
        posted: list[dict] = []
        launcher, worker, _ = self._bridge(command_id, str(uuid.uuid4()), posted)
        for _ in range(4):
            worker.run_once()
        self.assertEqual(launcher.starts, 1)
        self.assertEqual([p['phase'] for p in posted], ['ACCEPTED', 'TERMINAL'])


class SupervisorDrainTests(unittest.TestCase):
    """fleet_service asks the bridge to stop polling before a restart; the bridge confirms between two polls."""

    def _worker(self, drain):
        polls: list[str] = []
        posted: list[dict] = []

        class _Transport:
            def poll(self, body: str) -> HttpResponse:
                polls.append(body)
                return HttpResponse(200, {'data': {'command': None}}, None)

            def post_result(self, _cid: str, body: str) -> HttpResponse:
                posted.append(json.loads(body))
                return HttpResponse(200, {'data': {'accepted': True, 'duplicate': False}}, None)

        class _NoOpNav:
            def send_goal(self, *_args, **_kwargs):
                raise AssertionError('unexpected')

            def cancel(self):
                pass

        executor = CommandExecutor('map-1', 'map', _NoOpNav(), run_async=lambda fn: fn())
        return FleetCommandWorker(CommandWorkerConfig(), executor, _Transport(), lambda: 'stream', drain=drain), polls

    def test_a_drained_bridge_stops_polling_and_confirms_then_polls_again_when_withdrawn(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            drain = SupervisorDrain(state, pid=4242)
            worker, polls = self._worker(drain)
            worker.run_once()
            self.assertEqual(len(polls), 1)

            (state / SupervisorDrain.REQUEST).write_text(json.dumps({'pid': 4242}))
            self.assertTrue(worker.run_once())
            self.assertEqual(len(polls), 1)
            self.assertEqual(json.loads((state / SupervisorDrain.ANSWER).read_text()), {'pid': 4242})

            (state / SupervisorDrain.REQUEST).unlink()      # the supervisor withdrew it (the bridge took a command)
            worker.run_once()
            self.assertEqual(len(polls), 2)

    def test_a_request_for_another_bridge_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / SupervisorDrain.REQUEST).write_text(json.dumps({'pid': 1}))   # left behind by an earlier bridge
            worker, polls = self._worker(SupervisorDrain(state, pid=4242))
            worker.run_once()
            self.assertEqual(len(polls), 1)
            self.assertFalse((state / SupervisorDrain.ANSWER).exists())


class MapCommandHoldsTheBridgeTests(unittest.TestCase):
    """A bridge restarted during a scan start, a scan save or a map load loses the command (16/12, amr_02)."""

    def _executor(self, launcher, **kwargs):
        ctrl = NavLifecycleController(launcher, lifecycle_active=lambda: True)
        return CommandExecutor('map-1', 'map', None, run_async=lambda fn: fn(),
                               nav_transition_acquire=ctrl.acquire_transition_lock,
                               nav_transition_release=launcher.release_transition_lock, **kwargs)

    def _commands(self):
        return (StartMappingCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'phong-127'),
                StopMappingCommand(str(uuid.uuid4()), str(uuid.uuid4()), 'phong-127', False),
                LoadMapCommand(str(uuid.uuid4()), None, '', '', ''))

    def test_lock_is_held_until_the_terminal_result_is_acknowledged(self):
        for command in self._commands():
            with self.subTest(type(command).__name__):
                launcher = _FakeLauncher()
                executor = self._executor(launcher, mapper=lambda _c: ('ARRIVED', None, None),
                                          map_loader=lambda _c: ('ARRIVED', None, None))
                executor.handle(command, str(uuid.uuid4()))
                self.assertEqual((launcher.transition_locks, launcher.transition_work_sec), (1, MAP_COMMAND_WORK_SEC))
                executor.acknowledge(executor.next_result())       # ACCEPTED
                self.assertEqual(launcher.transition_unlocks, 0)
                executor.acknowledge(executor.next_result())       # TERMINAL
                self.assertEqual(launcher.transition_unlocks, 1)

    def test_a_refused_command_holds_nothing(self):
        for command in self._commands():
            with self.subTest(type(command).__name__):
                launcher = _FakeLauncher()
                self._executor(launcher).handle(command, str(uuid.uuid4()))
                self.assertEqual(launcher.transition_locks, 0)


if __name__ == '__main__':
    unittest.main()
