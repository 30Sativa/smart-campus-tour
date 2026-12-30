"""Fleet Commands v1 wire format and the rclpy-free command state machine.

Rules from ADR-0008 and ADR-0042: a repeated commandId never creates a second goal, a different
leg while busy is rejected, a wrong map is rejected, and terminal results are kept until the
backend acknowledges them. Nothing here remembers anything across a process restart.
"""

from __future__ import annotations

import json
import math
import re
import threading
import uuid
from collections import OrderedDict, deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Protocol

from .protocol import utc_iso

MAX_RESULTS = 32
MAX_REMEMBERED_COMMANDS = 256
# The Operator stopped the leg before the robot had a goal for it.
CANCELLED_BEFORE_START = 'CANCELLED_BEFORE_START'
_TIMESTAMP = re.compile(r'^(.*T\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$')


@dataclass(frozen=True)
class GoToCommand:
    command_id: str
    leg_id: str | None
    map_key: str
    frame_id: str
    x: float
    y: float
    yaw: float
    accept_by: datetime


@dataclass(frozen=True)
class CancelCommand:
    command_id: str
    leg_id: str | None
    target_command_id: str | None = None


@dataclass(frozen=True)
class StartNavCommand:
    command_id: str
    start_timeout_sec: float | None = None


@dataclass(frozen=True)
class StopNavCommand:
    command_id: str


@dataclass(frozen=True)
class SetInitialPoseCommand:
    """ADR-0100: publish PoseWithCovarianceStamped to initialpose while navigation is active."""

    command_id: str
    map_key: str
    frame_id: str
    x: float
    y: float
    yaw: float


@dataclass(frozen=True)
class LoadMapCommand:
    """ADR-0090: instruct robot to self-download, verify and load its assigned map (or unload when map_version_id is None)."""

    command_id: str
    map_version_id: str | None
    map_key: str | None
    frame_id: str | None
    package_sha256: str | None


@dataclass(frozen=True)
class StartMappingCommand:
    """ADR-0092: stop nav if it runs, start `robot map` and report once the SLAM map publishes."""

    command_id: str
    mapping_session_id: str
    area_key: str


@dataclass(frozen=True)
class StopMappingCommand:
    """ADR-0092: save, package and upload the scan, then stop `robot map`; discard stops it without saving."""

    command_id: str
    mapping_session_id: str
    area_key: str
    discard: bool


MappingCommand = StartMappingCommand | StopMappingCommand
NavControlCommand = StartNavCommand | StopNavCommand
AnyCommand = (
    GoToCommand
    | CancelCommand
    | LoadMapCommand
    | StartMappingCommand
    | StopMappingCommand
    | StartNavCommand
    | StopNavCommand
    | SetInitialPoseCommand
)


@dataclass(frozen=True)
class CommandResult:
    """The exact bytes are kept: a retry must repeat them for the backend to see a duplicate."""

    command_id: str
    phase: str
    body: str

    @property
    def is_terminal(self) -> bool:
        return self.phase == 'TERMINAL'


class Navigator(Protocol):
    """Sends one goal. Callbacks may arrive on any thread."""

    def send_goal(self, x: float, y: float, yaw: float, frame_id: str,
                  on_response: Callable[[bool, str | None], None],
                  on_result: Callable[[str], None]) -> None: ...

    def cancel(self) -> None: ...


def parse_timestamp(value: object) -> datetime:
    """Accept any fraction width; Python 3.10 fromisoformat takes only three or six digits."""
    match = _TIMESTAMP.match(value) if isinstance(value, str) else None
    if match is None:
        raise ValueError('timestamp is not ISO 8601 with an offset')
    fraction = (match.group(2) or '').ljust(6, '0')[:6]
    offset = '+00:00' if match.group(3) == 'Z' else match.group(3)
    return datetime.fromisoformat(f'{match.group(1)}.{fraction}{offset}')


