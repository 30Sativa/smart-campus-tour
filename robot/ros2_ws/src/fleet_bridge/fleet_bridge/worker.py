"""Single-flight telemetry sender; ROS callbacks never perform HTTPS I/O."""

from __future__ import annotations

import http.client
import random
import threading
import time
import uuid
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from .http_client import HttpResponse, TransportFailure
from .planned_path import PlannedPathPacing
from .protocol import MAX_SAFE_SEQUENCE, build_report, serialize_report


@dataclass(frozen=True)
class WorkerConfig:
    robot_code: str
    map_key: str
    frame_id: str
    report_period_sec: float = 2.0
    max_report_age_sec: float = 30.0
    max_clock_floor_ahead_sec: float = 10.0
    retry_initial_sec: float = 1.0
    retry_max_sec: float = 30.0
    max_ordering_conflicts: int = 3
    max_validation_repairs: int = 8
    # ADR-0082: 0 sends the planned path with every report. Above 0, a path the backend holds is left out until
    # this long after it was sent, while the plan stays within planned_path_change_m of it.
    planned_path_resend_sec: float = 0.0
    planned_path_change_m: float = 0.1
    host_id: str | None = None
    hostname: str | None = None
    bridge_commit: str | None = None
    bridge_build: int | None = None


@dataclass(frozen=True)
class Outcome:
    action: str
    reason: str = ''
    retry_after: str | None = None


class ClockBehindFloor(Exception):
    """The system clock is behind a timestamp that may already be in the API."""

    def __init__(self, seconds: float):
        super().__init__('CLOCK_BEHIND_FLOOR')
        self.seconds = max(0.0, seconds)


