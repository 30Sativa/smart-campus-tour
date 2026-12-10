import json
import math
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from fleet_bridge.http_client import HttpResponse
from fleet_bridge.path_cdr import decode_path_xy
from fleet_bridge.planned_path import PlannedPathPacing, PlannedPathTracker, follows_path, thin_path
from fleet_bridge.protocol import build_report, serialize_report
from fleet_bridge.worker import ReportState, WorkerConfig
from test_path_cdr import FIXTURE, FIXTURE_POINTS, encode_path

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

    def test_a_serialized_plan_is_reported_like_a_decoded_one(self):
        received = [NOW, NOW + timedelta(seconds=3)]
        path = PlannedPathTracker('map', 0.1, 50, wall_clock=lambda: received.pop(0))
        path.on_plan_raw(FIXTURE)
        self.assertIsNone(path.current())  # no goal yet; the plan is kept for when it starts

        path.on_goal_status([EXECUTING])
        current = path.current()

        # capturedAt is when the plan arrived, not when a report read it.
        self.assertEqual('2026-12-02T08:00:00.000000Z', current['capturedAt'])
        self.assertEqual([{'x': round(x, 3), 'y': round(y, 3)} for x, y in FIXTURE_POINTS], current['points'])
        self.assertEqual(current, path.current())

    def test_replans_between_two_reads_are_never_decoded(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        with mock.patch('fleet_bridge.planned_path.decode_path_xy', wraps=decode_path_xy) as decode:
            for end in (1.0, 2.0, 3.0):
                path.on_plan_raw(encode_path('map', [('', 0.0, 0.0), ('', end, 0.0)]))
            self.assertEqual({'x': 3.0, 'y': 0.0}, path.current()['points'][-1])
            path.current()
        self.assertEqual(1, decode.call_count)

    def test_an_unreadable_or_foreign_serialized_plan_clears_the_path(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        for raw in (FIXTURE[:-3], encode_path('odom', [('', 0.0, 0.0), ('', 1.0, 0.0)])):
            with self.subTest(size=len(raw)):
                path.on_plan_raw(FIXTURE)
                self.assertIsNotNone(path.current())
                path.on_plan_raw(raw)
                self.assertIsNone(path.current())

    def test_a_serialized_plan_of_an_ended_goal_is_dropped(self):
        path = tracker()
        path.on_goal_status([EXECUTING])
        path.on_plan_raw(FIXTURE)
        path.on_goal_status([SUCCEEDED])
        path.on_goal_status([ACCEPTED])
        self.assertIsNone(path.current())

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


LEG = '3f2c8a51-6d4e-4b7a-9c1d-2e5f8a7b6c90'
OTHER_LEG = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'


def line(*points):
    return [{'x': x, 'y': y} for x, y in points]


def planned(*points):
    return {'capturedAt': '2026-12-02T08:00:00.000000Z', 'points': line(*points)}


class FollowsPathTests(unittest.TestCase):
    def test_a_replan_from_further_along_the_same_line_follows_it(self):
        held = line((0, 0), (2, 0), (2, 2))

        self.assertTrue(follows_path(held, line((1.2, 0.03), (2, 0), (2, 2)), 0.1))
        self.assertTrue(follows_path(held, line((2, 0.5), (2, 1.5), (2, 2)), 0.1))

    def test_a_detour_or_another_goal_does_not(self):
        held = line((0, 0), (2, 0), (2, 2))

        self.assertFalse(follows_path(held, line((1, 0), (1.5, 0.6), (2, 2)), 0.1))
        self.assertFalse(follows_path(held, line((1, 0), (2, 0), (2, 1.5)), 0.1))


class PlannedPathPacingTests(unittest.TestCase):
    def test_leaves_out_a_held_path_until_the_resend_time(self):
        pacing = PlannedPathPacing(2.0, 0.1)
        first = planned((0, 0), (2, 0), (2, 2))
        self.assertTrue(pacing.include('NAVIGATING', LEG, first, 10.0))
        pacing.acknowledged('NAVIGATING', LEG, first, 10.0)

        replan = planned((0.5, 0), (2, 0), (2, 2))
        self.assertFalse(pacing.include('NAVIGATING', LEG, replan, 10.5))
        pacing.acknowledged('NAVIGATING', LEG, None, 10.5)
        self.assertFalse(pacing.include('NAVIGATING', LEG, replan, 11.9))
        self.assertTrue(pacing.include('NAVIGATING', LEG, replan, 12.0))

    def test_sends_a_changed_path_another_leg_or_anything_not_navigating(self):
        pacing = PlannedPathPacing(2.0, 0.1)
        first = planned((0, 0), (2, 0), (2, 2))
        pacing.acknowledged('NAVIGATING', LEG, first, 10.0)

        self.assertTrue(pacing.include('NAVIGATING', LEG, planned((1, 0), (1.5, 0.6), (2, 2)), 10.5))
        self.assertTrue(pacing.include('NAVIGATING', OTHER_LEG, first, 10.5))
        self.assertTrue(pacing.include('UNKNOWN', LEG, first, 10.5))
        self.assertFalse(pacing.include('NAVIGATING', LEG, None, 10.5))

    def test_forgets_the_held_path_when_the_backend_would_drop_it(self):
        first = planned((0, 0), (2, 0), (2, 2))
        for status, leg in (('ARRIVED', LEG), ('NAVIGATING', OTHER_LEG)):
            pacing = PlannedPathPacing(2.0, 0.1)
            pacing.acknowledged('NAVIGATING', LEG, first, 10.0)
            pacing.acknowledged(status, leg, None, 10.5)
            self.assertTrue(pacing.include('NAVIGATING', LEG, first, 11.0))

        pacing = PlannedPathPacing(2.0, 0.1)
        pacing.acknowledged('NAVIGATING', LEG, first, 10.0)
        pacing.forget()
        self.assertTrue(pacing.include('NAVIGATING', LEG, first, 10.5))

    def test_resend_zero_sends_the_path_with_every_report(self):
        pacing = PlannedPathPacing(0.0, 0.1)
        first = planned((0, 0), (2, 0))
        pacing.acknowledged('NAVIGATING', LEG, first, 10.0)

        self.assertTrue(pacing.include('NAVIGATING', LEG, first, 10.1))
        with self.assertRaises(ValueError):
            PlannedPathPacing(-1.0, 0.1)


def report_state(resend_sec=2.0):
    return ReportState(WorkerConfig('robot_01', 'campus-v1', 'map', planned_path_resend_sec=resend_sec), STREAM_ID)


def navigating(path):
    return {'status': 'NAVIGATING', 'leg_id': LEG, 'planned_path': path}


ACK = HttpResponse(200, {'success': True, 'data': {'accepted': True, 'duplicate': False, 'commands': []}})


class ReportStatePacingTests(unittest.TestCase):
    def test_a_report_leaves_out_the_path_only_after_the_backend_acknowledged_it(self):
        state = report_state()
        path = planned((0, 0), (2, 0), (2, 2))

        first = json.loads(state.prepare(navigating(path), NOW, 10.0))
        self.assertIn('plannedPath', first)
        # Not acknowledged yet: the retry is the same body, path included.
        self.assertEqual(first, json.loads(state.prepare(navigating(path), NOW, 10.5)))
        state.handle_response(ACK, 10.5)

        second = json.loads(state.prepare(navigating(planned((0.5, 0), (2, 0), (2, 2))), NOW, 10.6))
        self.assertNotIn('plannedPath', second)
        state.handle_response(ACK, 10.7)
        third = json.loads(state.prepare(navigating(path), NOW, 12.1))
        self.assertIn('plannedPath', third)

    def test_a_new_stream_sends_the_path_again(self):
        state = report_state()
        path = planned((0, 0), (2, 0))
        state.prepare(navigating(path), NOW, 10.0)
        state.handle_response(ACK, 10.1)

        state._rotate_stream('test')

        self.assertIn('plannedPath', json.loads(state.prepare(navigating(path), NOW, 10.2)))

    def test_without_resend_every_report_carries_the_path(self):
        state = report_state(resend_sec=0.0)
        path = planned((0, 0), (2, 0))
        state.prepare(navigating(path), NOW, 10.0)
        state.handle_response(ACK, 10.1)

        self.assertIn('plannedPath', json.loads(state.prepare(navigating(path), NOW, 10.2)))


if __name__ == '__main__':
    unittest.main()
