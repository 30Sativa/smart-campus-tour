"""Executor load of the ROS adapters, tested offline: ROS packages are replaced by stubs while a module is imported.

rclpy's Humble executor rebuilds its wait set on every wake-up, so the bridge must not poll from a timer and must not
add a waitable per subscription (CPU on the J5005, 25/11/2026).
"""

import importlib
import sys
import threading
import types
import unittest
from unittest import mock


class _StubType(type):
    def __getattr__(cls, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return cls


class _Stub(metaclass=_StubType):
    """Any ROS type: construction records its arguments, any class attribute is the class itself."""

    def __init__(self, *args, **kwargs):
        self.args = args
        self.kwargs = kwargs


class _StubModule(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(name)
        value = type(name, (_Stub,), {})
        setattr(self, name, value)
        return value


ROS_MODULES = (
    'rclpy', 'rclpy.action', 'rclpy.duration', 'rclpy.executors', 'rclpy.qos', 'rclpy.qos_event', 'tf2_ros',
    'action_msgs', 'action_msgs.msg', 'geometry_msgs', 'geometry_msgs.msg', 'nav_msgs', 'nav_msgs.msg',
    'nav2_msgs', 'nav2_msgs.action', 'rcl_interfaces', 'rcl_interfaces.srv', 'std_msgs', 'std_msgs.msg',
    'unique_identifier_msgs', 'unique_identifier_msgs.msg',
)


class FakeNode:
    def __init__(self, *args, **kwargs):
        self.subscriptions = []
        self.timers = []
        self.guards = []

    def create_subscription(self, msg_type, topic, callback, qos_profile, **kwargs):
        self.subscriptions.append((msg_type, topic, kwargs))
        return types.SimpleNamespace(topic_name=topic)

    def create_timer(self, period_sec, callback):
        self.timers.append((period_sec, callback))

    def create_client(self, *args, **kwargs):
        return mock.Mock()

    def create_guard_condition(self, callback):
        guard = FakeGuard(callback)
        self.guards.append(guard)
        return guard


class FakeGuard:
    def __init__(self, callback):
        self.callback = callback
        self.triggered = 0

    def trigger(self):
        self.triggered += 1


def import_with_stubs(module_name):
    """Import a fleet_bridge module against stub ROS packages; call inside `mock.patch.dict(sys.modules)`."""
    for name in ROS_MODULES:
        sys.modules[name] = _StubModule(name)
    sys.modules['rclpy.node'] = types.SimpleNamespace(Node=FakeNode)
    sys.modules.pop(module_name, None)
    return importlib.import_module(module_name)


class Nav2NavigatorWakeupTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.nav2 = import_with_stubs('fleet_bridge.nav2')
        self.node = FakeNode()
        self.navigator = self.nav2.Nav2Navigator(self.node)

    def test_no_polling_timer(self):
        self.assertEqual([], self.node.timers)
        self.assertEqual(1, len(self.node.guards))

    def test_work_queued_from_another_thread_runs_only_when_the_executor_drains_it(self):
        worker = threading.Thread(target=self.navigator.cancel)
        worker.start()
        worker.join()
        guard = self.node.guards[0]
        # Queued and the executor woken, but nothing ran on the caller's thread.
        self.assertEqual(1, guard.triggered)
        self.assertFalse(self.navigator._cancel_pending)
        guard.callback()
        self.assertTrue(self.navigator._cancel_pending)

    def test_one_wake_drains_everything_queued(self):
        refusals = []
        self.navigator._prepare = lambda done: done('REFUSED')
        for _ in range(3):
            self.navigator.send_goal(1.0, 2.0, 0.0, 'map', lambda ok, reason: refusals.append(reason), None)
        guard = self.node.guards[0]
        self.assertEqual(3, guard.triggered)
        guard.callback()
        self.assertEqual(['REFUSED'] * 3, refusals)
        guard.callback()  # A wake with nothing queued is harmless.
        self.assertEqual(3, len(refusals))


class SubscriptionEventsTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.module = import_with_stubs('fleet_bridge.node')
        # Only the override is under test: skip the parameter-driven constructor.
        self.node = self.module.FleetBridgeNode.__new__(self.module.FleetBridgeNode)
        FakeNode.__init__(self.node)

    def test_default_incompatible_qos_handler_is_not_created(self):
        self.node.create_subscription('Odometry', 'wheel/odom', print, 10, raw=True)
        _, topic, kwargs = self.node.subscriptions[0]
        self.assertEqual('wheel/odom', topic)
        self.assertTrue(kwargs['raw'])
        events = kwargs['event_callbacks']
        self.assertIsInstance(events, sys.modules['rclpy.qos_event'].SubscriptionEventCallbacks)
        self.assertEqual({'use_default_callbacks': False}, events.kwargs)

    def test_explicit_event_callbacks_are_kept(self):
        explicit = object()
        self.node.create_subscription('TFMessage', 'tf', print, 10, event_callbacks=explicit, callback_group=None)
        _, _, kwargs = self.node.subscriptions[0]
        self.assertIs(explicit, kwargs['event_callbacks'])
        self.assertIn('callback_group', kwargs)


class SideNodeTest(unittest.TestCase):
    """/tf and the diagnostics' sensor rates (~140 messages/s on the robot) must not wake the bridge's executor:
    in a replay of the robot's bag the bridge took 45 % of a core, /tf alone 18 % (3/12/2026)."""

    def setUp(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.module = import_with_stubs('fleet_bridge.node')
        self.module.SingleThreadedExecutor = mock.MagicMock

    def test_tf_and_the_sensor_rates_subscribe_on_the_side_node(self):
        import inspect
        source = inspect.getsource(self.module.FleetBridgeNode)
        self.assertIn('TransformListener(self._tf_buffer, self._side.node, spin_thread=False)', source)
        self.assertIn('RosSensorObserver(self._side.node,', source)
        self.assertIn('ReadinessMonitor(self, limits, sources, odometry_node=self._side.node)', source)
        self.assertNotIn('TransformListener(self._tf_buffer, self,', source)

    def test_side_subscriptions_skip_the_default_qos_handler_too(self):
        side = self.module.SideNode('/robot_01')
        side.node.create_subscription('TFMessage', '/tf', print, 100)
        _, topic, kwargs = side.node.subscriptions[0]
        self.assertEqual('/tf', topic)
        self.assertEqual({'use_default_callbacks': False}, kwargs['event_callbacks'].kwargs)

    def test_side_node_spins_on_its_own_thread_and_stops_cleanly(self):
        side = self.module.SideNode('/robot_01')
        calls = []
        side.executor = types.SimpleNamespace(spin=lambda: calls.append(('spin', threading.current_thread().name)),
                                              shutdown=lambda: calls.append('shutdown'),
                                              remove_node=lambda node: calls.append('remove_node'))
        side.node.destroy_node = lambda: calls.append('destroy_node')
        side.start()
        side.thread.join(timeout=2.0)
        side.stop()
        self.assertEqual([('spin', 'fleet_bridge_side'), 'shutdown', 'remove_node', 'destroy_node'], calls)


class ReadinessOdometryTest(unittest.TestCase):
    def test_odometry_is_subscribed_raw_because_only_its_arrival_time_is_used(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        readiness_ros = import_with_stubs('fleet_bridge.readiness_ros')
        from fleet_bridge.readiness import ReadinessLimits

        node = FakeNode()
        monitor = readiness_ros.ReadinessMonitor(node, ReadinessLimits(), readiness_ros.ReadinessSources())
        odometry = [kwargs for _, topic, kwargs in node.subscriptions if topic == 'wheel/odom']
        self.assertEqual([{'raw': True}], odometry)
        monitor._on_odom(b'serialized')
        self.assertIsNotNone(monitor._odom_time)

    def test_odometry_goes_on_the_side_node_when_given(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        readiness_ros = import_with_stubs('fleet_bridge.readiness_ros')
        from fleet_bridge.readiness import ReadinessLimits

        node, side = FakeNode(), FakeNode()
        readiness_ros.ReadinessMonitor(node, ReadinessLimits(), readiness_ros.ReadinessSources(), odometry_node=side)
        self.assertEqual(['wheel/odom'], [topic for _, topic, _ in side.subscriptions])
        self.assertNotIn('wheel/odom', [topic for _, topic, _ in node.subscriptions])


class PlannedPathSubscriptionTest(unittest.TestCase):
    def test_reads_the_latched_goal_status_and_the_plan_into_the_tracker(self):
        patcher = mock.patch.dict(sys.modules)
        patcher.start()
        self.addCleanup(patcher.stop)
        planned_path_ros = import_with_stubs('fleet_bridge.planned_path_ros')
        from fleet_bridge.planned_path import PlannedPathTracker

        callbacks = {}

        class RecordingNode(FakeNode):
            def create_subscription(self, msg_type, topic, callback, qos_profile, **kwargs):
                callbacks[topic] = (callback, qos_profile)
                return super().create_subscription(msg_type, topic, callback, qos_profile, **kwargs)

        tracker = PlannedPathTracker('map', 0.1, 50)
        planned_path_ros.subscribe_planned_path(RecordingNode(), tracker, 'plan', 'navigate_to_pose')

        self.assertEqual({'navigate_to_pose/_action/status', 'plan'}, set(callbacks))
        on_status, status_qos = callbacks['navigate_to_pose/_action/status']
        # Stub enums cannot tell TRANSIENT_LOCAL apart; only the explicit QoS profile with a durability is checked.
        self.assertEqual({'depth', 'reliability', 'durability'}, set(status_qos.kwargs))
        on_plan, _ = callbacks['plan']

        def pose(x, y):
            return types.SimpleNamespace(pose=types.SimpleNamespace(position=types.SimpleNamespace(x=x, y=y)))

        on_status(types.SimpleNamespace(status_list=[types.SimpleNamespace(status=2)]))
        on_plan(types.SimpleNamespace(header=types.SimpleNamespace(frame_id='map'), poses=[pose(0, 0), pose(1, 2)]))
        self.assertEqual([{'x': 0.0, 'y': 0.0}, {'x': 1.0, 'y': 2.0}], tracker.current()['points'])

        on_status(types.SimpleNamespace(status_list=[types.SimpleNamespace(status=4)]))
        self.assertIsNone(tracker.current())


if __name__ == '__main__':
    unittest.main()
