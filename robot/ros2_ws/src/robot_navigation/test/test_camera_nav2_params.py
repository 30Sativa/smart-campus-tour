"""Camera mode hands Nav2 a copy of the params with exactly these changes (RPP horizon, depth clears
from 0.65 m, depth in the global costmap, BT clears that keep the robot's surroundings); LiDAR-only
passes the params file and the trees untouched.

Runs in a fresh interpreter (other packages' tests stub ROS imports), like
test_camera_launch_scope.py. robot/docs/depth-camera.md and ADR-0068 explain the changes.
"""

from pathlib import Path
import os
import subprocess
import sys
import xml.etree.ElementTree as ET

import pytest


SRC = Path(__file__).resolve().parents[2]
KEY = ('controller_server', 'ros__parameters', 'FollowPath', 'max_allowed_time_to_collision_up_to_carrot')
BT_KEYS = [('bt_navigator', 'ros__parameters', k) for k in ('default_nav_to_pose_bt_xml', 'default_nav_through_poses_bt_xml')]
GLOBAL = ('global_costmap', 'global_costmap', 'ros__parameters')
LOCAL_DEPTH = ('local_costmap', 'local_costmap', 'ros__parameters', 'depth_obstacle_layer')
ENTIRE = {f'{c}_costmap/clear_entirely_{c}_costmap': f'{c}_costmap/clear_except_{c}_costmap' for c in ('local', 'global')}


def _flatten(d, prefix=()):
    out = {}
    for k, v in d.items():
        out.update(_flatten(v, prefix + (k,)) if isinstance(v, dict) else {prefix + (k,): v})
    return out


def _nodes(tree):
    return [(e.tag, dict(e.attrib)) for e in ET.fromstring(tree).iter()]


def check_camera_tree(original, generated, keep, wait_s):
    """Same tree node for node, except each 'clear entirely' became 'clear except' the square, each
    recovery Spin a Wait, and every Wait lasts wait_s (3 s: the robot replans sooner once a person steps aside)."""
    before, after = _nodes(original), _nodes(generated)
    assert len(before) == len(after)
    swapped = 0
    for (tag, attrs), (tag2, attrs2) in zip(before, after):
        if tag == 'Spin':
            assert (tag2, attrs2) == ('Wait', {'wait_duration': str(wait_s)}), (tag2, attrs2)
            continue
        if tag == 'Wait':
            assert (tag2, attrs2) == ('Wait', {**attrs, 'wait_duration': str(wait_s)}), (tag2, attrs2)
            continue
        if tag == 'ClearEntireCostmap':
            swapped += 1
            assert tag2 == 'ClearCostmapExceptRegion', tag2
            assert attrs2 == {**attrs, 'service_name': ENTIRE[attrs['service_name']], 'reset_distance': str(keep)}, attrs2
        else:
            assert (tag2, attrs2) == (tag, attrs)
    # the planner retry, the FollowPath retry and the recovery subtree clear local and global
    assert swapped >= 4, swapped
    assert 'clear_entirely' not in generated
    # the recovery Spin is a Wait in camera mode, everywhere it was
    assert '<Spin' not in generated and generated.count('<Wait') == original.count('<Wait') + original.count('<Spin')
    return swapped


