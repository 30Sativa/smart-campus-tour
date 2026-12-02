import json
import math
import unittest
from datetime import datetime, timezone

from fleet_bridge.planned_path import PlannedPathTracker, thin_path
from fleet_bridge.protocol import build_report, serialize_report

NOW = datetime(2026, 12, 2, 8, 0, 0, tzinfo=timezone.utc)
STREAM_ID = '90eb5a67-dfea-48b0-aea1-ef3ed6d98695'
ACCEPTED, EXECUTING, CANCELING, SUCCEEDED, CANCELED, ABORTED = 1, 2, 3, 4, 5, 6


def straight(count, step=0.05):
    return [(index * step, 0.0) for index in range(count)]


def tracker(min_spacing=0.1, max_points=50):
    return PlannedPathTracker('map', min_spacing, max_points, wall_clock=lambda: NOW)


class ThinPathTests(unittest.TestCase):
    def test_keeps_both_ends_and_drops_points_closer_than_the_spacing(self):
        thinned = thin_path(straight(41), 0.1, 50)  # 0 .. 2 m every 5 cm

        self.assertEqual((0.0, 0.0), thinned[0])
        self.assertEqual((2.0, 0.0), thinned[-1])
        gaps = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(thinned, thinned[1:])]
        self.assertTrue(all(gap >= 0.1 - 1e-9 for gap in gaps), gaps)

    def test_samples_evenly_down_to_the_point_limit(self):
        thinned = thin_path(straight(1000, 0.2), 0.1, 50)

        self.assertEqual(50, len(thinned))
        self.assertEqual((0.0, 0.0), thinned[0])
        self.assertAlmostEqual(999 * 0.2, thinned[-1][0])

    def test_a_corner_survives_thinning(self):
        corner = [(x * 0.05, 0.0) for x in range(21)] + [(1.0, y * 0.05) for y in range(1, 21)]

        thinned = thin_path(corner, 0.1, 50)

        self.assertIn((1.0, 0.0), thinned)
        self.assertEqual((1.0, 1.0), thinned[-1])

    def test_the_goal_end_is_kept_exactly_without_a_stub_before_it(self):
        thinned = thin_path([(0.0, 0.0), (0.1, 0.0), (0.2, 0.0), (0.23, 0.0)], 0.1, 50)

        self.assertEqual([(0.0, 0.0), (0.1, 0.0), (0.23, 0.0)], thinned)

    def test_a_plan_with_a_bad_coordinate_or_one_point_is_dropped(self):
        self.assertIsNone(thin_path([(0.0, 0.0)], 0.1, 50))
        self.assertIsNone(thin_path([(0.0, 0.0), (math.nan, 1.0), (2.0, 0.0)], 0.1, 50))
        self.assertIsNone(thin_path([(0.0, 0.0), (20_000.0, 1.0)], 0.1, 50))


class PlannedPathTrackerTests(unittest.TestCase):
    def test_reports_the_plan_only_while_a_goal_is_active(self):
        path = tracker()
        path.on_plan('map', straight(21))
        self.assertIsNone(path.current())

        path.on_goal_status([SUCCEEDED, EXECUTING])
        current = path.current()

        self.assertEqual('2026-12-02T08:00:00.000000Z', current['capturedAt'])
        self.assertEqual({'x': 0.0, 'y': 0.0}, current['points'][0])
        self.assertEqual({'x': 1.0, 'y': 0.0}, current['points'][-1])

    def test_the_path_is_dropped_when_the_goal_ends(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        path.on_plan('map', straight(21))

        path.on_goal_status([SUCCEEDED])
        path.on_goal_status([ACCEPTED])

        # A new goal never shows the previous goal's path; it waits for its own plan.
        self.assertIsNone(path.current())
        path.on_plan('map', [(5.0, 5.0), (6.0, 5.0)])
        self.assertEqual({'x': 6.0, 'y': 5.0}, path.current()['points'][-1])

    def test_canceling_still_counts_as_active_and_aborted_does_not(self):
        path = tracker()
        path.on_goal_status([CANCELING])
        path.on_plan('map', straight(5))
        self.assertIsNotNone(path.current())

        path.on_goal_status([ABORTED, CANCELED])
        self.assertIsNone(path.current())

    def test_a_replan_replaces_the_path_and_a_plan_in_another_frame_clears_it(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        path.on_plan('map', straight(21))
        path.on_plan('map', [(0.0, 0.0), (0.0, 2.0), (1.0, 2.0)])
        self.assertEqual([{'x': 0.0, 'y': 0.0}, {'x': 0.0, 'y': 2.0}, {'x': 1.0, 'y': 2.0}],
                         path.current()['points'])

        path.on_plan('odom', straight(21))
        self.assertIsNone(path.current())

    def test_points_are_rounded_to_millimetres(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        path.on_plan('map', [(0.123456, -1.98765), (1.0, 1.0)])

        self.assertEqual({'x': 0.123, 'y': -1.988}, path.current()['points'][0])

    def test_rejects_limits_the_backend_would_refuse(self):
        with self.assertRaises(ValueError):
            PlannedPathTracker('map', 0.1, 101)
        with self.assertRaises(ValueError):
            PlannedPathTracker('map', 0.1, 1)


class PlannedPathReportTests(unittest.TestCase):
    def test_report_carries_the_path_only_when_there_is_one(self):
        without = build_report('robot_01', STREAM_ID, 1, NOW, 'campus-v1', 'map', None, 'UNKNOWN')
        self.assertNotIn('plannedPath', without)

        planned = {'capturedAt': '2026-12-02T08:00:00.000000Z', 'points': [{'x': 0.0, 'y': 0.0}, {'x': 1.0, 'y': 0.5}]}
        report = build_report('robot_01', STREAM_ID, 2, NOW, 'campus-v1', 'map', None, 'UNKNOWN',
                              planned_path=planned)

        self.assertEqual(planned, json.loads(serialize_report(report))['plannedPath'])

    def test_fifty_points_fit_well_inside_the_request_limit(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        path.on_plan('map', [(1234.5678 + index * 0.7, -987.6543 + index * 0.3) for index in range(600)])
        report = build_report('robot_01', STREAM_ID, 3, NOW, 'campus-v1', 'map', None, 'UNKNOWN',
                              planned_path=path.current())

        self.assertEqual(50, len(report['plannedPath']['points']))
        self.assertLess(len(serialize_report(report).encode('utf-8')), 4 * 1024)


if __name__ == '__main__':
    unittest.main()