class ReportState:
    """One in-flight immutable report plus the backend ordering facts we know."""

    def __init__(self, config: WorkerConfig, stream_id: str | None = None):
        self.config = config
        self.stream_id = str(uuid.UUID(stream_id)) if stream_id else str(uuid.uuid4())
        self.next_seq = 1
        self.pending_body: str | None = None
        self.pending_created_monotonic: float | None = None
        self.pending_reported_at: datetime | None = None
        self.pending_may_have_been_accepted = False
        # Lower bound from an ACK or any request with an uncertain outcome.
        self.timestamp_floor: datetime | None = None
        self.ordering_conflicts = 0
        self.validation_repairs = 0
        self.path_pacing = PlannedPathPacing(config.planned_path_resend_sec, config.planned_path_change_m)
        # (status, leg id, planned path sent) of the pending body, for the pacing once it is acknowledged.
        self.pending_path_facts: tuple[str, str | None, dict | None] | None = None
        # The map the backend says is assigned, from the last MAP_CONTEXT_MISMATCH body (None if it named none).
        self.assigned_map_hint: str | None = None
        # Sent on the first Fleet Sync after startup and kept on retries until one sync is accepted.
        self._host_identity_acknowledged = False

    def update_map_context(self, map_key: str, frame_id: str) -> None:
        """Switch the active map/frame after LoadMap succeeds and drop any unsent report for the old map."""
        self.config = replace(self.config, map_key=map_key, frame_id=frame_id)
        self._clear_pending()
        self.validation_repairs = 0
        self.ordering_conflicts = 0
        self.path_pacing.forget()

    def prepare(self, snapshot: dict[str, object], now: datetime, monotonic_now: float) -> str:
        if self.pending_body is not None:
            return self.pending_body
        if self.next_seq > MAX_SAFE_SEQUENCE:
            raise RuntimeError('Fleet Sync sequence reached the v1 maximum')
        report_time = now.astimezone(timezone.utc)
        if self.timestamp_floor is not None:
            if report_time < self.timestamp_floor:
                raise ClockBehindFloor((self.timestamp_floor - report_time).total_seconds())
        status = str(snapshot.get('status', 'UNKNOWN'))
        leg_id = snapshot.get('leg_id')
        planned_path = snapshot.get('planned_path')
        if not self.path_pacing.include(status, leg_id, planned_path, monotonic_now):
            planned_path = None
        include_host_identity = not self._host_identity_acknowledged
        report = build_report(
            self.config.robot_code,
            self.stream_id,
            self.next_seq,
            report_time,
            self.config.map_key,
            self.config.frame_id,
            snapshot.get('pose'),
            status,
            leg_id,
            snapshot.get('localized'),
            snapshot.get('motion_ready'),
            snapshot.get('fault_code'),
            planned_path,
            host_id=self.config.host_id if include_host_identity else None,
            hostname=self.config.hostname if include_host_identity else None,
            nav_active=snapshot.get('nav_active'),
            bridge_commit=self.config.bridge_commit if include_host_identity else None,
            bridge_build=self.config.bridge_build if include_host_identity else None,
            last_saved_pose=snapshot.get('last_saved_pose'),
        )
        self.pending_body = serialize_report(report)
        self.pending_path_facts = (status, leg_id, planned_path)
        self.pending_created_monotonic = monotonic_now
        self.pending_reported_at = report_time
        self.pending_may_have_been_accepted = False
        return self.pending_body

    def handle_response(self, response: HttpResponse, monotonic_now: float) -> Outcome:
        if not isinstance(response, HttpResponse) or not isinstance(response.status, int):
            self.mark_uncertain()
            return Outcome('retry', 'MALFORMED_HTTP_RESPONSE')

        code = _response_code(response.body)
        if response.status == 200:
            if _accepted(response.body):
                if self.pending_reported_at is not None:
                    self._remember_timestamp(self.pending_reported_at)
                if self.pending_path_facts is not None and self.pending_created_monotonic is not None:
                    self.path_pacing.acknowledged(*self.pending_path_facts, self.pending_created_monotonic)
                self._host_identity_acknowledged = True
                self._advance()
                self.ordering_conflicts = 0
                return Outcome('acknowledged', 'duplicate' if _duplicate(response.body) else 'accepted')
            # The server might have committed before its response was truncated,
            # empty, or malformed. Keep the exact bytes and retry them unchanged.
            self.mark_uncertain()
            return Outcome('retry', 'HTTP_200_OUTCOME_UNKNOWN')

        if response.status == 429:
            # The API limiter is before authentication/controller dispatch, so
            # this response proves that this attempt did not reach the store.
            return Outcome('retry', code or 'RATE_LIMITED', response.retry_after)

        if response.status in {408, 425} or 500 <= response.status <= 599:
            if response.status == 503 and code == 'MAP_CONTEXT_UNCONFIGURED':
                self._clear_pending()
                return Outcome('awaiting_map', code)
            self.mark_uncertain()
            return Outcome('retry', code or f'http_{response.status}', response.retry_after)

        if response.status == 409 and code == 'MAP_CONTEXT_MISMATCH':
            # Rejection proves non-storage; pause telemetry and keep polling for LoadMap.
            self.assigned_map_hint = _assigned_map_key(response.body)
            self._clear_pending()
            return Outcome('awaiting_map', code)

        if response.status == 409 and code == 'OUT_OF_ORDER':
            # seq=1 on a new stream cannot be safely skipped: it is the stream
            # start required by v1. Later sequence conflicts are known rejects.
            if self.next_seq == 1:
                return Outcome('fatal', 'OUT_OF_ORDER_BEFORE_STREAM_ACK')
            self.ordering_conflicts += 1
            self._advance()
            if self.ordering_conflicts >= self.config.max_ordering_conflicts:
                return Outcome('fatal', 'OUT_OF_ORDER')
            return Outcome('dropped', 'OUT_OF_ORDER')

        if (
            response.status == 409
            and code == 'STALE_STREAM'
            and self.next_seq == 1
            and not self.pending_may_have_been_accepted
            and _stale_stream_is_timestamp_ordering(response.body)
        ):
            # A fresh process stream with seq=1 can be rejected because the
            # local clock is behind the current backend owner. The rejection
            # proves this body was not stored, so rebuild this same stream/seq
            # with a later wall-clock sample. Retired-stream conflicts remain
            # fatal and are never bypassed by minting more stream IDs.
            repair_count = self.validation_repairs + 1
            self._clear_pending()
            self.validation_repairs = repair_count
            if repair_count >= self.config.max_validation_repairs:
                return Outcome('fatal', 'STALE_STREAM_TIMESTAMP')
            return Outcome('repair', 'STALE_STREAM_TIMESTAMP')

        if response.status == 400:
            # A report can only be edited at the same sequence if every prior
            # attempt is known not to have been stored. If any attempt was
            # uncertain, retire this stream and restart at seq=1 instead.
            if self._pending_is_expired(monotonic_now):
                expiry_reason = self.expire_pending()
                return Outcome('repair', expiry_reason or 'REPORT_EXPIRED')
            repair_count = self.validation_repairs + 1
            transition_reason = None
            if self.pending_may_have_been_accepted:
                if self.next_seq > 1:
                    # This stream already has an ACKed baseline. A complete
                    # 400 proves this attempt was not stored; gaps are allowed,
                    # so skip the uncertain sequence rather than changing owner.
                    transition_reason = self._skip_pending_sequence(
                        'uncertain_400_rejection')
                else:
                    # The first report cannot be skipped. Preserve seq=1 on a
                    # new owner because the uncertain body may have been stored.
                    transition_reason = self._rotate_stream(
                        'uncertain_first_report_rejected')
            else:
                self._clear_pending()
            self.validation_repairs = repair_count
            if repair_count >= self.config.max_validation_repairs:
                return Outcome('fatal', 'VALIDATION_ERROR')
            reason = _validation_reason(response.body)
            if transition_reason is not None:
                reason = f'{transition_reason} validation={reason}'
            return Outcome('repair', reason)

        # Authentication, contract, ownership and payload-limit errors are
        # explicit rejections. They need operator/configuration action.
        return Outcome('fatal', code or f'http_{response.status}')

    def handle_transport_failure(self, error: TransportFailure) -> Outcome:
        self.mark_uncertain()
        return Outcome('retry', error.kind)

    def mark_uncertain(self) -> None:
        if self.pending_body is None:
            return
        self.pending_may_have_been_accepted = True
        if self.pending_reported_at is not None:
            self._remember_timestamp(self.pending_reported_at)

    def pending_is_expired(self, monotonic_now: float) -> bool:
        return self._pending_is_expired(monotonic_now)

    def expire_pending(self) -> str | None:
        """Drop stale bytes without reusing a possibly stored stream/sequence."""
        if self.pending_body is None:
            return None
        if self.pending_may_have_been_accepted:
            if self.next_seq > 1:
                return self._skip_pending_sequence('uncertain_report_expired')
            return self._rotate_stream('uncertain_report_expired')
        else:
            # 429 or a complete validation rejection proved non-storage. Keep
            # the same sequence, but build a fresh timestamp and latest snapshot.
            self._clear_pending()
            self.validation_repairs = 0
            return None

    def _pending_is_expired(self, monotonic_now: float) -> bool:
        return (
            self.pending_created_monotonic is not None
            and monotonic_now - self.pending_created_monotonic >= self.config.max_report_age_sec
        )

    def _advance(self) -> None:
        self.next_seq += 1
        self._clear_pending()
        self.validation_repairs = 0

    def _rotate_stream(self, cause: str) -> str:
        old_stream_id = self.stream_id
        old_seq = self.next_seq
        self.stream_id = str(uuid.uuid4())
        self.next_seq = 1
        # The backend carries a path over only within one stream.
        self.path_pacing.forget()
        self._clear_pending()
        self.validation_repairs = 0
        self.ordering_conflicts = 0
        return (
            f'STREAM_ROTATED cause={cause} old_stream_id={old_stream_id} '
            f'old_seq={old_seq} new_stream_id={self.stream_id} new_seq=1')

    def _skip_pending_sequence(self, cause: str) -> str:
        stream_id = self.stream_id
        skipped_seq = self.next_seq
        # The skipped report may or may not be stored, so what the backend holds is unknown.
        self.path_pacing.forget()
        self._advance()
        return (
            f'UNCERTAIN_REPORT_SKIPPED cause={cause} stream_id={stream_id} '
            f'skipped_seq={skipped_seq} next_seq={self.next_seq}')

    def _remember_timestamp(self, value: datetime) -> None:
        if self.timestamp_floor is None or value > self.timestamp_floor:
            self.timestamp_floor = value

    def _clear_pending(self) -> None:
        self.pending_body = None
        self.pending_created_monotonic = None
        self.pending_reported_at = None
        self.pending_may_have_been_accepted = False
        self.pending_path_facts = None


