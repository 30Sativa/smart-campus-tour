"""Background poll loop for Fleet Commands v1; ROS callbacks never perform HTTPS I/O."""

from __future__ import annotations

import http.client
import json
import os
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from .commands import CommandExecutor, LoadMapCommand, parse_poll_response, readable_command
from .http_client import HttpResponse, TransportFailure


@dataclass(frozen=True)
class CommandWorkerConfig:
    poll_period_sec: float = 0.5
    retry_max_sec: float = 30.0
    # While the last successful poll is this recent, failures do not back off (ADR-0049 T_link).
    no_backoff_window_sec: float = 0.0


class SupervisorDrain:
    """ADR-0094 update 2026-12-20: fleet_service asks this bridge to stop polling before it restarts it.

    The request names the bridge's pid, so a request left behind never silences the next bridge. The answer is written
    by the poll thread itself between two polls, so it also means that no poll is in flight.
    """

    REQUEST = 'fleet-bridge-drain.json'
    ANSWER = 'fleet-bridge-drained.json'

    def __init__(self, state_dir: str | Path | None = None, pid: int | None = None):
        self._dir = Path(state_dir or os.environ.get('SCT_ROBOT_STATE', str(Path.home() / '.local' / 'state' / 'sct-robot')))
        self._pid = pid if pid is not None else os.getpid()

    def requested(self) -> bool:
        try:
            data = json.loads((self._dir / self.REQUEST).read_text(encoding='utf-8'))
        except (OSError, ValueError):
            return False
        return isinstance(data, dict) and data.get('pid') == self._pid

    def confirm(self) -> None:
        tmp = self._dir / f'.{self.ANSWER}.{self._pid}.tmp'
        try:
            tmp.write_text(json.dumps({'pid': self._pid}), encoding='utf-8')
            os.replace(tmp, self._dir / self.ANSWER)
        except OSError:
            pass


