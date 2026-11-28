from launch import LaunchDescription
from launch.actions import (DeclareLaunchArgument, GroupAction,
                            IncludeLaunchDescription, OpaqueFunction)
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.logging import get_logger
from launch.substitutions import Command, LaunchConfiguration, PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue
from launch_ros.substitutions import FindPackageShare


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
    port = LaunchConfiguration('port')
    baudrate = LaunchConfiguration('baudrate')
    wheel_base = LaunchConfiguration('wheel_base')
    wheel_radius = LaunchConfiguration('wheel_radius')
    odom_linear_scale = LaunchConfiguration('odom_linear_scale')
    sonar_max_range = LaunchConfiguration('sonar_max_range')
    sonar_publish_mode = LaunchConfiguration('sonar_publish_mode')
    max_wheel_speed_mm_s = LaunchConfiguration('max_wheel_speed_mm_s')
    speed_scale = LaunchConfiguration('speed_scale')
    invert_left = LaunchConfiguration('invert_left')
    invert_right = LaunchConfiguration('invert_right')
    odom_invert_left = LaunchConfiguration('odom_invert_left')
    odom_invert_right = LaunchConfiguration('odom_invert_right')
    base_frame = LaunchConfiguration('base_frame')
    odom_frame = LaunchConfiguration('odom_frame')
    initial_mode = LaunchConfiguration('initial_mode')
    use_sim_time = LaunchConfiguration('use_sim_time')
    lidar_yaw = LaunchConfiguration('lidar_yaw')
    ekf_params_file = LaunchConfiguration('ekf_params_file')

    default_ekf_params = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'config',
        'ekf.yaml',
    ])

    robot_xacro = PathJoinSubstitution([
        FindPackageShare('robot_description'),
        'urdf',
        'robot.urdf.xacro',
    ])
    # use_ros2_control:=false: duong hardware khong chay controller_manager
    # (stm32_bridge lo viec dieu khien + odometry). Neu de mac dinh true, URDF
    # van nhet block <ros2_control> voi plugin diffdrive_arduino tro vao
    # /dev/ttyUSB0 -- dung cong RPLiDAR. Hien vo hai vi khong ai nap no, nhung
    # la min: chay ros2_control_node mot cai la gianh cong LiDAR.
    robot_description = ParameterValue(
        Command(['xacro ', robot_xacro,
                 ' use_sim:=false use_ros2_control:=false',
                 ' lidar_yaw:=', lidar_yaw]),
        value_type=str,
    )

    stm32_bridge_launch = PathJoinSubstitution([
        FindPackageShare('stm32_bridge'),
        'launch',
        'stm32_bridge.launch.py',
    ])
    mode_manager_config = PathJoinSubstitution([
        FindPackageShare('robot_control'),
        'config',
        'mode_manager.yaml',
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
        DeclareLaunchArgument('wheel_base', default_value='0.4714',
                              description='Calibrated effective wheel base for '
                                          'real-robot differential odometry; '
                                          'physical/CAD separation is 0.4325 m.'),
        DeclareLaunchArgument('wheel_radius', default_value='0.09725',
                              description='Real wheel radius for odometry.'),
        DeclareLaunchArgument('odom_linear_scale', default_value='1.0',
                              description='Odometry-only translation scale '
                                          '(Localization V2); 1.0 = unchanged.'),
        DeclareLaunchArgument('max_wheel_speed_mm_s', default_value='250.0',
                              description='Peak wheel speed safety limit.'),
        DeclareLaunchArgument('sonar_max_range', default_value='2.0',
                              description='stm32_bridge: longest sonar echo published as a '
                                          'range (NaN beyond). navigation.launch.py raises it '
                                          'with sonar_mode (robot/docs/sonar-perception.md).'),
        DeclareLaunchArgument('sonar_publish_mode', default_value='every_frame',
                              description='stm32_bridge: every_frame (each FB frame, ~40 Hz) or '
                                          'on_change (a new reading + 0.2 s heartbeat). '
                                          'navigation.launch.py picks on_change with '
                                          'sonar_mode (robot/docs/sonar-perception.md).'),
        DeclareLaunchArgument(
            'speed_scale', default_value='1.0',
            description='Real-robot command scale; 1.0 applies no hidden scaling.'),
        DeclareLaunchArgument(
            'invert_left', default_value='false',
            description='Invert left wheel command for the installed drivetrain.'),
        DeclareLaunchArgument(
            'invert_right', default_value='false',
            description='Invert right wheel command for the installed drivetrain.'),
        DeclareLaunchArgument(
            'odom_invert_left', default_value='false',
            description='Invert left feedback count sign for odometry only.'),
        DeclareLaunchArgument(
            'odom_invert_right', default_value='false',
            description='Invert right feedback count sign for odometry only.'),
        DeclareLaunchArgument('base_frame', default_value='base_footprint',
                              description='Bridge odometry child frame.'),
        DeclareLaunchArgument('odom_frame', default_value='odom',
                              description='Bridge odometry parent frame.'),
        DeclareLaunchArgument('initial_mode', default_value='manual',
                              description='manual or explore.'),
        DeclareLaunchArgument('use_sim_time', default_value='false',
                              description='Use simulation clock.'),
        DeclareLaunchArgument(
            'require_motion_permit', default_value='false',
            description='ADR-0049 motion gate. Must be true whenever '
                        'fleet_bridge has commands_enabled: true.'),
        DeclareLaunchArgument(
            'require_stm32_link', default_value='true',
            description='Latch the Nav2 branch when the STM32 link is lost '
                        'while Nav2 is driving, until that goal has ended.'),
        # Measured 2026-10-15: in the straight corridor the walls appear
        # rotated 12.5-13.3 deg in the scan while wheel odometry and the
        # LiDAR wall distances show the robot driving parallel to them (4
        # passes, 2 days, both directions, scan handedness checked). Offline
        # AMCL replays: lateral error -0.09..-0.20 m at 0 rad, 0.02-0.04 m at
        # this value. Pass lidar_yaw:=0.0 to roll back without rebuilding.
        DeclareLaunchArgument(
            'lidar_yaw', default_value='-0.2225',
            description='Real-robot base_link->lidar_link yaw calibration '
                        '(rad). 0.0 = nominal CAD mount.'),
        DeclareLaunchArgument(
            'ekf_params_file', default_value=default_ekf_params,
            description='robot_localization EKF parameter file. Default '
                        'ekf.yaml fuses wheel twist + BNO085 yaw; '
                        'ekf_wheel_only.yaml is a heading experiment.'),
        Node(
            package='robot_state_publisher',
            executable='robot_state_publisher',
            name='robot_state_publisher',
            namespace=robot_id,
            output='screen',
            parameters=[{
                'robot_description': robot_description,
                'use_sim_time': ParameterValue(
                    use_sim_time, value_type=bool),
            }],
        ),

        # Include arguments share the launch context unless explicitly scoped.
        # Keep STM32 publish_tf=false local so it cannot disable camera TF.
        GroupAction(scoped=True, actions=[
            IncludeLaunchDescription(
                PythonLaunchDescriptionSource(stm32_bridge_launch),
                launch_arguments={
                    'robot_id': robot_id,
                    'port': port,
                    'baudrate': baudrate,
                    'wheel_base': wheel_base,
                    'wheel_radius': wheel_radius,
                    'odom_linear_scale': odom_linear_scale,
                    'sonar_max_range': sonar_max_range,
                    'sonar_publish_mode': sonar_publish_mode,
                    'max_wheel_speed_mm_s': max_wheel_speed_mm_s,
                    'speed_scale': speed_scale,
                    'invert_left': invert_left,
                    'invert_right': invert_right,
                    'odom_invert_left': odom_invert_left,
                    'odom_invert_right': odom_invert_right,
                    'odom_frame': odom_frame,
                    'base_frame': base_frame,
                    'publish_odom': 'true',
                    'publish_tf': 'false',
                }.items(),
            ),
        ]),

        # The EKF is the only odom -> base_footprint TF owner on real hardware.
        # Input (default ekf.yaml): wheel/odom (vx + vyaw) and imu/data
        # (relative yaw). ekf_wheel_only.yaml drops imu/data for experiments.
        # Output: odom, remapped from robot_localization's default name.
        Node(
            package='robot_localization',
            executable='ekf_node',
            name='ekf_filter_node',
            namespace=robot_id,
            output='screen',
            parameters=[
                ekf_params_file,
                {
                    'use_sim_time': ParameterValue(
                        use_sim_time, value_type=bool),
                    'odom_frame': odom_frame,
                    'world_frame': odom_frame,
                    'base_link_frame': base_frame,
                },
            ],
            remappings=[('odometry/filtered', 'odom')],
        ),

        Node(
            package='robot_control',
            executable='mode_manager_node',
            name='mode_manager_node',
            namespace=robot_id,
            output='screen',
            parameters=[
                mode_manager_config,
                {
                    'initial_mode': initial_mode,
                    'manual_timeout': 0.5,
                    'nav_timeout': 0.5,
                    'require_motion_permit': ParameterValue(
                        LaunchConfiguration('require_motion_permit'),
                        value_type=bool),
                    'require_stm32_link': ParameterValue(
                        LaunchConfiguration('require_stm32_link'),
                        value_type=bool),
                },
            ],
        ),

    ])
