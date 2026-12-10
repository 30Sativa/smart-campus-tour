import math
import os
import threading
import time
from typing import Callable, Optional, Sequence, Tuple

from diagnostic_msgs.msg import DiagnosticArray, DiagnosticStatus, KeyValue
from geometry_msgs.msg import TransformStamped, Twist
from nav_msgs.msg import Odometry
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import Imu, JointState, Range
from tf2_ros import TransformBroadcaster

from stm32_bridge.head_link import next_seq
from stm32_bridge.imu_health import ImuHealth, parse_fb_counters, WARN as IMU_WARN
from stm32_bridge.link_supervisor import (
    ERROR as LINK_ERROR, FEEDBACK_LOST, FilterSwitch, LinkSupervisor,
)
from stm32_bridge.motor_alarm import (
    MotorAlarmHealth, parse_fb_alarm, ERROR as ALARM_ERROR, WARN as ALARM_WARN)
from stm32_bridge.motor_encoder import (
    MotorEncoderMonitor, WheelCalibration, parse_fb_encoder)
from stm32_bridge.sonar_publish import (
    DEFAULT_SONAR_HEARTBEAT, DEFAULT_SONAR_PUBLISH_MODE, MAX_SONAR_HEARTBEAT,
    SONAR_PUBLISH_MODES, SonarPublishGate, valid_heartbeat)

try:
    import serial
    from serial import SerialException
except ImportError:  # pragma: no cover - depends on host ROS environment
    serial = None

    class SerialException(Exception):
        pass


UINT32_MODULO = 2 ** 32
INT32_MODULO = 2 ** 32
INT32_HALF_RANGE = 2 ** 31
# Effective wheel base calibrated from real-robot point turns. This is
# intentionally different from the 0.4325 m physical/CAD wheel separation.
DEFAULT_WHEEL_BASE = 0.4714
# wheel/encoder_raw (std_msgs/Int32MultiArray): raw FB values, firmware
# conventions (STEP = logical direction, encoder = wiring direction, uncalibrated).
ENCODER_RAW_LAYOUT = ('state,left_step,right_step,left_encoder,right_encoder,'
                      'left_transition_errors,right_transition_errors')
DEFAULT_WHEEL_RADIUS = 0.09725
DEFAULT_ODOM_COVARIANCE_DIAGONAL = [
    0.01,
    0.01,
    99999.0,
    99999.0,
    99999.0,
    0.1,
]
DEFAULT_TWIST_COVARIANCE_DIAGONAL = [
    0.01,
    0.0025,
    99999.0,
    99999.0,
    99999.0,
    0.1,
]

# Added to the elapsed time when bounding a plausible STEP delta: covers frame
# timing jitter. The rate itself is the firmware's hard clamp, so no margin.
COUNT_JUMP_SLACK_S = 0.1
# Longest stretch the wheels can keep stepping unseen: the feedback timeout
# gates CMD, then the firmware's 500 ms ISR watchdog stops the pulses.
FIRMWARE_ISR_WATCHDOG_S = 0.5
# Above this host-side gap (and twice the frame's own dt_ms) the frame covers
# more motion than its dt_ms says, so twist is averaged over the gap instead.
TWIST_GAP_MIN_S = 0.25
# A yaw step the wheels cannot explain means the BNO085 restarted from a new
# zero. In 200k recorded frames the largest step outside such a restart was
# 1 degree, and none exceeded 5.
IMU_HEADING_STEP_RAD = math.radians(10.0)

# Report huong ma firmware dang stream (BNO08X_USE_GAME_ROTATION_VECTOR).
# game_rotation_vector (0x08, mac dinh): gyro + accel, khong tu ke -> yaw_acc
#   khong mo ta sai so heading, dung variance co dinh.
# rotation_vector (0x05, firmware cu): yaw_acc = muc hieu chuan tu ke.
IMU_ORIENTATION_REPORTS = ('game_rotation_vector', 'rotation_vector')
DEFAULT_IMU_ORIENTATION_REPORT = 'game_rotation_vector'
# ~5.7 do 1-sigma. EKF dung yaw IMU tuong doi (imu0_relative); do tren xe
# that, yaw khong tu ke lech LiDAR 3-4 % moi vong quay va troi < 0.5 do/phut.
GAME_ROTATION_VECTOR_YAW_VARIANCE = 0.01

# Variance cua yaw theo muc accuracy BNO08x bao ve (truong yaw_acc cua khung FB).
# Chi dung voi rotation_vector.
# 0 = tu ke chua hieu chuan: heading van co gia tri nhung co the sai hang chuc do.
IMU_YAW_VARIANCE_BY_ACCURACY = {
    3: 0.0020,    # ~2.5 do 1-sigma
    2: 0.0100,    # ~5.7 do
    1: 0.0500,    # ~13 do
    0: 1.0000,    # ~57 do -- coi nhu khong dung duoc
}
# Firmware cu khong gui yaw_acc: gia dinh trung binh thay vi tin tuyet doi.
DEFAULT_IMU_YAW_VARIANCE = 0.05
# Roll/pitch khong duoc do (chi publish yaw, va xe chay nen phang).
IMU_UNMEASURED_VARIANCE = 99999.0


def imu_yaw_variance(yaw_acc: Optional[int]) -> float:
    """Variance cua yaw ung voi muc accuracy. None = firmware khong gui."""
    if yaw_acc is None:
        return DEFAULT_IMU_YAW_VARIANCE
    return IMU_YAW_VARIANCE_BY_ACCURACY.get(yaw_acc, DEFAULT_IMU_YAW_VARIANCE)


def imu_orientation_variance(yaw_acc: Optional[int],
                             orientation_report: str) -> float:
    """Variance cua yaw cho report huong firmware dang dung."""
    if orientation_report == 'game_rotation_vector':
        return GAME_ROTATION_VECTOR_YAW_VARIANCE
    return imu_yaw_variance(yaw_acc)


def yaw_to_quaternion_z(yaw_rad: float) -> Tuple[float, float]:
    """Yaw (radian) -> (z, w) cua quaternion xoay quanh truc Z. x = y = 0."""
    half = yaw_rad / 2.0
    return math.sin(half), math.cos(half)


