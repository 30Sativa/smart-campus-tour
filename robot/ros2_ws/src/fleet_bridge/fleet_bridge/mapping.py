"""Map scanning from the web (ADR-0092): StartMapping / StopMapping, the live preview and the scanned package.

Rclpy-free so all of it runs offline in Tier 1 tests; node.py feeds GridStore from the OccupancyGrid subscription.
The launcher owns the processes: `robot nav-control stop` and `robot map-control start|stop` (robot/scripts/robot).
"""

from __future__ import annotations

import base64
import hashlib
import http.client
import json
import math
import os
import re
import struct
import subprocess
import tempfile
import threading
import time
import zipfile
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .commands import StartMappingCommand, StopMappingCommand
from .http_client import MAX_MAP_PACKAGE_BYTES, HttpResponse, TransportFailure
from .protocol import utc_iso

IDLE, STARTING, MAPPING, STOPPING = 'IDLE', 'STARTING', 'MAPPING', 'STOPPING'

# Preview contract (ADR-0092 §1.3): grayscale, longest side <= 512 px, decoded PNG <= 200 KB.
PREVIEW_MAX_SIDE = 512
PREVIEW_MAX_PNG_BYTES = 200 * 1024
UNKNOWN_GRAY, FREE_GRAY, OCCUPIED_GRAY = 127, 255, 0
# The trinary thresholds map_saver_cli writes the .pgm with (free_thresh 0.25, occupied_thresh 0.65), so the
# preview shows the same free/occupied/unknown split as the saved map.
FREE_MAX, OCCUPIED_MIN = 25, 65

_SAFE_NAME = re.compile(r'[^A-Za-z0-9_.-]+')
_YAML_IMAGE = re.compile(r'^(\s*image\s*:\s*)(.+?)\s*$')

Result = tuple[str, 'str | None', 'dict[str, object] | None']


