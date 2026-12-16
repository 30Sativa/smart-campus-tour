"""Shared Nav2 lifecycle launcher and StartNav/StopNav controller.

Rclpy-free so it can be verified completely offline in Tier 1 unit tests.
"""

from __future__ import annotations

import fcntl
import json
import os
import subprocess
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Protocol

from .commands import LoadMapCommand, MappingCommand, NavControlCommand, StartNavCommand, StopNavCommand

Result = tuple[str, 'str | None', 'dict[str, object]']

DEFAULT_NAV_START_TIMEOUT_SEC = 240.0
# LoadMap, StartMapping and StopMapping: nav stop, robot map start or save, and the transfer, with room to spare.
MAP_COMMAND_WORK_SEC = 180.0
# Lifecycle nodes that make navActive true. Neither needs a pose: planner_server (and bt_navigator after it) stays in
# on_activate until map -> base exists, i.e. until somebody sets the initial pose, so they cannot be waited for here.
# controller_server activates first in the navigation group, after every node of that group was configured.
NAV_ACTIVE_NODES = ('controller_server', 'amcl')


class NavLauncher(Protocol):
    """Starts, stops, and inspects `robot nav --fleet` plus `nav-transition.lock`."""

    def start_nav(self) -> bool: ...

    def stop_nav(self) -> bool: ...

    def nav_process_alive(self) -> bool: ...

    def tail_log(self, lines: int = 20) -> str: ...

    def acquire_transition_lock(self, work_sec: float = 0.0) -> None: ...

    def release_transition_lock(self) -> None: ...


def _pid_alive(pid: object) -> bool:
    if not pid or isinstance(pid, bool):
        return False
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, TypeError, ValueError):
        return False


class NavActivity:
    """navActive from the launcher process and the NAV_ACTIVE_NODES states. The caller serializes access.

    None means "not known yet": a bridge that just (re)started beside a running Nav2 has not discovered its services, and
    reporting false then would switch the web back to "navigation off" for a few seconds.
    """

    def __init__(self, nodes: tuple[str, ...] = NAV_ACTIVE_NODES, discovery_sec: float = 15.0,
                 monotonic: Callable[[], float] = time.monotonic):
        self._states: dict[str, bool | None] = dict.fromkeys(nodes)
        self._monotonic = monotonic
        self._unknown_until: float | None = monotonic() + discovery_sec
        self.value: bool | None = None

    def process_gone(self) -> None:
        self._states = dict.fromkeys(self._states)
        self._settle(False)

    def report(self, node: str, active: bool | None) -> None:
        """active is None when the node's get_state service is not reachable."""
        self._states[node] = active
        states = self._states.values()
        if all(states):
            self._settle(True)
        elif (None in states and False not in states and self._unknown_until is not None
                and self._monotonic() < self._unknown_until):
            self.value = None
        else:
            self._settle(False)

    def _settle(self, value: bool) -> None:
        self._unknown_until = None
        self.value = value


class RobotScriptNavLauncher:
    """Invokes `robot nav-control start|stop` and manages `nav-transition.lock`."""

    def __init__(
        self,
        robot_bin: str | Path | None = None,
        state_dir: str | Path | None = None,
        runner=subprocess.run,
        timeout_sec: float = 40.0,
        on_log: Callable[[str], None] | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self._sleep = sleep
        self._robot_bin = str(robot_bin) if robot_bin is not None else str(Path.home() / '.local' / 'bin' / 'robot')
        if state_dir is not None:
            self._state_dir = Path(state_dir)
        else:
            self._state_dir = Path(os.environ.get('SCT_ROBOT_STATE', str(Path.home() / '.local' / 'state' / 'sct-robot')))
        self._runner = runner
        self._timeout_sec = timeout_sec
        self._log = on_log or (lambda message: None)
        self._lock = threading.Lock()
        self._transition_fd: int | None = None

    def start_nav(self) -> bool:
        ok, stdout = self._invoke('start')
        return ok and 'NAV_STATE=up' in [line.strip() for line in stdout.splitlines()]

    def stop_nav(self) -> bool:
        ok, _ = self._invoke('stop')
        return ok

    def nav_process_alive(self) -> bool:
        """True when `workflow.lock` is held by `robot nav --fleet` with a live PID."""
        lock_path = self._state_dir / 'workflow.lock'
        try:
            fd = os.open(lock_path, os.O_RDONLY)
        except OSError:
            return False
        try:
            fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
            fcntl.flock(fd, fcntl.LOCK_UN)
            return False
        except BlockingIOError:
            try:
                raw = os.read(fd, 65536) or b'{}'
                info = json.loads(raw)
            except (OSError, ValueError):
                return False
            return (
                isinstance(info, dict)
                and info.get('workflow') == 'nav'
                and bool(info.get('fleet'))
                and _pid_alive(info.get('pid'))
            )
        finally:
            os.close(fd)

    def tail_log(self, lines: int = 20) -> str:
        log_path = self._state_dir / 'nav-control.log'
        try:
            text = log_path.read_text(encoding='utf-8', errors='replace')
        except OSError:
            return ''
        all_lines = text.splitlines()
        result = '\n'.join(all_lines[-lines:]) if lines > 0 else ''
        return result[-2000:] if len(result) > 2000 else result

    def acquire_transition_lock(self, work_sec: float = 0.0) -> None:
        """Hold the lock for `work_sec` (the Nav2 wait) plus the margin for start, stop and delivering the result."""
        # A result still waiting for its acknowledgement may hold an old lock: take a new one with a new expiry.
        self.release_transition_lock()
        with self._lock:
            self._state_dir.mkdir(parents=True, exist_ok=True)
            lock_path = self._state_dir / 'nav-transition.lock'
            for _ in range(20):
                fd = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o644)
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    # The supervisor probes with a shared lock for an instant; giving up here would leave no lock at all.
                    os.close(fd)
                    self._sleep(0.05)
            else:
                self._log('nav-transition.lock is held by another process: the bridge may restart before the nav '
                          'result is delivered.')
                return
            now = time.time()
            margin_sec = float(os.environ.get('SCT_NAV_TRANSITION_MAX_SEC', '90.0'))
            os.ftruncate(fd, 0)
            os.write(fd, json.dumps({'pid': os.getpid(), 'startedAt': now,
                                     'expiresAt': now + work_sec + margin_sec}).encode())
            self._transition_fd = fd

    def release_transition_lock(self) -> None:
        with self._lock:
            fd = self._transition_fd
            self._transition_fd = None
            if fd is not None:
                try:
                    fcntl.flock(fd, fcntl.LOCK_UN)
                except OSError:
                    pass
                try:
                    os.close(fd)
                except OSError:
                    pass

    @contextmanager
    def transition_lock(self) -> Iterator[None]:
        self.acquire_transition_lock()
        try:
            yield
        finally:
            self.release_transition_lock()

    def _invoke(self, action: str) -> tuple[bool, str]:
        try:
            result = self._runner(
                [self._robot_bin, 'nav-control', action],
                capture_output=True,
                text=True,
                timeout=self._timeout_sec,
            )
        except (OSError, subprocess.SubprocessError) as error:
            self._log(f'robot nav-control {action} failed to run ({type(error).__name__}).')
            return False, ''
        if result.returncode != 0:
            self._log(f'robot nav-control {action} exited {result.returncode}: {(result.stderr or "").strip()[-300:]}')
        return result.returncode == 0, result.stdout or ''