def parse_poll_response(body: object) -> AnyCommand | None:
    """Raise ValueError for a body that does not follow the contract; such a command is never run."""
    if not isinstance(body, dict) or not isinstance(body.get('data'), dict) or 'command' not in body['data']:
        raise ValueError('poll response has no data.command')
    command = body['data']['command']
    if command is None:
        return None
    if not isinstance(command, dict):
        raise ValueError('data.command is not an object')
    command_id = _uuid(command.get('commandId'))
    kind = command.get('kind')
    if kind == 'LoadMap':
        map_version_id = command.get('mapVersionId')
        map_key = command.get('mapKey')
        frame_id = command.get('frameId')
        package_sha256 = command.get('packageSha256')
        if map_version_id is None:
            if any(v is not None for v in (map_key, frame_id, package_sha256)):
                raise ValueError('LoadMap unload must have null mapKey, frameId and packageSha256')
            return LoadMapCommand(command_id, None, None, None, None)
        parsed_map_id = _uuid(map_version_id)
        if not isinstance(map_key, str) or not map_key or not isinstance(frame_id, str) or not frame_id:
            raise ValueError('LoadMap needs mapKey and frameId')
        if not isinstance(package_sha256, str) or not re.fullmatch(r'[0-9a-fA-F]{64}', package_sha256):
            raise ValueError('LoadMap needs 64-hex packageSha256')
        return LoadMapCommand(command_id, parsed_map_id, map_key, frame_id, package_sha256.lower())
    if kind in ('StartMapping', 'StopMapping'):
        session_id = _uuid(command.get('mappingSessionId'))
        area_key = command.get('areaKey')
        if not isinstance(area_key, str) or not area_key.strip() or len(area_key) > 100 or not area_key.isprintable():
            raise ValueError(f'{kind} needs a printable areaKey of 1..100 characters')
        if kind == 'StartMapping':
            return StartMappingCommand(command_id, session_id, area_key)
        discard = command.get('discard', False)
        if not isinstance(discard, bool):
            raise ValueError('StopMapping discard must be a boolean')
        return StopMappingCommand(command_id, session_id, area_key, discard)
    if kind == 'StartNav':
        # FleetCommands:NavStartTimeout of the backend; an older backend sends none.
        start_timeout = command.get('startTimeoutSec')
        if start_timeout is not None and (start_timeout := _finite(start_timeout)) <= 0:
            raise ValueError('StartNav startTimeoutSec must be positive')
        return StartNavCommand(command_id, start_timeout)
    if kind == 'StopNav':
        return StopNavCommand(command_id)
    if kind == 'SetInitialPose':
        map_key, frame_id = command.get('mapKey'), command.get('frameId')
        if not isinstance(map_key, str) or not map_key or not isinstance(frame_id, str) or not frame_id:
            raise ValueError('SetInitialPose needs mapKey and frameId')
        return SetInitialPoseCommand(command_id, map_key, frame_id,
                                     _finite(command.get('x')), _finite(command.get('y')),
                                     _finite(command.get('yaw')))
    raw_leg_id = command.get('legId')
    leg_id = None if raw_leg_id is None else _uuid(raw_leg_id)
    if kind == 'Cancel':
        raw_target_id = command.get('targetCommandId')
        target_command_id = None if raw_target_id is None else _uuid(raw_target_id)
        if leg_id is None and target_command_id is None:
            raise ValueError('Cancel needs legId or targetCommandId')
        return CancelCommand(command_id, leg_id, target_command_id)
    if kind != 'GoTo':
        raise ValueError('command kind is not GoTo, Cancel, LoadMap, StartMapping, StopMapping, StartNav, StopNav or SetInitialPose')
    map_key, frame_id = command.get('mapKey'), command.get('frameId')
    if not isinstance(map_key, str) or not map_key or not isinstance(frame_id, str) or not frame_id:
        raise ValueError('GoTo needs mapKey and frameId')
    return GoToCommand(command_id, leg_id, map_key, frame_id, _finite(command.get('x')),
                       _finite(command.get('y')), _finite(command.get('yaw')),
                       parse_timestamp(command.get('acceptBy')))


def readable_command(body: object) -> tuple[str | None, str]:
    """(commandId, kind) of a poll body that parse_poll_response refused; commandId None when it is not a UUID."""
    command = body.get('data', {}).get('command') if isinstance(body, dict) and isinstance(body.get('data'), dict) else None
    if not isinstance(command, dict):
        return None, '?'
    kind = command.get('kind')
    kind = kind[:40] if isinstance(kind, str) and kind.isprintable() else '?'
    try:
        return _uuid(command.get('commandId')), kind
    except ValueError:
        return None, kind