class MappingError(Exception):
    """A scan step failed; `code` is the contract reason sent with the FAILED result."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def default_scan_dir(home: Path | None = None) -> Path:
    """Next to the packages LoadMap downloads (~/.config/campustour/maps)."""
    return (home or Path.home()) / '.config' / 'campustour' / 'scans'


# ---- the latest OccupancyGrid ------------------------------------------------------------
@dataclass(frozen=True)
class GridFrame:
    seq: int
    width: int
    height: int
    data: object           # int8 sequence, row 0 = bottom of the map (nav_msgs/OccupancyGrid)
    received: float        # monotonic
    received_at: datetime  # wall clock, for capturedAt
    resolution: float | None = None  # m per cell (msg.info.resolution); None when the publisher did not say
    origin_x: float = 0.0            # map position of cell (0, 0)'s corner (msg.info.origin.position)
    origin_y: float = 0.0


class GridStore:
    """Holds only the newest map message; the ROS callback writes, the scan and preview threads read."""

    def __init__(self, monotonic=time.monotonic, wall_clock=None):
        self._monotonic = monotonic
        self._wall_clock = wall_clock or (lambda: datetime.now(timezone.utc))
        self._cond = threading.Condition()
        self._latest: GridFrame | None = None
        self._seq = 0

    def update(self, width: int, height: int, data: object, resolution: float | None = None,
               origin_x: float = 0.0, origin_y: float = 0.0) -> None:
        if width <= 0 or height <= 0 or len(data) != width * height:
            return
        with self._cond:
            self._seq += 1
            self._latest = GridFrame(self._seq, int(width), int(height), data, self._monotonic(), self._wall_clock(),
                                     float(resolution) if resolution else None, float(origin_x), float(origin_y))
            self._cond.notify_all()

    def latest(self) -> GridFrame | None:
        with self._cond:
            return self._latest

    def received_after(self, since: float) -> bool:
        with self._cond:
            return self._latest is not None and self._latest.received > since

    def wait_after(self, since: float, timeout: float) -> bool:
        """True once a frame received after `since` (monotonic) exists, waiting at most `timeout` seconds."""
        deadline = time.monotonic() + max(0.0, timeout)  # real time, whatever clock stamps the frames
        with self._cond:
            while not (self._latest is not None and self._latest.received > since):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return False
                self._cond.wait(min(remaining, 0.5))
            return True


# ---- OccupancyGrid -> preview PNG -------------------------------------------------------------
def preview_factor(width: int, height: int, max_side: int = PREVIEW_MAX_SIDE) -> int:
    """Cells per preview pixel along each axis: the integer shrink that keeps the longest side <= max_side."""
    return max(1, -(-max(width, height) // max_side))


def known_cells(data: object) -> int:
    """Cells the robot has seen: every OccupancyGrid value but -1 (unknown)."""
    import numpy as np

    buffer = isinstance(data, (bytes, bytearray, memoryview)) or hasattr(data, 'typecode')
    grid = np.frombuffer(data, dtype=np.int8) if buffer else np.asarray(data, dtype=np.int8)
    return int(np.count_nonzero(grid != -1))


def preview_pixels(width: int, height: int, data: object, max_side: int = PREVIEW_MAX_SIDE):
    """Gray image rows (top row first) of an OccupancyGrid, shrunk by an integer factor to at most max_side.

    Each output pixel covers a factor x factor block of cells: occupied if any cell is occupied, else free if any
    is free, else unknown. A thin wall therefore never disappears when the map is shrunk, and unknown never hides
    a cell the robot has seen. Row 0 of the grid is the bottom (y up), so the rows are flipped to look like the .pgm.
    """
    import numpy as np  # rclpy already brings numpy on the robot; imported here so the module loads without it.

    # rclpy hands msg.data over as array.array('b'): read its buffer without a Python-level copy.
    buffer = isinstance(data, (bytes, bytearray, memoryview)) or hasattr(data, 'typecode')
    grid = (np.frombuffer(data, dtype=np.int8) if buffer else np.asarray(data, dtype=np.int8)).reshape(height, width)
    codes = np.zeros((height, width), dtype=np.uint8)                    # 0 unknown
    codes[(grid >= 0) & (grid <= FREE_MAX)] = 1                          # 1 free
    codes[(grid >= OCCUPIED_MIN) & (grid <= 100)] = 2                    # 2 occupied
    factor = preview_factor(width, height, max_side)
    if factor > 1:
        out_h, out_w = -(-height // factor), -(-width // factor)
        padded = np.zeros((out_h * factor, out_w * factor), dtype=np.uint8)
        padded[:height, :width] = codes
        codes = padded.reshape(out_h, factor, out_w, factor).max(axis=(1, 3))
    gray = np.array([UNKNOWN_GRAY, FREE_GRAY, OCCUPIED_GRAY], dtype=np.uint8)[codes]
    return gray[::-1]


def encode_gray_png(pixels) -> bytes:
    """8-bit grayscale PNG (colour type 0, filter 0 on every row) of a 2-D uint8 array: zlib + struct only."""
    import numpy as np

    height, width = pixels.shape
    raw = np.hstack([np.zeros((height, 1), dtype=np.uint8), pixels.astype(np.uint8)]).tobytes()

    def chunk(kind: bytes, payload: bytes) -> bytes:
        return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload))

    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 6))
            + chunk(b'IEND', b''))


def occupancy_to_png(width: int, height: int, data: object, max_side: int = PREVIEW_MAX_SIDE) -> bytes:
    return encode_gray_png(preview_pixels(width, height, data, max_side))


# ---- the launcher -------------------------------------------------------------------------
class MappingLauncher(Protocol):
    def stop_nav(self) -> bool: ...

    def start_map(self) -> bool: ...

    def stop_map(self) -> bool: ...


class RobotScriptMappingLauncher:
    """`robot nav-control stop` and `robot map-control start|stop`, called like LoadMap's nav-control (map_load.py)."""

    def __init__(self, robot_bin: str | Path | None = None, runner=subprocess.run, timeout_sec: float = 40.0,
                 on_log=None):
        self._robot_bin = str(robot_bin) if robot_bin is not None else str(Path.home() / '.local' / 'bin' / 'robot')
        self._runner = runner
        self._timeout_sec = timeout_sec
        self._log = on_log or (lambda message: None)

    def stop_nav(self) -> bool:
        ok, stdout = self._invoke('nav-control', 'stop')
        # A running robot map (a bridge restarted mid-scan) is refused with WORKFLOW=map: nav is not running then.
        return ok or 'WORKFLOW=map' in stdout.splitlines()

    def start_map(self) -> bool:
        ok, stdout = self._invoke('map-control', 'start')
        return ok and 'MAP_STATE=up' in stdout.splitlines()

    def stop_map(self) -> bool:
        ok, stdout = self._invoke('map-control', 'stop')
        return ok and 'MAP_STATE=off' in stdout.splitlines()

    def _invoke(self, command: str, action: str) -> tuple[bool, str]:
        try:
            result = self._runner([self._robot_bin, command, action], capture_output=True, text=True,
                                  timeout=self._timeout_sec)
        except (OSError, subprocess.SubprocessError) as error:
            self._log(f'robot {command} {action} failed to run ({type(error).__name__}).')
            return False, ''
        if result.returncode != 0:
            self._log(f'robot {command} {action} exited {result.returncode}: {(result.stderr or "").strip()[-300:]}')
        return result.returncode == 0, result.stdout or ''


