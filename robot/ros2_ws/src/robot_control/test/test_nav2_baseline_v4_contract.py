"""Freeze test for Nav2 Baseline V4 (robot/docs/nav2-baseline-v4.md).

V4 = V3 + one purpose: gentler starts and stops, and the robot comes up to a person standing on the POI.
  velocity_smoother.max_accel linear 0.50 -> 0.35 m/s2, max_decel angular -1.20 -> -0.80 rad/s2
  planner_server.GridBased.tolerance 0.25 -> 0.50 m
  both behaviour trees are V3's.
It goes with mode_manager and stm32_bridge sending at 50 Hz (outside this file, checked here too).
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
V4_PARAMS_SHA256 = '1824e58baedd7179b32a5172177328f24cbd4b44e63e1615d38db762b7072ab4'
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


def _launch_default(path, name):
    text = (SRC / path).read_text(encoding='utf-8')
    m = re.search(rf"'{name}',\s*default_value='([\d.]+)'", text)
    assert m, f'{name} default not found in {path}'
    return float(m.group(1))


def test_the_command_chain_samples_at_least_twice_the_smoother_rate():
    # mode_manager and stm32_bridge each forward the newest command on a timer. At the smoother's
    # own rate the timers drift against it, skip a step and then send a double one (robot 30/11/2026:
    # 50 mm/s steps where the smoother made 25). Twice the rate sends every step.
    smoother_hz = _load(V4_PARAMS)['velocity_smoother']['ros__parameters']['smoothing_frequency']
    mode_manager_hz = _load('robot_control/config/mode_manager.yaml')[
        '/**/mode_manager_node']['ros__parameters']['output_rate_hz']
    bridge_hz = _launch_default('stm32_bridge/launch/stm32_bridge.launch.py', 'send_rate_hz')
    assert smoother_hz == 20.0
    assert mode_manager_hz >= 2 * smoother_hz
    assert bridge_hz >= 2 * smoother_hz


def test_baseline_v4_is_not_the_production_default():
    navigation = (SRC / 'robot_navigation/launch/navigation.launch.py').read_text(encoding='utf-8')
    assert 'nav2_params_v4' not in navigation
    assert "'nav2_params.yaml'" in navigation
