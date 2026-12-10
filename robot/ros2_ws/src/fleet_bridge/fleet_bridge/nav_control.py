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

from .commands import NavControlCommand, StartNavCommand

Result = tuple[str, 'str | None', 'dict[str, object]']


class NavLauncher(Protocol):
    """Starts, stops, and inspects `robot nav --fleet` plus `nav-transition.lock`."""

    def start_nav(self) -> bool: ...

    def stop_nav(self) -> bool: ...

    def nav_process_alive(self) -> bool: ...

    def tail_log(self, lines: int = 20) -> str: ...

    def acquire_transition_lock(self) -> None: ...

    def release_transition_lock(self) -> None: ...


def _pid_alive(pid: object) -> bool:
    if not pid or isinstance(pid, bool):
        return False
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, TypeError, ValueError):
        return False


class RobotScriptNavLauncher:
    """Invokes `robot nav-control start|stop` and manages `nav-transition.lock`."""

    def __init__(
        self,
        robot_bin: str | Path | None = None,
        state_dir: str | Path | None = None,
        runner=subprocess.run,
        timeout_sec: float = 40.0,
        on_log: Callable[[str], None] | None = None,
    ):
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

    def acquire_transition_lock(self) -> None:
        with self._lock:
            if self._transition_fd is not None:
                return
            self._state_dir.mkdir(parents=True, exist_ok=True)
            lock_path = self._state_dir / 'nav-transition.lock'
            fd = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o644)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                os.close(fd)
                return
            os.ftruncate(fd, 0)
            now = time.time()
            max_sec = float(os.environ.get('SCT_NAV_TRANSITION_MAX_SEC', '90.0'))
            os.write(fd, json.dumps({'pid': os.getpid(), 'startedAt': now, 'expiresAt': now + max_sec}).encode())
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
        nav_start_timeout_sec: float = 60.0,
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

    def execute(self, command: NavControlCommand) -> Result:
        if isinstance(command, StartNavCommand):
            return self._start()
        return self._stop()

    def _start(self) -> Result:
        self._info('StartNav: starting robot nav --fleet...')
        if not self._launcher.start_nav():
            self._launcher.stop_nav()
            return 'FAILED', 'NAV_LAUNCH_FAILED', {
                'navActive': False,
                'logTail': self._launcher.tail_log(20),
            }

        deadline = self._monotonic() + self._nav_start_timeout_sec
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