class FleetSyncWorker:
    def __init__(
        self,
        state: ReportState,
        transport: object,
        snapshot_provider,
        on_state=None,
        stop_event: threading.Event | None = None,
        wall_clock=None,
        monotonic_clock=None,
        wait=None,
        random_source=None,
    ):
        self.state = state
        self.transport = transport
        self.snapshot_provider = snapshot_provider
        self.on_state = on_state or (lambda state, reason: None)
        self.stop_event = stop_event or threading.Event()
        self.wall_clock = wall_clock or (lambda: datetime.now(timezone.utc))
        self.monotonic_clock = monotonic_clock or time.monotonic
        self.wait = wait or self.stop_event.wait
        self.random_source = random_source or random.random
        self._thread: threading.Thread | None = None
        self._last_state: tuple[str, str] | None = None
        self.fatal_event = threading.Event()
        self.fatal_reason: str | None = None
        self._map_lock = threading.Lock()
        self._map_ready = threading.Event()
        if state.config.map_key:
            self._map_ready.set()
        # ADR-0092: while the robot scans a map, no pose is sent: TF map is SLAM's frame, not an assigned map.
        self._mapping = threading.Event()

    @property
    def awaiting_map(self) -> bool:
        return not self._map_ready.is_set()

    def enter_awaiting_map(self, reason: str = 'MAP_CONTEXT_MISMATCH') -> None:
        with self._map_lock:
            self._map_ready.clear()
            old_key = self.state.config.map_key or reason
        self._notify('awaiting_map', old_key)

    def set_mapping(self, active: bool) -> None:
        """Pause (True) or resume (False) Fleet Sync for a scan; afterwards AWAITING_MAP unless a map is set."""
        if active:
            self._mapping.set()
        else:
            self._mapping.clear()

    def resume_with_map(self, map_key: str, frame_id: str) -> None:
        with self._map_lock:
            self.state.update_map_context(map_key, frame_id)
            if map_key:
                self._map_ready.set()
            else:
                self._map_ready.clear()

    def start(self) -> None:
        if self._thread is not None:
            raise RuntimeError('Fleet Sync worker already started')
        self._thread = threading.Thread(target=self.run, name='fleet-sync-https', daemon=True)
        self._thread.start()

    def stop(self, join_timeout_sec: float = 3.0) -> None:
        self.stop_event.set()
        if self._thread is not None:
            self._thread.join(join_timeout_sec)

    def run(self) -> None:
        try:
            self._run_loop()
        except Exception as error:
            # Last-resort containment: unexpected worker failures become an
            # observable process failure instead of a dead background thread.
            self._set_fatal(type(error).__name__)

    def _run_loop(self) -> None:
        next_report_at = self.monotonic_clock()
        retry_attempt = 0
        while not self.stop_event.is_set() and not self.fatal_event.is_set():
            if self._mapping.is_set():
                self._notify('mapping', 'MAPPING')
                if self.wait(0.25):
                    return
                if not self._mapping.is_set():
                    retry_attempt = 0
                    next_report_at = self.monotonic_clock()
                continue
            if not self._map_ready.is_set():
                # An empty key: no map configured yet (fresh MiniPC or unloaded); nothing is reported until LoadMap.
                self._notify('awaiting_map', self.state.config.map_key)
                if self.wait(0.25):
                    return
                if self._map_ready.is_set():
                    retry_attempt = 0
                    next_report_at = self.monotonic_clock()
                continue

            now_mono = self.monotonic_clock()
            if self.state.pending_is_expired(now_mono):
                expiry_reason = self.state.expire_pending()
                retry_attempt = 0
                next_report_at = now_mono
                self._notify('retrying', expiry_reason or 'REPORT_EXPIRED')

            if self.state.pending_body is None:
                delay = max(0.0, next_report_at - now_mono)
                if delay and self.wait(delay):
                    return
                if self.stop_event.is_set():
                    return

            try:
                body = self.state.prepare(
                    self.snapshot_provider(), self.wall_clock(), self.monotonic_clock())
            except ClockBehindFloor as error:
                clock_limit = self.state.config.max_clock_floor_ahead_sec
                if error.seconds > clock_limit:
                    self._set_fatal(
                        'CLOCK_STEP_BACKWARD '
                        f'floor_ahead_sec={error.seconds:.1f} limit_sec={clock_limit:.1f}')
                    return
                self._notify('waiting', 'CLOCK_BEHIND_POSSIBLY_ACCEPTED_REPORT')
                delay = min(self.state.config.retry_max_sec, max(0.25, error.seconds))
                if self.wait(delay):
                    return
                continue

            try:
                response = self.transport.post(body)
                outcome = self.state.handle_response(response, self.monotonic_clock())
            except TransportFailure as error:
                outcome = self.state.handle_transport_failure(error)
            except (http.client.HTTPException, OSError, TimeoutError) as error:
                self.state.mark_uncertain()
                outcome = Outcome('retry', type(error).__name__)

            if outcome.action == 'acknowledged':
                self._notify('connected', outcome.reason)
                retry_attempt = 0
                next_report_at = self.monotonic_clock() + self.state.config.report_period_sec
                continue
            if outcome.action == 'retry':
                self._notify('retrying', outcome.reason)
                retry_attempt = min(retry_attempt + 1, 31)
                delay = retry_delay(
                    self.state.config, retry_attempt, outcome.retry_after, self.random_source)
                if self.wait(delay):
                    return
                continue
            if outcome.action == 'dropped':
                retry_attempt = 0
                next_report_at = self.monotonic_clock() + self.state.config.report_period_sec
                self._notify('retrying', outcome.reason)
                continue
            if outcome.action == 'repair':
                retry_attempt = 0
                self._notify('retrying', outcome.reason)
                delay = retry_delay(
                    self.state.config, self.state.validation_repairs, None, self.random_source)
                if self.wait(delay):
                    return
                continue
            if outcome.action == 'awaiting_map':
                retry_attempt = 0
                self.enter_awaiting_map(outcome.reason)
                continue
            self._set_fatal(outcome.reason)
            return

    def _set_fatal(self, reason: str) -> None:
        self.fatal_reason = reason
        self.fatal_event.set()
        self._notify('fatal', reason)

    def _notify(self, state: str, reason: str) -> None:
        current = (state, reason)
        if current != self._last_state:
            self._last_state = current
            try:
                self.on_state(state, reason)
            except Exception:
                # A logger callback must not kill retry handling or hide fatal.
                if state != 'fatal':
                    self.fatal_reason = 'STATE_CALLBACK_FAILURE'
                    self.fatal_event.set()