# ---- save, check, package -----------------------------------------------------------------------
def scan_prefix(scan_dir: Path, area_key: str, now_local: datetime) -> Path:
    """<scan_dir>/<areaKey>-<yyyymmdd-hhmm>, with -2, -3... when a scan of the same minute is already there."""
    safe = _SAFE_NAME.sub('_', area_key).strip('._') or 'area'
    base = f'{safe}-{now_local:%Y%m%d-%H%M}'
    for n in range(1, 100):
        name = base if n == 1 else f'{base}-{n}'
        if not any((scan_dir / f'{name}{ext}').exists() for ext in ('.yaml', '.pgm', '.zip')):
            return scan_dir / name
    raise MappingError('SAVE_FAILED', f'99 scans named {base} already in {scan_dir}')


def save_map(runner, prefix: Path, map_topic: str, timeout_sec: float) -> None:
    """map_saver_cli -f <prefix> with the map topic remapped; it writes <prefix>.yaml and <prefix>.pgm."""
    argv = ['ros2', 'run', 'nav2_map_server', 'map_saver_cli', '-f', str(prefix),
            '--ros-args', '-r', f'map:={map_topic}',
            # Its own wait for a map message (2 s by default) is short under the discovery server. A double.
            '-p', f'save_map_timeout:={max(1.0, timeout_sec - 5.0):.1f}']
    try:
        result = runner(argv, capture_output=True, text=True, timeout=timeout_sec)
    except subprocess.TimeoutExpired:
        raise MappingError('SAVE_FAILED', f'map_saver_cli did not finish within {timeout_sec:.0f} s') from None
    except (OSError, subprocess.SubprocessError) as error:
        raise MappingError('SAVE_FAILED', f'map_saver_cli could not run: {type(error).__name__}') from None
    if result.returncode != 0:
        tail = ((result.stdout or '') + (result.stderr or '')).strip()[-300:]
        raise MappingError('SAVE_FAILED', f'map_saver_cli exited {result.returncode}: {tail}')


def _pgm_size(path: Path) -> tuple[int, int]:
    """Width and height from a binary PGM (P5) header."""
    with open(path, 'rb') as handle:
        head = handle.read(512)
    tokens: list[bytes] = []
    for line in head.split(b'\n'):
        tokens.extend(line.split(b'#', 1)[0].split())
        if len(tokens) >= 4:
            break
    if len(tokens) < 4 or tokens[0] != b'P5':
        raise MappingError('PACKAGE_INVALID', f'{path.name} is not a binary PGM')
    try:
        return int(tokens[1]), int(tokens[2])
    except ValueError:
        raise MappingError('PACKAGE_INVALID', f'{path.name} has an unreadable PGM header') from None


