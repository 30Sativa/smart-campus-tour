# =============================================================================
# navigation.launch.py
# REAL ROBOT: navigate on a SAVED map (no SLAM, no explorer).
#
# Chain:
#   goal (RViz "Nav2 Goal" / bus_manager stop_navigator) -> Nav2 -> /cmd_vel_nav
#     -> mode_manager (explore mode accepts nav; manual teleop overrides)
#     -> /cmd_vel -> STM32 bridge
#   Localization: map_server + AMCL (map -> odom TF), scan from RPLiDAR.
#
# Obstacle sensing (Phase 3):
#   RPLiDAR   -> /scan                  -> local + global costmap
#   Astra Pro -> /camera/depth/points   -> local costmap ONLY
#   The camera covers what a single LiDAR plane misses: low boxes, pallet
#   edges, overhangs. LiDAR-only is the default; enable_camera:=true opts in.
#   camera_* args MUST be the values Phase 2 calibrated - see
#   docs/phase2-perception.md section 3. Wrong pitch turns the floor into a wall.
#
# Prerequisite: a map saved earlier with either mapping mode:
#   ros2 launch robot_control manual_mapping.launch.py   (drive by hand)
#   ros2 launch robot_control auto_explore.launch.py     (vacuum-style)
# then:
#   ros2 run nav2_map_server map_saver_cli -f <path>/my_map
#
# Run:
#   ros2 launch robot_navigation navigation.launch.py map:=/path/to/my_map.yaml
# =============================================================================
from launch import LaunchDescription
import copy
import os
import re
import tempfile

import yaml

from launch.actions import (DeclareLaunchArgument, GroupAction,
                            IncludeLaunchDescription, LogInfo, OpaqueFunction,
                            SetLaunchConfiguration)
from launch.actions import Shutdown
from launch.conditions import IfCondition
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.logging import get_logger
from launch.substitutions import LaunchConfiguration, PathJoinSubstitution, PythonExpression, TextSubstitution
from launch_ros.actions import Node, PushRosNamespace, SetRemap
from launch_ros.substitutions import FindPackageShare


def _check_map(context, *args, **kwargs):
    """Fail early and clearly when map:= is missing or the file is not there.

    Without this, map_server just errors deep in its own logs and it looks like
    Nav2 is broken, when really you forgot to build/pass a map."""
    path = LaunchConfiguration('map').perform(context)
    if not path:
        return [LogInfo(msg=(
            '\n[navigation] CHUA CO MAP. Robot that khong co map mac dinh.\n'
            '  1) Build map:  ros2 launch robot_control manual_mapping.launch.py\n'
            '                 (hoac auto_explore.launch.py de robot tu quet)\n'
            '  2) Luu map:    ros2 run nav2_map_server map_saver_cli -f <duong/dan>/my_map\n'
            '  3) Chay lai:   ros2 launch robot_navigation navigation.launch.py '
            'map:=<duong/dan>/my_map.yaml\n'
            'Xem robot_navigation/README.md.')),
            Shutdown(reason='map launch argument is required')]
    if not os.path.isfile(path):
        return [LogInfo(msg=f'\n[navigation] Khong tim thay file map: {path}\n'
                            '  Kiem tra lai duong dan (phai la file .yaml da luu).'),
                Shutdown(reason=f'map file not found: {path}')]
    return [LogInfo(msg=f'[navigation] Dung map: {path}')]


