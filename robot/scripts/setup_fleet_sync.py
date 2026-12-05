#!/usr/bin/env python3
"""Interactively save credentials/configuration and optionally run the Fleet Sync probe."""

from __future__ import annotations

import datetime as dt
import getpass
import hashlib
import importlib.util
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Callable

DEFAULT_URL = "https://api.fptcampustour.cloud/api/fleet/v1/sync"
ROBOT_CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\Z", re.ASCII)
PROBE = Path(__file__).resolve().parents[2] / "backend" / "scripts" / "fleet_sync_probe.py"
SHA256 = re.compile(r"[0-9a-fA-F]{64}\Z", re.ASCII)
FLEET_UNIT = "sct-fleet.service"
FLEET_STATUS = "fleet-service.json"
WAIT_SECONDS = 45


def _shell_value(value: str) -> str:
    return "'" + value.replace("'", "'\"'\"'") + "'"


def _load_probe_module():
    """Load the shared probe from its repository-relative path, independent of cwd."""
    try:
        spec = importlib.util.spec_from_file_location("campustour_fleet_sync_probe", PROBE)
        if spec is None or spec.loader is None:
            raise ImportError
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    except (ImportError, OSError):
        raise RuntimeError("Fleet Sync probe is unavailable at the expected backend/scripts path.") from None


