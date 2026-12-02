"""Freeze test for Nav2 Baseline V4 (robot/docs/nav2-baseline-v4.md).

V4 = V3 + one purpose: gentler starts and stops, and the robot comes up to a person standing on the POI.
  velocity_smoother.max_accel linear 0.50 -> 0.35 m/s2, max_decel angular -1.20 -> -0.80 rad/s2
  planner_server.GridBased.tolerance 0.25 -> 0.50 m
  goal_checker xy_goal_tolerance 0.15 -> 0.25 m, yaw_goal_tolerance 0.30 -> 3.15 rad (no turn at the POI)
  both behaviour trees are V3's.
It goes with mode_manager and stm32_bridge forwarding each command as it arrives (outside this file).
V3 stays frozen (test_nav2_baseline_v3_contract.py) for comparison and rollback.

Any value change makes it a new baseline version: add a new file, doc and hash.
"""

import hashlib
import json
from pathlib import Path
import re

import yaml


SRC = Path(__file__).resolve().parents[2]
V3_PARAMS = 'robot_control/config/nav2_params_v3.yaml'
V4_PARAMS = 'robot_control/config/nav2_params_v4.yaml'
# sha256 of json.dumps(yaml.safe_load(file), sort_keys=True)
V4_PARAMS_SHA256 = 'a2a03b5da95482b5983fca469b561fcf890681f81cc1608e431304b3e9a38dda'
SMOOTHER = ('velocity_smoother', 'ros__parameters')


def _load(relative_path):
    return yaml.safe_load((SRC / relative_path).read_text(encoding='utf-8'))


def _flatten(d, prefix=()):
    out = {}
    for k, v in d.items():
        if isinstance(v, dict):
            out.update(_flatten(v, prefix + (k,)))
        else:
            out[prefix + (k,)] = v
    return out


def test_baseline_v4_params_are_frozen():
    canonical = json.dumps(_load(V4_PARAMS), sort_keys=True).encode()
    assert hashlib.sha256(canonical).hexdigest() == V4_PARAMS_SHA256, (
        'nav2_params_v4.yaml changed: this is no longer Nav2 Baseline V4. '
        'Publish a new baseline version (see robot/docs/nav2-baseline-v4.md).')


def test_v4_differs_from_v3_in_exactly_the_documented_keys():
    v3, v4 = _flatten(_load(V3_PARAMS)), _flatten(_load(V4_PARAMS))
    assert v3.keys() == v4.keys()
    changed = {k: (v3[k], v4[k]) for k in v3 if v3[k] != v4[k]}
    assert changed == {
        SMOOTHER + ('max_accel',): ([0.5, 0.0, 0.5], [0.35, 0.0, 0.5]),
        SMOOTHER + ('max_decel',): ([-0.5, 0.0, -1.2], [-0.5, 0.0, -0.8]),
        ('planner_server', 'ros__parameters', 'GridBased', 'tolerance'): (0.25, 0.5),
        ('controller_server', 'ros__parameters', 'goal_checker', 'xy_goal_tolerance'): (0.15, 0.25),
        ('controller_server', 'ros__parameters', 'goal_checker', 'yaw_goal_tolerance'): (0.3, 3.15),
    }


def test_v4_keeps_the_braking_the_patience_and_the_trees():
    v4 = _load(V4_PARAMS)
    # 2-5 s let the controller squeeze past a slow walker 4-5 cm from the wall (sim 1/12/2026)
    assert v4['controller_server']['ros__parameters']['failure_tolerance'] == 0.3
    smoother = v4['velocity_smoother']['ros__parameters']
    # gentler starts must not lengthen the commanded stopping distance
    assert smoother['max_decel'][0] == -0.5
    trees = v4['bt_navigator']['ros__parameters']
    assert trees['default_nav_to_pose_bt_xml'].endswith('/navigate_to_pose_v3.xml')
    assert trees['default_nav_through_poses_bt_xml'].endswith('/navigate_through_poses_v3.xml')


def test_no_turn_to_the_poi_heading_and_the_latch_still_holds():
    gc = _load(V4_PARAMS)['controller_server']['ros__parameters']['goal_checker']
    # a turn on the spot at the POI was refused near people or glass (robot 2/12/2026); the head aims instead
    assert gc['yaw_goal_tolerance'] > 3.1416
    assert gc['latched_xy_tolerance'] >= gc['xy_goal_tolerance']


def test_the_command_chain_forwards_each_command_as_it_arrives():
    # mode_manager and stm32_bridge resend on 20 Hz timers but forward a new command at once: resampling
    # doubled steps at 20 Hz (robot 30/11/2026) and 50 Hz timers overloaded the MiniPC (2/12/2026)
    mm = (SRC / 'robot_control/robot_control/mode_manager_node.py').read_text(encoding='utf-8')
    bridge = (SRC / 'stm32_bridge/stm32_bridge/stm32_bridge_node.py').read_text(encoding='utf-8')
    nav_cb = mm[mm.index('def _nav_callback'):mm.index('def _mode_topic_callback')]
    assert 'self._forward()' in nav_cb
    cmd_cb = bridge[bridge.index('def _cmd_vel_callback'):bridge.index('def _timer_callback')]
    assert 'self._send_current(' in cmd_cb
    rate = _load('robot_control/config/mode_manager.yaml')['/**/mode_manager_node']['ros__parameters']['output_rate_hz']
    launch = (SRC / 'stm32_bridge/launch/stm32_bridge.launch.py').read_text(encoding='utf-8')
    assert rate == 20.0 and re.search(r"'send_rate_hz',\s*default_value='20.0'", launch)


def test_baseline_v4_is_not_the_production_default():
    navigation = (SRC / 'robot_navigation/launch/navigation.launch.py').read_text(encoding='utf-8')
    assert 'nav2_params_v4' not in navigation
    assert "'nav2_params.yaml'" in navigation