# Camera mode only (robot/docs/depth-camera.md section 6). LiDAR-only runs pass the params file
# and the BT trees to Nav2 exactly as they are. Camera mode hands Nav2 a copy with these changes:
#
# 1. RPP checks for a collision min(v * T, carrot 0.8 m) ahead; with the V2/V3 T = 1.0 s that is
#    0.2 m at 0.2 m/s, inside the depth camera's 0.6 m blind zone, so a low obstacle seen only by
#    the camera is lost before RPP reacts. T = 4.0 s reaches the 0.8 m carrot at 0.2 m/s: the robot
#    stops ~0.7 m away, where the camera still sees the obstacle. But near obstacles cost scaling
#    slows RPP to its regulated_linear_scaling_min_speed 0.1 m/s, where 4 s checks only 0.4 m: the
#    robot crept up to a person until the knees the LiDAR sees were 0.4 m off, the shoes 0.32 m
#    (sim 30/11, person_front; the old runtime, which marked shoes, stopped 0.52 m off). T = 6.0 s
#    checks 0.6 m there: 0.43 m to the shoes, a person walked behind 0.52 -> 0.63 m, with goal
#    times, door clearance, low things and moving on unchanged. 8.0 s (the whole carrot at 0.1 m/s)
#    added nothing and passed an oncoming crowd closer (robot/docs/depth-camera.md section 6.8).
CAMERA_RPP_TIME_TO_COLLISION = 6.0
CAMERA_NAV2_REWRITES = {
    'controller_server.ros__parameters.FollowPath.max_allowed_time_to_collision_up_to_carrot':
        CAMERA_RPP_TIME_TO_COLLISION,
}
# 2. The planner sees what the camera sees (ADR-0068): the local depth layer is copied into the
#    global costmap, so a low box the LiDAR misses gets a path around it when there is room, and
#    the robot stops and waits only when there is none. The copy marks up to 2.0 m (local: 3.0 m):
#    depth noise grows with range^2 and a global mark does not move out of a rolling window.
CAMERA_GLOBAL_DEPTH_MAX_RANGE = 2.0
#    The depth layers mark from 0.60 m, where the Astra starts seeing, and clear only from 0.65 m.
#    What is nearer is kept: the camera no longer sees it, and the robot must not forget a low box it
#    is stopped at (decision 3, robot 25/11/2026). Nav2 starts a ray a whole number of 5 cm cells out
#    (0.65 m = 13 cells, 0.70 m = 14), rounded, so the margin is one cell. Two cells would keep even a
#    box that appears 0.6 m ahead with a wall behind it (stop_sim 27/11/2026), but RPP stops 0.61-0.73 m
#    from what blocks it, inside that margin: a person or a low thing that then went away would stay
#    marked and the robot would never move on (sim 27/11: person_front and low_cross aborted). With one
#    cell they move on; the box that appears inside 0.65 m keeps the risk camera mode already had.
CAMERA_DEPTH_MARK_MIN_RANGE = 0.60
CAMERA_DEPTH_CLEAR_MIN_RANGE = 0.65
# 4. The depth layers mark only what the LiDAR does not explain and clear along a scan of the depth cloud
#    (depth_lidar_filter, both). A person's legs or a wall are the LiDAR's, which clears its own layer
#    once they are gone. The depth layer used to clear only along rays to points 0.08-1.2 m high, and the
#    Astra returns nothing from a glossy floor: a passer-by's feet stayed in the costmap and the robot
#    kept recovering in front of them (robot 25 and 26/11/2026; robot/docs/depth-camera.md 6.6). Per
#    0.5 deg bin the scan reaches the nearest low depth point, else the farthest point the camera
#    returned there at any height (up to 3 m), else nothing: a bin without depth data clears nothing. A
#    ray stops at the nearest low thing in its bin, so the cloud itself no longer clears: its rays to a
#    wall above and behind a box crossed the box's cell.
CAMERA_DEPTH_MARKING_TOPIC = '$(var robot_ns)/camera/depth/points_unexplained'
#    The global copy also marks the low things that stay put for 1 s widened by 0.20 m (the footprint's circumscribed minus its
#    inscribed radius; depth_scan_core.widen): Smac 2D keeps a path's centre only the inscribed radius from a
#    mark, so in a 1.6 m corridor it planned round a low box through a gap the 0.80 x 0.56 m robot could not
#    take, and RPP stopped it 0.5 m from the box, in the camera's blind zone, where the robot cannot see the box
#    go (sim 28/11/2026). Moving things are left to RPP's stop and wait (planned round, a rolling one led the
#    robot across its way). The local layer, which RPP checks the footprint against, keeps the 5 cm margin.
CAMERA_DEPTH_WIDE_TOPIC = '$(var robot_ns)/camera/depth/points_unexplained_wide'
#    The wide marks are a layer of their own (depth_wide_layer), cleared by the same scan from 0.60 m. Nav2 Humble
#    starts each ray at a truncated whole number of cells from the camera's cell: from 0.65 m (13 cells) a few
#    cells 0.66-0.74 m out are on no ray at all while the robot stands still, from 0.60 m (12) none beyond
#    0.62 m, and the wide marks start at 0.70 m. A wide mark in such a cell outlived the box it was drawn for and
#    the planner found no path until the goal aborted (sim 29/11/2026, low_late_removed). The depth layer itself
#    keeps clearing from 0.65 m: clearing it from 0.60 m let the planner find a way round the box right after RPP
#    stopped, and RPP crept the robot into the blind zone.
CAMERA_WIDE_CLEAR_MIN_RANGE = 0.60
CAMERA_LOW_SCAN = {
    'topic': '$(var robot_ns)/camera/depth/scan_low', 'data_type': 'LaserScan',
    'marking': False, 'clearing': True, 'inf_is_valid': True,
    'min_obstacle_height': -1.0, 'max_obstacle_height': 2.0,
    'raytrace_min_range': CAMERA_DEPTH_CLEAR_MIN_RANGE, 'raytrace_max_range': 3.0,
    'expected_update_rate': 0.0}
#    A person standing close leaves shoe marks the camera can no longer see once nearer than 0.6 m, and the robot
#    stood still for minutes after they had gone (robot 1/12/2026). depth_lidar_filter clears a mark that came with
#    something the LiDAR sees, once that has gone, along rays from the camera, sent as the clouds of their ends; the
#    depth layers take them from 0 m. The wide layer gets a fan as wide as its marks. A low thing beside a wall, a post
#    or a table leg keeps its neighbour and its marks. Clouds, not scans: a layer projects all its LaserScan sources
#    with one laser projector it does not lock, the TF thread and the executor run two at once, and the low scan
#    beside a second scan geometry corrupted the planner's heap (sim 2/12/2026); a layer keeps one LaserScan.
CAMERA_RELEASE_CLOUD = {
    'topic': '$(var robot_ns)/camera/depth/points_release', 'data_type': 'PointCloud2',
    'marking': False, 'clearing': True,
    'min_obstacle_height': -1.0, 'max_obstacle_height': 2.0,
    'raytrace_min_range': 0.0, 'raytrace_max_range': 4.0,
    'expected_update_rate': 0.0}
CAMERA_RELEASE_WIDE_TOPIC = '$(var robot_ns)/camera/depth/points_release_wide'
# 3. The BT recoveries clear costmaps entirely, which also forgets a low box only the camera marked.
#    Once the box is inside the camera's 0.6 m blind zone nothing marks it again and the robot
#    drives into it (robot, 25/11/2026). In camera mode the trees clear only OUTSIDE a square
#    centred on the robot (Humble's clear_except service keeps a square of side reset_distance).
#    2.2 m keeps 1.1 m around the centre: camera 0.394 m + blind zone 0.60 m + margin. Farther
#    marks are still cleared and, if real, drawn again, since the camera sees them.
CAMERA_CLEAR_KEEP_M = 2.2
CAMERA_BT_KEYS = ('bt_navigator.ros__parameters.default_nav_to_pose_bt_xml',
                  'bt_navigator.ros__parameters.default_nav_through_poses_bt_xml')
