"""Self-loading of assigned map packages on the robot (ADR-0090).

Rclpy-free so it can be verified completely offline in Tier 1 unit tests.
"""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from .commands import LoadMapCommand

_YAML_IMAGE = re.compile(r'^\s*image\s*:\s*(.+?)\s*$')
_SAFE_SUBDIR = re.compile(r'[^A-Za-z0-9_.-]+')


class MapLoadError(Exception):
    """Structured map-load failure carrying a contract reason code."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class PackageDownloader(Protocol):
    def download_map_package(self, map_version_id: str) -> tuple[int, bytes]: ...


NavState = Literal['up', 'off']


class NavController(Protocol):
    """Stops or restarts Nav2 (`robot nav --fleet`) from inside sct-fleet.service."""

    def stop_nav(self) -> bool: ...

    def restart_nav(self) -> NavState | None:
        """Restart nav only if it was running: 'up' (restarted), 'off' (was off, left off) or None (failed)."""


class RobotScriptNavController:
    """Invokes `robot nav-control <stop|restart>` without requiring SSH or interactive TTY."""

    def __init__(self, robot_bin: str | Path | None = None, runner=subprocess.run, timeout_sec: float = 30.0):
        self._robot_bin = str(robot_bin) if robot_bin is not None else str(Path.home() / '.local' / 'bin' / 'robot')
        self._runner = runner
        self._timeout_sec = timeout_sec

    def stop_nav(self) -> bool:
        return self._invoke('stop') is not None

    def restart_nav(self) -> NavState | None:
        stdout = self._invoke('restart')
        if stdout is None:
            return None
        # The launcher's last NAV_STATE= line says whether nav runs now; one without it always started nav.
        states = [line.strip()[len('NAV_STATE='):] for line in stdout.splitlines() if line.strip().startswith('NAV_STATE=')]
        return 'off' if states and states[-1] == 'off' else 'up'

    def _invoke(self, action: str) -> str | None:
        """stdout of `robot nav-control <action>`, or None when it failed."""
        try:
            result = self._runner(
                [self._robot_bin, 'nav-control', action],
                capture_output=True,
                text=True,
                timeout=self._timeout_sec,
            )
        except (OSError, subprocess.SubprocessError):
            return None
        return (result.stdout or '') if result.returncode == 0 else None


@dataclass(frozen=True)
class MapLoadPaths:
    maps_dir: Path
    robot_maps_dir: Path
    fleet_env_path: Path
    runtime_env_path: Path

    @classmethod
    def default(cls, home: Path | None = None, repo_root: Path | None = None) -> 'MapLoadPaths':
        home = home or Path.home()
        root = repo_root or Path(os.environ.get('SCT_ROBOT_ROOT', str(home / 'smart-campus-tour' / 'robot')))
        return cls(
            maps_dir=home / '.config' / 'campustour' / 'maps',
            robot_maps_dir=root / 'robot_maps',
            fleet_env_path=home / '.config' / 'campustour' / 'fleet-sync.env',
            runtime_env_path=Path(os.environ.get('SCT_ROBOT_PROFILE', str(home / '.config' / 'sct-robot' / 'runtime.env'))),
        )


def download_and_verify_package(
    downloader: PackageDownloader,
    map_version_id: str,
    expected_sha256: str,
    maps_dir: Path,
) -> Path:
    """Download the ZIP package, verify its SHA-256, and save atomically as <sha256>.zip."""
    expected = expected_sha256.strip().lower()
    try:
        status, raw = downloader.download_map_package(map_version_id)
    except Exception as error:
        raise MapLoadError('DOWNLOAD_FAILED', f'Map package download failed: {error}') from None
    if status != 200 or not raw:
        raise MapLoadError('DOWNLOAD_FAILED', f'Map package download returned HTTP {status}')

    actual = hashlib.sha256(raw).hexdigest().lower()
    if actual != expected:
        raise MapLoadError('CHECKSUM_MISMATCH', f'Expected SHA-256 {expected}, got {actual}')

    try:
        maps_dir.mkdir(parents=True, exist_ok=True)
        dest = maps_dir / f'{expected}.zip'
        fd, tmp_name = tempfile.mkstemp(prefix='.map-', suffix='.zip', dir=str(maps_dir))
        try:
            with os.fdopen(fd, 'wb') as handle:
                handle.write(raw)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, dest)
        finally:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
        return dest
    except OSError as error:
        raise MapLoadError('CONFIG_WRITE_FAILED', f'Could not save map package: {error}') from None


def _yaml_image_name(yaml_text: str) -> str | None:
    for line in yaml_text.splitlines():
        match = _YAML_IMAGE.match(line)
        if match:
            value = match.group(1).strip().strip('"\'')
            return value or None
    return None


def extract_map_package(zip_path: Path, robot_maps_dir: Path, subdir_name: str) -> str:
    """Extract root YAML + referenced image into robot_maps/<subdir_name>/ and return relative MAP= value."""
    safe_dir = _SAFE_SUBDIR.sub('_', subdir_name).strip('._') or 'assigned'
    try:
        with zipfile.ZipFile(zip_path, 'r') as archive:
            names = [info.filename for info in archive.infolist() if not info.is_dir()]
            for name in names:
                if '/' in name or '\\' in name or name in ('', '.', '..'):
                    raise MapLoadError('CHECKSUM_MISMATCH', f'Unsafe member path in map ZIP: {name}')
            yamls = [n for n in names if n.lower().endswith(('.yaml', '.yml'))]
            if len(yamls) != 1:
                raise MapLoadError('CHECKSUM_MISMATCH', f'Expected 1 root YAML in map ZIP, found {len(yamls)}')
            yaml_name = yamls[0]
            yaml_bytes = archive.read(yaml_name)
            image_name = _yaml_image_name(yaml_bytes.decode('utf-8'))
            if not image_name or image_name not in names:
                raise MapLoadError('CHECKSUM_MISMATCH', 'YAML image reference missing from map ZIP')
            image_bytes = archive.read(image_name)
    except MapLoadError:
        raise
    except (zipfile.BadZipFile, UnicodeDecodeError, OSError) as error:
        raise MapLoadError('CHECKSUM_MISMATCH', f'Invalid map ZIP package: {error}') from None

    try:
        robot_maps_dir.mkdir(parents=True, exist_ok=True)
        target_dir = robot_maps_dir / safe_dir
        staging = Path(tempfile.mkdtemp(prefix=f'.{safe_dir}-', dir=str(robot_maps_dir)))
        try:
            (staging / yaml_name).write_bytes(yaml_bytes)
            (staging / image_name).write_bytes(image_bytes)
            backup: Path | None = None
            if target_dir.exists():
                backup = Path(tempfile.mkdtemp(prefix=f'.old-{safe_dir}-', dir=str(robot_maps_dir)))
                backup.rmdir()
                os.replace(target_dir, backup)
            try:
                os.replace(staging, target_dir)
            except OSError:
                if backup is not None and backup.exists():
                    os.replace(backup, target_dir)
                raise
            if backup is not None and backup.exists():
                shutil.rmtree(backup, ignore_errors=True)
        finally:
            if staging.exists():
                shutil.rmtree(staging, ignore_errors=True)
        return f'{safe_dir}/{yaml_name}'
    except OSError as error:
        raise MapLoadError('CONFIG_WRITE_FAILED', f'Could not extract map package: {error}') from None


def update_env_file(path: Path, updates: dict[str, str | None], private: bool = False) -> None:
    """Update or remove KEY=VALUE lines in an env file atomically, preserving comments and other keys.

    A key is replaced in place, with or without `export ` (the prefix is kept); a later duplicate of an updated
    key is dropped so the file cannot keep a stale value that a shell reading it would pick last. The file keeps
    its mode; a new file is 0600 when private, else 0644."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        exists = path.exists()
        lines = path.read_text(encoding='utf-8').splitlines() if exists else []
        mode = (path.stat().st_mode & 0o777) if exists else (0o600 if private else 0o644)
        remaining = dict(updates)
        out: list[str] = []
        for line in lines:
            stripped = line.strip()
            if not stripped or stripped.startswith('#') or '=' not in line:
                out.append(line)
                continue
            name = line.split('=', 1)[0].strip()
            prefix = ''
            if name.startswith('export ') or name.startswith('export\t'):
                prefix, name = 'export ', name[len('export'):].strip()
            if name not in updates:
                out.append(line)
            elif name in remaining:
                val = remaining.pop(name)
                if val is not None:
                    out.append(f'{prefix}{name}={val}')
        for key, val in remaining.items():
            if val is not None:
                out.append(f'{key}={val}')
        text = '\n'.join(out) + ('\n' if out else '')

        fd, tmp_name = tempfile.mkstemp(prefix='.env-', dir=str(path.parent))
        try:
            os.fchmod(fd, mode)
            with os.fdopen(fd, 'w', encoding='utf-8') as handle:
                handle.write(text)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, path)
        finally:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
    except OSError as error:
        raise MapLoadError('CONFIG_WRITE_FAILED', f'Could not write {path}: {error}') from None