def check_saved_map(prefix: Path) -> tuple[Path, Path]:
    """The .yaml and .pgm exist and are not empty, the yaml names that pgm, and the image has pixels.

    map_saver_cli (Humble) writes `image: <name>.pgm`; a path to the same file is rewritten to the bare name,
    which the package format needs (both files at the ZIP root)."""
    yaml_path, pgm_path = prefix.with_name(prefix.name + '.yaml'), prefix.with_name(prefix.name + '.pgm')
    for path in (yaml_path, pgm_path):
        if not path.is_file():
            raise MappingError('SAVE_FAILED', f'map_saver_cli wrote no {path.name}')
        if path.stat().st_size <= 0:
            raise MappingError('PACKAGE_INVALID', f'{path.name} is empty')
    try:
        lines = yaml_path.read_text(encoding='utf-8').splitlines()
    except (OSError, UnicodeDecodeError) as error:
        raise MappingError('PACKAGE_INVALID', f'{yaml_path.name} is unreadable: {error}') from None
    for i, line in enumerate(lines):
        match = _YAML_IMAGE.match(line)
        if not match:
            continue
        image = match.group(2).strip().strip('"\'')
        if image != pgm_path.name:
            if (yaml_path.parent / image).resolve() != pgm_path.resolve():
                raise MappingError('PACKAGE_INVALID', f'{yaml_path.name} names image {image!r}, not {pgm_path.name}')
            lines[i] = f'{match.group(1)}{pgm_path.name}'
            yaml_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        break
    else:
        raise MappingError('PACKAGE_INVALID', f'{yaml_path.name} has no image line')
    width, height = _pgm_size(pgm_path)
    if width <= 0 or height <= 0:
        raise MappingError('PACKAGE_INVALID', f'{pgm_path.name} is {width}x{height}')
    return yaml_path, pgm_path