_CLEAR_ENTIRE = re.compile(r'<ClearEntireCostmap(\s+name="[^"]*")?\s+'
                           r'service_name="(local|global)_costmap/clear_entirely_(local|global)_costmap"\s*/>')
# 5. In camera mode the recovery Spin becomes a Wait (same place in the tree, V3's cancel guards kept).
#    A Spin turns the camera away from what the robot waits for, swings the corners through what only
#    the sonars see, and can leave the robot facing a wall that RPP's 0.8 m camera-mode horizon then
#    refuses to arc away from: offline 26/11, a person blocking the corridor walked away and the robot,
#    spun towards the wall, aborted. Waiting faces the obstacle, so the camera sees it go.
#    Every recovery Wait lasts CAMERA_RECOVERY_WAIT_S (3 s; the trees' own Wait is 5 s): after a person blocking the
#    way steps aside the robot replans, and goes round or on, sooner. 3 s still covers the LiDAR losing them (~1 s)
#    and the release of their shoe marks (1 s after that, depth_lidar_filter attach_release).
_SPIN = re.compile(r'<Spin\b[^>]*/>')
_WAIT = re.compile(r'<Wait\s+wait_duration="[^"]*"\s*/>')
CAMERA_RECOVERY_WAIT_S = 3
CAMERA_RECOVERY_WAIT = f'<Wait wait_duration="{CAMERA_RECOVERY_WAIT_S}"/>'
_PKG_SHARE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_LOCAL_DEPTH = 'local_costmap.local_costmap.ros__parameters.depth_obstacle_layer'
_GLOBAL = 'global_costmap.global_costmap.ros__parameters'


def camera_tree(xml):
    """(tree, n): the BT with each 'clear entirely' turned into 'clear except the square', each recovery
    Spin into a Wait and every Wait CAMERA_RECOVERY_WAIT_S long; n counts the clears."""
    tree, n = _CLEAR_ENTIRE.subn(
        lambda m: f'<ClearCostmapExceptRegion{m.group(1) or ""} '
                  f'service_name="{m.group(2)}_costmap/clear_except_{m.group(3)}_costmap" '
                  f'reset_distance="{CAMERA_CLEAR_KEEP_M}"/>', xml)
    return _SPIN.sub(CAMERA_RECOVERY_WAIT, _WAIT.sub(CAMERA_RECOVERY_WAIT, tree)), n


def _yaml_get(data, path):
    for key in path.split('.'):
        data = data.get(key) if isinstance(data, dict) else None
    return data


def camera_params(data, folder):
    """(Nav2 params for camera mode, notes): a copy of data; changed trees are written to folder."""
    out, notes = copy.deepcopy(data), []
    for path, value in CAMERA_NAV2_REWRITES.items():
        *parents, leaf = path.split('.')
        _yaml_get(out, '.'.join(parents))[leaf] = value
    depth, glob = _yaml_get(out, _LOCAL_DEPTH), _yaml_get(out, _GLOBAL)
    if isinstance(depth, dict):
        sources = str(depth.get('observation_sources', '')).split()
        for source in sources:
            if isinstance(depth.get(source), dict) and depth[source].get('marking', True):
                depth[source]['obstacle_min_range'] = max(depth[source].get('obstacle_min_range', 0.0),
                                                          CAMERA_DEPTH_MARK_MIN_RANGE)
                depth[source]['clearing'] = False
                depth[source]['topic'] = CAMERA_DEPTH_MARKING_TOPIC
        if 'low_scan' not in sources:
            depth['observation_sources'] = ' '.join(sources + ['low_scan'])
            depth['low_scan'] = dict(CAMERA_LOW_SCAN)
        if 'release' not in depth['observation_sources'].split():
            depth['observation_sources'] = depth['observation_sources'] + ' release'
            depth['release'] = dict(CAMERA_RELEASE_CLOUD)
    if isinstance(depth, dict) and isinstance(glob, dict) and isinstance(glob.get('plugins'), list):
        if 'depth_obstacle_layer' not in glob['plugins']:
            plugins = glob['plugins']
            at = plugins.index('inflation_layer') if 'inflation_layer' in plugins else len(plugins)
            glob['plugins'] = plugins[:at] + ['depth_obstacle_layer', 'depth_wide_layer'] + plugins[at:]
            glob['depth_obstacle_layer'] = copy.deepcopy(depth)
            layer = glob['depth_obstacle_layer']
            sources = layer['observation_sources'].split()
            wide = {k: copy.deepcopy(v) for k, v in layer.items() if k not in sources}
            wide_sources = []
            for source in sources:
                if layer[source].get('marking', True):
                    layer[source]['obstacle_max_range'] = CAMERA_GLOBAL_DEPTH_MAX_RANGE
                    wide[f'{source}_wide'] = dict(layer[source], topic=CAMERA_DEPTH_WIDE_TOPIC)
                    wide_sources.append(f'{source}_wide')
                elif source == 'release':
                    wide[source] = dict(layer[source], topic=CAMERA_RELEASE_WIDE_TOPIC)
                    wide_sources.append(source)
                else:
                    wide[source] = dict(layer[source], raytrace_min_range=CAMERA_WIDE_CLEAR_MIN_RANGE)
                    wide_sources.append(source)
            wide['observation_sources'] = ' '.join(wide_sources)
            glob['depth_wide_layer'] = wide
    else:
        notes.append('no local depth_obstacle_layer or global costmap plugins: the planner does not see depth')
    for path in CAMERA_BT_KEYS:
        value = _yaml_get(data, path)
        if not isinstance(value, str):
            continue
        source = value.replace('$(find-pkg-share robot_navigation)', _PKG_SHARE)
        if not os.path.isfile(source):
            notes.append(f'{value} not found, that tree is unchanged')
            continue
        tree, n = camera_tree(open(source).read())
        if not n:
            notes.append(f'{os.path.basename(source)} has no costmap clear, unchanged')
            continue
        tree_file = os.path.join(folder, os.path.basename(source)[:-len('.xml')] + '_camera.xml')
        with open(tree_file, 'w') as f:
            f.write(tree)
        *parents, leaf = path.split('.')
        _yaml_get(out, '.'.join(parents))[leaf] = tree_file
    return out, notes