class Stm32BridgeNode(Node):
    """Bridge /cmd_vel commands and STM32 feedback for wheel odometry."""

    def __init__(self):
        super().__init__('stm32_bridge_node')

        self.declare_parameter('port', '/dev/ttyACM0')
        self.declare_parameter('baudrate', 115200)
        self.declare_parameter('wheel_base', DEFAULT_WHEEL_BASE)
        self.declare_parameter('wheel_radius', DEFAULT_WHEEL_RADIUS)
        # Odometry-only correction of the travelled distance (Localization V2).
        # 1.0 = unchanged. Scales the translation integrated from STEP counts,
        # not the rotation, not the commands sent to the STM32 and not
        # joint_states. Set it from a measured straight run
        # (measured / wheel-odom distance); see robot/docs/localization-v2.md.
        self.declare_parameter('odom_linear_scale', 1.0)
        self.declare_parameter('steps_per_rev', 200.0)
        self.declare_parameter('microstep', 8.0)
        self.declare_parameter('gear_ratio', 10.0)
        self.declare_parameter('max_steps_per_sec', 12000.0)
        self.declare_parameter('max_wheel_speed_mm_s', 250.0)
        self.declare_parameter('send_rate_hz', 20.0)
        self.declare_parameter('cmd_timeout', 0.5)
        # The installed drivetrain's logical + direction is opposite to ROS
        # base_link forward.  Keep the correction at the ROS/serial boundary;
        # firmware feedback counts remain in their logical wheel convention.
        self.declare_parameter('invert_left', False)
        self.declare_parameter('invert_right', False)
        self.declare_parameter('odom_invert_left', False)
        self.declare_parameter('odom_invert_right', False)
        self.declare_parameter('speed_scale', 1.0)
        self.declare_parameter('publish_odom', True)
        self.declare_parameter('publish_tf', True)
        self.declare_parameter('odom_frame', 'odom')
        # base_footprint, not base_link: the URDF already publishes
        # base_footprint -> base_link, and odom -> base_link would give
        # base_link two parents and break the TF tree.
        self.declare_parameter('base_frame', 'base_footprint')
        self.declare_parameter('publish_sonar', True)
        self.declare_parameter('sonar1_topic', 'ultrasonic/sonar1/range')
        self.declare_parameter('sonar2_topic', 'ultrasonic/sonar2/range')
        self.declare_parameter('sonar3_topic', 'ultrasonic/sonar3/range')
        self.declare_parameter('sonar4_topic', 'ultrasonic/sonar4/range')
        self.declare_parameter('sonar1_frame', 'sonar1_link')
        self.declare_parameter('sonar2_frame', 'sonar2_link')
        self.declare_parameter('sonar3_frame', 'sonar3_link')
        self.declare_parameter('sonar4_frame', 'sonar4_link')
        self.declare_parameter('sonar_min_range', 0.20)
        # 2.0 m (was 6.0): sonar feeds the local costmap's sonar_layer now.
        # Past ~2 m the ~30 deg SR04T beam smears into a wall-sized blob and
        # would poison cells the LiDAR already covers better. See
        # docs/phase3-nav2.md section 7.
        self.declare_parameter('sonar_max_range', 2.0)
        self.declare_parameter('sonar_field_of_view', 0.52)
        # every_frame = one Range per sonar per FB frame (~40 Hz, the firmware
        # re-measures each SR04T every 0.29-0.42 s). on_change = only a new
        # (mm, valid), plus the same reading again every sonar_heartbeat_period
        # (stm32_bridge/sonar_publish.py). navigation.launch.py picks on_change
        # when the sonar guard runs (robot/docs/sonar-perception.md).
        self.declare_parameter('sonar_publish_mode', DEFAULT_SONAR_PUBLISH_MODE)
        self.declare_parameter('sonar_heartbeat_period', DEFAULT_SONAR_HEARTBEAT)
        # Longest FB gap that is ridden through. Recorded maximum 117 ms at 97 %
        # host CPU, see README "Link Supervision" before changing it.
        self.declare_parameter('feedback_timeout', 0.4)
        # After a fault: how long feedback must stay steady before CMD may go out.
        self.declare_parameter('feedback_recovery_time', 0.5)
        # A TX line the kernel will not take for this long closes the port.
        self.declare_parameter('serial_write_stall_timeout', 1.0)
        # robot_localization service that pauses the EKF while FB is missing.
        # Empty disables it, and the EKF then predicts through the gap.
        self.declare_parameter('ekf_toggle_service', 'toggle')
        self.declare_parameter('feedback_counts_are_cumulative', True)
        self.declare_parameter('feedback_rate_warn_hz', 2.0)
        self.declare_parameter('reset_odom_on_start', True)
        self.declare_parameter('publish_imu', True)
        self.declare_parameter('imu_topic', 'imu/data')
        self.declare_parameter('imu_frame', 'imu_link')
        # FB yaw_valid=0 longer than this -> WARN + /diagnostics WARN (EKF then
        # runs on wheel odometry only). Does not change what is published.
        self.declare_parameter('imu_stale_timeout', 1.0)
        # Dau quay PAN/TILT + contactor (stm32_bridge/head_ros.py). Tat neu
        # chay voi firmware cu hoac moi truong chua build bus_interfaces moi.
        self.declare_parameter('enable_head', True)
        # Contactor PA10 (stm32_bridge/contactor_ros.py), doc lap voi dau quay.
        self.declare_parameter('enable_contactor', True)
        # ALM cua 2 driver HBS57H (FB truong 24-27, stm32_bridge/motor_alarm.py):
        # chi log + /diagnostics, KHONG dung banh xe hay doi odometry.
        self.declare_parameter('enable_motor_alarm', True)
        # Encoder that cua 2 motor (FB truong 28-32, stm32_bridge/motor_encoder.py):
        # so voi so xung STEP, log + /diagnostics + wheel/encoder_raw. CHI GIAM
        # SAT: odometry van tinh tu STEP. 0 = chua hieu chuan (chi kiem tra
        # "co STEP ma encoder khong quay"); dat sau khi do theo
        # firmware/stm32/motor_controller/docs/ENCODER_HBS57H.md.
        self.declare_parameter('enable_motor_encoder', True)
        self.declare_parameter('encoder_counts_per_step_left', 0.0)
        self.declare_parameter('encoder_counts_per_step_right', 0.0)
        self.declare_parameter('encoder_sign_left', 0)
        self.declare_parameter('encoder_sign_right', 0)
        # Phai khop BNO08X_USE_GAME_ROTATION_VECTOR cua firmware dang nap.
        self.declare_parameter(
            'imu_orientation_report', DEFAULT_IMU_ORIENTATION_REPORT)
        self.declare_parameter(
            'odom_covariance_diagonal',
            DEFAULT_ODOM_COVARIANCE_DIAGONAL,
        )
        self.declare_parameter(
            'twist_covariance_diagonal',
            DEFAULT_TWIST_COVARIANCE_DIAGONAL,
        )

        self.port = self.get_parameter('port').value
        self.baudrate = int(self.get_parameter('baudrate').value)
        self.wheel_base = float(self.get_parameter('wheel_base').value)
        self.wheel_radius = float(self.get_parameter('wheel_radius').value)
        requested_scale = float(self.get_parameter('odom_linear_scale').value)
        self.odom_linear_scale = self._valid_odom_linear_scale(requested_scale)
        if self.odom_linear_scale != requested_scale:
            self.get_logger().warn(
                f'odom_linear_scale={requested_scale} outside [0.8, 1.2]. '
                'Falling back to 1.0.')
        self.steps_per_rev = float(self.get_parameter('steps_per_rev').value)
        self.microstep = float(self.get_parameter('microstep').value)
        self.gear_ratio = float(self.get_parameter('gear_ratio').value)
        self.max_steps_per_sec = float(
            self.get_parameter('max_steps_per_sec').value)
        self.max_wheel_speed_mm_s = float(
            self.get_parameter('max_wheel_speed_mm_s').value)
        self.send_rate_hz = float(self.get_parameter('send_rate_hz').value)
        self.cmd_timeout = float(self.get_parameter('cmd_timeout').value)
        self.invert_left = bool(self.get_parameter('invert_left').value)
        self.invert_right = bool(self.get_parameter('invert_right').value)
        self.odom_invert_left = bool(
            self.get_parameter('odom_invert_left').value)
        self.odom_invert_right = bool(
            self.get_parameter('odom_invert_right').value)
        self.speed_scale = float(self.get_parameter('speed_scale').value)
        self.publish_odom = bool(self.get_parameter('publish_odom').value)
        self.publish_tf = bool(self.get_parameter('publish_tf').value)
        self.odom_frame = str(self.get_parameter('odom_frame').value)
        self.base_frame = str(self.get_parameter('base_frame').value)
        self.publish_sonar = bool(self.get_parameter('publish_sonar').value)
        self.sonar1_topic = str(self.get_parameter('sonar1_topic').value)
        self.sonar2_topic = str(self.get_parameter('sonar2_topic').value)
        self.sonar3_topic = str(self.get_parameter('sonar3_topic').value)
        self.sonar4_topic = str(self.get_parameter('sonar4_topic').value)
        self.sonar1_frame = str(self.get_parameter('sonar1_frame').value)
        self.sonar2_frame = str(self.get_parameter('sonar2_frame').value)
        self.sonar3_frame = str(self.get_parameter('sonar3_frame').value)
        self.sonar4_frame = str(self.get_parameter('sonar4_frame').value)
        self.sonar_min_range = float(
            self.get_parameter('sonar_min_range').value)
        self.sonar_max_range = float(
            self.get_parameter('sonar_max_range').value)
        self.sonar_field_of_view = float(
            self.get_parameter('sonar_field_of_view').value)
        self.sonar_publish_mode = str(
            self.get_parameter('sonar_publish_mode').value)
        if self.sonar_publish_mode not in SONAR_PUBLISH_MODES:
            self.get_logger().error(
                f'sonar_publish_mode={self.sonar_publish_mode!r} not in '
                f'{SONAR_PUBLISH_MODES}; using {DEFAULT_SONAR_PUBLISH_MODE}.')
            self.sonar_publish_mode = DEFAULT_SONAR_PUBLISH_MODE
        self.sonar_heartbeat_period = float(
            self.get_parameter('sonar_heartbeat_period').value)
        if not valid_heartbeat(self.sonar_heartbeat_period):
            self.get_logger().error(
                f'sonar_heartbeat_period={self.sonar_heartbeat_period} outside '
                f'(0, {MAX_SONAR_HEARTBEAT}] s; using {DEFAULT_SONAR_HEARTBEAT}.')
            self.sonar_heartbeat_period = DEFAULT_SONAR_HEARTBEAT
        self._sonar_gate = SonarPublishGate(
            self.sonar_publish_mode, self.sonar_heartbeat_period)
        self.feedback_timeout = float(
            self.get_parameter('feedback_timeout').value)
        self.feedback_recovery_time = float(
            self.get_parameter('feedback_recovery_time').value)
        self.serial_write_stall_timeout = float(
            self.get_parameter('serial_write_stall_timeout').value)
        self.feedback_counts_are_cumulative = bool(
            self.get_parameter('feedback_counts_are_cumulative').value)
        self.feedback_rate_warn_hz = float(
            self.get_parameter('feedback_rate_warn_hz').value)
        self.publish_imu = bool(self.get_parameter('publish_imu').value)
        self.imu_topic = str(self.get_parameter('imu_topic').value)
        self.imu_frame = str(self.get_parameter('imu_frame').value)
        self.imu_orientation_report = str(
            self.get_parameter('imu_orientation_report').value)
        if self.imu_orientation_report not in IMU_ORIENTATION_REPORTS:
            self.get_logger().error(
                f'imu_orientation_report={self.imu_orientation_report!r} '
                f'khong hop le {IMU_ORIENTATION_REPORTS}; dung '
                f'{DEFAULT_IMU_ORIENTATION_REPORT}.')
            self.imu_orientation_report = DEFAULT_IMU_ORIENTATION_REPORT
        self.reset_odom_on_start = bool(
            self.get_parameter('reset_odom_on_start').value)
        self.odom_covariance_diagonal = self._read_diagonal_parameter(
            'odom_covariance_diagonal',
            DEFAULT_ODOM_COVARIANCE_DIAGONAL,
        )
        self.twist_covariance_diagonal = self._read_diagonal_parameter(
            'twist_covariance_diagonal',
            DEFAULT_TWIST_COVARIANCE_DIAGONAL,
        )

        if not math.isfinite(self.send_rate_hz) or self.send_rate_hz <= 0.0:
            self.get_logger().warn(
                'send_rate_hz must be > 0. Falling back to 20 Hz.')
            self.send_rate_hz = 20.0

        if not math.isfinite(self.cmd_timeout) or self.cmd_timeout <= 0.0:
            self.get_logger().warn(
                'cmd_timeout must be > 0. Falling back to 0.5 s.')
            self.cmd_timeout = 0.5

        if not math.isfinite(self.feedback_timeout) or self.feedback_timeout <= 0.0:
            self.get_logger().warn(
                'feedback_timeout must be > 0. Falling back to 0.4 s.')
            self.feedback_timeout = 0.4

        if (not math.isfinite(self.feedback_recovery_time) or
                self.feedback_recovery_time <= 0.0):
            self.get_logger().warn(
                'feedback_recovery_time must be > 0. Falling back to 0.5 s.')
            self.feedback_recovery_time = 0.5

        if (not math.isfinite(self.serial_write_stall_timeout) or
                self.serial_write_stall_timeout <= 0.0):
            self.get_logger().warn(
                'serial_write_stall_timeout must be > 0. Falling back to 1.0 s.')
            self.serial_write_stall_timeout = 1.0

        if (not math.isfinite(self.feedback_rate_warn_hz) or
                self.feedback_rate_warn_hz <= 0.0):
            self.get_logger().warn(
                'feedback_rate_warn_hz must be > 0. Falling back to 2 Hz.')
            self.feedback_rate_warn_hz = 2.0

        if (not math.isfinite(self.max_wheel_speed_mm_s) or
                self.max_wheel_speed_mm_s <= 0.0):
            self.get_logger().warn(
                'max_wheel_speed_mm_s must be > 0. Falling back to 250 mm/s.')
            self.max_wheel_speed_mm_s = 250.0

        if (not math.isfinite(self.max_steps_per_sec) or
                self.max_steps_per_sec <= 0.0):
            self.get_logger().warn(
                'max_steps_per_sec must be > 0. Falling back to 12000.')
            self.max_steps_per_sec = 12000.0

        if not math.isfinite(self.wheel_base) or self.wheel_base <= 0.0:
            self.get_logger().warn(
                f'wheel_base must be > 0. Falling back to '
                f'{DEFAULT_WHEEL_BASE} m.')
            self.wheel_base = DEFAULT_WHEEL_BASE

        if not math.isfinite(self.speed_scale) or self.speed_scale < 0.0:
            self.get_logger().warn(
                'speed_scale must be finite and >= 0. Falling back to 1.0.')
            self.speed_scale = 1.0

        self.steps_per_meter = self._compute_steps_per_meter()
        self._feedback_warn_period = 1.0 / self.feedback_rate_warn_hz

        self._serial = None
        self._serial_closer: Optional[threading.Thread] = None
        self._serial_opener: Optional[threading.Thread] = None
        # Tail of a TX line the kernel only partly took. It must be finished
        # before anything else goes out, see _write_serial_locked.
        self._tx_pending = b''
        self._write_stall_since: Optional[float] = None
        # Timer (CMD/STOP, doc FB) va callback dau quay (executor nhieu luong)
        # cung ghi serial va dung chung bo dem seq.
        self._serial_lock = threading.RLock()
        self._head = None
        self._contactor = None
        self._next_reconnect_time = 0.0
        self._reconnect_period = 1.0
        # Bat dau tu 1 va bo qua 0 khi tran: FB head_seq=0 = "chua co lenh HEAD".
        self._seq = 1
        self._left_mm_s = 0
        self._right_mm_s = 0
        self._command_is_stop = True
        self._last_cmd_time: Optional[float] = None
        self._timed_out = False
        # A new /cmd_vel goes out at once; the timer repeats it and stops on a timeout.
        self._send_on_receipt = True
        self._last_send: Optional[float] = None
        self._last_tx_log_time = 0.0
        self._last_tx_log_payload = None
        self._rx_buffer = ''

        self._x = 0.0
        self._y = 0.0
        self._theta = 0.0
        self._left_wheel_position = 0.0
        self._right_wheel_position = 0.0
        self._imu_pub = None
        self._last_imu_measurement: Optional[Tuple[float, Optional[int]]] = None
        self._last_left_count: Optional[int] = None
        self._last_right_count: Optional[int] = None
        self._last_feedback_mono: Optional[float] = None
        self._last_feedback_ros_sec: Optional[float] = None
        self._last_feedback_seq: Optional[int] = None
        self._last_feedback_status = ''
        self._node_start_mono = time.monotonic()
        self._last_feedback_timeout_warn_time = 0.0
        self._last_motion_held_warn_time = 0.0
        self._link = LinkSupervisor(
            self.feedback_timeout, self.feedback_recovery_time,
            start=self._node_start_mono)
        # After a reconnect or a count discontinuity the next count is only a
        # baseline, even with reset_odom_on_start=false.
        self._force_count_baseline = False
        self._imu_heading_offset = 0.0
        self._last_imu_heading: Optional[float] = None
        self._theta_at_last_imu = 0.0
        self._last_invalid_dt_warn_time = 0.0
        self._imu_health = ImuHealth(
            stale_timeout=float(self.get_parameter('imu_stale_timeout').value),
            start=self._node_start_mono)
        self._motor_alarm = (MotorAlarmHealth()
                             if bool(self.get_parameter('enable_motor_alarm').value)
                             else None)
        self._motor_encoder = None
        self._encoder_raw_pub = None
        if bool(self.get_parameter('enable_motor_encoder').value):
            self._motor_encoder = MotorEncoderMonitor(
                (WheelCalibration(
                    float(self.get_parameter('encoder_counts_per_step_left').value),
                    int(self.get_parameter('encoder_sign_left').value)),
                 WheelCalibration(
                    float(self.get_parameter('encoder_counts_per_step_right').value),
                    int(self.get_parameter('encoder_sign_right').value))),
                steps_per_meter=self.steps_per_meter)

        self._odom_pub = None
        self._tf_broadcaster = None
        self._joint_state_pub = self.create_publisher(
            JointState, 'joint_states', 10)
        self._sonar1_pub = None
        self._sonar2_pub = None
        self._sonar3_pub = None
        self._sonar4_pub = None
        if self.publish_odom:
            self._odom_pub = self.create_publisher(Odometry, 'wheel/odom', 10)
        if self.publish_tf:
            self._tf_broadcaster = TransformBroadcaster(self)
        if self.publish_imu:
            self._imu_pub = self.create_publisher(Imu, self.imu_topic, 10)
        if self.publish_sonar:
            self._sonar1_pub = self.create_publisher(Range, self.sonar1_topic, 10)
            self._sonar2_pub = self.create_publisher(Range, self.sonar2_topic, 10)
            self._sonar3_pub = self.create_publisher(Range, self.sonar3_topic, 10)
            self._sonar4_pub = self.create_publisher(Range, self.sonar4_topic, 10)

        self.get_logger().info(
            'Starting STM32 bridge: '
            f'port={self.port}, baudrate={self.baudrate}, '
            f'wheel_base={self.wheel_base:.3f} m, '
            f'wheel_radius={self.wheel_radius:.3f} m, '
            f'steps_per_rev={self.steps_per_rev:.1f}, '
            f'microstep={self.microstep:.1f}, '
            f'gear_ratio={self.gear_ratio:.3f}, '
            f'steps_per_meter={self.steps_per_meter:.3f}, '
            f'odom_linear_scale={self.odom_linear_scale:.4f}, '
            f'max_wheel_speed_mm_s={self.max_wheel_speed_mm_s:.1f}, '
            f'speed_scale={self.speed_scale:.3f}, '
            f'invert_left={self.invert_left}, invert_right={self.invert_right}, '
            f'odom_invert_left={self.odom_invert_left}, '
            f'odom_invert_right={self.odom_invert_right}, '
            f'publish_odom={self.publish_odom}, publish_tf={self.publish_tf}, '
            f'odom_frame={self.odom_frame}, base_frame={self.base_frame}, '
            f'wheel_odom_topic=wheel/odom, imu_topic={self.imu_topic}, '
            f'imu_orientation_report={self.imu_orientation_report}, '
            f'publish_sonar={self.publish_sonar}, '
            f'sonar_topics=({self.sonar1_topic},{self.sonar2_topic},'
            f'{self.sonar3_topic},{self.sonar4_topic}), '
            'command_format=CMD/STOP mm/s, feedback_format=FB seq/count/dt/status')
        if self.publish_sonar and self.sonar_publish_mode != DEFAULT_SONAR_PUBLISH_MODE:
            self.get_logger().info(
                f'sonar_publish_mode={self.sonar_publish_mode}: a sonar Range only '
                'when its reading changes, an unchanged one again every '
                f'{self.sonar_heartbeat_period:.2f} s.')

        self._open_serial()

        self.create_subscription(Twist, 'cmd_vel', self._cmd_vel_callback, 10)
        self._timer = self.create_timer(
            1.0 / self.send_rate_hz, self._timer_callback)
        self._diag_pub = self.create_publisher(DiagnosticArray, '/diagnostics', 10)
        # Imported here like the head interface, so the ROS-free tests can load
        # this module. mode_manager uses this level to stop Nav2 resuming.
        from std_msgs.msg import Bool
        self._bool_msg = Bool
        self._link_ok_pub = self.create_publisher(Bool, 'stm32_link_ok', 1)
        if self._motor_encoder is not None:
            from std_msgs.msg import Int32MultiArray, MultiArrayDimension
            self._int32_array_msg = Int32MultiArray
            self._encoder_raw_dim = MultiArrayDimension(
                label=ENCODER_RAW_LAYOUT, size=len(ENCODER_RAW_LAYOUT.split(',')),
                stride=len(ENCODER_RAW_LAYOUT.split(',')))
            self._encoder_raw_pub = self.create_publisher(
                Int32MultiArray, 'wheel/encoder_raw', 10)
        self._filter_switch = self._create_filter_switch()
        self._imu_health_timer = self.create_timer(1.0, self._imu_health_callback)

        if bool(self.get_parameter('enable_head').value):
            # Import tre: cac goi bus_interfaces/std_srvs chi can khi bat dau quay.
            # Loi o day (bus_interfaces cu chua build lai, thieu std_srvs...) KHONG
            # duoc lam chet node: banh xe va odometry van phai chay.
            try:
                from stm32_bridge.head_ros import HeadInterface
                self._head = HeadInterface(self, self.send_seq_command)
                self.get_logger().info(
                    'Head interface enabled: head/set, head/jog, head/step, '
                    'head/state, head/stop, head/off, head/zero')
            except Exception as exc:  # noqa: BLE001 - bao loi ro, chay tiep
                self._head = None
                self.get_logger().error(
                    f'Head interface disabled: {exc!r}. Rebuild '
                    'bus_interfaces (colcon build --packages-select bus_interfaces '
                    'stm32_bridge) or set enable_head:=false.')

        if bool(self.get_parameter('enable_contactor').value):
            try:
                from stm32_bridge.contactor_ros import ContactorInterface
                self._contactor = ContactorInterface(self, self.send_seq_command)
                self.get_logger().info(
                    'Contactor interface enabled: contactor/set, contactor/state')
            except Exception as exc:  # noqa: BLE001
                self._contactor = None
                self.get_logger().error(f'Contactor interface disabled: {exc!r}.')

    def _cmd_vel_callback(self, msg: Twist):
        if not self._is_finite_twist(msg):
            self.get_logger().error(
                'Ignoring non-finite /cmd_vel and entering safe stop state.')
            self._enter_safe_stop_state('non_finite_cmd_vel')
            return

        left_mm_s = (
            msg.linear.x - msg.angular.z * self.wheel_base / 2.0) * 1000.0
        right_mm_s = (
            msg.linear.x + msg.angular.z * self.wheel_base / 2.0) * 1000.0

        left_mm_s *= self.speed_scale
        right_mm_s *= self.speed_scale

        peak_mm_s = max(abs(left_mm_s), abs(right_mm_s))
        if peak_mm_s > self.max_wheel_speed_mm_s:
            scale = self.max_wheel_speed_mm_s / peak_mm_s
            unscaled_left_mm_s = left_mm_s
            unscaled_right_mm_s = right_mm_s
            left_mm_s *= scale
            right_mm_s *= scale
            self.get_logger().warn(
                f'Wheel command pair scaled by {scale:.3f}: '
                f'({unscaled_left_mm_s:.1f}, {unscaled_right_mm_s:.1f}) '
                f'-> ({left_mm_s:.1f}, {right_mm_s:.1f}) mm/s')

        if self.invert_left:
            left_mm_s = -left_mm_s

        if self.invert_right:
            right_mm_s = -right_mm_s

        self._left_mm_s = int(round(left_mm_s))
        self._right_mm_s = int(round(right_mm_s))
        self._command_is_stop = (
            self._is_zero_twist(msg) or
            (self._left_mm_s == 0 and self._right_mm_s == 0)
        )
        self._last_cmd_time = time.monotonic()
        self._timed_out = False
        # Out at once, not on the next timer tick: resampled by a 20 Hz timer the 20 Hz command stream skipped
        # a step and sent a double one (robot 30/11/2026); a 50 Hz timer fixed that but cost ~14 % more of a
        # core, which the MiniPC did not have (2/12/2026).
        if getattr(self, '_send_on_receipt', False):
            # the link gate as of now, not as of the last tick: a feedback loss must not let one CMD through
            self._supervise_link(self._last_cmd_time)
            self._send_current(self._last_cmd_time)

    def _timer_callback(self):
        now = time.monotonic()

        self._ensure_serial(now)

        # Drain incoming feedback first so the firmware's USB CDC buffer never
        # fills up. A full read buffer can stall write() and trigger a spurious
        # write timeout.
        self._read_feedback()
        self._supervise_link(now)
        if self._head is not None:
            self._call_head('on_timer', now)

        # the current command again (keepalive), unless one has just gone out
        if self._last_send is None or now - self._last_send >= 0.8 / self.send_rate_hz:
            self._send_current(now)

    def _send_current(self, now: float):
        self._last_send = now
        if self._last_cmd_time is None:
            # No /cmd_vel received yet. Keep the firmware in STOP state.
            self._send_stop()
        elif (now - self._last_cmd_time) > self.cmd_timeout:
            if not self._timed_out:
                self.get_logger().warn(
                    f'No /cmd_vel for {self.cmd_timeout:.3f} s. Sending stop.')
                self._timed_out = True
            self._send_stop()
        elif self._command_is_stop:
            self._send_stop()
        elif not self._link.motion_permitted:
            self._warn_motion_held(now)
            self._send_stop()
        else:
            self._send_command(self._left_mm_s, self._right_mm_s)

    def send_seq_command(self, build: Callable[[int], str]) -> Optional[int]:
        """Cap seq, gui build(seq) + CRLF; tra seq da gui hoac None.

        Seq dung chung cho moi lenh (CMD/STOP/HEAD/CONTACTOR) nen truong
        <seq> cua FB cho biet firmware da xu ly toi dau."""
        with self._serial_lock:
            seq = self._seq
            body = build(seq)
            if not self._write_serial(body + '\r\n'):
                return None
            self._seq = next_seq(self._seq)
        if not body.startswith(('CMD,', 'STOP,')):
            if ',JOG,' in body and not body.endswith(',JOG,0,0'):
                self.get_logger().debug(f'TX: {body}')   # keepalive 10 Hz khi giu nut
            else:
                self.get_logger().info(f'TX: {body}')
        return seq

    def _call_head(self, method: str, *args) -> None:
        self._call_hook(self._head, method, *args)

    def _call_hook(self, target, method: str, *args) -> None:
        """Goi hook dau quay/contactor tu thread timer; loi chi duoc log (giam
        tan suat), khong duoc lam mat CMD/STOP hay odometry cua banh xe."""
        try:
            getattr(target, method)(*args)
        except Exception as exc:  # noqa: BLE001
            # Gioi han log rieng tung giao dien: loi lap cua head khong che
            # mat loi cua contactor va nguoc lai.
            name = type(target).__name__
            last = getattr(self, '_hook_error_log', None)
            if last is None:
                last = self._hook_error_log = {}
            now = time.monotonic()
            if now - last.get(name, -1e9) >= 5.0:
                last[name] = now
                self.get_logger().error(f'{name} error in {method}: {exc!r}')

    def _send_command(self, left_mm_s: int, right_mm_s: int):
        seq = self.send_seq_command(
            lambda s: f'CMD,{s},{left_mm_s},{right_mm_s}')
        if seq is not None:
            self._log_tx(f'CMD,{seq},{left_mm_s},{right_mm_s}',
                         ('CMD', left_mm_s, right_mm_s))

    def _send_stop(self):
        # Use the firmware's dedicated STOP command so the controller enters its
        # STOP state instead of "running at zero speed". The firmware does not
        # stop the PAN/TILT head on STOP (it is sent at send_rate_hz while idle).
        seq = self.send_seq_command(lambda s: f'STOP,{s}')
        if seq is not None:
            self._log_tx(f'STOP,{seq}', ('STOP', 0, 0))

    def _open_serial(self):
        if serial is None:
            self.get_logger().error(
                'pyserial is not installed. Install python3-serial before '
                'running stm32_bridge_node.')
            return

        try:
            # Never call Serial.write on this port, see _write_serial_locked.
            port = serial.Serial(
                port=self.port,
                baudrate=self.baudrate,
                timeout=0.0,
            )
            os.set_blocking(port.fileno(), False)
        except (OSError, SerialException) as exc:
            self._next_reconnect_time = time.monotonic() + self._reconnect_period
            self.get_logger().error(
                f'Failed to open serial port {self.port}: {exc}. '
                f'Retrying every {self._reconnect_period:.1f} s.')
            return

        with self._serial_lock:
            self._serial = port
            self._rx_buffer = ''
            self._tx_pending = b''
            self._write_stall_since = None
            if self._last_left_count is not None:
                # USB can only come back this way if the device re-enumerated
                # or the host dropped it: the MCU may have rebooted.
                self._restart_count_baseline()
            events = self._link.on_port_opened(time.monotonic())
        self._log_link_events(events)
        self.get_logger().info(
            f'Opened serial port {self.port} at {self.baudrate} baud.')

    def _ensure_serial(self, now: float):
        port = self._serial     # a head callback thread may clear it
        if port is not None and port.is_open:
            return

        for worker in (self._serial_closer, self._serial_opener):
            if worker is not None and worker.is_alive():
                return

        if now < self._next_reconnect_time:
            return

        self._next_reconnect_time = now + self._reconnect_period
        self.get_logger().info(
            f'Trying to reconnect serial port {self.port}...')
        # Opening sends USB control requests that wait on a half-dead device.
        self._serial_opener = threading.Thread(
            target=self._open_serial, name='stm32_serial_open', daemon=True)
        self._serial_opener.start()

    def _write_serial(self, command: str) -> bool:
        with self._serial_lock:
            return self._write_serial_locked(command)

    def _write_serial_locked(self, command: str) -> bool:
        """Queue one line without ever blocking; False = the line did not start.

        Goes straight to the O_NONBLOCK fd because pyserial 3.5 has no safe
        mode here: write_timeout=None sleeps forever in select(), 0 spins
        forever on EAGAIN, and > 0 can raise after the whole line was written.
        A line the kernel takes only part of is finished before the next one:
        cut short it could still parse ("CMD,7,-250,-250" -> "CMD,7,-250,-25").
        """
        if self._serial is None or not self._serial.is_open:
            return False

        started = False
        try:
            fd = self._serial.fileno()
            if self._tx_pending:
                self._tx_pending = self._tx_pending[
                    self._write_nonblocking(fd, self._tx_pending):]
            if not self._tx_pending:
                data = command.encode('ascii')
                written = self._write_nonblocking(fd, data)
                self._tx_pending = data[written:]
                started = written > 0
        except (OSError, SerialException) as exc:
            self.get_logger().error(
                f'Serial write failed on {self.port}: {exc}. '
                'Closing port and waiting for reconnect.')
            self._handle_serial_failure('serial_write_failed')
            return False

        if started and not self._tx_pending:
            self._write_stall_since = None
            return True

        now = time.monotonic()
        if self._write_stall_since is None:
            self._write_stall_since = now
        elif now - self._write_stall_since > self.serial_write_stall_timeout:
            self.get_logger().error(
                f'Serial output on {self.port} stalled for more than '
                f'{self.serial_write_stall_timeout:.1f} s. '
                'Closing port and waiting for reconnect.')
            self._handle_serial_failure('serial_write_stalled')
            return False
        return started

    @staticmethod
    def _write_nonblocking(fd: int, data: bytes) -> int:
        try:
            return os.write(fd, data)
        except BlockingIOError:
            return 0

    def _handle_serial_failure(self, reason: str):
        self._enter_safe_stop_state(reason)
        self._close_serial(reason)

    def _read_feedback(self):
        # The lock also keeps a head-thread write failure from closing the
        # port between these calls; timeout=0 makes them non-blocking.
        with self._serial_lock:
            if self._serial is None or not self._serial.is_open:
                return

            try:
                waiting = self._serial.in_waiting
                if waiting <= 0:
                    return

                chunk = self._serial.read(waiting).decode(
                    'ascii', errors='replace')
            except (OSError, SerialException) as exc:
                self.get_logger().error(
                    f'Serial read failed on {self.port}: {exc}. '
                    'Closing port and waiting for reconnect.')
                self._handle_serial_failure('serial_read_failed')
                return

        self._rx_buffer += chunk
        while '\n' in self._rx_buffer:
            line, self._rx_buffer = self._rx_buffer.split('\n', 1)
            line = line.rstrip('\r').strip()
            if line:
                self.get_logger().debug(f'RX: {line}')
                self._process_rx_line(line)

    def _process_rx_line(self, line: str):
        if line.startswith('FB,'):
            self._handle_feedback_line(line)
            return

        if line.startswith('ERR,'):
            self.get_logger().warn(f'STM32 protocol error: {line}')
            if self._head is not None:
                self._call_head('on_error_line', line)
            return

        self.get_logger().debug(f'Ignoring non-feedback serial line: {line}')

    def _handle_feedback_line(self, line: str):
        parsed = self._parse_feedback_line(line, include_sonar=True)
        if parsed is None:
            return
        if self._head is not None:
            self._call_head('on_feedback_line', line)
        if self._contactor is not None:
            self._call_hook(self._contactor, 'on_feedback_line', line)

        (seq, left_count, right_count, dt_ms, status, yaw_rad, yaw_acc,
         sonar1, sonar2, sonar3, sonar4) = parsed

        now_mono = time.monotonic()
        host_gap = (now_mono - self._last_feedback_mono
                    if self._last_feedback_mono is not None else 0.0)
        with self._serial_lock:
            events = self._link.on_feedback(now_mono)
        self._log_link_events(events)
        rearm, reset_seen = parse_fb_counters(line)
        self._log_imu_events(self._imu_health.on_feedback(
            now_mono, yaw_rad is not None, rearm, reset_seen))
        if self._motor_alarm is not None:
            self._log_motor_alarm_events(self._motor_alarm.on_feedback(
                now_mono, parse_fb_alarm(line)))
        if self._motor_encoder is not None:
            encoder = parse_fb_encoder(line)
            self._log_motor_alarm_events(self._motor_encoder.on_feedback(
                now_mono, encoder, dt_ms / 1000.0))
            if encoder is not None and self._encoder_raw_pub is not None:
                self._publish_encoder_raw(encoder)
        now_ros = self.get_clock().now()
        now_ros_sec = now_ros.nanoseconds / 1e9

        delta_left_count, delta_right_count = self._compute_count_delta(
            left_count,
            right_count,
        )
        dt = self._resolve_feedback_dt(dt_ms, now_ros_sec, now_mono)
        # Only a delta between two frames can be judged: the first frame with
        # reset_odom_on_start=false is an absolute count.
        if (delta_left_count is not None and
                self._last_left_count is not None and
                self._count_jump_detected(
                    delta_left_count, delta_right_count, dt, host_gap, now_mono)):
            delta_left_count = delta_right_count = None

        self._publish_imu(now_ros, self._rebase_imu_heading(yaw_rad), yaw_acc)

        if sonar1 is not None:
            self._publish_sonar_range(
                self._sonar1_pub, self.sonar1_frame, sonar1, now_ros,
                1, now_mono)
        if sonar2 is not None:
            self._publish_sonar_range(
                self._sonar2_pub, self.sonar2_frame, sonar2, now_ros,
                2, now_mono)
        if sonar3 is not None:
            self._publish_sonar_range(
                self._sonar3_pub, self.sonar3_frame, sonar3, now_ros,
                3, now_mono)
        if sonar4 is not None:
            self._publish_sonar_range(
                self._sonar4_pub, self.sonar4_frame, sonar4, now_ros,
                4, now_mono)

        self._last_feedback_mono = now_mono
        self._last_feedback_seq = seq
        self._last_feedback_status = status
        self.get_logger().debug(
            'Parsed feedback: '
            f'seq={seq}, left_count={left_count}, right_count={right_count}, '
            f'dt_ms={dt_ms:.3f}, status={status}')

        self._last_left_count = left_count
        self._last_right_count = right_count
        self._last_feedback_ros_sec = now_ros_sec

        if delta_left_count is None or delta_right_count is None:
            self._publish_joint_state(now_ros)
            return

        # NOTE: do NOT reuse invert_left/invert_right here. The firmware STEP
        # count uses the direction of the command after command inversion. On
        # the current drivetrain, hardware tests show that physical forward and
        # CCW motion produce raw STEP-based odometry signs opposite to the ROS
        # convention. Use odom_invert_* to correct feedback for odometry only;
        # these parameters do not change motor direction. If the wiring or
        # command-direction configuration changes, hardware-test the count sign
        # again instead of assuming the current correction remains valid.
        if self.odom_invert_left:
            delta_left_count = -delta_left_count
        if self.odom_invert_right:
            delta_right_count = -delta_right_count

        twist_dt = dt
        if dt > 0.0 and host_gap > max(TWIST_GAP_MIN_S, 2.0 * dt):
            twist_dt = host_gap
        linear_velocity, angular_velocity = self._update_odometry(
            delta_left_count,
            delta_right_count,
            twist_dt,
        )
        self._publish_joint_state(now_ros, delta_left_count, delta_right_count)

        # Invalid dt means velocity is unavailable, but the STEP delta is still
        # a valid pose measurement. Keep the integration and omit this sample
        # from wheel/odom so no fake-zero twist reaches the EKF.
        if dt <= 0.0:
            return

        self._publish_odometry(now_ros, linear_velocity, angular_velocity)

    def _rebase_imu_heading(self, yaw_rad: Optional[float]) -> Optional[float]:
        """Keep imu/data continuous when the BNO085 restarts.

        The chip restarts from an arbitrary zero after an MCU reboot, or alone,
        and the EKF (imu0_relative) would take that as a real turn. A jump the
        wheels cannot explain is removed, using the wheel rotation since the
        last sample so a chip reset while turning does not hide the turn. This
        looks only at the data, so it does not depend on detecting the reset.
        """
        if yaw_rad is None:
            return None
        if self._imu_heading_offset != 0.0:
            yaw_rad = self._normalize_angle(yaw_rad + self._imu_heading_offset)
        if self._last_imu_heading is not None:
            expected = self._last_imu_heading + (self._theta - self._theta_at_last_imu)
            step = self._normalize_angle(yaw_rad - expected)
            if abs(step) > IMU_HEADING_STEP_RAD:
                self._imu_heading_offset = self._normalize_angle(
                    self._imu_heading_offset - step)
                yaw_rad = self._normalize_angle(expected)
                self.get_logger().warn(
                    f'IMU yaw step of {math.degrees(step):.1f} deg not explained '
                    'by the wheels (BNO085 restart): re-referenced.')
        self._last_imu_heading = yaw_rad
        self._theta_at_last_imu = self._theta
        return yaw_rad

    def _publish_joint_state(
            self, stamp, delta_left_count: int = 0,
            delta_right_count: int = 0):
        self._left_wheel_position += (
            delta_left_count / self.steps_per_meter / self.wheel_radius)
        self._right_wheel_position += (
            delta_right_count / self.steps_per_meter / self.wheel_radius)

        msg = JointState()
        msg.header.stamp = stamp.to_msg()
        msg.name = ['left_wheel_joint', 'right_wheel_joint']
        msg.position = [self._left_wheel_position, self._right_wheel_position]
        self._joint_state_pub.publish(msg)

    def _publish_imu(self, stamp, yaw_rad: Optional[float],
                     yaw_acc: Optional[int]):
        """Publish sensor_msgs/Imu chi voi orientation yaw.

        Khong co gyro/accel tho (firmware chi stream report huong) nen dat -1
        vao phan tu dau cua hai covariance con lai -- quy uoc chuan cua ROS de
        bao "khong co du lieu nay", robot_localization se bo qua chung.
        """
        if self._imu_pub is None:
            return
        if yaw_rad is None or not math.isfinite(yaw_rad):
            return

        measurement_key = (yaw_rad, yaw_acc)
        if measurement_key == self._last_imu_measurement:
            return

        msg = Imu()
        msg.header.stamp = stamp.to_msg()
        msg.header.frame_id = self.imu_frame

        qz, qw = yaw_to_quaternion_z(yaw_rad)
        msg.orientation.x = 0.0
        msg.orientation.y = 0.0
        msg.orientation.z = qz
        msg.orientation.w = qw

        msg.orientation_covariance = [
            IMU_UNMEASURED_VARIANCE, 0.0, 0.0,
            0.0, IMU_UNMEASURED_VARIANCE, 0.0,
            0.0, 0.0, imu_orientation_variance(
                yaw_acc, self.imu_orientation_report),
        ]
        msg.angular_velocity_covariance[0] = -1.0
        msg.linear_acceleration_covariance[0] = -1.0
        self._imu_pub.publish(msg)
        self._last_imu_measurement = measurement_key

    def _parse_feedback_line(
            self,
            line: str,
            include_sonar: bool = False
    ) -> Optional[Tuple]:
        """Parse mot dong FB. Contract: robot/docs/PROTOCOL_FB.md

        Doc theo VI TRI voi so truong TOI THIEU, khong khop chinh xac do dai.
        Ban cu dung "if len(parts) == 16" nen khi firmware them <yaw_acc> vao
        cuoi khung thi moi dong deu tra None -- mat sach odometry ma khong co
        loi nao ro rang. Truong la o cuoi phai duoc bo qua, khong duoc lam chet
        node.
        """
        parts = [part.strip() for part in line.split(',')]
        n = len(parts)
        seq: Optional[int] = None
        yaw_rad: Optional[float] = None
        yaw_acc: Optional[int] = None
        sonars: list = [None, None, None, None]

        try:
            if n == 5:
                # Ban cu nhat: FB,left,right,dt,status (chua co seq)
                left_count = int(parts[1])
                right_count = int(parts[2])
                dt_ms = float(parts[3])
                status = parts[4].upper()
            elif n >= 6:
                seq = int(parts[1])
                left_count = int(parts[2])
                right_count = int(parts[3])
                dt_ms = float(parts[4])
                status = parts[5].upper()

                if n >= 8:
                    yaw_cdeg = int(parts[6])
                    if int(parts[7]) != 0:
                        yaw_rad = math.radians(yaw_cdeg / 100.0)

                # Tu index 8: toi da 4 cap <mm>,<valid>
                pair_fields = min(8, max(0, n - 8))
                pair_fields -= pair_fields % 2
                for i in range(pair_fields // 2):
                    base = 8 + (i * 2)
                    sonars[i] = (int(parts[base]), int(parts[base + 1]) != 0)

                # Truong tuy chon ngay sau khoi sonar: yaw_acc 0..3
                acc_index = 8 + pair_fields
                if n > acc_index:
                    yaw_acc = max(0, min(3, int(parts[acc_index])))
                # Truong la sau do: bo qua co y.
            else:
                raise ValueError(f'expected at least 5 CSV fields, got {n}')
        except (ValueError, IndexError) as exc:
            self.get_logger().warn(
                f'Failed to parse STM32 feedback "{line}": {exc}')
            return None

        parsed = (seq, left_count, right_count, dt_ms, status,
                  yaw_rad, yaw_acc)
        if include_sonar:
            return parsed + tuple(sonars)
        return parsed

    def _compute_count_delta(
            self,
            left_count: int,
            right_count: int) -> Tuple[Optional[int], Optional[int]]:
        if not self.feedback_counts_are_cumulative:
            return left_count, right_count

        if self._last_left_count is None or self._last_right_count is None:
            if self.reset_odom_on_start or self._force_count_baseline:
                return None, None
            return left_count, right_count

        return (
            self._diff_signed_32(left_count, self._last_left_count),
            self._diff_signed_32(right_count, self._last_right_count),
        )

    def _resolve_feedback_dt(
            self,
            dt_ms: float,
            now_ros_sec: float,
            now_mono: float) -> float:
        if math.isfinite(dt_ms) and dt_ms > 0.0:
            return dt_ms / 1000.0

        if self._last_feedback_ros_sec is not None:
            dt = now_ros_sec - self._last_feedback_ros_sec
            if dt > 0.0:
                return dt

        if now_mono - self._last_invalid_dt_warn_time >= self._feedback_warn_period:
            self.get_logger().warn(
                'Invalid feedback dt_ms and no valid ROS fallback dt yet; '
                'dropping wheel odometry for this sample.')
            self._last_invalid_dt_warn_time = now_mono
        return 0.0

    @staticmethod
    def _valid_odom_linear_scale(value: float) -> float:
        """A measured odometry scale is a few percent; anything outside
        [0.8, 1.2] is a typo and falls back to 1.0 (V1 behaviour)."""
        if not math.isfinite(value) or not 0.8 <= value <= 1.2:
            return 1.0
        return value

    def _update_odometry(
            self,
            delta_left_count: int,
            delta_right_count: int,
            dt: float) -> Tuple[float, float]:
        left_distance = delta_left_count / self.steps_per_meter
        right_distance = delta_right_count / self.steps_per_meter

        delta_s = (right_distance + left_distance) / 2.0 * self.odom_linear_scale
        delta_theta = (right_distance - left_distance) / self.wheel_base
        heading = self._theta + delta_theta / 2.0
        self._x += delta_s * math.cos(heading)
        self._y += delta_s * math.sin(heading)
        self._theta = self._normalize_angle(self._theta + delta_theta)

        if dt > 0.0:
            linear_velocity = delta_s / dt
            angular_velocity = delta_theta / dt
        else:
            linear_velocity = 0.0
            angular_velocity = 0.0

        self.get_logger().debug(
            'Odom: '
            f'x={self._x:.4f}, y={self._y:.4f}, theta={self._theta:.4f}, '
            f'linear={linear_velocity:.4f}, angular={angular_velocity:.4f}')
        return linear_velocity, angular_velocity

    def _publish_odometry(
            self,
            stamp,
            linear_velocity: float,
            angular_velocity: float):
        qx, qy, qz, qw = self._yaw_to_quaternion(self._theta)

        if self.publish_odom and self._odom_pub is not None:
            odom = Odometry()
            odom.header.stamp = stamp.to_msg()
            odom.header.frame_id = self.odom_frame
            odom.child_frame_id = self.base_frame
            odom.pose.pose.position.x = self._x
            odom.pose.pose.position.y = self._y
            odom.pose.pose.position.z = 0.0
            odom.pose.pose.orientation.x = qx
            odom.pose.pose.orientation.y = qy
            odom.pose.pose.orientation.z = qz
            odom.pose.pose.orientation.w = qw
            odom.pose.covariance = self._diagonal_to_covariance(
                self.odom_covariance_diagonal)
            odom.twist.twist.linear.x = linear_velocity
            odom.twist.twist.linear.y = 0.0
            odom.twist.twist.angular.z = angular_velocity
            odom.twist.covariance = self._diagonal_to_covariance(
                self.twist_covariance_diagonal)
            self._odom_pub.publish(odom)

        if self.publish_tf and self._tf_broadcaster is not None:
            transform = TransformStamped()
            transform.header.stamp = stamp.to_msg()
            transform.header.frame_id = self.odom_frame
            transform.child_frame_id = self.base_frame
            transform.transform.translation.x = self._x
            transform.transform.translation.y = self._y
            transform.transform.translation.z = 0.0
            transform.transform.rotation.x = qx
            transform.transform.rotation.y = qy
            transform.transform.rotation.z = qz
            transform.transform.rotation.w = qw
            self._tf_broadcaster.sendTransform(transform)

    def _publish_sonar_range(
            self,
            publisher,
            frame_id: str,
            reading: Tuple[int, bool],
            stamp,
            sonar: int,
            now_mono: float):
        if not self.publish_sonar or publisher is None:
            return
        # on_change: a repeat of the last published reading is dropped until
        # its heartbeat is due. The stamp stays this frame's receive time.
        if not self._sonar_gate.due(sonar, reading, now_mono):
            return

        distance_mm, valid = reading
        range_msg = Range()
        range_msg.header.stamp = stamp.to_msg()
        range_msg.header.frame_id = frame_id
        range_msg.radiation_type = Range.ULTRASOUND
        range_msg.field_of_view = self.sonar_field_of_view
        range_msg.min_range = self.sonar_min_range
        range_msg.max_range = self.sonar_max_range

        distance_m = distance_mm / 1000.0
        if valid and self.sonar_min_range <= distance_m <= self.sonar_max_range:
            range_msg.range = distance_m
        else:
            # sensor_msgs/Range uses NaN for an invalid or missing echo.
            range_msg.range = float('nan')

        publisher.publish(range_msg)

    def _imu_feedback_alive(self, now: float) -> bool:
        last = self._last_feedback_mono
        return last is not None and now - last <= self.feedback_timeout

    def _log_imu_events(self, events):
        for level, text in events:
            if level >= IMU_WARN:
                self.get_logger().warn(text)
            else:
                self.get_logger().info(text)

    _log_link_events = _log_imu_events  # same (level, text) event tuples

    def _log_motor_alarm_events(self, events):
        for level, text in events:
            if level >= ALARM_ERROR:
                self.get_logger().error(text)
            elif level == ALARM_WARN:
                self.get_logger().warn(text)
            else:
                self.get_logger().info(text)

    def _publish_encoder_raw(self, encoder) -> None:
        msg = self._int32_array_msg()
        msg.layout.dim = [self._encoder_raw_dim]
        msg.data = [encoder.state, *encoder.steps, *encoder.counts,
                    *(min(t, 0x7FFFFFFF) for t in encoder.terr)]
        self._encoder_raw_pub.publish(msg)

    def _imu_health_callback(self):
        now = time.monotonic()
        alive = self._imu_feedback_alive(now)
        self._log_imu_events(self._imu_health.check(now, alive))
        level, message, values = self._imu_health.status(now, alive)
        status = DiagnosticStatus()
        status.level = bytes([level])
        status.name = f'{self.get_fully_qualified_name()}: imu'
        status.message = message
        status.hardware_id = self.port
        status.values = [KeyValue(key=k, value=v) for k, v in values.items()]
        array = DiagnosticArray()
        array.header.stamp = self.get_clock().now().to_msg()
        array.status = [status, self._link_diagnostic_status(now)]
        if self._motor_alarm is not None:
            level, message, values = self._motor_alarm.status(now, alive)
            alarm_status = DiagnosticStatus()
            alarm_status.level = bytes([level])
            alarm_status.name = f'{self.get_fully_qualified_name()}: motor_alarm'
            alarm_status.message = message
            alarm_status.hardware_id = self.port
            alarm_status.values = [KeyValue(key=k, value=v) for k, v in values.items()]
            array.status.append(alarm_status)
        if self._motor_encoder is not None:
            level, message, values = self._motor_encoder.status(now, alive)
            encoder_status = DiagnosticStatus()
            encoder_status.level = bytes([level])
            encoder_status.name = f'{self.get_fully_qualified_name()}: motor_encoder'
            encoder_status.message = message
            encoder_status.hardware_id = self.port
            encoder_status.values = [KeyValue(key=k, value=v) for k, v in values.items()]
            array.status.append(encoder_status)
        self._diag_pub.publish(array)

    def _link_diagnostic_status(self, now: float) -> DiagnosticStatus:
        with self._serial_lock:
            level, message, values = self._link.status(now)
        status = DiagnosticStatus()
        status.level = bytes([level])
        status.name = f'{self.get_fully_qualified_name()}: link'
        status.message = message
        status.hardware_id = self.port
        status.values = [KeyValue(key=k, value=v) for k, v in values.items()]
        return status

    def _create_filter_switch(self) -> Optional[FilterSwitch]:
        service = str(self.get_parameter('ekf_toggle_service').value)
        if not service:
            return None
        try:
            from robot_localization.srv import ToggleFilterProcessing
        except ImportError as exc:
            self.get_logger().error(
                f'EKF pause disabled: {exc!r}. The EKF will predict through '
                'feedback gaps.')
            return None
        client = self.create_client(ToggleFilterProcessing, service)
        return FilterSwitch(
            client.service_is_ready,
            lambda on: client.call_async(ToggleFilterProcessing.Request(on=on)))

    def _command_idle(self, now: float) -> bool:
        return (self._last_cmd_time is None or self._command_is_stop or
                (now - self._last_cmd_time) > self.cmd_timeout)

    def _supervise_link(self, now: float):
        with self._serial_lock:
            was_lost = self._link.state == FEEDBACK_LOST
            events = self._link.tick(now, self._command_idle(now))
            lost = self._link.state == FEEDBACK_LOST
            level = self._link.status(now)[0]
            quiet_for = self._link.seconds_without_feedback(now)
        self._log_link_events(events)

        if lost and not was_lost:
            self._enter_safe_stop_state('feedback_timeout')
        if self._link_ok_pub is not None:
            self._link_ok_pub.publish(self._bool_msg(
                data=self._link.motion_permitted))
        if self._filter_switch is not None:
            self._filter_switch.update(self._link.feedback_flowing, now)

        # Only logging is rate limited here; the gate above is level-triggered.
        if level < LINK_ERROR or quiet_for <= self.feedback_timeout:
            return
        if now - self._last_feedback_timeout_warn_time < self._feedback_warn_period:
            return
        self._last_feedback_timeout_warn_time = now
        if self._last_feedback_mono is None:
            self.get_logger().warn(
                f'No STM32 feedback received after {quiet_for:.3f} s. '
                'Expected FB,<seq>,<left_count>,<right_count>,<dt_ms>,<status>.')
        else:
            self.get_logger().warn(
                f'No STM32 feedback for {quiet_for:.3f} s. '
                f'Last status={self._last_feedback_status}, '
                f'last_seq={self._last_feedback_seq}.')

    def _warn_motion_held(self, now: float):
        if now - self._last_motion_held_warn_time < self._feedback_warn_period:
            return
        self._last_motion_held_warn_time = now
        with self._serial_lock:
            message = self._link.status(now)[1]
        self.get_logger().warn(f'Ignoring /cmd_vel: {message}.')

    def _restart_count_baseline(self):
        """Call with the serial lock held: the next counts are a new reference,
        not a continuation of the old ones."""
        self._last_left_count = None
        self._last_right_count = None
        self._force_count_baseline = True
        if self._motor_encoder is not None:
            self._motor_encoder.reset_baseline()

    def _count_jump_detected(
            self,
            delta_left_count: int,
            delta_right_count: int,
            dt: float,
            host_gap: float,
            now: float) -> bool:
        """True if the delta is more STEP than the firmware could have issued.

        The elapsed time uses the host gap as well as dt_ms because frames can
        be lost, and is capped because a rebooted MCU reports a dt_ms of
        several seconds, which would excuse the very jump being looked for.
        """
        elapsed = min(max(dt, host_gap),
                      self.feedback_timeout + FIRMWARE_ISR_WATCHDOG_S)
        limit = self.max_steps_per_sec * (elapsed + COUNT_JUMP_SLACK_S)
        if max(abs(delta_left_count), abs(delta_right_count)) <= limit:
            return False

        self.get_logger().warn(
            'Rejecting impossible feedback count jump: '
            f'delta_left={delta_left_count}, delta_right={delta_right_count}, '
            f'dt={dt:.4f}s, host_gap={host_gap:.4f}s, limit={limit:.1f} steps. '
            'Wheel odometry keeps its pose and takes a new count baseline.')
        with self._serial_lock:
            self._restart_count_baseline()
            events = self._link.on_discontinuity(now, 'count_jump')
        self._log_link_events(events)
        self._enter_safe_stop_state('count_jump')
        return True

    def _close_serial(self, reason: str):
        with self._serial_lock:
            self._close_serial_locked(reason)

    def _close_serial_locked(self, reason: str):
        if self._serial is None:
            return

        port, self._serial = self._serial, None
        self._tx_pending = b''
        self._write_stall_since = None
        events = self._link.on_port_closed(time.monotonic(), reason)
        if reason != 'shutdown':
            self._log_link_events(events)
        # close() drains unsent output and can sleep for the tty closing_wait
        # (30 s) on a wedged device, so it must not run on the timer thread.
        # _ensure_serial does not reopen until this thread has finished.
        self._serial_closer = threading.Thread(
            target=self._close_port, args=(port,),
            name='stm32_serial_close', daemon=True)
        self._serial_closer.start()

    def _close_port(self, port):
        try:
            port.close()
        except (OSError, SerialException) as exc:
            self.get_logger().warn(f'Error while closing serial port: {exc}')

    def _enter_safe_stop_state(self, reason: str):
        was_active = (
            self._last_cmd_time is not None or
            self._left_mm_s != 0 or
            self._right_mm_s != 0
        )
        self._left_mm_s = 0
        self._right_mm_s = 0
        self._command_is_stop = True
        self._last_cmd_time = None
        self._timed_out = True

        if was_active:
            self.get_logger().warn(
                f'Entering safe stop state because of {reason}.')

    def _log_tx(self, command: str, payload: tuple):
        now = time.monotonic()

        if payload != self._last_tx_log_payload or (
            now - self._last_tx_log_time) >= 1.0:
            self.get_logger().info(f'TX: {command}')
            self._last_tx_log_payload = payload
            self._last_tx_log_time = now

    def _compute_steps_per_meter(self) -> float:
        wheel_circumference = 2.0 * math.pi * self.wheel_radius
        if (not math.isfinite(wheel_circumference) or
                wheel_circumference <= 0.0):
            self.get_logger().warn(
                f'wheel_radius must be > 0. Falling back to '
                f'{DEFAULT_WHEEL_RADIUS} m.')
            self.wheel_radius = DEFAULT_WHEEL_RADIUS
            wheel_circumference = 2.0 * math.pi * self.wheel_radius

        if not math.isfinite(self.steps_per_rev) or self.steps_per_rev <= 0.0:
            self.get_logger().warn(
                'steps_per_rev must be > 0. Falling back to 200.')
            self.steps_per_rev = 200.0

        if not math.isfinite(self.microstep) or self.microstep <= 0.0:
            self.get_logger().warn(
                'microstep must be > 0. Falling back to 8.')
            self.microstep = 8.0

        if not math.isfinite(self.gear_ratio) or self.gear_ratio <= 0.0:
            self.get_logger().warn(
                'gear_ratio must be > 0. Falling back to 10.')
            self.gear_ratio = 10.0

        return (
            self.steps_per_rev *
            self.microstep *
            self.gear_ratio /
            wheel_circumference
        )

    def _read_diagonal_parameter(
            self,
            name: str,
            default: Sequence[float]) -> Sequence[float]:
        value = self.get_parameter(name).value
        raw_values = value

        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith('[') and stripped.endswith(']'):
                stripped = stripped[1:-1]
            raw_values = [
                item.strip()
                for item in stripped.split(',')
                if item.strip()
            ]

        try:
            diagonal = [float(item) for item in raw_values]
        except (TypeError, ValueError):
            self.get_logger().warn(
                f'{name} must be a 6-value numeric list. Using defaults.')
            return list(default)

        if len(diagonal) != 6:
            self.get_logger().warn(
                f'{name} must contain exactly 6 values. Using defaults.')
            return list(default)

        return diagonal

    @staticmethod
    def _diagonal_to_covariance(diagonal: Sequence[float]) -> list:
        covariance = [0.0] * 36
        for index, value in zip((0, 7, 14, 21, 28, 35), diagonal):
            covariance[index] = float(value)
        return covariance

    @staticmethod
    def _diff_signed_32(current: int, previous: int) -> int:
        delta = current - previous
        if delta > INT32_HALF_RANGE:
            delta -= INT32_MODULO
        elif delta < -INT32_HALF_RANGE:
            delta += INT32_MODULO
        return delta

    @staticmethod
    def _normalize_angle(angle: float) -> float:
        return math.atan2(math.sin(angle), math.cos(angle))

    @staticmethod
    def _yaw_to_quaternion(yaw: float) -> Tuple[float, float, float, float]:
        half_yaw = yaw * 0.5
        return 0.0, 0.0, math.sin(half_yaw), math.cos(half_yaw)

    @staticmethod
    def _is_zero_twist(msg: Twist) -> bool:
        values = (
            msg.linear.x,
            msg.linear.y,
            msg.linear.z,
            msg.angular.x,
            msg.angular.y,
            msg.angular.z,
        )
        return all(math.isclose(value, 0.0, abs_tol=1e-9) for value in values)

    @staticmethod
    def _is_finite_twist(msg: Twist) -> bool:
        return all(math.isfinite(value) for value in (
            msg.linear.x,
            msg.linear.y,
            msg.linear.z,
            msg.angular.x,
            msg.angular.y,
            msg.angular.z,
        ))

    def destroy_node(self):
        try:
            self.get_logger().info('Sending stop command before shutdown.')
            if self._head is not None:
                # Executor da dung: dua ham doc serial de cho dau ve 0/0 xong.
                self._head.shutdown(pump=self._read_feedback)
            self._send_stop()
        finally:
            self._close_serial('shutdown')
            if self._serial_closer is not None:
                self._serial_closer.join(timeout=1.0)
            super().destroy_node()


def main(args=None):
    rclpy.init(args=args)
    node = Stm32BridgeNode()
    # Nhieu luong: action head/set (HOME ~21 s) va service cho xac nhan tu FB
    # trong khi timer (callback group mac dinh, tuan tu) van gui CMD/STOP va
    # doc FB. Ghi serial duoc khoa bang _serial_lock.
    from rclpy.executors import MultiThreadedExecutor
    # Action/service cho xac nhan chiem luong; timer (doc FB) can mot luong
    # rieng con trong, neu khong cac lenh cho se het han. 8 luong du cho mot
    # goal HOME + vai service + goal moi thay goal cu cung luc.
    executor = MultiThreadedExecutor(num_threads=8)
    executor.add_node(node)

    try:
        executor.spin()
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
