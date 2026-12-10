#!/usr/bin/env python3
"""Save this MiniPC's robot identity for Fleet Sync: asks only RobotCode and the key (--url changes the server).

No probe: the sct-fleet service connects by itself and reports how it went.

The map half of fleet-sync.env (MapKey, FrameId, map ZIP and its SHA256) belongs to "robot map use": an identity is
set up once per MiniPC, a map at first install and at every map change. Each updates only its own lines.
"""

from __future__ import annotations

import argparse
import datetime as dt
import getpass
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit

DEFAULT_URL = "https://api.fptcampustour.cloud/api/fleet/v1/sync"
ROBOT_CODE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\Z", re.ASCII)
# MapKey and FrameId as Fleet Sync accepts them (1 to 100 characters), on one line of the env file.
MAP_VALUE = re.compile(r"[^\x00-\x1f\x7f]{1,100}\Z")
SHA256 = re.compile(r"[0-9a-fA-F]{64}\Z", re.ASCII)
FLEET_UNIT = "sct-fleet.service"
FLEET_STATUS = "fleet-service.json"
WAIT_SECONDS = 45
ENV_LINE = re.compile(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)")


def _shell_value(value: str) -> str:
    return "'" + value.replace("'", "'\"'\"'") + "'"


def validate_url(url: str) -> str:
    """The URL rules of backend/scripts/fleet_sync_probe.py: HTTPS (HTTP only on loopback), no credentials or query."""
    try:
        parts = urlsplit(url)
        hostname = parts.hostname
        _ = parts.port
    except ValueError as error:
        raise ValueError("FLEET_SYNC_URL is not a valid URL.") from error
    is_loopback_http = parts.scheme == "http" and hostname in {"localhost", "127.0.0.1", "::1"}
    if not parts.netloc or hostname is None or parts.username is not None or parts.password is not None:
        raise ValueError("FLEET_SYNC_URL must be an absolute URL without embedded credentials.")
    if parts.scheme != "https" and not is_loopback_http:
        raise ValueError("FLEET_SYNC_URL must use HTTPS; HTTP is allowed only for localhost loopback testing.")
    if parts.query or parts.fragment:
        raise ValueError("FLEET_SYNC_URL must not contain a query or fragment.")
    return url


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
    """Whether fleet-sync.env names a map; without one the bridge waits for LoadMap (ADR-0090)."""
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


def fleet_state_dir(home: Path, environment: dict[str, str]) -> Path:
    """Where robot/scripts/robot keeps fleet-service.json (SCT_ROBOT_STATE, as the launcher reads it)."""
    return Path(environment.get("SCT_ROBOT_STATE") or home / ".local" / "state" / "sct-robot")


def fleet_service_active(runner: Callable) -> bool:
    try:
        result = runner(["systemctl", "--user", "is-active", FLEET_UNIT], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return False
    return (result.stdout or "").strip() == "active"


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
        if fresh and state == "awaiting_map" and "No map configured" in line:
            # Nothing is reported before a map, so the key is proven only once the LoadMap arrives.
            print(f"✓ Dịch vụ sct-fleet đã chạy với {robot_code} và đang chờ lệnh nạp bản đồ. "
                  "Gán bản đồ trên web (bước 3), robot tự nạp.")
            return 0
        if fresh and state == "awaiting_map":
            # A MAP_CONTEXT_MISMATCH answer: the server accepted the key, the MiniPC's map is not the assigned one.
            print(f"✓ Server đã nhận khóa của {robot_code}. MiniPC đang chờ lệnh nạp bản đồ được gán trên web.")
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


def report_fleet(home: Path, environment: dict[str, str], robot_code: str, saved_at: dt.datetime,
                 runner: Callable, sleep: Callable[[float], None], clock: Callable[[], float]) -> int:
    """After saving: the running service reloads the new files by itself and the script says how it went."""
    if not fleet_service_active(runner):
        print("Dịch vụ sct-fleet chưa chạy: chạy robot fleet start rồi xem robot fleet status.")
        return 0
    print("Đã lưu. Dịch vụ sct-fleet sẽ tự nạp cấu hình mới…")
    return wait_for_fleet(fleet_state_dir(home, environment), saved_at, robot_code, sleep, clock)


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Save this MiniPC's robot identity (RobotCode and key) for Fleet Sync.")
    parser.add_argument("--url", default=DEFAULT_URL, help=f"Fleet Sync URL (default {DEFAULT_URL})")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None, input_fn: Callable[[str], str] = input,
         password_fn: Callable[[str], str] = getpass.getpass, home: Path | None = None,
         environment: dict[str, str] | None = None, service_runner: Callable = subprocess.run,
         sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.monotonic) -> int:
    args = parse_args(argv)
    home = home or Path.home()
    environment = os.environ.copy() if environment is None else environment
    try:
        url = validate_url(args.url.strip())
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 2
    robot_code = input_fn("RobotCode: ").strip()
    if not ROBOT_CODE.fullmatch(robot_code):
        print("RobotCode must start with an ASCII letter or digit and use only letters, digits, dot, underscore or hyphen (max 100).", file=sys.stderr)
        return 2
    credential = password_fn("Robot credential (input hidden): ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", credential, re.ASCII):
        print("Credential must be the 43-character Fleet Sync token.", file=sys.stderr)
        return 2

    env_path = env_path_of(home)
    old_code = read_env(env_path).get("FLEET_ROBOT_CODE")
    # Only another robot's identity asks; a new key for the same robot just replaces the old one.
    if old_code and old_code != robot_code:
        print(f"MiniPC này đang mang danh tính robot {old_code}. Lưu {robot_code} sẽ thay danh tính đó.")
        if input_fn(f"Type OVERWRITE to replace {old_code} with {robot_code}: ").strip() != "OVERWRITE":
            print(f"Existing setup retained ({old_code}).")
            return 2
    # Seconds, as fleet-service.json writes them: a sync line from before this save says nothing about it.
    saved_at = dt.datetime.now().replace(microsecond=0)
    try:
        env_path, _ = save_identity(home, url, robot_code, credential)
    except OSError:
        print("Could not save private Fleet Sync configuration; check filesystem permissions.", file=sys.stderr)
        return 1
    if not has_map(read_env(env_path)):
        # ADR-0090: identity alone is enough; sct-fleet starts, waits for LoadMap and self-loads the assigned map.
        print("Đã lưu danh tính. Dịch vụ sct-fleet sẽ tự tải và nạp bản đồ sau khi bạn gán trên web.")
    else:
        print(f"Saved the robot identity to {env_path}; the credential is stored separately and the map lines are unchanged.")
    return report_fleet(home, environment, robot_code, saved_at, service_runner, sleep, clock)


if __name__ == "__main__":
    sys.exit(main())