def _nav2_params_for_mode(context, nav2_params_file, enable_camera):
    """(params_file, log actions): the file itself, or a camera-mode copy of it."""
    if not IfCondition(enable_camera).evaluate(context):
        return nav2_params_file, []
    source = nav2_params_file.perform(context)
    data = yaml.safe_load(open(source))
    missing = [path for path in CAMERA_NAV2_REWRITES if _yaml_get(data, path) is None]
    if missing:
        return nav2_params_file, [LogInfo(msg=f'[navigation] camera mode: {source} has no {missing}; '
                                              'using it unchanged (camera marks only, no longer RPP horizon)')]
    log_dir = os.environ.get('ROS_LOG_DIR')
    folder = tempfile.mkdtemp(prefix='camera_nav2_', dir=log_dir if log_dir and os.path.isdir(log_dir) else None)
    params, notes = camera_params(data, folder)
    out = os.path.join(folder, os.path.basename(source)[:-len('.yaml')] + '_camera.yaml')
    with open(out, 'w') as f:
        # no line folding: nav2_bringup substitutes $(var ...) in the text before parsing it
        yaml.safe_dump(params, f, sort_keys=False, width=100000)
    return TextSubstitution(text=out), [LogInfo(msg=(
        f'[navigation] camera mode: RPP max_allowed_time_to_collision_up_to_carrot {CAMERA_RPP_TIME_TO_COLLISION}; '
        'depth also in the '
        f'global costmap (to {CAMERA_GLOBAL_DEPTH_MAX_RANGE} m), depth marks from {CAMERA_DEPTH_MARK_MIN_RANGE} m and clears '
        f'from {CAMERA_DEPTH_CLEAR_MIN_RANGE} m, '
        'marks what the LiDAR does not see (the planner 0.20 m wider) and clears along the low scan '
        '(depth_lidar_filter); '
        f'BT clears keep a {CAMERA_CLEAR_KEEP_M} m square around the robot, recoveries wait: {folder} '
        '(depth-camera.md)'))] + \
        [LogInfo(msg=f'[navigation] camera mode: {note}') for note in notes]


def _nav2(context, nav2_launch, robot_id, use_sim_time, nav2_params_file, enable_camera):
    params, logs = _nav2_params_for_mode(context, nav2_params_file, enable_camera)
    return logs + [IncludeLaunchDescription(
        PythonLaunchDescriptionSource(nav2_launch),
        launch_arguments={
            'namespace': robot_id,
            'use_sim_time': use_sim_time,
            'params_file': params,
            'autostart': 'true',
        }.items(),
    )]


def _warn_if_lidar_yaw_defaulted(context):
    # Runs before DeclareLaunchArgument('lidar_yaw'), so the key exists only when
    # the command line or a parent launch passed it.
    if 'lidar_yaw' not in context.launch_configurations:
        get_logger('robot_calibration').warning(
            'lidar_yaw not given: using the launch default -0.2225 rad, the LiDAR '
            'mount before 2026-10-20. Pass lidar_yaw:=<rad> for the current mount; '
            'the preflight TF check fails when it does not match.')
    return []