def _write_private(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if os.name != "nt":
        path.parent.chmod(0o700)
    fd, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        if os.name != "nt":
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as target:
            target.write(content)
            target.flush()
            os.fsync(target.fileno())
        os.replace(temporary_name, path)
        if os.name != "nt":
            path.chmod(0o600)
    except BaseException:
        try:
            os.close(fd)
        except OSError:
            pass
        Path(temporary_name).unlink(missing_ok=True)
        raise


def maps_dir(home: Path) -> Path:
    """Where the web tells Technical Staff to copy the assigned map's ZIP."""
    return home / ".config" / "campustour" / "maps"


def default_map_package(home: Path) -> Path | None:
    """The one ZIP in the maps folder, when there is exactly one."""
    folder = maps_dir(home)
    packages = sorted(path for path in folder.glob("*.zip") if path.is_file()) if folder.is_dir() else []
    return packages[0] if len(packages) == 1 else None


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ask_map_package(input_fn: Callable[[str], str], home: Path) -> tuple[Path, str]:
    """The map ZIP and its SHA256 from the web, asked until the file exists and its checksum matches.

    Without both, fleet_bridge reports MAP_EVIDENCE_MISSING and never motionReady; a ZIP left from another
    map passes every other check, so the checksum the web shows is compared with the file itself. A mismatch
    asks for the file again, defaulting to the last answer, since the wrong file is the usual cause.
    """
    default = default_map_package(home)
    while True:
        shown = f" [{default}]" if default else ""
        answer = input_fn(f"Map package path (.zip){shown}: ").strip()
        if not answer and default is None:
            print("Enter the path of the map ZIP downloaded from the web.", file=sys.stderr)
            continue
        path = Path(answer) if answer else default
        if str(path) == "~" or str(path).startswith("~/"):
            path = home / str(path)[2:]
        path = path.absolute()
        if not path.is_file():
            print(f"No file at {path}.", file=sys.stderr)
            default = None
            continue
        expected = input_fn("Map package SHA256 (from the web): ").strip()
        actual = file_sha256(path)
        if expected.lower() == actual:
            return path, actual
        print(f"SHA256 của tệp là {actual} nhưng web ghi {expected or '(trống)'}: có thể tải nhầm bản đồ.", file=sys.stderr)
        default = path


def save_configuration(home: Path, url: str, robot_code: str, map_key: str,
                       frame_id: str, credential: str, overwrite: bool = False, *,
                       map_package_path: Path | None = None, map_package_sha256: str | None = None) -> tuple[Path, Path]:
    config_dir = home / ".config" / "campustour"
    env_path = config_dir / "fleet-sync.env"
    credential_path = config_dir / f"{robot_code}.credential"
    if (env_path.exists() or credential_path.exists()) and not overwrite:
        raise FileExistsError("Configuration exists; explicit overwrite confirmation is required.")
    # Checked before anything is written, so a refused package leaves no half-saved setup.
    if (map_package_path is None) != (map_package_sha256 is None):
        raise ValueError("Map package path and SHA256 go together.")
    if map_package_sha256 is not None and not SHA256.fullmatch(map_package_sha256):
        raise ValueError("Map package SHA256 must be 64 hexadecimal characters.")

    _write_private(credential_path, credential + "\n")
    fields = {
        "FLEET_SYNC_URL": url,
        "FLEET_ROBOT_CODE": robot_code,
        "FLEET_ROBOT_MAP_KEY": map_key,
        "FLEET_ROBOT_FRAME_ID": frame_id,
        "FLEET_ROBOT_CREDENTIAL_FILE": str(credential_path),
    }
    if map_package_path is not None and map_package_sha256 is not None:
        fields["FLEET_MAP_PACKAGE_PATH"] = str(map_package_path)
        fields["FLEET_MAP_PACKAGE_SHA256"] = map_package_sha256.lower()
    _write_private(env_path, "".join(f"export {key}={_shell_value(value)}\n" for key, value in fields.items()))
    return env_path, credential_path


def run_probe(env_path: Path, environment: dict[str, str], runner: Callable = subprocess.run,
              confirm_fn: Callable[[str], str] = input) -> int:
    probe_environment = environment.copy()
    values: dict[str, str] = {}
    for line in env_path.read_text(encoding="utf-8").splitlines():
        key, separator, shell_value = line.partition("=")
        if not separator or not key.startswith("export "):
            raise ValueError("Saved setup configuration is invalid.")
        parsed = shlex.split(shell_value)
        if len(parsed) != 1:
            raise ValueError("Saved setup configuration is invalid.")
        values[key[7:]] = parsed[0]
    probe_environment.update(values)
    print("Stop the Fleet Bridge for this RobotCode before probing; the probe must not run alongside it.")
    if confirm_fn("Confirm the Fleet Bridge is stopped [y/N]: ").strip().lower() != "y":
        print("Probe cancelled. Configuration was saved.")
        return 2
    return runner([sys.executable, str(PROBE)], env=probe_environment, check=False).returncode


def fleet_state_dir(home: Path, environment: dict[str, str]) -> Path:
    """Where robot/scripts/robot keeps fleet-service.json (SCT_ROBOT_STATE, as the launcher reads it)."""
    return Path(environment.get("SCT_ROBOT_STATE") or home / ".local" / "state" / "sct-robot")


def fleet_service_active(runner: Callable) -> bool:
    try:
        result = runner(["systemctl", "--user", "is-active", FLEET_UNIT], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return False
    return (result.stdout or "").strip() == "active"


def robot_command(home: Path) -> str | None:
    """The launcher: on PATH, installed in ~/.local/bin, or beside this script in the checkout."""
    for candidate in (shutil.which("robot"), home / ".local" / "bin" / "robot", Path(__file__).resolve().parent / "robot"):
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def fleet_hint(state: str, line: str) -> str:
    if "401" in line:
        return "khóa không khớp, kiểm tra 4 ký tự cuối với web."
    if "403" in line:
        return "server từ chối robot này: khóa đã bị thu hồi hoặc robot ngừng sử dụng, kiểm tra trên web."
    if state == "waiting_clock" or "NTP" in line:
        return "đồng hồ chưa đồng bộ, xem `timedatectl timesync-status`."
    if state == "config_error":
        return "cấu hình sai, xem `robot fleet status` và `robot fleet logs`."
    return "xem `robot fleet status` và `robot fleet logs`."


def wait_for_fleet(state_dir: Path, saved_at: dt.datetime, robot_code: str, sleep: Callable[[float], None] = time.sleep,
                   clock: Callable[[], float] = time.monotonic, timeout: float = WAIT_SECONDS) -> int:
    """Wait for the service to report a Fleet Sync line written after the setup was saved, and say what it means."""
    status_path = state_dir / FLEET_STATUS
    end = clock() + timeout
    status: dict = {}
    while True:
        try:
            status = json.loads(status_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            status = {}
        sync = status.get("sync") or {}
        state, line, at = sync.get("state"), str(sync.get("line") or ""), sync.get("at")
        try:
            fresh = bool(at) and dt.datetime.fromisoformat(at) > saved_at
        except (TypeError, ValueError):
            fresh = False
        if fresh and state == "connected":
            print(f"✓ Server đã nhận dữ liệu của {robot_code}. Quay lại web bấm Cập nhật trạng thái.")
            return 0
        if fresh and (state in ("fatal", "config_error", "retrying", "waiting_clock") or "401" in line or "403" in line):
            print(f"✗ Fleet Sync {state}: {line[-160:]}")
            print(f"  Gợi ý: {fleet_hint(state, line)}")
            return 1
        if clock() >= end:
            break
        sleep(1)
    why = str(status.get("why") or "chưa có trạng thái")
    print(f"Sau {timeout:.0f} giây chưa có kết quả. Dịch vụ đang: {why[:160]}")
    if why.startswith("waiting for NTP"):
        print(f"  Gợi ý: {fleet_hint('waiting_clock', why)}")
    print("  Chạy `robot fleet status` để xem tiếp.")
    return 1


def report_fleet(input_fn: Callable[[str], str], home: Path, environment: dict[str, str], robot_code: str,
                 saved_at: dt.datetime, runner: Callable, sleep: Callable[[float], None], clock: Callable[[], float]) -> int:
    """After saving: the running service reloads the new files by itself; a stopped one is offered a start."""
    state_dir = fleet_state_dir(home, environment)
    if fleet_service_active(runner):
        print("Đã lưu. Dịch vụ sct-fleet sẽ tự nạp cấu hình mới…")
        return wait_for_fleet(state_dir, saved_at, robot_code, sleep, clock)
    if input_fn("Start the Fleet service now? [Y/n]: ").strip().lower() not in ("", "y", "yes"):
        print("Configuration only. Start it later with `robot fleet start`.")
        return 0
    robot = robot_command(home)
    if robot is None:
        print("The robot launcher was not found. Install it (robot/docs/robot-launcher.md), then run `robot fleet start`.")
        return 0
    try:
        started = runner([robot, "fleet", "start"], capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError) as error:
        print(f"Could not start the Fleet service: {error}. Run `robot fleet start`.", file=sys.stderr)
        return 1
    if started.returncode != 0:
        detail = ((started.stdout or "") + (started.stderr or "")).strip().splitlines()[-1:] or [""]
        print(f"Could not start the Fleet service: {detail[0][:160]}. See robot/docs/fleet-service.md.", file=sys.stderr)
        return 1
    print("Đã bật dịch vụ sct-fleet…")
    return wait_for_fleet(state_dir, saved_at, robot_code, sleep, clock)


def main(input_fn: Callable[[str], str] = input, password_fn: Callable[[str], str] = getpass.getpass,
         home: Path | None = None, environment: dict[str, str] | None = None,
         runner: Callable = subprocess.run, service_runner: Callable = subprocess.run,
         sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.monotonic) -> int:
    home = home or Path.home()
    environment = os.environ.copy() if environment is None else environment
    url = input_fn(f"Fleet Sync URL [{DEFAULT_URL}]: ").strip() or DEFAULT_URL
    robot_code = input_fn("RobotCode: ").strip()
    map_key = input_fn("Configured MapKey: ").strip()
    frame_id = input_fn("Configured FrameId [map]: ").strip() or "map"
    map_package_path, map_package_sha256 = ask_map_package(input_fn, home)
    credential = password_fn("Robot credential (input hidden): ").strip()
    if not ROBOT_CODE.fullmatch(robot_code):
        print("RobotCode must start with an ASCII letter or digit and use only letters, digits, dot, underscore or hyphen (max 100).", file=sys.stderr)
        return 2
    if not map_key or len(map_key) > 100 or not frame_id or len(frame_id) > 100:
        print("MapKey and FrameId must each contain 1 to 100 characters.", file=sys.stderr)
        return 2
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", credential, re.ASCII):
        print("Credential must be the 43-character Fleet Sync token.", file=sys.stderr)
        return 2

    try:
        url = _load_probe_module().validate_url(url)
    except (ValueError, RuntimeError) as error:
        print(str(error), file=sys.stderr)
        return 2

    config_dir = home / ".config" / "campustour"
    env_path = config_dir / "fleet-sync.env"
    credential_path = config_dir / f"{robot_code}.credential"
    overwrite = False
    if env_path.exists() or credential_path.exists():
        if input_fn("Setup exists. Type OVERWRITE to replace it: ").strip() != "OVERWRITE":
            print("Existing setup retained.")
            return 2
        overwrite = True
    # Seconds, as fleet-service.json writes them: a sync line from before this save says nothing about it.
    saved_at = dt.datetime.now().replace(microsecond=0)
    try:
        env_path, _ = save_configuration(home, url, robot_code, map_key, frame_id, credential, overwrite,
                                         map_package_path=map_package_path, map_package_sha256=map_package_sha256)
    except OSError:
        print("Could not save private Fleet Sync configuration; check filesystem permissions.", file=sys.stderr)
        return 1
    print(f"Saved Fleet Sync configuration to {env_path}; credential is stored separately.")
    action = input_fn("Run one Fleet Sync probe now? [y/N]: ").strip().lower()
    if action != "y":
        return report_fleet(input_fn, home, environment, robot_code, saved_at, service_runner, sleep, clock)
    return run_probe(env_path, environment, runner, input_fn)


if __name__ == "__main__":
    sys.exit(main())