def zip_package(yaml_path: Path, pgm_path: Path, zip_path: Path) -> tuple[bytes, str]:
    """ZIP holding exactly the two files at its root (no folders) and its lowercase SHA-256; written atomically."""
    fd, tmp_name = tempfile.mkstemp(prefix='.scan-', suffix='.zip', dir=str(zip_path.parent))
    try:
        with os.fdopen(fd, 'wb') as handle:
            with zipfile.ZipFile(handle, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
                archive.write(yaml_path, arcname=yaml_path.name)
                archive.write(pgm_path, arcname=pgm_path.name)
        os.replace(tmp_name, zip_path)
    except OSError as error:
        raise MappingError('PACKAGE_INVALID', f'could not write {zip_path.name}: {error}') from None
    finally:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
    raw = zip_path.read_bytes()
    if len(raw) > MAX_MAP_PACKAGE_BYTES:
        raise MappingError('PACKAGE_INVALID', f'{zip_path.name} is {len(raw)} bytes, above {MAX_MAP_PACKAGE_BYTES}')
    return raw, hashlib.sha256(raw).hexdigest()


class MapPackageUploader(Protocol):
    def upload_map_package(self, mapping_session_id: str, filename: str, data: bytes) -> HttpResponse: ...


def upload_package(transport: MapPackageUploader, session_id: str, filename: str, raw: bytes, sha256: str,
                   attempts: int = 3, sleep=time.sleep, on_log=None) -> str:
    """POST api/fleet/maps/v1/packages and return the mapVersionId; the same package again is idempotent."""
    log = on_log or (lambda message: None)
    last = 'no attempt'
    for attempt in range(max(1, attempts)):
        if attempt:
            sleep(2.0 * (2 ** (attempt - 1)))
        try:
            response = transport.upload_map_package(session_id, filename, raw)
        except (TransportFailure, http.client.HTTPException, OSError, TimeoutError) as error:
            last = getattr(error, 'kind', type(error).__name__)
            log(f'Map package upload attempt {attempt + 1} failed ({last}).')
            continue
        code = _code(response)
        if response.status == 200:
            data = response.body.get('data') if isinstance(response.body, dict) else None
            version_id = data.get('mapVersionId') if isinstance(data, dict) else None
            if not isinstance(version_id, str) or not version_id:
                raise MappingError('UPLOAD_FAILED', 'upload answered 200 without data.mapVersionId')
            if str(data.get('sha256', sha256)).lower() != sha256:
                log(f'Backend stored SHA-256 {data.get("sha256")}, robot computed {sha256}.')
            return version_id
        if response.status == 422:
            raise MappingError('PACKAGE_INVALID', f'backend refused the package: {code}')
        if response.status in (408, 429) or response.status >= 500:
            last = code
            log(f'Map package upload attempt {attempt + 1} answered {code}.')
            continue
        # 404 MAPPING_SESSION_NOT_FOUND, 409 MAPPING_SESSION_NOT_SAVING or MAP_PACKAGE_DUPLICATE, auth, 400, 413.
        raise MappingError('UPLOAD_FAILED', f'backend refused the upload: {code}')
    raise MappingError('UPLOAD_FAILED', f'upload failed after {attempts} attempts ({last})')


# ---- the scan state machine -----------------------------------------------------------------
class MappingController:
    """Runs one StartMapping or StopMapping to its end and returns (outcome, reason, payload) for the TERMINAL result.

    CommandExecutor calls it on a background thread, one command at a time. on_mapping(True) pauses the Fleet Sync
    pose while a scan runs (the SLAM map frame is not an assigned map). A scan always ends in AWAITING_MAP: Nav2 is
    never started from here.
    """

    def __init__(self, launcher: MappingLauncher, grid: GridStore, uploader: MapPackageUploader, *,
                 scan_dir: Path, map_topic: str, start_timeout_sec: float = 60.0, save_timeout_sec: float = 30.0,
                 runner=subprocess.run, monotonic=time.monotonic, now_local=None, sleep=time.sleep,
                 on_mapping: Callable[[bool], None] | None = None, on_log=None, on_info=None,
                 upload_attempts: int = 3):
        self._launcher = launcher
        self._grid = grid
        self._uploader = uploader
        self._scan_dir = Path(scan_dir)
        self._map_topic = map_topic
        self._start_timeout_sec = start_timeout_sec
        self._save_timeout_sec = save_timeout_sec
        self._runner = runner
        self._monotonic = monotonic
        self._now_local = now_local or datetime.now
        self._sleep = sleep
        self._on_mapping = on_mapping or (lambda active: None)
        self._log = on_log or (lambda message: None)
        self._info = on_info or self._log
        self._upload_attempts = upload_attempts
        self._lock = threading.Lock()
        self._state = IDLE
        self._session_id: str | None = None
        # Monotonic start of the scan this bridge started; 0.0 = any map message counts (bridge restarted mid-scan).
        self._started = 0.0

    @property
    def state(self) -> str:
        with self._lock:
            return self._state

    @property
    def session_id(self) -> str | None:
        """The running scan's mappingSessionId, only while MAPPING."""
        with self._lock:
            return self._session_id if self._state == MAPPING else None

    def is_active(self) -> bool:
        return self.state != IDLE

    def execute(self, command: StartMappingCommand | StopMappingCommand) -> Result:
        if isinstance(command, StartMappingCommand):
            return self._start(command)
        if command.discard:
            return self._discard(command)
        return self._stop(command)

    def _start(self, command: StartMappingCommand) -> Result:
        with self._lock:
            if self._state == MAPPING and self._session_id == command.mapping_session_id:
                return 'ARRIVED', None, None
            if self._state != IDLE:
                self._log(f'StartMapping {command.command_id} refused: a scan is {self._state}.')
                return 'FAILED', 'LAUNCH_FAILED', None
            self._state = STARTING
        started = self._monotonic()
        self._on_mapping(True)
        if not self._launcher.stop_nav():
            self._log('StartMapping: robot nav-control stop failed; robot map not started.')
            self._end()
            return 'FAILED', 'NAV_STOP_FAILED', None
        if not self._launcher.start_map():
            self._log('StartMapping: robot map-control start failed.')
            self._end()
            return 'FAILED', 'LAUNCH_FAILED', None
        remaining = self._start_timeout_sec - (self._monotonic() - started)
        if not self._grid.wait_after(started, remaining):
            self._log(f'StartMapping: no {self._map_topic} within {self._start_timeout_sec:.0f} s; stopping robot map.')
            if not self._launcher.stop_map():
                self._log('robot map-control stop failed: stop robot map by hand (robot status).')
            self._end()
            return 'FAILED', 'LAUNCH_FAILED', None
        with self._lock:
            self._state, self._session_id, self._started = MAPPING, command.mapping_session_id, started
        self._info(f'Scan of area {command.area_key} running: robot map is up and {self._map_topic} publishes. '
                   'Drive with robot teleop.')
        return 'ARRIVED', None, None

    def _discard(self, command: StopMappingCommand) -> Result:
        # Stops robot map even when this bridge did not start it (restarted mid-scan); nothing runs: a no-op.
        with self._lock:
            self._state = STOPPING
        if not self._launcher.stop_map():
            self._log('StopMapping discard: robot map-control stop failed: stop robot map by hand (robot status).')
        self._end()
        self._info(f'Scan {command.mapping_session_id} cancelled: nothing saved or uploaded.')
        return 'CANCELLED', 'DISCARDED', None

    def _stop(self, command: StopMappingCommand) -> Result:
        with self._lock:
            since = self._started if self._state == MAPPING else 0.0
            self._state = STOPPING
        error: MappingError | None = None
        payload: dict[str, object] | None = None
        try:
            # Save first, stop after: map_saver_cli reads the live SLAM map.
            if not self._grid.received_after(since):
                raise MappingError('MAP_TOPIC_SILENT', f'no {self._map_topic} message during this scan')
            self._scan_dir.mkdir(parents=True, exist_ok=True)
            prefix = scan_prefix(self._scan_dir, command.area_key, self._now_local())
            save_map(self._runner, prefix, self._map_topic, self._save_timeout_sec)
            yaml_path, pgm_path = check_saved_map(prefix)
            zip_path = prefix.with_name(prefix.name + '.zip')
            raw, sha256 = zip_package(yaml_path, pgm_path, zip_path)
            self._info(f'Scan saved: {zip_path} (SHA-256 {sha256}); uploading.')
            version_id = upload_package(self._uploader, command.mapping_session_id, zip_path.name, raw, sha256,
                                        self._upload_attempts, self._sleep, self._log)
            payload = {'packageSha256': sha256, 'mapVersionId': version_id}
        except MappingError as caught:
            error = caught
        except OSError as caught:
            error = MappingError('SAVE_FAILED', f'scan directory {self._scan_dir}: {caught}')
        if not self._launcher.stop_map():
            self._log('StopMapping: robot map-control stop failed: stop robot map by hand (robot status).')
        self._end()
        if error is not None:
            self._log(f'StopMapping {command.command_id} failed ({error.code}): {error}. '
                      f'Files kept in {self._scan_dir}.')
            return 'FAILED', error.code, None
        self._info('Scan uploaded and robot map stopped. Waiting for a map assignment (LoadMap); Nav2 not started.')
        return 'ARRIVED', None, payload

    def _end(self) -> None:
        with self._lock:
            self._state, self._session_id, self._started = IDLE, None, 0.0
        self._on_mapping(False)


# ---- preview ------------------------------------------------------------------------------------
class MappingPreviewSender(Protocol):
    def post_mapping_preview(self, body: str) -> HttpResponse: ...


class MappingPreviewWorker:
    """Every interval, while MAPPING, the newest unsent map frame goes to POST api/fleet/mapping/v1/preview.

    Only the newest frame is ever held (GridStore) and nothing is written to disk. 400 drops that frame; 404/409
    end the previews of that session; a network error waits for the next interval.
    """

    def __init__(self, controller: MappingController, grid: GridStore, transport: MappingPreviewSender,
                 interval_sec: float = 2.0, on_log=None, stop_event: threading.Event | None = None, wait=None,
                 pose_provider: Callable[[], tuple[float, float, float] | None] | None = None):
        self.controller = controller
        # The newest map -> base TF as (x, y, yaw); None when there is none, and the preview then goes without it.
        self.pose_provider = pose_provider or (lambda: None)
        self.grid = grid
        self.transport = transport
        self.interval_sec = interval_sec
        self.on_log = on_log or (lambda message: None)
        self.stop_event = stop_event or threading.Event()
        self.wait = wait or self.stop_event.wait
        self._thread: threading.Thread | None = None
        self._sent_seq = 0
        self._closed_sessions: set[str] = set()
        self._last_log: str | None = None

    def start(self) -> None:
        if self._thread is not None:
            raise RuntimeError('Mapping preview worker already started')
        self._thread = threading.Thread(target=self.run, name='fleet-mapping-preview', daemon=True)
        self._thread.start()

    def stop(self, join_timeout_sec: float = 3.0) -> None:
        self.stop_event.set()
        if self._thread is not None:
            self._thread.join(join_timeout_sec)

    def run(self) -> None:
        while not self.stop_event.is_set():
            try:
                self.run_once()
            except Exception as error:  # a dead thread would silently end the preview
                self._note(f'Mapping preview error ({type(error).__name__}).')
            if self.wait(self.interval_sec):
                return

    def run_once(self) -> bool:
        """True when a frame was posted and accepted."""
        session_id = self.controller.session_id
        if session_id is None or session_id in self._closed_sessions:
            return False
        frame = self.grid.latest()
        if frame is None or frame.seq == self._sent_seq:
            return False
        self._sent_seq = frame.seq
        max_side = PREVIEW_MAX_SIDE
        png = occupancy_to_png(frame.width, frame.height, frame.data, max_side)
        if len(png) > PREVIEW_MAX_PNG_BYTES:
            max_side = PREVIEW_MAX_SIDE // 2
            png = occupancy_to_png(frame.width, frame.height, frame.data, max_side)
        if len(png) > PREVIEW_MAX_PNG_BYTES:
            self._note(f'Mapping preview frame dropped: PNG {len(png)} bytes.')
            return False
        payload: dict[str, object] = {'mappingSessionId': session_id, 'capturedAt': utc_iso(frame.received_at),
                                      'png': base64.b64encode(png).decode('ascii')}
        if frame.resolution is not None and math.isfinite(frame.resolution) and frame.resolution > 0:
            payload['grid'] = {'width': frame.width, 'height': frame.height, 'resolution': frame.resolution,
                               'originX': frame.origin_x, 'originY': frame.origin_y,
                               'cellsPerPixel': preview_factor(frame.width, frame.height, max_side),
                               'knownCells': known_cells(frame.data)}
        if (pose := self._pose()) is not None:
            payload['robotPose'] = pose
        body = json.dumps(payload, separators=(',', ':'))
        try:
            response = self.transport.post_mapping_preview(body)
        except (TransportFailure, http.client.HTTPException, OSError, TimeoutError) as error:
            self._note(f'Mapping preview not sent ({getattr(error, "kind", type(error).__name__)}).')
            return False
        if response.status == 200:
            self._last_log = None
            return True
        code = _code(response)
        if response.status in (404, 409):
            self._closed_sessions.add(session_id)
            self.on_log(f'Mapping preview stopped for session {session_id}: {code}.')
        else:
            self._note(f'Mapping preview frame refused: {code}.')
        return False

    def _pose(self) -> dict[str, float] | None:
        """The robot on the map for the web's dot; a missing or broken TF never costs the frame."""
        try:
            pose = self.pose_provider()
        except Exception:  # noqa: BLE001 - the preview matters more than the dot
            return None
        if pose is None:
            return None
        x, y, yaw = (float(value) for value in pose)
        return {'x': x, 'y': y, 'yaw': yaw} if all(math.isfinite(v) for v in (x, y, yaw)) else None

    def _note(self, message: str) -> None:
        if message != self._last_log:
            self._last_log = message
            self.on_log(message)


def _code(response: HttpResponse) -> str:
    body = response.body
    errors = body.get('errors') if isinstance(body, dict) else None
    code = errors.get('code') if isinstance(errors, dict) else None
    return code if isinstance(code, str) else f'http_{response.status}'
