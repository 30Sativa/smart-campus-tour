#!/usr/bin/env python3
"""Save this MiniPC's robot identity for Fleet Sync (URL, RobotCode, key) and optionally run the probe.

The map half of fleet-sync.env (MapKey, FrameId, map ZIP and its SHA256) belongs to "robot map use": an identity is
set up once per MiniPC, a map at first install and at every map change. Each updates only its own lines.
"""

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
# MapKey and FrameId as Fleet Sync accepts them (1 to 100 characters), on one line of the env file.
MAP_VALUE = re.compile(r"[^\x00-\x1f\x7f]{1,100}\Z")
SHA256 = re.compile(r"[0-9a-fA-F]{64}\Z", re.ASCII)
PROBE = Path(__file__).resolve().parents[2] / "backend" / "scripts" / "fleet_sync_probe.py"
FLEET_UNIT = "sct-fleet.service"
FLEET_STATUS = "fleet-service.json"
WAIT_SECONDS = 45
ENV_LINE = re.compile(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)")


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


def write_private(path: Path, content: str) -> None:
    """Write through a temporary file and a rename, mode 0600, so a reader never sees half a file."""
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


def config_dir(home: Path) -> Path:
    return home / ".config" / "campustour"


def env_path_of(home: Path) -> Path:
    return config_dir(home) / "fleet-sync.env"


def read_env(path: Path) -> dict[str, str]:
    """`[export ]KEY=value` lines, unquoted as the shell would; a missing file or an unreadable line gives nothing."""
    values: dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return values
    for line in text.splitlines():
        match = ENV_LINE.fullmatch(line)
        if not match or line.lstrip().startswith("#"):
            continue
        try:
            parsed = shlex.split(match.group(2))
        except ValueError:
            continue
        values[match.group(1)] = parsed[0] if len(parsed) == 1 else ""
    return values


def env_text_with(path: Path, fields: dict[str, str]) -> str:
    """The env file with `fields` set: each replaces its first line in place, later copies go, new ones are appended.

    Every other line (the other half of the setup, comments, hand-written settings) stays as it was.
    """
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        lines = []
    done: set[str] = set()
    out: list[str] = []
    for line in lines:
        match = ENV_LINE.fullmatch(line)
        key = match.group(1) if match and not line.lstrip().startswith("#") else None
        if key in fields:
            if key not in done:
                out.append(f"export {key}={_shell_value(fields[key])}")
                done.add(key)
            continue
        out.append(line)
    out += [f"export {key}={_shell_value(value)}" for key, value in fields.items() if key not in done]
    return "".join(f"{line}\n" for line in out)


def update_env(path: Path, fields: dict[str, str]) -> None:
    write_private(path, env_text_with(path, fields))


def has_map(values: dict[str, str]) -> bool:
    """The bridge cannot start without a MapKey and a FrameId (FLEET_ENV_KEYS in robot/scripts/robot)."""
    return bool(values.get("FLEET_ROBOT_MAP_KEY") and values.get("FLEET_ROBOT_FRAME_ID"))


def has_identity(values: dict[str, str]) -> bool:
    credential = values.get("FLEET_ROBOT_CREDENTIAL_FILE")
    return bool(values.get("FLEET_ROBOT_CODE") and credential and Path(os.path.expanduser(credential)).is_file())


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def save_identity(home: Path, url: str, robot_code: str, credential: str) -> tuple[Path, Path]:
    """Write the key file, then the three identity lines of fleet-sync.env; the map lines stay."""
    env_path = env_path_of(home)
    credential_path = config_dir(home) / f"{robot_code}.credential"
    write_private(credential_path, credential + "\n")
    update_env(env_path, {"FLEET_SYNC_URL": url, "FLEET_ROBOT_CODE": robot_code,
                          "FLEET_ROBOT_CREDENTIAL_FILE": str(credential_path)})
    return env_path, credential_path


def run_probe(env_path: Path, environment: dict[str, str], runner: Callable = subprocess.run,
              confirm_fn: Callable[[str], str] = input) -> int:
    probe_environment = environment.copy()
    values = read_env(env_path)
    if not values:
        raise ValueError("Saved setup configuration is invalid.")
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
    credential = password_fn("Robot credential (input hidden): ").strip()
    if not ROBOT_CODE.fullmatch(robot_code):
        print("RobotCode must start with an ASCII letter or digit and use only letters, digits, dot, underscore or hyphen (max 100).", file=sys.stderr)
        return 2
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", credential, re.ASCII):
        print("Credential must be the 43-character Fleet Sync token.", file=sys.stderr)
        return 2

    try:
        url = _load_probe_module().validate_url(url)
    except (ValueError, RuntimeError) as error:
        print(str(error), file=sys.stderr)
        return 2

    env_path = env_path_of(home)
    credential_path = config_dir(home) / f"{robot_code}.credential"
    existing = read_env(env_path)
    # Only a change of identity asks: another RobotCode, or a key file this would replace.
    if (existing.get("FLEET_ROBOT_CODE") and existing["FLEET_ROBOT_CODE"] != robot_code) or credential_path.exists():
        if input_fn("Setup exists. Type OVERWRITE to replace it: ").strip() != "OVERWRITE":
            print("Existing setup retained.")
            return 2
    # Seconds, as fleet-service.json writes them: a sync line from before this save says nothing about it.
    saved_at = dt.datetime.now().replace(microsecond=0)
    try:
        env_path, _ = save_identity(home, url, robot_code, credential)
    except OSError:
        print("Could not save private Fleet Sync configuration; check filesystem permissions.", file=sys.stderr)
        return 1
    if not has_map(read_env(env_path)):
        # ADR-0090: identity alone is enough; sct-fleet will self-load the assigned map from the web.
        print("Đã lưu danh tính. Dịch vụ sct-fleet sẽ tự tải và nạp bản đồ sau khi bạn gán trên web.")
        return 0
    print(f"Saved the robot identity to {env_path}; the credential is stored separately and the map lines are unchanged.")
    action = input_fn("Run one Fleet Sync probe now? [y/N]: ").strip().lower()
    if action != "y":
        return report_fleet(input_fn, home, environment, robot_code, saved_at, service_runner, sleep, clock)
    return run_probe(env_path, environment, runner, input_fn)


if __name__ == "__main__":
    sys.exit(main())