def read_map_context_from_env(path: Path, default_frame_id: str = 'map') -> tuple[str, str]:
    """Read FLEET_ROBOT_MAP_KEY and FLEET_ROBOT_FRAME_ID from fleet-sync.env."""
    map_key = ''
    frame_id = default_frame_id
    if not path.exists():
        return map_key, frame_id
    for raw in path.read_text(encoding='utf-8').splitlines():
        stripped = raw.strip()
        if not stripped or stripped.startswith('#') or '=' not in stripped:
            continue
        if stripped.startswith('export '):
            stripped = stripped[len('export '):].strip()
        key, val = stripped.split('=', 1)
        key = key.strip()
        val = val.strip().strip('"\'')
        if key == 'FLEET_ROBOT_MAP_KEY':
            map_key = val
        elif key == 'FLEET_ROBOT_FRAME_ID' and val:
            frame_id = val
    return map_key, frame_id


class MapLoadExecutor:
    """Executes one LoadMapCommand end-to-end and returns (outcome, reason, payload)."""

    def __init__(
        self,
        downloader: PackageDownloader,
        nav_controller: NavController,
        paths: MapLoadPaths | None = None,
        on_log=None,
        on_map_loaded=None,
        on_info=None,
    ):
        self._downloader = downloader
        self._nav = nav_controller
        self._paths = paths or MapLoadPaths.default()
        self._log = on_log or (lambda msg: None)
        self._info = on_info or self._log
        self._on_map_loaded = on_map_loaded

    def execute(self, command: LoadMapCommand) -> tuple[str, str | None, dict[str, object] | None]:
        try:
            if command.map_version_id is None:
                return self._execute_unload()
            return self._execute_load(command)
        except MapLoadError as error:
            self._log(f'LoadMap {command.command_id} failed ({error.code}): {error}')
            return 'FAILED', error.code, None

    def _execute_unload(self) -> tuple[str, str | None, dict[str, object]]:
        if not self._nav.stop_nav():
            raise MapLoadError('NAV_START_FAILED', 'Could not stop Nav2 during map unload')
        update_env_file(
            self._paths.fleet_env_path,
            {
                'FLEET_ROBOT_MAP_KEY': None,
                'FLEET_ROBOT_FRAME_ID': None,
                'FLEET_MAP_PACKAGE_PATH': None,
                'FLEET_MAP_PACKAGE_SHA256': None,
                'FLEET_MAP_VERSION_ID': None,
            },
            private=True,
        )
        if self._on_map_loaded is not None:
            map_key, frame_id = read_map_context_from_env(self._paths.fleet_env_path)
            self._on_map_loaded(map_key, frame_id)
        return 'ARRIVED', None, {
            'mapVersionId': None,
            'packageSha256': None,
            'mapKey': None,
            'frameId': None,
            'navRunning': False,
            'navUp': False,
        }

    def _execute_load(self, command: LoadMapCommand) -> tuple[str, str | None, dict[str, object]]:
        assert command.map_version_id is not None
        assert command.package_sha256 is not None
        assert command.map_key is not None
        assert command.frame_id is not None

        zip_path = download_and_verify_package(
            self._downloader,
            command.map_version_id,
            command.package_sha256,
            self._paths.maps_dir,
        )
        map_rel = extract_map_package(zip_path, self._paths.robot_maps_dir, command.map_key)
        update_env_file(self._paths.runtime_env_path, {'MAP': map_rel}, private=False)
        # Req 5: Never auto-start nav outside StartNav; always stop nav and leave it OFF.
        if not self._nav.stop_nav():
            raise MapLoadError('NAV_START_FAILED', 'Could not stop Nav2 during map load')
        update_env_file(
            self._paths.fleet_env_path,
            {
                'FLEET_ROBOT_MAP_KEY': command.map_key,
                'FLEET_ROBOT_FRAME_ID': command.frame_id,
                'FLEET_MAP_PACKAGE_PATH': str(zip_path),
                'FLEET_MAP_PACKAGE_SHA256': command.package_sha256.lower(),
                'FLEET_MAP_VERSION_ID': command.map_version_id,
            },
            private=True,
        )
        self._info(f'map {command.map_key} installed; nav not running, start it with StartNav when ready.')
        if self._on_map_loaded is not None:
            map_key, frame_id = read_map_context_from_env(self._paths.fleet_env_path, command.frame_id)
            self._on_map_loaded(map_key or command.map_key, frame_id or command.frame_id)

        nav_running = nav_state == 'up'
        return 'ARRIVED', None, {
            'mapVersionId': command.map_version_id,
            'packageSha256': command.package_sha256.lower(),
            'mapKey': command.map_key,
            'frameId': command.frame_id,
            'navRunning': False,
            # Same value under the name ADR-0090 first published; backends before navRunning read only this.
            'navUp': False,
        }