def build_result(command_id: str, leg_id: str | None, stream_id: str, reported_at: datetime, phase: str,
                 outcome: str | None = None, reason: str | None = None,
                 payload: dict[str, object] | None = None,
                 arrived_pose: dict[str, object] | None = None) -> CommandResult:
    body: dict[str, object] = {
        'commandId': command_id, 'legId': leg_id, 'streamId': stream_id,
        'reportedAt': utc_iso(reported_at), 'phase': phase, 'outcome': outcome, 'reason': reason,
    }
    if payload is not None:
        body['payload'] = payload
    if arrived_pose is not None:
        body['arrivedPose'] = arrived_pose
    return CommandResult(command_id, phase, json.dumps(body, ensure_ascii=True, allow_nan=False, separators=(',', ':')))


def outcome_from_nav2(status: str, cancel_requested: bool) -> tuple[str, str | None]:
    """The actual Nav2 end: arrival beats a Cancel, and only a requested cancel is CANCELLED."""
    if status == 'SUCCEEDED':
        return 'ARRIVED', None
    if status == 'CANCELED':
        return ('CANCELLED', None) if cancel_requested else ('FAILED', 'NAV2_CANCELED')
    if status == 'ABORTED':
        return 'FAILED', 'NAV2_ABORTED'
    return 'FAILED', 'NAV2_RESULT_UNKNOWN'


@dataclass
class _ActiveLeg:
    command: GoToCommand
    stream_id: str
    cancel_requested: bool = False
    local_stop_reason: str | None = None
    # Nav2's result could not be read, so the goal may still be running.
    uncertain: bool = False


