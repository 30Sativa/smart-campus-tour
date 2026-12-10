"""rclpy-free reader of a serialized nav_msgs/Path: only the frame and the (x, y) of each pose.

Deserializing a Path through rclpy builds a Python PoseStamped, Header, Pose, Point and Quaternion for every pose
(about 130 per Nav2 plan); on the J5005 that was the largest cost of the bridge's executor thread while a goal was
active (profile of 06/12/2026). The bridge keeps the serialized plan and reads only what Fleet Sync reports.

Layout: classic CDR (XCDR1) as ROS 2 Humble's rmw implementations write it — a 4-byte encapsulation header, then
the fields with each primitive aligned to its own size, counted from the end of the encapsulation header.
"""

from __future__ import annotations

import struct

# Encapsulation identifiers of plain CDR: big and little endian.
_BYTE_ORDER = {b'\x00\x00': '>', b'\x00\x01': '<'}
_ENCAPSULATION_SIZE = 4
# Smallest PoseStamped: stamp (8) + frame_id length (4) + its NUL (1) + pose (7 doubles), before any padding.
_MIN_POSE_SIZE = 8 + 4 + 1 + 56
_POSE_TAIL = 5 * 8  # position.z and the orientation quaternion, not read


def decode_path_xy(raw: bytes) -> tuple[str, list[tuple[float, float]]]:
    """The header frame_id and every pose's position (x, y); ValueError when `raw` is not a whole Path."""
    data = memoryview(raw)
    order = _BYTE_ORDER.get(bytes(data[:2]))
    if order is None or len(data) < _ENCAPSULATION_SIZE:
        raise ValueError('not a plain CDR message')
    reader = _Reader(data, order)
    try:
        reader.skip(8, align=4)  # header.stamp: sec, nanosec
        frame_id = reader.string()
        count = reader.uint32()
        if count * _MIN_POSE_SIZE > reader.remaining():
            raise ValueError('pose count larger than the message')
        points = []
        for _ in range(count):
            reader.skip(8, align=4)  # pose header stamp
            reader.skip_string()  # pose header frame_id
            points.append(reader.two_doubles())
            reader.skip(_POSE_TAIL)
    except struct.error as error:
        raise ValueError('truncated Path') from error
    return frame_id, points


class _Reader:
    def __init__(self, data: memoryview, order: str):
        self._data = data
        self._offset = _ENCAPSULATION_SIZE
        self._uint32 = struct.Struct(order + 'I')
        self._xy = struct.Struct(order + '2d')

    def remaining(self) -> int:
        return len(self._data) - self._offset

    def _align(self, size: int) -> None:
        self._offset += -(self._offset - _ENCAPSULATION_SIZE) % size

    def skip(self, size: int, align: int = 1) -> None:
        self._align(align)
        self._offset += size
        if self._offset > len(self._data):
            raise ValueError('truncated Path')

    def uint32(self) -> int:
        self._align(4)
        (value,) = self._uint32.unpack_from(self._data, self._offset)
        self._offset += 4
        return value

    def _string_bounds(self) -> tuple[int, int]:
        length = self.uint32()  # includes the terminating NUL
        start, end = self._offset, self._offset + length
        if length == 0 or end > len(self._data) or self._data[end - 1] != 0:
            raise ValueError('malformed string in Path')
        self._offset = end
        return start, end - 1

    def string(self) -> str:
        start, end = self._string_bounds()
        try:
            return bytes(self._data[start:end]).decode('utf-8')
        except UnicodeDecodeError as error:
            raise ValueError('frame_id is not UTF-8') from error

    def skip_string(self) -> None:
        self._string_bounds()

    def two_doubles(self) -> tuple[float, float]:
        self._align(8)
        x, y = self._xy.unpack_from(self._data, self._offset)
        self._offset += 16
        return x, y
