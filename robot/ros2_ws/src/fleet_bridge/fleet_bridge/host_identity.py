"""Physical host identity for the Mini PC running fleet_bridge (pure Python, no ROS).

Computes a short stable host fingerprint (`hostId`) from `/etc/machine-id` (with a
fallback to `/var/lib/dbus/machine-id`) and reads the OS hostname (`hostname`).
Missing or unreadable sources degrade gracefully to `None` and never crash the bridge.
"""

from __future__ import annotations

import hashlib
import os
import socket
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MACHINE_ID_PATHS: tuple[Path, ...] = (
    Path('/etc/machine-id'),
    Path('/var/lib/dbus/machine-id'),
)
HOST_ID_HEX_LEN = 8
MAX_HOSTNAME_LEN = 128


@dataclass(frozen=True)
class HostIdentity:
    host_id: str | None = None
    hostname: str | None = None


def read_host_id(
    machine_id_path: str | os.PathLike[str] | Sequence[str | os.PathLike[str]] | None = None,
) -> str | None:
    """Return the first 8 lowercase hex chars of sha256(machine-id.strip()), or None."""
    if machine_id_path is None:
        candidates = DEFAULT_MACHINE_ID_PATHS
    elif isinstance(machine_id_path, (str, os.PathLike)):
        candidates = (Path(machine_id_path),)
    else:
        candidates = tuple(Path(path) for path in machine_id_path)

    for candidate in candidates:
        try:
            machine_id = candidate.read_text(encoding='utf-8').strip()
        except (OSError, UnicodeDecodeError):
            continue
        if machine_id:
            return hashlib.sha256(machine_id.encode('utf-8')).hexdigest()[:HOST_ID_HEX_LEN]
    return None


def read_hostname(hostname_fn: Callable[[], str] = socket.gethostname) -> str | None:
    """Return the stripped OS hostname (truncated to 128 chars), or None if unavailable."""
    try:
        raw = hostname_fn()
    except OSError:
        return None
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    return cleaned[:MAX_HOSTNAME_LEN]


def read_host_identity(
    machine_id_path: str | os.PathLike[str] | Sequence[str | os.PathLike[str]] | None = None,
    hostname_fn: Callable[[], str] = socket.gethostname,
) -> HostIdentity:
    """Read both `host_id` and `hostname`, returning `None` for any unavailable field."""
    return HostIdentity(
        host_id=read_host_id(machine_id_path),
        hostname=read_hostname(hostname_fn),
    )