class FleetCommandWorker:
    def __init__(self, config: CommandWorkerConfig, executor: CommandExecutor, transport: object,
                 stream_provider: Callable[[], str], on_log=None, stop_event: threading.Event | None = None,
                 wait=None, random_source=None, monotonic=None, drain: SupervisorDrain | None = None):
        self.config = config
        self.drain = drain
        self.executor = executor
        self.transport = transport
        self.stream_provider = stream_provider
        self.on_log = on_log or (lambda message: None)
        self.stop_event = stop_event or threading.Event()
        self.wait = wait or self.stop_event.wait
        self.random_source = random_source or random.random
        self.monotonic = monotonic or time.monotonic
        self._thread: threading.Thread | None = None
        self._failures = 0
        self._last_log: str | None = None
        self._last_poll_success: float | None = None
        self._draining = False

    @property
    def last_poll_success(self) -> float | None:
        """Monotonic time of the last 200 poll with a contract-valid body. Refusals never count."""
        return self._last_poll_success

    def start(self) -> None:
        if self._thread is not None:
            raise RuntimeError('Fleet Command worker already started')
        self._thread = threading.Thread(target=self.run, name='fleet-commands-https', daemon=True)
        self._thread.start()

    def request_stop(self) -> None:
        """Take no new command from now on, without waiting: the first step of a bridge shutdown."""
        self.stop_event.set()

    def stop(self, join_timeout_sec: float = 3.0) -> None:
        self.request_stop()
        if self._thread is not None:
            self._thread.join(join_timeout_sec)

    def run(self) -> None:
        while not self.stop_event.is_set():
            try:
                healthy = self.run_once()
            except Exception as error:
                # A dead thread would silently stop results reaching the backend.
                self._note(f'Fleet Commands loop error ({type(error).__name__}).')
                healthy = False
            self._failures = 0 if healthy else min(self._failures + 1, 16)
            if self.wait(self._delay()):
                return

    def run_once(self) -> bool:
        """Results first, then always poll: a result the backend cannot take yet must never keep a Cancel away.

        A new GoTo polled meanwhile still meets the executor's rules (BUSY while a leg runs or the buffer is full).
        Healthy only when both succeeded, so a failing result post still backs off.
        """
        flushed = self._flush_results()
        if self.drain is not None and self.drain.requested():
            # fleet_service restarts this bridge next: results still go out, but no new command is taken.
            if not self._draining:
                self._draining = True
                self.on_log('Not taking commands: fleet_service is about to restart this bridge.')
            self.drain.confirm()
            return flushed
        self._draining = False
        polled = self._poll()
        return flushed and polled

    def _flush_results(self) -> bool:
        while (result := self.executor.next_result()) is not None:
            try:
                response = self.transport.post_result(result.command_id, result.body)
            except (TransportFailure, http.client.HTTPException, OSError, TimeoutError) as error:
                self._note(f'Result of {result.command_id} kept for retry ({type(error).__name__}).')
                return False
            if response.status == 200:
                self.executor.acknowledge(result)
            elif response.status in {400, 404, 409}:
                # Definitive per the contract: repeating these bytes cannot help.
                self._note(f'Result of {result.command_id} dropped: {_code(response)}.')
                self.executor.acknowledge(result)
            else:
                self._note(f'Result of {result.command_id} kept for retry: {_code(response)}.')
                return False
        return True

    def _poll(self) -> bool:
        stream_id = self.stream_provider()
        try:
            response = self.transport.poll(json.dumps({'streamId': stream_id}, separators=(',', ':')))
        except (TransportFailure, http.client.HTTPException, OSError, TimeoutError) as error:
            self._note(f'Poll failed ({type(error).__name__}).')
            return False
        if response.status != 200:
            self._note(f'Poll refused: {_code(response)}.')
            # STREAM_NOT_CURRENT costs nothing: telemetry catches up and the next poll works.
            return response.status == 409
        try:
            command = parse_poll_response(response.body)
        except ValueError as error:
            command_id, kind = readable_command(response.body)
            if command_id is None:
                # Nothing to answer: without a commandId no result can reach the backend.
                self._note(f'Poll response ignored: {error}.')
                return False
            # An unknown kind (bridge older than the backend) or a bad field: fail it visibly, never silently.
            self.executor.report_bad_command(command_id, kind, stream_id, str(error))
            self._last_poll_success = self.monotonic()
            return True
        self._last_poll_success = self.monotonic()
        if command is not None and self.stop_event.is_set():
            # ADR-0094 update 2026-12-20: this bridge is shutting down (fleet_service restart after a map load or a mode
            # change). A StartNav run now would bring Nav2 up with no answer ever sent. Leave the command untouched:
            # the backend redelivers it to the next bridge's stream, which runs it or answers at once.
            self._note(f'{type(command).__name__} {command.command_id} left for the next bridge: this bridge is stopping.')
            return True
        if command is not None:
            self.executor.handle(command, stream_id)
            if isinstance(command, LoadMapCommand):
                # Flush LoadMap ACCEPTED + TERMINAL immediately on the same streamId before ConfigWatch reloads fleet_bridge.
                self._flush_results()
        return True

    def _delay(self) -> float:
        last = self._last_poll_success
        in_window = last is not None and self.monotonic() - last < self.config.no_backoff_window_sec
        if self._failures == 0 or in_window:
            return self.config.poll_period_sec
        base = min(self.config.retry_max_sec, self.config.poll_period_sec * (2 ** self._failures))
        return max(self.config.poll_period_sec, base * (0.75 + 0.5 * self.random_source()))

    def _note(self, message: str) -> None:
        if message != self._last_log:
            self._last_log = message
            self.on_log(message)


def create_command_path(enabled: bool, create_navigator, create_transport, config: CommandWorkerConfig, map_key: str,
                        frame_id: str, stream_provider, on_log=None,
                        goto_guard=None, map_loader=None,
                        mapper_factory=None, nav_controller=None,
                        nav_transition_acquire=None, nav_transition_release=None,
                        arrived_pose_provider=None, map_version_id=None,
                        initial_pose_publisher=None) -> tuple[CommandExecutor, FleetCommandWorker] | None:
    """Telemetry-only unless enabled: with False nothing here is built, so nothing polls or sends a goal."""
    if not enabled:
        return None
    transport = create_transport()
    loader = map_loader(transport) if callable(map_loader) else map_loader
    # (execute, is_active) of the ADR-0092 scan, or None.
    mapping = mapper_factory(transport) if mapper_factory is not None else None
    executor = CommandExecutor(map_key, frame_id, create_navigator(), on_log=on_log, goto_guard=goto_guard,
                               map_loader=loader, mapper=mapping[0] if mapping else None,
                               mapping_active=mapping[1] if mapping else None,
                               nav_controller=nav_controller,
                               nav_transition_acquire=nav_transition_acquire,
                               nav_transition_release=nav_transition_release,
                               arrived_pose_provider=arrived_pose_provider,
                               map_version_id=map_version_id,
                               initial_pose_publisher=initial_pose_publisher)
    return executor, FleetCommandWorker(config, executor, transport, stream_provider, on_log)


def _code(response: HttpResponse) -> str:
    body = response.body
    errors = body.get('errors') if isinstance(body, dict) else None
    code = errors.get('code') if isinstance(errors, dict) else None
    return code if isinstance(code, str) else f'http_{response.status}'