def run_probe(params_name, tmp):
    try:
        import importlib.util
        import yaml
        from launch import LaunchContext
        from launch.actions import LogInfo
    except ImportError:
        return 77
    os.environ['ROS_LOG_DIR'] = tmp
    spec = importlib.util.spec_from_file_location('nav_launch', SRC / 'robot_navigation/launch/navigation.launch.py')
    nav = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(nav)
    from launch.substitutions import LaunchConfiguration
    source = str(SRC / 'robot_control/config' / params_name) if params_name != 'missing' else tmp + '/missing.yaml'
    if params_name == 'missing':
        Path(source).write_text('controller_server:\n  ros__parameters:\n    controller_frequency: 10.0\n')
    raw = yaml.safe_load(open(source))
    original = _flatten(raw)
    for camera in ('false', 'true'):
        ctx = LaunchContext()
        ctx.launch_configurations.update(enable_camera=camera, nav2_params_file=source)
        params, logs = nav._nav2_params_for_mode(ctx, LaunchConfiguration('nav2_params_file'), LaunchConfiguration('enable_camera'))
        used = params.perform(ctx)
        if camera == 'false' or params_name == 'missing':
            assert used == source, used
            assert (len(logs) == 1 and isinstance(logs[0], LogInfo)) == (camera == 'true')
            continue
        assert len(logs) == 1 and isinstance(logs[0], LogInfo), logs
        assert used.startswith(tmp) and used.endswith('_camera.yaml'), used
        rewritten = _flatten(yaml.safe_load(open(used)))
        assert set(original) <= set(rewritten)
        changed = {k: (original[k], rewritten[k]) for k in original if original[k] != rewritten[k]}
        PC = LOCAL_DEPTH + ('pointcloud',)
        assert set(changed) == {KEY, *BT_KEYS, GLOBAL + ('plugins',), PC + ('clearing',), PC + ('topic',),
                                LOCAL_DEPTH + ('observation_sources',)}, changed
        assert changed[KEY] == (1.0, 6.0) and nav.CAMERA_RPP_TIME_TO_COLLISION == 6.0
        # 1b. the cloud still marks from 0.60 m and no longer clears; the scan clears from 0.65 m (one cell of
        #     margin for Nav2's grid-rounded ray start, so a box that slid under 0.6 m keeps its mark)
        assert rewritten[PC + ('obstacle_min_range',)] == nav.CAMERA_DEPTH_MARK_MIN_RANGE == 0.6
        assert changed[PC + ('clearing',)] == (True, False)
        assert nav.CAMERA_DEPTH_CLEAR_MIN_RANGE - nav.CAMERA_DEPTH_MARK_MIN_RANGE >= 0.05 - 1e-9
        # 4. it marks what the LiDAR does not explain
        assert changed[PC + ('topic',)] == ('$(var robot_ns)/camera/depth/points',
                                            '$(var robot_ns)/camera/depth/points_unexplained')
        # 4. the layer clears along the low-band scan, from where it marks, +inf = nothing low up to 3 m
        assert changed[LOCAL_DEPTH + ('observation_sources',)] == ('pointcloud', 'pointcloud low_scan release')
        scan = {k[len(LOCAL_DEPTH) + 1:]: v for k, v in rewritten.items() if k[:len(LOCAL_DEPTH) + 1] == LOCAL_DEPTH + ('low_scan',)}
        assert scan == {(k,): v for k, v in nav.CAMERA_LOW_SCAN.items()}
        assert scan[('topic',)] == '$(var robot_ns)/camera/depth/scan_low' and scan[('data_type',)] == 'LaserScan'
        assert scan[('marking',)] is False and scan[('clearing',)] is True and scan[('inf_is_valid',)] is True
        assert scan[('raytrace_min_range',)] == nav.CAMERA_DEPTH_CLEAR_MIN_RANGE == 0.65
        # the scan's points sit at the camera's height: no height cut may drop them
        assert scan[('min_obstacle_height',)] < 0.0 and scan[('max_obstacle_height',)] > 0.5
        # 2. the global costmap gets the (camera-mode) local depth layer, before inflation, marking to 2.0 m,
        #    then the wide marks' own layer
        plugins = rewritten[GLOBAL + ('plugins',)]
        assert [p for p in plugins if p not in ('depth_obstacle_layer', 'depth_wide_layer')] == original[GLOBAL + ('plugins',)]
        assert plugins.index('depth_obstacle_layer') + 1 == plugins.index('depth_wide_layer') == plugins.index('inflation_layer') - 1
        local = {k[len(LOCAL_DEPTH):]: v for k, v in rewritten.items() if k[:len(LOCAL_DEPTH)] == LOCAL_DEPTH}
        added = {k: rewritten[k] for k in set(rewritten) - set(original)}
        layer_of = lambda name: {k[len(GLOBAL) + 1:]: v for k, v in added.items() if k[:len(GLOBAL) + 1] == GLOBAL + (name,)}
        added_global, added_wide = layer_of('depth_obstacle_layer'), layer_of('depth_wide_layer')
        added_local = {k for k in added if k[:len(LOCAL_DEPTH)] == LOCAL_DEPTH}
        assert set(added) == {GLOBAL + ('depth_obstacle_layer',) + k for k in added_global} | \
            {GLOBAL + ('depth_wide_layer',) + k for k in added_wide} | added_local
        # 5. the marks that came with something the LiDAR saw (a person's shoes) are cleared, once it has gone,
        #    along the filter's release rays, from 0 m (robot 1/12/2026: shoe marks nearer than the camera sees)
        release = {k[len(LOCAL_DEPTH) + 1:]: v for k, v in rewritten.items() if k[:len(LOCAL_DEPTH) + 1] == LOCAL_DEPTH + ('release',)}
        assert release == {(k,): v for k, v in nav.CAMERA_RELEASE_CLOUD.items()}
        assert release[('topic',)] == '$(var robot_ns)/camera/depth/points_release'
        assert release[('marking',)] is False and release[('clearing',)] is True and release[('raytrace_min_range',)] == 0.0
        # 6. as the clouds of the rays' ends: a layer projects all its LaserScan sources with one unlocked laser
        #    projector that the TF thread and the executor use at once; a second scan geometry beside the low scan
        #    corrupted the planner's heap (sim 2/12/2026). Every layer keeps one LaserScan at most.
        assert release[('data_type',)] == 'PointCloud2'
        tree = yaml.safe_load(open(used))
        for costmap in ('local_costmap', 'global_costmap'):
            cm = tree[costmap][costmap]['ros__parameters']
            for name in cm['plugins']:
                layer = cm[name]
                if isinstance(layer, dict) and 'observation_sources' in layer:
                    scans = [s for s in layer['observation_sources'].split() if layer[s].get('data_type') == 'LaserScan']
                    assert len(scans) <= 1, (costmap, name, scans)
        assert added_local == {LOCAL_DEPTH + ('low_scan',) + k for k in scan} | {LOCAL_DEPTH + ('release',) + k for k in release}
        assert added_global[('observation_sources',)] == 'pointcloud low_scan release'
        assert {k: v for k, v in added_global.items() if k != ('observation_sources',)} == \
            {k: (nav.CAMERA_GLOBAL_DEPTH_MAX_RANGE if k[-1] == 'obstacle_max_range' else v)
             for k, v in local.items() if k != ('observation_sources',)}, added_global
        # the planner also gets the 0.20 m wider cloud (the depth layer's marking settings, its own topic) in a
        # layer of its own, cleared by the same scan from 0.60 m: Nav2's whole-cell ray start from 0.65 m misses a
        # few cells 0.66-0.74 m out, where wide marks lie (depth-camera.md 6.7)
        assert added_wide[('observation_sources',)] == 'pointcloud_wide low_scan release'
        wide_release = {k[1:]: v for k, v in added_wide.items() if k[0] == 'release'}
        assert wide_release == {k: (nav.CAMERA_RELEASE_WIDE_TOPIC if k == ('topic',) else v) for k, v in release.items()}
        assert wide_release[('topic',)] == '$(var robot_ns)/camera/depth/points_release_wide'
        wide = {k[1:]: v for k, v in added_wide.items() if k[0] == 'pointcloud_wide'}
        assert wide == {k[1:]: (v if k[1:] != ('topic',) else nav.CAMERA_DEPTH_WIDE_TOPIC)
                        for k, v in added_global.items() if k[0] == 'pointcloud'}, wide
        assert wide[('topic',)] == '$(var robot_ns)/camera/depth/points_unexplained_wide'
        wide_scan = {k[1:]: v for k, v in added_wide.items() if k[0] == 'low_scan'}
        assert wide_scan == {k: (nav.CAMERA_WIDE_CLEAR_MIN_RANGE if k == ('raytrace_min_range',) else v) for k, v in scan.items()}
        assert nav.CAMERA_WIDE_CLEAR_MIN_RANGE == nav.CAMERA_DEPTH_MARK_MIN_RANGE == 0.6 < nav.CAMERA_DEPTH_CLEAR_MIN_RANGE
        assert {k for k in added_wide if k[0] not in ('pointcloud_wide', 'low_scan', 'release')} == \
            {k for k in added_global if k[0] not in ('pointcloud', 'low_scan', 'release')}
        assert added_global[('pointcloud', 'obstacle_max_range')] == 2.0 < local[('pointcloud', 'obstacle_max_range')]
        assert added_global[('pointcloud', 'obstacle_min_range')] == 0.6
        assert added_global[('low_scan', 'raytrace_max_range')] == 3.0 and ('low_scan', 'obstacle_max_range') not in added_global
        # 3. both trees: every clear keeps the square around the robot
        for key in BT_KEYS:
            configured, generated = changed[key]
            assert configured.startswith('$(find-pkg-share robot_navigation)/behavior_trees/'), configured
            assert generated.startswith(os.path.dirname(used)) and generated.endswith('_camera.xml'), generated
            base = configured.replace('$(find-pkg-share robot_navigation)', str(SRC / 'robot_navigation'))
            check_camera_tree(open(base).read(), open(generated).read(), nav.CAMERA_CLEAR_KEEP_M,
                              nav.CAMERA_RECOVERY_WAIT_S)
        # the substitution nav2_bringup resolves later must survive, also in the copied layer
        assert '$(var robot_ns)' in rewritten[GLOBAL + ('depth_obstacle_layer', 'pointcloud', 'topic')]
        # the configured file itself is never written to
        assert yaml.safe_load(open(source)) == raw
    return 0