def generate_launch_description():
    robot_id = LaunchConfiguration('robot_id')

    # '' -> '' and 'robot_01' -> '/robot_01'. Consumed by nav2_params.yaml
    # through $(var robot_ns); see the Nav2 GroupAction below.
    robot_ns = PythonExpression(
        ["'' if '", robot_id, "' == '' else '/' + '", robot_id, "'.strip('/')"])
    port = LaunchConfiguration('port')
    baudrate = LaunchConfiguration('baudrate')
    use_sim_time = LaunchConfiguration('use_sim_time')
    lidar_serial_port = LaunchConfiguration('lidar_serial_port')
    lidar_serial_baudrate = LaunchConfiguration('lidar_serial_baudrate')
    lidar_frame = LaunchConfiguration('lidar_frame')
    scan_mode = LaunchConfiguration('scan_mode')
    enable_lidar = LaunchConfiguration('enable_lidar')
    enable_teleop = LaunchConfiguration('enable_teleop')
    map_yaml = LaunchConfiguration('map')
    localization_params_file = LaunchConfiguration('localization_params_file')
    nav2_params_file = LaunchConfiguration('nav2_params_file')
    ekf_params_file = LaunchConfiguration('ekf_params_file')
    lidar_yaw = LaunchConfiguration('lidar_yaw')
    wheel_base = LaunchConfiguration('wheel_base')
    wheel_radius = LaunchConfiguration('wheel_radius')
    odom_linear_scale = LaunchConfiguration('odom_linear_scale')
    enable_camera = LaunchConfiguration('enable_camera')
    sonar_mode = LaunchConfiguration('sonar_mode')
    sonar_enforced = IfCondition(PythonExpression(["'", sonar_mode, "' == 'enforce'"]))
    rviz = LaunchConfiguration('rviz')
    auto_initial_pose = LaunchConfiguration('auto_initial_pose')
    pose_bootstrap_config = LaunchConfiguration('pose_bootstrap_config')

    manual_launch = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'launch',
        'manual_mode.launch.py',
    ])
    localization_launch = PathJoinSubstitution([
        FindPackageShare('robot_navigation'),
        'launch',
        'localization.launch.py',
    ])
    camera_launch = PathJoinSubstitution([
        FindPackageShare('orbbec_bringup'),
        'launch',
        'orbbec_with_mount.launch.py',
    ])
    nav2_launch = PathJoinSubstitution([
        FindPackageShare('nav2_bringup'),
        'launch',
        'navigation_launch.py',
    ])
    rviz_config = PathJoinSubstitution([
        FindPackageShare('robot_navigation'),
        'rviz',
        'navigation.rviz',
    ])
    default_localization_params = PathJoinSubstitution([
        FindPackageShare('robot_navigation'),
        'config',
        'localization_params.yaml',
    ])
    default_nav2_params = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'config',
        'nav2_params.yaml',
    ])
    default_ekf_params = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'config',
        'ekf.yaml',
    ])
    lidar_launch = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'launch',
        'lidar.launch.py',
    ])
    sonar_guard_launch = PathJoinSubstitution([
        FindPackageShare('robot_navigation'),
        'launch',
        'sonar_guard.launch.py',
    ])

    return LaunchDescription([
        OpaqueFunction(function=_warn_if_lidar_yaw_defaulted),
        DeclareLaunchArgument(
            'robot_id', default_value='',
            description='ROS namespace for this robot. Use robot_01 for the '
                        'first production robot.'),
        DeclareLaunchArgument('port', default_value='/dev/ttyACM0',
                              description='STM32 USB CDC serial port.'),
        DeclareLaunchArgument('baudrate', default_value='115200',
                              description='STM32 serial baudrate.'),
        DeclareLaunchArgument('use_sim_time', default_value='false',
                              description='Use simulation clock.'),
        DeclareLaunchArgument('lidar_serial_port', default_value='/dev/ttyUSB0',
                              description='RPLiDAR serial port.'),
        DeclareLaunchArgument('lidar_serial_baudrate', default_value='256000',
                              description='RPLiDAR A3M1 serial baudrate.'),
        DeclareLaunchArgument('lidar_frame', default_value='lidar_link',
                              description='LaserScan frame_id.'),
        DeclareLaunchArgument('scan_mode', default_value='Sensitivity',
                              description='RPLiDAR scan mode (A3: Sensitivity/Boost).'),
        DeclareLaunchArgument('enable_lidar', default_value='true',
                              description='Launch rplidar_ros node.'),
        DeclareLaunchArgument('enable_teleop', default_value='false',
                              description='Optional manual override teleop.'),
        DeclareLaunchArgument(
            'map', default_value='',
            description='Full path to the saved map .yaml. REQUIRED: there is no '
                        'default real-world map -- build one first with '
                        'manual_mapping.launch.py (or let the robot explore with '
                        'auto_explore.launch.py), save it with map_saver_cli, '
                        'then pass its path here.'),
        OpaqueFunction(function=_check_map),
        DeclareLaunchArgument('localization_params_file',
                              default_value=default_localization_params,
                              description='AMCL / map_server parameter file.'),
        DeclareLaunchArgument('nav2_params_file',
                              default_value=default_nav2_params,
                              description='Nav2 parameter file.'),
        DeclareLaunchArgument('lidar_yaw', default_value='-0.2225',
                              description='LiDAR yaw calibration (rad) passed to '
                                          'manual_mode.launch.py; 0.0 = nominal mount.'),
        # Odometry geometry, forwarded to manual_mode.launch.py -> stm32_bridge.
        # Defaults must equal manual_mode.launch.py (locked by
        # robot_navigation/test/test_odometry_args.py). Localization V2 sets
        # odom_linear_scale from a measured straight run.
        DeclareLaunchArgument('wheel_base', default_value='0.4714',
                              description='Calibrated effective wheel base (m), '
                                          'forwarded to manual_mode.launch.py.'),
        DeclareLaunchArgument('wheel_radius', default_value='0.09725',
                              description='Wheel radius (m) for odometry, '
                                          'forwarded to manual_mode.launch.py.'),
        DeclareLaunchArgument('odom_linear_scale', default_value='1.0',
                              description='Odometry-only translation scale '
                                          '(Localization V2); 1.0 = V1.'),
        DeclareLaunchArgument('ekf_params_file',
                              default_value=default_ekf_params,
                              description='EKF parameter file passed to '
                                          'manual_mode.launch.py.'),
        DeclareLaunchArgument(
            'require_motion_permit', default_value='false',
            description='ADR-0049 motion gate, forwarded to manual_mode.launch.py. '
                        'Must be true whenever fleet_bridge has commands_enabled: true.'),
        DeclareLaunchArgument(
            'require_stm32_link', default_value='true',
            description='Forwarded to manual_mode.launch.py: latch the Nav2 branch on '
                        'STM32 link loss until that goal has ended.'),
        DeclareLaunchArgument('enable_camera', default_value='false',
                              description='Feed the Astra point cloud into the '
                                          'local costmap. Enable only after the '
                                          'camera mount has been calibrated.'),
        DeclareLaunchArgument(
            'sonar_mode', default_value='off',
            description='Four SR04T as a near-field speed guard (Nav2 collision_monitor, '
                        'no costmap): off = the baseline, unchanged; shadow = runs and logs '
                        'on cmd_vel_sonar_shadow without touching motion; enforce = '
                        'cmd_vel_ctrl -> collision_monitor -> velocity_smoother. '
                        'robot/docs/sonar-perception.md.'),
        DeclareLaunchArgument(
            'sonar_guard_max_range', default_value='6.0',
            description='stm32_bridge sonar_max_range when sonar_mode is not off: valid '
                        'echoes up to the firmware limit (6 m) are published so that '
                        'sonar_memory can see through, and clear, old near echoes. With '
                        'sonar_mode off the bridge keeps its own 2.0 m default.'),
        DeclareLaunchArgument(
            'sonar_guard_publish_mode', default_value='on_change',
            description='stm32_bridge sonar_publish_mode when sonar_mode is not off: '
                        'on_change publishes a sonar only when its reading changes, plus '
                        'a 0.2 s heartbeat (~7x fewer Range messages for the guard '
                        'nodes); every_frame = as with sonar_mode off. With sonar_mode '
                        'off the bridge keeps every_frame.'),
        DeclareLaunchArgument(
            'sonar_footprint_padding', default_value='0.05',
            description='Stand-off (m) the sonar guard keeps between the footprint and '
                        'a sonar point.'),
        DeclareLaunchArgument(
            'auto_initial_pose', default_value='false',
            description='Run pose_bootstrap: set AMCL\'s initial pose from the LiDAR scan '
                        '(saved pose / map homes, checked against the scan; nothing is published '
                        'unless the match is good and unique). Manual 2D Pose Estimate still works. '
                        'See robot/docs/auto-initial-pose.md.'),
        DeclareLaunchArgument(
            'pose_bootstrap_config', default_value='',
            description='Per-map pose_bootstrap settings. Empty: <map without .yaml>.pose_bootstrap.yaml.'),
        DeclareLaunchArgument(
            'rviz', default_value='false',
            description='Open RViz with the navigation layout. Default false: '
                        'the robot mini PC is usually headless and you run RViz '
                        'on your dev machine. rviz:=true opens it here.'),
        # base_link -> camera_link from the CAD camera face point, user-confirmed level and
        # facing forward (robot/docs/cad-sensor-mounts.md; base_link is 0.2068 m above the floor,
        # so the camera is ~0.27 m high). The old 0.25/0.35/0.17 placeholders put it 28 cm too
        # high, which would squash real obstacles under min_obstacle_height. Verify with the
        # box test in robot/docs/depth-camera.md: the glossy floor returns no depth here, so a
        # floor-plane fit (depth_check) cannot calibrate the mount.
        DeclareLaunchArgument('camera_x', default_value='0.394',
                              description='Mount x (m, forward), base_link -> camera_link.'),
        DeclareLaunchArgument('camera_y', default_value='0.0'),
        DeclareLaunchArgument('camera_z', default_value='0.066',
                              description='Mount z (m) above base_link (0.2068 m above the floor).'),
        DeclareLaunchArgument('camera_roll', default_value='0.0'),
        DeclareLaunchArgument('camera_pitch', default_value='0.0',
                              description='Radians, nose-down positive. The camera is mounted level.'),
        # Measured, not CAD: on the robot's 26/11/2026 bag the depth points in the LiDAR plane
        # missed the LiDAR returns by 0.21 m (median) as mounted; turning the camera 8.25 deg to
        # the left made them meet within 1 cm (robot/tools/depth_camera/mount_check.py, the
        # LiDAR's own yaw agreed with the drive direction within 2 deg). Re-measure after any
        # change to the mount: robot/docs/depth-camera.md section 6.6.
        DeclareLaunchArgument('camera_yaw', default_value='0.144',
                              description='Radians, left positive (measured 26/11/2026).'),
        DeclareLaunchArgument('camera_depth_width', default_value='160'),
        DeclareLaunchArgument('camera_depth_height', default_value='120'),
        DeclareLaunchArgument(
            'camera_enable_color', default_value='false',
            description='PHASE 4 only. Costmaps need geometry, not colour, and '
                        'the RGB stream is a separate UVC device sharing the same '
                        'USB bus as depth - turning it on is what made depth '
                        'stutter in Phase 1. Set true when running '
                        'robot_perception, and watch the depth rate.'),
        DeclareLaunchArgument(
            'camera_color_info_url', default_value='',
            description='PHASE 4. file:// URL of the RGB intrinsics from '
                        'camera_calibration. Empty means color/camera_info is '
                        'the factory guess, and every detection range is off.'),
        DeclareLaunchArgument('camera_depth_fps', default_value='30',
                              description='The Astra has no 10 Hz mode (the driver fell back '
                                          'to 30). 160x120 @ 30 is 19.2k points per frame, '
                                          '~6 % of a J5005 core for the driver; 320x240 is 4x '
                                          'the points at the same coverage (measured 14/11).'),

        # 1) Base bringup: robot_state_publisher + STM32 bridge + mode manager.
        #    initial_mode=explore so Nav2's /cmd_vel_nav drives the robot;
        #    manual teleop still overrides (manual_priority_in_explore).
        IncludeLaunchDescription(
            PythonLaunchDescriptionSource(manual_launch),
            launch_arguments={
                'robot_id': robot_id,
                'port': port,
                'baudrate': baudrate,
                'initial_mode': 'explore',
                'use_sim_time': use_sim_time,
                'enable_teleop': enable_teleop,
                'ekf_params_file': ekf_params_file,
                'lidar_yaw': lidar_yaw,
                'wheel_base': wheel_base,
                'wheel_radius': wheel_radius,
                'odom_linear_scale': odom_linear_scale,
                'sonar_max_range': PythonExpression([
                    "'2.0' if '", sonar_mode, "' == 'off' else '",
                    LaunchConfiguration('sonar_guard_max_range'), "'"]),
                'sonar_publish_mode': PythonExpression([
                    "'every_frame' if '", sonar_mode, "' == 'off' else '",
                    LaunchConfiguration('sonar_guard_publish_mode'), "'"]),
                'require_motion_permit': LaunchConfiguration('require_motion_permit'),
                'require_stm32_link': LaunchConfiguration('require_stm32_link'),
            }.items(),
        ),

        # 2) LiDAR chain (robot_control lidar.launch.py): /scan_raw -> body range
        #    filter -> /scan, read by AMCL and both costmaps.
        IncludeLaunchDescription(
            PythonLaunchDescriptionSource(lidar_launch),
            condition=IfCondition(enable_lidar),
            launch_arguments={
                'robot_id': robot_id,
                'lidar_serial_port': lidar_serial_port,
                'lidar_serial_baudrate': lidar_serial_baudrate,
                'lidar_frame': lidar_frame,
                'scan_mode': scan_mode,
            }.items(),
        ),

        # 2b) Astra Pro -> /camera/depth/points, plus base_link -> camera_link.
        #     RGB stays off: the costmap only reads geometry, and dropping the
        #     colour stream is what keeps depth stable over one USB bus.
        # Scope generic driver/mount arguments (publish_tf, rviz, x, ...)
        # to this camera include; do not overwrite sibling launch settings.
        GroupAction(scoped=True, condition=IfCondition(enable_camera), actions=[
            IncludeLaunchDescription(
                PythonLaunchDescriptionSource(camera_launch),
                launch_arguments={
                    'robot_id': robot_id,
                    'enable_color': LaunchConfiguration('camera_enable_color'),
                    'color_info_url': LaunchConfiguration('camera_color_info_url'),
                    'enable_ir': 'false',
                    'enable_point_cloud': 'true',
                    'publish_tf': 'true',
                    'depth_width': LaunchConfiguration('camera_depth_width'),
                    'depth_height': LaunchConfiguration('camera_depth_height'),
                    'depth_fps': LaunchConfiguration('camera_depth_fps'),
                    'parent_frame': 'base_link',
                    'child_frame': 'camera_link',
                    'x': LaunchConfiguration('camera_x'),
                    'y': LaunchConfiguration('camera_y'),
                    'z': LaunchConfiguration('camera_z'),
                    'roll': LaunchConfiguration('camera_roll'),
                    'pitch': LaunchConfiguration('camera_pitch'),
                    'yaw': LaunchConfiguration('camera_yaw'),
                    'rviz': 'false',
                }.items(),
            ),
            # What the camera-mode depth layers mark (the depth points the LiDAR does not explain) and
            # the scan they clear along (camera_params; robot/docs/depth-camera.md section 6.6). Restarted
            # if it dies: without it the depth layers neither mark nor clear, and camera mode is blind to
            # low things without any error elsewhere. The camera driver itself is not (ADR-0001: optional).
            Node(package='robot_navigation', executable='depth_lidar_filter', name='depth_lidar_filter',
                 namespace=robot_id, output='screen', parameters=[{'use_sim_time': use_sim_time}],
                 respawn=True, respawn_delay=2.0),
        ]),

        # 3) Localization on the saved map (replaces slam_toolbox).
        IncludeLaunchDescription(
            PythonLaunchDescriptionSource(localization_launch),
            launch_arguments={
                'robot_id': robot_id,
                'map': map_yaml,
                'use_sim_time': use_sim_time,
                'params_file': localization_params_file,
            }.items(),
        ),

        # 4) Nav2, velocity output remapped to /cmd_vel_nav for the mux.
        GroupAction([
            # Nav2 Humble's navigation_launch.py already wires an internal
            # chain, and it uses BOTH of the names this stack cares about:
            #
            #   controller_server  pub "cmd_vel"           -\
            #   behavior_server    pub "cmd_vel"            |-> nav2 remaps to
            #   velocity_smoother  sub "cmd_vel"           -/   cmd_vel_nav
            #   velocity_smoother  pub "cmd_vel_smoothed"  ---> nav2 remaps to
            #                                                   cmd_vel
            #
            # SetRemap rules are inserted BEFORE a node's own remappings, and
            # rcl applies the FIRST matching rule. So remapping cmd_vel_smoothed
            # to /cmd_vel_nav made velocity_smoother publish onto the very topic
            # it subscribes to: a feedback loop. Its own output kept refreshing
            # last_command_time_, so the velocity_timeout stop never fired, and
            # /cmd_vel_nav ended up with two competing publishers (raw 10 Hz
            # controller + smoothed 20 Hz echo), which also defeats
            # mode_manager's nav_timeout watchdog.
            #
            # Fix: rename nav2's INTERNAL topic instead of its output, so each
            # topic has exactly one publisher:
            #
            #   controller_server -\
            #                       >-> /cmd_vel_ctrl -> velocity_smoother
            #   behavior_server   -/                          |
            #                                                 v
            #                     /cmd_vel_nav -> mode_manager -> /cmd_vel
            #
            # NOTE: SetRemap only reaches plain Node actions. Composable nodes
            # ignore it. navigation_launch.py defaults to use_composition:=False
            # so this works - but never pass use_composition:=True here or every
            # rule below is silently dropped and Nav2 drives /cmd_vel directly,
            # bypassing mode_manager and the e-stop.
            # NAMESPACE - this is the root cause of the old runtime failure
            # "controller_server: No critics defined for FollowPath".
            # On Humble, nav2_bringup/launch/navigation_launch.py does NOT put
            # its nodes in a namespace. The `namespace` argument is used only
            # for RewrittenYaml(root_key=...) and for the composition
            # container name; no Node gets namespace= and there is no
            # PushRosNamespace. So with robot_id:=robot_01 the servers came up
            # at the ROOT (/controller_server, /planner_server, ...) while the
            # rewritten YAML declared parameters under /robot_01/... . Nothing
            # matched, every Nav2 server started with an EMPTY parameter set,
            # and controller_server failed on the first goal - even though
            # FollowPath and its critics were right there in nav2_params.yaml.
            # With robot_id:='' RewrittenYaml skips the root key entirely,
            # which is why the bug only ever showed up namespaced.
            PushRosNamespace(robot_id),

            # TF STAYS GLOBAL. navigation_launch.py remaps /tf -> tf on every
            # node; under a pushed namespace that becomes /robot_01/tf. But
            # AMCL, the EKF and robot_state_publisher broadcast on the global
            # /tf (tf2's broadcaster uses the absolute name), so namespaced
            # Nav2 would see an empty TF tree and never move. Global remap
            # rules are inserted BEFORE a node's own remappings and rcl takes
            # the FIRST matching rule, so these identity rules shadow nav2's
            # and the whole stack keeps sharing one TF tree - exactly as it
            # did before the namespace was fixed.
            # Per-robot frame prefixes are a separate cross-stack change; see
            # docs/architecture.md section 2.1.
            SetRemap(src='/tf', dst='/tf'),
            SetRemap(src='/tf_static', dst='/tf_static'),

            # sonar_mode:=enforce only: the smoother reads collision_monitor's output
            # instead of cmd_vel_ctrl (sonar_guard.launch.py). A node-name-scoped
            # rule, placed first so it wins over the one below for this node only;
            # controller_server and behavior_server still publish cmd_vel_ctrl.
            SetRemap(src='velocity_smoother:cmd_vel', dst='cmd_vel_sonar',
                     condition=sonar_enforced),
            SetRemap(src='cmd_vel', dst='cmd_vel_ctrl'),
            SetRemap(src='cmd_vel_smoothed', dst='cmd_vel_nav'),

            # nav2_params.yaml reads this as "$(var robot_ns)" to build the
            # costmap sensor topics. It must be '' or '/robot_01'.
            # Why the costmaps cannot just use relative names: costmap plugins
            # subscribe on the costmap node, whose namespace is
            # <robot_ns>/local_costmap (Costmap2DROS pushes a sub-namespace),
            # so a plain "scan" would resolve to
            # <robot_ns>/local_costmap/scan - a topic nobody publishes.
            # Upstream nav2 hardcodes "/robot1/scan" in its multirobot params;
            # this does the same without baking the robot id into the file.
            SetLaunchConfiguration('robot_ns', robot_ns),

            # In camera mode Nav2 gets the camera_params() copy of the params file.
            OpaqueFunction(function=_nav2, args=[nav2_launch, robot_id, use_sim_time,
                                                 nav2_params_file, enable_camera]),
        ]),

        # 4b) Optional sonar guard between the controller and the smoother (off by
        #     default). Off launches nothing and leaves the chain above untouched.
        GroupAction(scoped=True, actions=[
            IncludeLaunchDescription(
                PythonLaunchDescriptionSource(sonar_guard_launch),
                launch_arguments={
                    'robot_id': robot_id,
                    'use_sim_time': use_sim_time,
                    'sonar_mode': sonar_mode,
                    'nav2_params_file': nav2_params_file,
                    'sonar_footprint_padding': LaunchConfiguration('sonar_footprint_padding'),
                }.items(),
            ),
        ]),

        # 5) Optional: initial pose from the LiDAR instead of RViz (off by default).
        Node(
            package='robot_navigation',
            executable='pose_bootstrap',
            name='pose_bootstrap',
            namespace=robot_id,
            output='screen',
            parameters=[
                PathJoinSubstitution([FindPackageShare('robot_navigation'), 'config', 'pose_bootstrap.yaml']),
                {'map_yaml': map_yaml, 'config_file': pose_bootstrap_config, 'use_sim_time': use_sim_time},
            ],
            condition=IfCondition(auto_initial_pose),
        ),

        # Optional viewer. OFF by default so a headless robot does not try to
        # open a window and hang the launch. Run RViz on your dev machine, or
        # pass rviz:=true here when you do have a screen.
        Node(
            package='rviz2',
            executable='rviz2',
            name='rviz2',
            # navigation.rviz uses relative topics; they resolve here.
            namespace=robot_id,
            arguments=['-d', rviz_config],
            output='screen',
            condition=IfCondition(rviz),
        ),
    ])
