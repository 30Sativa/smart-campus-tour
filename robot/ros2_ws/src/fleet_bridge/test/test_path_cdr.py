import struct
import unittest
from pathlib import Path

from fleet_bridge.path_cdr import decode_path_xy

# A nav_msgs/Path serialized by rclpy.serialization.serialize_message on the miniPC (ROS 2 Humble, Fast DDS):
# header frame "map", three poses with an empty frame_id. The reader was also checked there against rclpy for
# frame_ids of 0..10 bytes and 0..130 poses (06/12/2026).
FIXTURE = bytes.fromhex((Path(__file__).resolve().parent / 'fixtures/plan-map-3-poses.cdr.hex').read_text().strip())
FIXTURE_POINTS = [(7.293097207855034, -14.793080720131243), (-29.901970515901933, -2.276328551800475),
                  (9.780433183948546, -37.30193405670563)]


def encode_path(frame_id, poses, order='<'):
    """Classic CDR as the rmw writes it; poses are (frame_id, x, y)."""
    out = bytearray(b'\x00\x01\x00\x00' if order == '<' else b'\x00\x00\x00\x00')

    def align(size):
        out.extend(b'\x00' * (-(len(out) - 4) % size))

    def string(text):
        data = text.encode() + b'\x00'
        align(4)
        out.extend(struct.pack(order + 'I', len(data)) + data)

    align(4)
    out.extend(struct.pack(order + 'iI', 1, 2))
    string(frame_id)
    align(4)
    out.extend(struct.pack(order + 'I', len(poses)))
    for pose_frame, x, y in poses:
        align(4)
        out.extend(struct.pack(order + 'iI', 1, 2))
        string(pose_frame)
        align(8)
        out.extend(struct.pack(order + '7d', x, y, 0.0, 0.0, 0.0, 0.0, 1.0))
    return bytes(out)


class DecodePathTests(unittest.TestCase):
    def test_reads_the_frame_and_positions_rclpy_serialized(self):
        self.assertEqual(('map', FIXTURE_POINTS), decode_path_xy(FIXTURE))

    def test_pose_frames_of_any_length_keep_the_doubles_aligned(self):
        poses = [('', 1.5, -2.0), ('m', 3.0, 4.0), ('map', -5.25, 6.0), ('abcdefg', 7.0, 8.5)]
        for frame in ('', 'map', 'odom_frame'):
            with self.subTest(frame=frame):
                self.assertEqual((frame, [(x, y) for _, x, y in poses]), decode_path_xy(encode_path(frame, poses)))

    def test_big_endian_and_an_empty_plan(self):
        self.assertEqual(('map', [(1.0, 2.0)]), decode_path_xy(encode_path('map', [('', 1.0, 2.0)], order='>')))
        self.assertEqual(('map', []), decode_path_xy(encode_path('map', [])))

    def test_a_truncated_or_foreign_message_is_refused(self):
        for raw in (FIXTURE[:-1], FIXTURE[:len(FIXTURE) // 2], FIXTURE[:5], b'', b'\x00\x07\x00\x00' + FIXTURE[4:]):
            with self.subTest(size=len(raw)), self.assertRaises(ValueError):
                decode_path_xy(raw)

    def test_a_pose_count_larger_than_the_message_is_refused_before_reading(self):
        raw = bytearray(encode_path('map', [('', 1.0, 2.0)]))
        count_offset = 4 + 8 + 4 + 4  # stamp, frame_id length, "map\0"
        raw[count_offset:count_offset + 4] = struct.pack('<I', 10_000_000)
        with self.assertRaises(ValueError):
            decode_path_xy(bytes(raw))

    def test_a_string_without_its_terminator_is_refused(self):
        raw = bytearray(encode_path('map', []))
        raw[4 + 8 + 4 + 3] = ord('x')
        with self.assertRaises(ValueError):
            decode_path_xy(bytes(raw))


if __name__ == '__main__':
    unittest.main()