class CommandExecutor:
    def __init__(self, map_key: str, frame_id: str, navigator: Navigator, wall_clock=None, on_log=None,
                 max_results: int = MAX_RESULTS, goto_guard: Callable[[], str | None] | None = None,
                 map_loader: Callable[[LoadMapCommand], tuple[str, str | None, dict[str, object] | None]] | None = None,
                 mapper: Callable[[MappingCommand], tuple[str, str | None, dict[str, object] | None]] | None = None,
                 mapping_active: Callable[[], bool] | None = None,
                 run_async: Callable[[Callable[[], None]], None] | None = None,
                 nav_controller: Callable[[NavControlCommand], tuple[str, str | None, dict[str, object] | None]] | None = None,
                 nav_transition_acquire: Callable[[NavControlCommand | MappingCommand | LoadMapCommand], None] | None = None,
                 nav_transition_release: Callable[[], None] | None = None,
                 arrived_pose_provider: Callable[[], dict[str, object] | None] | None = None,
                 map_version_id: str | None = None,
                 initial_pose_publisher: Callable[[SetInitialPoseCommand], tuple[str, str | None, dict[str, object] | None]] | None = None):
        # Returns the reason a GoTo must be refused right now, or None (ADR-0049, Decision 3).
        self._goto_guard = goto_guard or (lambda: None)
        self._map_loader = map_loader
        # ADR-0092: a scan runs on its own thread so polling and results go on meanwhile.
        self._mapper = mapper
        self._mapping_active = mapping_active or (lambda: False)
        self._run_async = run_async or _start_thread
        self._nav_controller = nav_controller
        self._nav_transition_acquire = nav_transition_acquire
        self._nav_transition_release = nav_transition_release
        self._arrived_pose_provider = arrived_pose_provider
        self._map_version_id = map_version_id
        self._initial_pose_publisher = initial_pose_publisher
        self._mapping_command: MappingCommand | None = None
        self._nav_command: NavControlCommand | None = None
        self._nav_transition_ids: set[str] = set()
        self._map_key = map_key
        self._frame_id = frame_id
        self._navigator = navigator
        self._now = wall_clock or (lambda: datetime.now(timezone.utc))
        self._log = on_log or (lambda message: None)
        self._max_results = max_results
        self._lock = threading.RLock()
        self._active: _ActiveLeg | None = None
        self._seen: OrderedDict[str, None] = OrderedDict()
        # legId / targetCommandId of a Cancel whose GoTo has not been seen here: its poll answer may have been lost, and
        # the backend delivers the same GoTo again after the Cancel.
        self._cancelled_before_start: OrderedDict[str, None] = OrderedDict()
        self._results: deque[CommandResult] = deque()

    def update_map_context(self, map_key: str, frame_id: str) -> None:
        with self._lock:
            self._map_key = map_key
            self._frame_id = frame_id

    @property
    def map_version_id(self) -> str | None:
        with self._lock:
            return self._map_version_id

    def snapshot(self) -> dict[str, object]:
        with self._lock:
            if self._active is None:
                return {'status': 'IDLE', 'leg_id': None}
            if self._active.command.leg_id is None:
                return {'status': 'UNKNOWN', 'leg_id': None}
            return {'status': 'UNKNOWN' if self._active.uncertain else 'NAVIGATING',
                    'leg_id': self._active.command.leg_id}

    @property
    def navigator(self) -> Navigator:
        return self._navigator

    def has_active_leg(self) -> bool:
        with self._lock:
            return self._active is not None

    def interrupt_leg(self, reason: str) -> None:
        """Stop this bridge's own goal after a local fault. The outcome waits for Nav2 to confirm the end."""
        with self._lock:
            active = self._active
            if active is None or active.local_stop_reason is not None:
                return
            active.local_stop_reason = reason
            self._log(f'Leg {active.command.leg_id} interrupted locally: {reason}')
            self._navigator.cancel()

    def handle(self, command: AnyCommand, stream_id: str) -> None:
        set_pose: Callable[[], None] | None = None
        with self._lock:
            if command.command_id in self._seen:
                return
            _remember(self._seen, command.command_id)
            if isinstance(command, CancelCommand):
                self._handle_cancel(command, stream_id)
            elif isinstance(command, LoadMapCommand):
                self._handle_load_map(command, stream_id)
            elif isinstance(command, (StartMappingCommand, StopMappingCommand)):
                self._handle_mapping(command, stream_id)
            elif isinstance(command, (StartNavCommand, StopNavCommand)):
                self._handle_nav_control(command, stream_id)
            elif isinstance(command, SetInitialPoseCommand):
                set_pose = self._accept_set_initial_pose(command, stream_id)
            else:
                self._handle_goto(command, stream_id)
        if set_pose is not None:
            set_pose()

    def _accept_set_initial_pose(self, command: SetInitialPoseCommand, stream_id: str) -> Callable[[], None] | None:
        """The work to run without the lock, or None when refused.

        It waits for AMCL's answer, which arrives on the ROS thread, and the timers there ask this executor for its state.
        """
        if (self._active is not None or self._mapping_busy() or self._nav_command is not None
                or len(self._results) >= self._max_results):
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None, 'BUSY'))
            return None
        publisher = self._initial_pose_publisher
        if publisher is None:
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None,
                                   'INITIAL_POSE_UNSUPPORTED'))
            return None
        self._add(build_result(command.command_id, None, stream_id, self._now(), 'ACCEPTED'))

        def work() -> None:
            outcome, reason, payload = publisher(command)
            arrived_pose = payload if outcome == 'ARRIVED' and isinstance(payload, dict) else None
            with self._lock:
                self._add(build_result(command.command_id, None, stream_id, self._now(), 'TERMINAL', outcome, reason,
                                       arrived_pose=arrived_pose))

        return work

    def _mapping_busy(self) -> bool:
        return self._mapping_command is not None or self._mapping_active()

    def _hold_bridge(self, command: NavControlCommand | MappingCommand | LoadMapCommand) -> None:
        """No supervisor restart until the TERMINAL is acknowledged: a restarted bridge knows nothing of the command."""
        if self._nav_transition_acquire is not None:
            self._nav_transition_acquire(command)
            self._nav_transition_ids.add(command.command_id)

    def _handle_nav_control(self, command: NavControlCommand, stream_id: str) -> None:
        if (self._active is not None or self._mapping_busy() or self._nav_command is not None
                or len(self._results) >= self._max_results):
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None, 'BUSY'))
            return
        if self._nav_controller is None:
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None,
                                   'NAV_CONTROL_UNSUPPORTED'))
            return
        self._hold_bridge(command)
        self._add(build_result(command.command_id, None, stream_id, self._now(), 'ACCEPTED'))
        self._nav_command = command
        nav_controller = self._nav_controller

        def work() -> None:
            try:
                outcome, reason, payload = nav_controller(command)
            except Exception as error:  # the TERMINAL must still reach the backend
                self._log(f'{type(command).__name__} {command.command_id} crashed: {type(error).__name__}: {error}')
                outcome, reason, payload = 'FAILED', (
                    'NAV_LAUNCH_FAILED' if isinstance(command, StartNavCommand) else 'NAV_STOP_FAILED'), {
                    'navActive': False}
            with self._lock:
                self._nav_command = None
                self._add(build_result(command.command_id, None, stream_id, self._now(), 'TERMINAL', outcome, reason,
                                       payload))

        self._run_async(work)

    def _handle_mapping(self, command: MappingCommand, stream_id: str) -> None:
        if (self._active is not None or self._mapping_command is not None or self._nav_command is not None
                or len(self._results) >= self._max_results):
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None, 'BUSY'))
            return
        if self._mapper is None:
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None,
                                   'MAPPING_UNSUPPORTED'))
            return
        self._hold_bridge(command)
        self._add(build_result(command.command_id, None, stream_id, self._now(), 'ACCEPTED'))
        self._mapping_command = command
        mapper = self._mapper

        def work() -> None:
            try:
                outcome, reason, payload = mapper(command)
            except Exception as error:  # the TERMINAL must still reach the backend
                self._log(f'{type(command).__name__} {command.command_id} crashed: {type(error).__name__}: {error}')
                outcome, reason, payload = 'FAILED', (
                    'LAUNCH_FAILED' if isinstance(command, StartMappingCommand) else 'SAVE_FAILED'), None
            with self._lock:
                self._mapping_command = None
                self._add(build_result(command.command_id, None, stream_id, self._now(), 'TERMINAL', outcome, reason,
                                       payload))

        self._run_async(work)

    def _handle_load_map(self, command: LoadMapCommand, stream_id: str) -> None:
        if (self._active is not None or self._mapping_busy() or self._nav_command is not None
                or len(self._results) >= self._max_results):
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None, 'BUSY'))
            return
        if self._map_loader is None:
            self._add(build_result(command.command_id, None, stream_id, self._now(), 'REJECTED', None, 'LOAD_MAP_UNSUPPORTED'))
            return
        self._hold_bridge(command)
        self._add(build_result(command.command_id, None, stream_id, self._now(), 'ACCEPTED'))
        outcome, reason, payload = self._map_loader(command)
        if outcome == 'ARRIVED' and isinstance(payload, dict):
            self._map_key = str(payload.get('mapKey') or '')
            if payload.get('frameId'):
                self._frame_id = str(payload['frameId'])
            raw_version = payload.get('mapVersionId')
            self._map_version_id = str(raw_version) if raw_version else None
        self._add(build_result(command.command_id, None, stream_id, self._now(), 'TERMINAL', outcome, reason, payload))

    def next_result(self) -> CommandResult | None:
        with self._lock:
            return self._results[0] if self._results else None

    def acknowledge(self, result: CommandResult) -> None:
        """The backend gave a definitive answer; only then does the result leave the buffer."""
        release = False
        with self._lock:
            if self._results and self._results[0] is result:
                self._results.popleft()
                if result.is_terminal and result.command_id in self._nav_transition_ids:
                    self._nav_transition_ids.discard(result.command_id)
                    release = not self._nav_transition_ids
        if release and self._nav_transition_release is not None:
            self._nav_transition_release()

    def _handle_goto(self, command: GoToCommand, stream_id: str) -> None:
        if command.leg_id in self._cancelled_before_start or command.command_id in self._cancelled_before_start:
            self._reject(command, stream_id, CANCELLED_BEFORE_START)
        elif self._now() > command.accept_by:
            self._reject(command, stream_id, 'EXPIRED')
        elif command.map_key != self._map_key or command.frame_id != self._frame_id:
            self._reject(command, stream_id, 'MAP_MISMATCH')
        elif self._mapping_busy():
            self._reject(command, stream_id, 'MAPPING')
        elif self._active is not None or self._nav_command is not None or len(self._results) >= self._max_results:
            # A full buffer means the backend has not heard earlier results: taking more work would risk losing them.
            self._reject(command, stream_id, 'BUSY')
        elif (refusal := self._goto_guard()) is not None:
            self._reject(command, stream_id, refusal)
        else:
            self._active = _ActiveLeg(command, stream_id)
            cmd_id = command.command_id
            self._navigator.send_goal(command.x, command.y, command.yaw, command.frame_id,
                                      lambda accepted, reason=None: self._on_response(cmd_id, accepted, reason),
                                      lambda status: self._on_result(cmd_id, status))

    def _handle_cancel(self, command: CancelCommand, stream_id: str) -> None:
        active = self._active
        matches_leg = command.leg_id is not None and active is not None and active.command.leg_id == command.leg_id
        matches_target = (command.target_command_id is not None and active is not None
                          and active.command.command_id == command.target_command_id)
        if active is None or not (matches_leg or matches_target):
            for target in (command.leg_id, command.target_command_id):
                if target is not None:
                    _remember(self._cancelled_before_start, target)
            self._add(build_result(command.command_id, command.leg_id, stream_id, self._now(), 'REJECTED', None, 'UNKNOWN_LEG'))
            return
        active.cancel_requested = True
        self._add(build_result(command.command_id, command.leg_id, stream_id, self._now(), 'ACCEPTED'))
        self._navigator.cancel()

    def _on_response(self, command_id: str, accepted: bool, reason: str | None) -> None:
        with self._lock:
            active = self._active
            if active is None or active.command.command_id != command_id:
                return
            if accepted:
                self._add(build_result(active.command.command_id, active.command.leg_id, active.stream_id,
                                       self._now(), 'ACCEPTED'))
            else:
                self._active = None
                self._reject(active.command, active.stream_id, reason or 'NAV2_REJECTED')

    def _on_result(self, command_id: str, status: str) -> None:
        with self._lock:
            active = self._active
            if active is None or active.command.command_id != command_id:
                return
            if status == 'UNKNOWN':
                # No terminal result is invented: the leg stays open and telemetry reports UNKNOWN.
                active.uncertain = True
                self._log(f'Leg {active.command.leg_id}: Nav2 result unreadable, execution state is unknown.')
                return
            self._active = None
            outcome, reason = outcome_from_nav2(status, active.cancel_requested)
            if outcome == 'FAILED' and active.local_stop_reason is not None:
                reason = active.local_stop_reason
            arrived_pose = (self._arrived_pose_provider()
                            if outcome == 'ARRIVED' and self._arrived_pose_provider is not None else None)
            self._add(build_result(active.command.command_id, active.command.leg_id, active.stream_id,
                                   self._now(), 'TERMINAL', outcome, reason, arrived_pose=arrived_pose))

    def report_bad_command(self, command_id: str, kind: str, stream_id: str, error: str) -> bool:
        """A delivered command this bridge cannot parse: answer TERMINAL FAILED BAD_COMMAND once instead of dropping it.

        The backend takes the terminal from DELIVERED, so the operator sees why instead of waiting forever.
        False when this commandId was already handled or reported.
        """
        with self._lock:
            if command_id in self._seen:
                return False
            _remember(self._seen, command_id)
            self._log(f'Command {command_id} ({kind}) cannot be parsed: {error}; reported FAILED BAD_COMMAND.')
            self._add(build_result(command_id, None, stream_id, self._now(), 'TERMINAL', 'FAILED', 'BAD_COMMAND'))
            return True

    def _reject(self, command: GoToCommand, stream_id: str, reason: str) -> None:
        self._log(f'GoTo {command.command_id} rejected: {reason}')
        self._add(build_result(command.command_id, command.leg_id, stream_id, self._now(), 'REJECTED', None, reason))

    def _add(self, result: CommandResult) -> None:
        self._results.append(result)
        while len(self._results) > self._max_results:
            # Never a terminal result: only an ACCEPTED, which a later TERMINAL makes redundant, may go.
            droppable = next((item for item in self._results if item.phase == 'ACCEPTED'), None)
            if droppable is None:
                self._log('Result buffer is over its limit and holds only results that must be kept.')
                return
            self._results.remove(droppable)
            self._log(f'Result buffer full: dropped ACCEPTED of {droppable.command_id}.')


def _remember(ids: OrderedDict[str, None], command_id: str) -> None:
    ids[command_id] = None
    while len(ids) > MAX_REMEMBERED_COMMANDS:
        ids.popitem(last=False)


def _start_thread(work: Callable[[], None]) -> None:
    threading.Thread(target=work, name='fleet-mapping-command', daemon=True).start()


def _uuid(value: object) -> str:
    try:
        return str(uuid.UUID(value))
    except (ValueError, AttributeError, TypeError) as error:
        raise ValueError('id is not a UUID') from error


def _finite(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError('coordinate is not a finite number')
    return float(value)
