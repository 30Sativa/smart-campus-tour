"""stopkey.py without ROS: the real main() against a stub graph, so the gate covers it on any machine.

test_ops.py runs the same script against real ROS services.
"""
import contextlib
import importlib.util
import io
import os
import sys
import threading
import time
import types
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))


class Graph:
    """mode_manager (always there) and, when `nav2` is set, Nav2's cancel service."""

    def __init__(self, nav2):
        self.nav2 = nav2
        self.closed = False
        self.calls = []
        self.stopped = False
        self.subscribers = {}

    def ready(self, topic):
        if self.closed:
            raise SystemExit      # ends a stopkey thread that would wait for ever
        return self.nav2 if 'cancel_goal' in topic else True

    def answer(self, topic, request):
        if 'cancel_goal' in topic:
            self.calls.append('cancel')
        else:
            self.calls.append(f'estop {request.data}')
            self.stopped = request.data
            self.subscribers['/robot_01/emergency_stop_state'](types.SimpleNamespace(data=request.data))
        return types.SimpleNamespace(success=True)

    def publish_cmd_vel(self):
        """mode_manager's 20 Hz output: zero while the software stop is held."""
        while not self.closed:
            x = 0.0 if self.stopped else 0.1
            twist = types.SimpleNamespace(linear=types.SimpleNamespace(x=x, y=0.0), angular=types.SimpleNamespace(z=0.0))
            callback = self.subscribers.get('/robot_01/cmd_vel')
            if callback is not None:
                callback(twist)
            time.sleep(0.05)


class Client:
    def __init__(self, graph, topic):
        self.graph, self.topic = graph, topic

    def service_is_ready(self):
        return self.graph.ready(self.topic)

    def wait_for_service(self, timeout_sec=None):
        deadline = time.monotonic() + timeout_sec
        while not self.graph.ready(self.topic):
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.01)
        return True

    def call_async(self, request):
        reply = self.graph.answer(self.topic, request)
        return types.SimpleNamespace(done=lambda: True, result=lambda: reply)


def stub_ros(graph):
    class Request:
        def __init__(self, **fields):
            self.__dict__.update(fields)

    class Executor:
        def add_node(self, node):
            pass

        def spin(self):
            pass

        def shutdown(self, timeout_sec=None):
            pass

    service = types.SimpleNamespace(Request=Request)
    node = types.SimpleNamespace(
        create_client=lambda _type, topic: Client(graph, topic),
        create_subscription=lambda _type, topic, callback, _qos: graph.subscribers.__setitem__(topic, callback),
        destroy_node=lambda: None)
    policies = types.SimpleNamespace(RELIABLE=1, TRANSIENT_LOCAL=1)
    contents = {
        'rclpy': dict(init=lambda: None, shutdown=lambda: None, create_node=lambda _name: node),
        'rclpy.executors': dict(SingleThreadedExecutor=Executor),
        'rclpy.qos': dict(DurabilityPolicy=policies, ReliabilityPolicy=policies, QoSProfile=lambda **_kwargs: None),
        'action_msgs': {}, 'action_msgs.srv': dict(CancelGoal=service),
        'geometry_msgs': {}, 'geometry_msgs.msg': dict(Twist=object),
        'std_msgs': {}, 'std_msgs.msg': dict(Bool=object),
        'std_srvs': {}, 'std_srvs.srv': dict(SetBool=service),
    }
    modules = {}
    for name, fields in contents.items():
        modules[name] = types.ModuleType(name)
        modules[name].__dict__.update(fields)
    return modules


class Keyboard:
    """stdin: each entry is a line, or a function run before the next line is given."""

    def __init__(self, *entries):
        self.entries = list(entries)

    def readline(self):
        while self.entries:
            entry = self.entries.pop(0)
            if isinstance(entry, str):
                return entry
            entry()
        return ''


class StopKeyTests(unittest.TestCase):
    def run_key(self, graph, *entries):
        out = io.StringIO()
        with mock.patch.dict(sys.modules, stub_ros(graph)), mock.patch.object(sys, 'stdin', Keyboard(*entries)), \
                contextlib.redirect_stdout(out):
            spec = importlib.util.spec_from_file_location('stopkey_under_test', os.path.join(HERE, 'stopkey.py'))
            stopkey = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(stopkey)
            threading.Thread(target=graph.publish_cmd_vel, daemon=True).start()
            key = threading.Thread(target=stopkey.main, args=(['stopkey.py', '/robot_01'],), daemon=True)
            key.start()
            key.join(6.0)
            finished = not key.is_alive()
            graph.closed = True
            key.join(3.0)
        self.assertTrue(finished, f'the key never got to the keyboard:\n{out.getvalue()}')
        return out.getvalue()

    def test_stops_the_robot_when_nav2_is_not_running(self):
        """robot manual and robot map start mode_manager but no Nav2."""
        graph = Graph(nav2=False)
        out = self.run_key(graph, '\n', 'q\n')
        self.assertEqual(['estop True'], graph.calls)
        self.assertIn('SOFTWARE STOP CONFIRMED', out)
        self.assertNotIn('NOT AVAILABLE', out)

    def test_says_that_no_goal_was_cancelled_when_nav2_does_not_answer(self):
        out = self.run_key(Graph(nav2=False), '\n', 'q\n')
        self.assertIn('no goal was cancelled', out)

    def test_stops_and_cancels_every_goal_with_nav2(self):
        graph = Graph(nav2=True)
        out = self.run_key(graph, '\n', 'q\n')
        self.assertEqual(['cancel', 'estop True'], sorted(graph.calls))
        self.assertIn('SOFTWARE STOP CONFIRMED', out)
        self.assertNotIn('no goal was cancelled', out)

    def test_cancels_goals_of_a_nav2_started_after_the_key_was_opened(self):
        graph = Graph(nav2=False)
        self.run_key(graph, lambda: setattr(graph, 'nav2', True), '\n', 'q\n')
        self.assertEqual(['cancel', 'estop True'], sorted(graph.calls))


if __name__ == '__main__':
    unittest.main()