class NavLifecycleController:
    """Executes StartNavCommand / StopNavCommand and waits for Nav2 lifecycle activation."""

    def __init__(
        self,
        launcher: NavLauncher,
        lifecycle_active: Callable[[], bool],
        nav_start_timeout_sec: float = DEFAULT_NAV_START_TIMEOUT_SEC,
        poll_interval_sec: float = 0.5,
        sleep: Callable[[float], None] = time.sleep,
        monotonic: Callable[[], float] = time.monotonic,
        on_log: Callable[[str], None] | None = None,
        on_info: Callable[[str], None] | None = None,
    ):
        self._launcher = launcher
        self._lifecycle_active = lifecycle_active
        self._nav_start_timeout_sec = nav_start_timeout_sec
        self._poll_interval_sec = poll_interval_sec
        self._sleep = sleep
        self._monotonic = monotonic
        self._log = on_log or (lambda message: None)
        self._info = on_info or self._log

    def work_sec(self, command: NavControlCommand | MappingCommand | LoadMapCommand) -> float:
        """How long the command may work; for StartNav the backend's Nav2 wait, or this bridge's when it sent none."""
        if isinstance(command, StartNavCommand):
            return command.start_timeout_sec or self._nav_start_timeout_sec
        return 0.0 if isinstance(command, StopNavCommand) else MAP_COMMAND_WORK_SEC

    def acquire_transition_lock(self, command: NavControlCommand | MappingCommand | LoadMapCommand) -> None:
        """Keep the supervisor from restarting this bridge until the command's result is delivered."""
        self._launcher.acquire_transition_lock(self.work_sec(command))

    def execute(self, command: NavControlCommand) -> Result:
        if isinstance(command, StartNavCommand):
            return self._start(self.work_sec(command))
        return self._stop()

    def _start(self, timeout_sec: float) -> Result:
        self._info('StartNav: starting robot nav --fleet...')
        if not self._launcher.start_nav():
            self._launcher.stop_nav()
            return 'FAILED', 'NAV_LAUNCH_FAILED', {
                'navActive': False,
                'logTail': self._launcher.tail_log(20),
            }

        deadline = self._monotonic() + timeout_sec
        while True:
            if not self._launcher.nav_process_alive():
                self._launcher.stop_nav()
                return 'FAILED', 'NAV_LAUNCH_FAILED', {
                    'navActive': False,
                    'logTail': self._launcher.tail_log(20),
                }
            if self._lifecycle_active():
                self._info('StartNav: Nav2 lifecycle active.')
                return 'ARRIVED', None, {'navActive': True}
            remaining = deadline - self._monotonic()
            if remaining <= 0:
                break
            self._sleep(min(self._poll_interval_sec, remaining))

        self._launcher.stop_nav()
        return 'FAILED', 'NAV_TIMEOUT', {
            'navActive': False,
            'logTail': self._launcher.tail_log(20),
        }

    def _stop(self) -> Result:
        self._info('StopNav: stopping robot nav --fleet...')
        if self._launcher.stop_nav():
            return 'ARRIVED', None, {'navActive': False}
        return 'FAILED', 'NAV_STOP_FAILED', {
            'navActive': False,
            'logTail': self._launcher.tail_log(20),
        }
