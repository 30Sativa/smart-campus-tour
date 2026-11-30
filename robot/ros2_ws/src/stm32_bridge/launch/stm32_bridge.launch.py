# =============================================================================
# stm32_bridge.launch.py
# Run /cmd_vel -> USB Serial -> STM32 bridge for the real robot.
# =============================================================================
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue


def generate_launch_description():
    robot_id = LaunchConfiguration('robot_id')
    port = LaunchConfiguration('port')
    baudrate = LaunchConfiguration('baudrate')
    wheel_base = LaunchConfiguration('wheel_base')
    wheel_radius = LaunchConfiguration('wheel_radius')
    odom_linear_scale = LaunchConfiguration('odom_linear_scale')
    steps_per_rev = LaunchConfiguration('steps_per_rev')
    microstep = LaunchConfiguration('microstep')
    gear_ratio = LaunchConfiguration('gear_ratio')
    max_steps_per_sec = LaunchConfiguration('max_steps_per_sec')
    max_wheel_speed_mm_s = LaunchConfiguration('max_wheel_speed_mm_s')
    send_rate_hz = LaunchConfiguration('send_rate_hz')
    cmd_timeout = LaunchConfiguration('cmd_timeout')
    invert_left = LaunchConfiguration('invert_left')
    invert_right = LaunchConfiguration('invert_right')
    odom_invert_left = LaunchConfiguration('odom_invert_left')
    odom_invert_right = LaunchConfiguration('odom_invert_right')
    speed_scale = LaunchConfiguration('speed_scale')
    publish_odom = LaunchConfiguration('publish_odom')
    publish_tf = LaunchConfiguration('publish_tf')
    odom_frame = LaunchConfiguration('odom_frame')
    base_frame = LaunchConfiguration('base_frame')
    publish_sonar = LaunchConfiguration('publish_sonar')
    sonar1_topic = LaunchConfiguration('sonar1_topic')
    sonar2_topic = LaunchConfiguration('sonar2_topic')
    sonar3_topic = LaunchConfiguration('sonar3_topic')
    sonar4_topic = LaunchConfiguration('sonar4_topic')
    sonar1_frame = LaunchConfiguration('sonar1_frame')
    sonar2_frame = LaunchConfiguration('sonar2_frame')
    sonar3_frame = LaunchConfiguration('sonar3_frame')
    sonar4_frame = LaunchConfiguration('sonar4_frame')
    sonar_min_range = LaunchConfiguration('sonar_min_range')
    sonar_max_range = LaunchConfiguration('sonar_max_range')
    sonar_field_of_view = LaunchConfiguration('sonar_field_of_view')
    sonar_publish_mode = LaunchConfiguration('sonar_publish_mode')
    sonar_heartbeat_period = LaunchConfiguration('sonar_heartbeat_period')
    feedback_timeout = LaunchConfiguration('feedback_timeout')
    feedback_recovery_time = LaunchConfiguration('feedback_recovery_time')
    serial_write_stall_timeout = LaunchConfiguration('serial_write_stall_timeout')
    ekf_toggle_service = LaunchConfiguration('ekf_toggle_service')
    feedback_counts_are_cumulative = LaunchConfiguration(
        'feedback_counts_are_cumulative')
    feedback_rate_warn_hz = LaunchConfiguration('feedback_rate_warn_hz')
    reset_odom_on_start = LaunchConfiguration('reset_odom_on_start')
    odom_covariance_diagonal = LaunchConfiguration('odom_covariance_diagonal')
    twist_covariance_diagonal = LaunchConfiguration('twist_covariance_diagonal')
    enable_head = LaunchConfiguration('enable_head')
    enable_contactor = LaunchConfiguration('enable_contactor')
    enable_motor_alarm = LaunchConfiguration('enable_motor_alarm')
    enable_motor_encoder = LaunchConfiguration('enable_motor_encoder')
    encoder_counts_per_step_left = LaunchConfiguration('encoder_counts_per_step_left')
    encoder_counts_per_step_right = LaunchConfiguration('encoder_counts_per_step_right')
    encoder_sign_left = LaunchConfiguration('encoder_sign_left')
    encoder_sign_right = LaunchConfiguration('encoder_sign_right')
    head_auto_home = LaunchConfiguration('head_auto_home')
    head_park_on_shutdown = LaunchConfiguration('head_park_on_shutdown')
    contactor_on_at_startup = LaunchConfiguration('contactor_on_at_startup')

    return LaunchDescription([
        DeclareLaunchArgument(
            'enable_head', default_value='true',
            description='PAN/TILT head interface (head/set, head/jog, head/step, '
                        'head/state, head/stop|off|zero). Needs rebuilt '
                        'bus_interfaces and firmware with 24-field FB; see '
                        'HEAD_CONTROL.md.'),
        DeclareLaunchArgument(
            'enable_contactor', default_value='true',
            description='contactor/set and contactor/state (STM32 PA10). '
                        'Independent of enable_head.'),
        DeclareLaunchArgument(
            'enable_motor_alarm', default_value='true',
            description='Log + /diagnostics for the two HBS57H ALM inputs '
                        '(FB fields 24-27). Monitoring only: never stops the '
                        'wheels. Older firmware is detected and ignored.'),
        DeclareLaunchArgument(
            'enable_motor_encoder', default_value='true',
            description='Compare the real motor encoders (FB fields 28-32) with '
                        'the STEP counts: log, /diagnostics motor_encoder, '
                        'wheel/encoder_raw. Monitoring only: odometry stays on '
                        'STEP counts, wheels are never stopped. Older firmware '
                        'is detected and ignored.'),
        DeclareLaunchArgument(
            'encoder_counts_per_step_left', default_value='2.5',
            description='Measured left encoder counts per STEP pulse '
                        '(0 = uncalibrated: only the no-motion check runs). '
                        '2.5 measured 2026-11-20, robot/docs/encoder-bench-2026-11-20.md.'),
        DeclareLaunchArgument(
            'encoder_counts_per_step_right', default_value='2.5',
            description='Measured right encoder counts per STEP pulse (0 = uncalibrated). '
                        '2.5 measured 2026-11-20.'),
        DeclareLaunchArgument(
            'encoder_sign_left', default_value='-1',
            description='+1/-1: left encoder count sign for a positive firmware '
                        'STEP count (0 = unknown, direction check off). '
                        '-1 measured 2026-11-20.'),
        DeclareLaunchArgument(
            'encoder_sign_right', default_value='1',
            description='+1/-1: right encoder count sign (0 = unknown). '
                        '+1 measured 2026-11-20.'),
        DeclareLaunchArgument(
            'head_auto_home', default_value='true',
            description='HOME the PAN/TILT head automatically after the STM32 '
                        'boots (PAN right to the stop, TILT down to the stop, '
                        'then both back to 0).'),
        DeclareLaunchArgument(
            'head_park_on_shutdown', default_value='true',
            description='Move the head to 0/0 when the bridge shuts down so the '
                        'next HOME starts near the front.'),
        DeclareLaunchArgument(
            'contactor_on_at_startup', default_value='true',
            description='Switch the contactor ON once at bridge startup if the '
                        'first feedback frame reports it OFF.'),
        DeclareLaunchArgument(
            'robot_id', default_value='',
            description='ROS namespace for this robot. Empty preserves the '
                        'single-robot graph.'),
        DeclareLaunchArgument(
            'port',
            default_value='/dev/ttyACM0',
            description='USB CDC serial port connected to the STM32.'),
        DeclareLaunchArgument(
            'baudrate',
            default_value='115200',
            description='Serial baudrate. USB CDC may ignore it, but keep it stable.'),
        DeclareLaunchArgument(
            'wheel_base',
            default_value='0.4714',
            description='Calibrated effective wheel base for real-robot '
                        'differential odometry in meters (physical/CAD wheel '
                        'separation remains 0.4325 m).'),
        DeclareLaunchArgument(
            'wheel_radius',
            default_value='0.09725',
            description='Wheel radius in meters, used for odometry.'),
        DeclareLaunchArgument(
            'odom_linear_scale',
            default_value='1.0',
            description='Odometry-only translation scale (Localization V2). '
                        '1.0 = unchanged. Does not affect rotation, commands '
                        'or joint_states.'),
        DeclareLaunchArgument(
            'steps_per_rev',
            default_value='200.0',
            description='Motor full steps per revolution, used for odometry.'),
        DeclareLaunchArgument(
            'microstep',
            default_value='8.0',
            description='Driver microstep multiplier, used for odometry.'),
        DeclareLaunchArgument(
            'gear_ratio',
            default_value='10.0',
            description='Motor-to-wheel gear ratio, used for odometry.'),
        DeclareLaunchArgument(
            'max_steps_per_sec',
            default_value='12000.0',
            description='Firmware STEP rate clamp. A count delta the firmware '
                        'could not have issued at this rate is treated as an '
                        'MCU reboot, so do not set it below the real clamp.'),
        DeclareLaunchArgument(
            'max_wheel_speed_mm_s',
            default_value='250.0',
            description='Scale the wheel pair when its peak exceeds this '
                        'speed in mm/s.'),
        DeclareLaunchArgument(
            'send_rate_hz',
            default_value='50.0',
            description='How often to send commands to the STM32: the newest /cmd_vel each tick. At '
                        'least twice the rate the command changes (velocity_smoother 20 Hz): at 20 Hz '
                        'the timer drifted against the smoother, skipped a step and then sent a double '
                        'one (robot 30/11/2026, robot/docs/nav2-baseline-v4.md).'),
        DeclareLaunchArgument(
            'cmd_timeout',
            default_value='0.5',
            description='Send stop if no /cmd_vel arrives for this many seconds.'),
        DeclareLaunchArgument(
            'invert_left',
            default_value='false',
            description='Invert left wheel command sign for the installed drivetrain.'),
        DeclareLaunchArgument(
            'invert_right',
            default_value='false',
            description='Invert right wheel command sign for the installed drivetrain.'),
        DeclareLaunchArgument(
            'odom_invert_left',
            default_value='false',
            description='Invert left feedback count sign for odometry only.'),
        DeclareLaunchArgument(
            'odom_invert_right',
            default_value='false',
            description='Invert right feedback count sign for odometry only.'),
        DeclareLaunchArgument(
            'speed_scale',
            default_value='1.0',
            description='Scale wheel commands before invert and pair scaling; '
                        '1.0 applies no hidden scaling.'),
        DeclareLaunchArgument(
            'publish_odom',
            default_value='true',
            description='Publish wheel-only nav_msgs/Odometry on wheel/odom.'),
        DeclareLaunchArgument(
            'publish_tf',
            default_value='true',
            description='Broadcast odom -> base_frame TF.'),
        DeclareLaunchArgument(
            'odom_frame',
            default_value='odom',
            description='Odometry parent frame.'),
        DeclareLaunchArgument(
            'base_frame',
            default_value='base_footprint',
            description='Robot base child frame for odom TF. Must match '
                        'SLAM/Nav2 base_frame (base_footprint in this stack).'),
        DeclareLaunchArgument(
            'publish_sonar',
            default_value='true',
            description='Publish the four SR04T readings as sensor_msgs/Range.'),
        DeclareLaunchArgument(
            'sonar1_topic',
            default_value='ultrasonic/sonar1/range',
            description='SONAR1 Range topic.'),
        DeclareLaunchArgument(
            'sonar2_topic',
            default_value='ultrasonic/sonar2/range',
            description='SONAR2 Range topic.'),
        DeclareLaunchArgument(
            'sonar3_topic',
            default_value='ultrasonic/sonar3/range',
            description='SONAR3 Range topic.'),
        DeclareLaunchArgument(
            'sonar4_topic',
            default_value='ultrasonic/sonar4/range',
            description='SONAR4 Range topic.'),
        DeclareLaunchArgument(
            'sonar1_frame',
            default_value='sonar1_link',
            description='SONAR1 Range frame id; temporary front TF is in robot_description.'),
        DeclareLaunchArgument(
            'sonar2_frame',
            default_value='sonar2_link',
            description='SONAR2 Range frame id; temporary rear TF is in robot_description.'),
        DeclareLaunchArgument(
            'sonar3_frame',
            default_value='sonar3_link',
            description='SONAR3 Range frame id; add its TF in robot_description if used for obstacle avoidance.'),
        DeclareLaunchArgument(
            'sonar4_frame',
            default_value='sonar4_link',
            description='SONAR4 Range frame id; add its TF in robot_description if used for obstacle avoidance.'),
        DeclareLaunchArgument(
            'sonar_min_range',
            default_value='0.20',
            description='Minimum accepted SR04T range in metres.'),
        DeclareLaunchArgument(
            'sonar_max_range',
            default_value='2.0',
            description='Maximum accepted SR04T range in metres. Kept short '
                        '(local costmap sonar_layer consumer) so the wide '
                        'SR04T beam does not smear into a false wall at '
                        'range; see docs/phase3-nav2.md section 7.'),
        DeclareLaunchArgument(
            'sonar_field_of_view',
            default_value='0.52',
            description='SR04T field of view in radians.'),
        DeclareLaunchArgument(
            'sonar_publish_mode',
            default_value='every_frame',
            description='every_frame = each sonar Range with every FB frame '
                        '(~40 Hz). on_change = only when its (mm, valid) '
                        'changes, plus a heartbeat every '
                        'sonar_heartbeat_period; navigation.launch.py uses it '
                        'with the sonar guard (robot/docs/sonar-perception.md).'),
        DeclareLaunchArgument(
            'sonar_heartbeat_period',
            default_value='0.2',
            description='on_change only: an unchanged sonar reading is '
                        'published again on the first FB frame this many '
                        'seconds after the last one, (0, 0.5]. Keeps it well '
                        'inside collision_monitor source_timeout (1.0 s).'),
        DeclareLaunchArgument(
            'feedback_timeout',
            default_value='0.4',
            description='Hold the wheels (STOP only) if no STM32 feedback '
                        'is received for this many seconds.'),
        DeclareLaunchArgument(
            'feedback_recovery_time',
            default_value='0.5',
            description='After a fault, feedback must stay steady this long '
                        'before wheel commands are sent again.'),
        DeclareLaunchArgument(
            'serial_write_stall_timeout',
            default_value='1.0',
            description='Close and reopen the port if the kernel refuses '
                        'serial output for this many seconds.'),
        DeclareLaunchArgument(
            'ekf_toggle_service',
            default_value='toggle',
            description='robot_localization service that pauses the EKF while '
                        'feedback is missing. Empty disables the pause.'),
        DeclareLaunchArgument(
            'feedback_counts_are_cumulative',
            default_value='true',
            description='Treat feedback counts as cumulative instead of per-sample delta.'),
        DeclareLaunchArgument(
            'feedback_rate_warn_hz',
            default_value='2.0',
            description='Maximum warning rate for feedback timeout/count issues.'),
        DeclareLaunchArgument(
            'reset_odom_on_start',
            default_value='true',
            description='Use the first cumulative feedback sample as the zero baseline.'),
        DeclareLaunchArgument(
            'odom_covariance_diagonal',
            default_value='[0.01, 0.01, 99999.0, 99999.0, 99999.0, 0.1]',
            description='Six diagonal covariance values for odom pose.'),
        DeclareLaunchArgument(
            'twist_covariance_diagonal',
            default_value='[0.01, 0.0025, 99999.0, 99999.0, 99999.0, 0.1]',
            description='Six diagonal covariance values for odom twist.'),

        Node(
            package='stm32_bridge',
            executable='stm32_bridge_node',
            name='stm32_bridge_node',
            namespace=robot_id,
            output='screen',
            parameters=[{
                'port': port,
                'baudrate': ParameterValue(baudrate, value_type=int),
                'wheel_base': ParameterValue(wheel_base, value_type=float),
                'wheel_radius': ParameterValue(wheel_radius, value_type=float),
                'odom_linear_scale': ParameterValue(odom_linear_scale, value_type=float),
                'steps_per_rev': ParameterValue(steps_per_rev, value_type=float),
                'microstep': ParameterValue(microstep, value_type=float),
                'gear_ratio': ParameterValue(gear_ratio, value_type=float),
                'max_steps_per_sec': ParameterValue(
                    max_steps_per_sec, value_type=float),
                'max_wheel_speed_mm_s': ParameterValue(
                    max_wheel_speed_mm_s, value_type=float),
                'send_rate_hz': ParameterValue(send_rate_hz, value_type=float),
                'cmd_timeout': ParameterValue(cmd_timeout, value_type=float),
                'invert_left': ParameterValue(invert_left, value_type=bool),
                'invert_right': ParameterValue(invert_right, value_type=bool),
                'odom_invert_left': ParameterValue(
                    odom_invert_left, value_type=bool),
                'odom_invert_right': ParameterValue(
                    odom_invert_right, value_type=bool),
                'speed_scale': ParameterValue(speed_scale, value_type=float),
                'publish_odom': ParameterValue(publish_odom, value_type=bool),
                'publish_tf': ParameterValue(publish_tf, value_type=bool),
                'odom_frame': odom_frame,
                'base_frame': base_frame,
                'publish_sonar': ParameterValue(
                    publish_sonar, value_type=bool),
                'sonar1_topic': sonar1_topic,
                'sonar2_topic': sonar2_topic,
                'sonar3_topic': sonar3_topic,
                'sonar4_topic': sonar4_topic,
                'sonar1_frame': sonar1_frame,
                'sonar2_frame': sonar2_frame,
                'sonar3_frame': sonar3_frame,
                'sonar4_frame': sonar4_frame,
                'sonar_min_range': ParameterValue(
                    sonar_min_range, value_type=float),
                'sonar_max_range': ParameterValue(
                    sonar_max_range, value_type=float),
                'sonar_field_of_view': ParameterValue(
                    sonar_field_of_view, value_type=float),
                'sonar_publish_mode': ParameterValue(
                    sonar_publish_mode, value_type=str),
                'sonar_heartbeat_period': ParameterValue(
                    sonar_heartbeat_period, value_type=float),
                'feedback_timeout': ParameterValue(
                    feedback_timeout, value_type=float),
                'feedback_recovery_time': ParameterValue(
                    feedback_recovery_time, value_type=float),
                'serial_write_stall_timeout': ParameterValue(
                    serial_write_stall_timeout, value_type=float),
                'ekf_toggle_service': ParameterValue(
                    ekf_toggle_service, value_type=str),
                'feedback_counts_are_cumulative': ParameterValue(
                    feedback_counts_are_cumulative, value_type=bool),
                'feedback_rate_warn_hz': ParameterValue(
                    feedback_rate_warn_hz, value_type=float),
                'reset_odom_on_start': ParameterValue(
                    reset_odom_on_start, value_type=bool),
                'odom_covariance_diagonal': odom_covariance_diagonal,
                'twist_covariance_diagonal': twist_covariance_diagonal,
                'enable_head': ParameterValue(enable_head, value_type=bool),
                'enable_contactor': ParameterValue(
                    enable_contactor, value_type=bool),
                'enable_motor_alarm': ParameterValue(
                    enable_motor_alarm, value_type=bool),
                'enable_motor_encoder': ParameterValue(
                    enable_motor_encoder, value_type=bool),
                'encoder_counts_per_step_left': ParameterValue(
                    encoder_counts_per_step_left, value_type=float),
                'encoder_counts_per_step_right': ParameterValue(
                    encoder_counts_per_step_right, value_type=float),
                'encoder_sign_left': ParameterValue(encoder_sign_left, value_type=int),
                'encoder_sign_right': ParameterValue(encoder_sign_right, value_type=int),
                'head_auto_home': ParameterValue(head_auto_home, value_type=bool),
                'head_park_on_shutdown': ParameterValue(
                    head_park_on_shutdown, value_type=bool),
                'contactor_on_at_startup': ParameterValue(
                    contactor_on_at_startup, value_type=bool),
            }],
        ),
    ])