@pytest.mark.parametrize('params_name', ['nav2_params_v2.yaml', 'nav2_params_v3.yaml', 'nav2_params.yaml', 'missing'])
def test_camera_mode_changes_exactly_horizon_global_depth_and_clears(params_name, tmp_path):
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), params_name, str(tmp_path)],
                            capture_output=True, text=True, timeout=60)
    if result.returncode == 77:
        pytest.skip('ROS 2 launch runtime unavailable')
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize('tree', sorted(p.name for p in (SRC / 'robot_navigation/behavior_trees').glob('*.xml')))
def test_every_shipped_tree_has_its_clears_swapped(tree):
    """A new or edited tree keeps working in camera mode: the substitution still finds its clears.

    Runs the launch file's own camera_tree() on the shipped file, so a renamed node or a new
    attribute order shows up here instead of as a silently unchanged tree on the robot."""
    result = subprocess.run([sys.executable, str(Path(__file__).resolve()), '--tree', tree],
                            capture_output=True, text=True, timeout=60)
    if result.returncode == 77:
        pytest.skip('ROS 2 launch runtime unavailable')
    assert result.returncode == 0, result.stdout + result.stderr


def run_tree(name):
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location('nav_launch', SRC / 'robot_navigation/launch/navigation.launch.py')
        nav = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(nav)
    except ImportError:
        return 77
    original = (SRC / 'robot_navigation/behavior_trees' / name).read_text()
    generated, n = nav.camera_tree(original)
    assert n == check_camera_tree(original, generated, nav.CAMERA_CLEAR_KEEP_M, nav.CAMERA_RECOVERY_WAIT_S)
    assert nav.CAMERA_RECOVERY_WAIT_S == 3 and '<Wait wait_duration="5"/>' not in generated
    return 0


if __name__ == '__main__':
    if sys.argv[1] == '--tree':
        sys.exit(run_tree(sys.argv[2]))
    sys.exit(run_probe(sys.argv[1], sys.argv[2]))