def retry_delay(config: WorkerConfig, attempt: int, retry_after: str | None, random_source) -> float:
    exponent = min(max(0, attempt - 1), 30)
    base = min(config.retry_max_sec, config.retry_initial_sec * (2 ** exponent))
    jittered = base * (0.75 + 0.5 * random_source())
    requested = _retry_after_seconds(retry_after)
    if requested is not None:
        # Retry-After is a minimum delay from the server. Apply jitter only to
        # our own exponential backoff so it can never shorten that interval.
        jittered = max(jittered, min(config.retry_max_sec, requested))
    return max(0.25, min(config.retry_max_sec, jittered))


def _retry_after_seconds(value: str | None) -> float | None:
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            date = parsedate_to_datetime(value)
            if date.tzinfo is None:
                date = date.replace(tzinfo=timezone.utc)
            return max(0.0, (date - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            return None


def _accepted(body: object) -> bool:
    if not isinstance(body, dict) or body.get('success') is not True:
        return False
    data = body.get('data')
    return isinstance(data, dict) and data.get('accepted') is True


def _duplicate(body: object) -> bool:
    return isinstance(body, dict) and isinstance(body.get('data'), dict) and body['data'].get('duplicate') is True


def _assigned_map_key(body: object) -> str | None:
    """`errors.fields.assignedMapKey[0]` of a MAP_CONTEXT_MISMATCH body; older backends send none."""
    errors = body.get('errors') if isinstance(body, dict) else None
    fields = errors.get('fields') if isinstance(errors, dict) else None
    value = fields.get('assignedMapKey') if isinstance(fields, dict) else None
    if isinstance(value, list) and value:
        value = value[0]
    if not isinstance(value, str):
        return None
    return value.strip() or None


def awaiting_map_message(minipc_map_key: str, assigned_map_key: str | None) -> str:
    """The AWAITING_MAP log line; the assigned key only when the backend named it."""
    if not minipc_map_key:
        return 'No map configured; waiting for LoadMap command.'
    assigned = f' ({assigned_map_key})' if assigned_map_key else ''
    return f'Map on MiniPC ({minipc_map_key}) differs from assigned map{assigned}; waiting for LoadMap command.'


def _response_code(body: object) -> str | None:
    if not isinstance(body, dict):
        return None
    errors = body.get('errors')
    if isinstance(errors, dict):
        code = errors.get('code')
        if isinstance(code, str):
            return code
    return None


def _stale_stream_is_timestamp_ordering(body: object) -> bool:
    if not isinstance(body, dict):
        return False
    message = body.get('message')
    return isinstance(message, str) and 'timestamp at least as new' in message.lower()


def _validation_reason(body: object) -> str:
    if not isinstance(body, dict):
        return 'HTTP_400_VALIDATION'
    errors = body.get('errors')
    if isinstance(errors, dict):
        details = ' '.join(
            [str(key) for key in errors]
            + [str(message) for messages in errors.values()
               for message in (messages if isinstance(messages, list) else [messages])]
        ).lower()
        if any(term in details for term in ('reportedat', 'capturedat', 'timestamp', 'utc', 'freshness')):
            return 'TIMESTAMP_VALIDATION'
    return 'HTTP_400_VALIDATION'
