"""sonar_memory: the only input of the sonar collision_monitor, and its robot shape.

1. ``sonar_guard/memory`` (PointCloud2, odom frame, ~10 Hz):
   - live points: the arc of each echo shorter than ``live_max_range`` (under the floor band the
     tilted sonars always hear, 0.46-0.93 m on the robot) that the LiDAR does not explain. An echo
     the LiDAR also sees (a wall, a door post, legs) is left to Nav2, which plans around it;
   - held points: the arc of a near echo that went into the 0.20 m blind zone, which the SR04T
     reports as the floor behind it (or as no echo), held where it was (sonar_memory_core.py).
2. ``sonar_guard/footprint`` (PolygonStamped, base frame, 1 Hz and on change): the Nav2 costmap
   footprint padded by ``padding``; on a forward arc under ``turn_max_radius``, or driving towards
   a turn RPP's plan has within ``plan_ahead``, also ``corner_reach`` out of the INNER front corner
   along its sonar's diagonal, so the "approach" polygon stops the robot while an object on the
   inside of the turn is still outside the blind zone. Turning on the spot: the padded footprint
   only (sonar_memory_core.reach_side says why).

Poses come from the EKF ``odom`` topic (30 Hz) and the mounts from /tf_static, not from a TF
listener: a Python listener decoding all of /tf cost ~20 % of a J5005 core offline. It never
commands motion and is not on the velocity path. If it dies, collision_monitor's only source goes
stale and is ignored after source_timeout: the sonar guard is then off, as with sonar_mode off.
robot/docs/sonar-perception.md.
"""

import collections
import math

import rclpy
from geometry_msgs.msg import Point32, PolygonStamped, Twist
from nav_msgs.msg import Odometry, Path
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from sensor_msgs.msg import LaserScan, Range
from sensor_msgs_py import point_cloud2
from std_msgs.msg import Header
from tf2_msgs.msg import TFMessage

from robot_navigation.sonar_memory_core import (
    MemoryConfig, SonarMemory, compose, corner_footprint, half_extents, lidar_explains,
    mount_in_base, parse_footprint, path_turn, pose_at, reach_side, silent_topics)


def _yaw(q):
    return math.atan2(2.0 * (q.w * q.z + q.x * q.y), 1.0 - 2.0 * (q.y * q.y + q.z * q.z))


class SonarMemoryNode(Node):

    def __init__(self):
        super().__init__('sonar_memory')
        p = self.declare_parameter
        footprint = parse_footprint(p('footprint', '').value)
        padding = float(p('padding', 0.05).value)
        corner_reach = float(p('corner_reach', 0.25).value)
        if padding < 0.0:
            raise ValueError('padding must be >= 0')
        self.odom_frame = p('odom_frame', 'odom').value
        self.base_frame = p('base_frame', 'base_footprint').value
        topics = list(p('topics', [f'ultrasonic/sonar{i}/range' for i in range(1, 5)]).value)
        hl, hw = half_extents(footprint)
        defaults = MemoryConfig()
        self.memory = SonarMemory(MemoryConfig(
            hold_trigger=float(p('hold_trigger', defaults.hold_trigger).value),
            blind_clear_range=float(p('blind_clear_range', defaults.blind_clear_range).value),
            floor_jump=float(p('floor_jump', defaults.floor_jump).value),
            still_hold_timeout=float(p('still_hold_timeout', defaults.still_hold_timeout).value),
            blind_hold=float(p('blind_hold', defaults.blind_hold).value),
            forget_radius=float(p('forget_radius', defaults.forget_radius).value),
            max_age=float(p('max_age', defaults.max_age).value),
            half_length=hl, half_width=hw))
        self.point_z = float(p('point_z', 0.10).value)
        # Live points: a sonar echo under the floor band (live_max_range) that the LiDAR does not
        # explain (no LiDAR return in the beam within lidar_tol of it) goes to collision_monitor
        # for live_ttl s. collision_monitor reads only
        # this cloud: the floor and whatever the LiDAR sees (walls, posts, legs, all of which Nav2
        # already plans around) never stop the robot through the sonar.
        self.live_max = float(p('live_max_range', 0.40).value)
        self.live_fov = math.radians(float(p('live_arc_deg', 30.0).value))
        self.live_ttl = float(p('live_ttl', 0.6).value)
        self.lidar_tol = float(p('lidar_tol', 0.05).value)
        self.scan_max_age = float(p('scan_max_age', 0.5).value)
        self.scan = None          # (receive time, frame, angle_min, increment, ranges)
        self.live = {}            # topic -> (receive time, sonar pose in odom, range, fov)
        self.explained = 0

        self.static = {}      # child frame -> (parent, (x, y, yaw)) from /tf_static
        self.mounts = {}      # sonar frame -> (x, y, yaw) in base_frame
        self.odom = collections.deque(maxlen=90)   # ~3 s of the 30 Hz EKF
        latched = QoSProfile(depth=100, durability=DurabilityPolicy.TRANSIENT_LOCAL,
                             reliability=ReliabilityPolicy.RELIABLE)
        self.create_subscription(TFMessage, '/tf_static', self._on_static, latched)
        self.create_subscription(Odometry, p('odom_topic', 'odom').value, self._on_odom, 10)
        for topic in topics:
            self.create_subscription(Range, topic, self._on_range(topic), qos_profile_sensor_data)
        self.create_subscription(LaserScan, p('scan_topic', 'scan').value, self._on_scan,
                                 qos_profile_sensor_data)

        self.cloud_pub = self.create_publisher(point_cloud2.PointCloud2, 'sonar_guard/memory', 1)
        self.footprint_pub = self.create_publisher(PolygonStamped, 'sonar_guard/footprint', 1)
        # Three shapes (reach_side). Driving straight or turning on the spot, the body never
        # reaches what a corner sonar sees: the padded footprint. On a forward arc the inner front
        # corner swings into it: corner_reach out of that corner, so the robot stops while the
        # object is still outside the 0.2 m blind zone, the sonar still sees it, and the robot moves
        # on once it is gone. Stamp 0 and the base frame: the monitor looks up base -> base latest.
        self.shapes = {}
        for side, corners in ((0, ()), (1, ((1, 1),)), (-1, ((1, -1),))):
            msg = PolygonStamped()
            msg.header.frame_id = self.base_frame
            msg.polygon.points = [Point32(x=x, y=y, z=0.0)
                                  for x, y in corner_footprint(footprint, padding, corner_reach, corners)]
            self.shapes[side] = msg
        self.turn_w = float(p('turn_min_angular', 0.15).value)
        self.turn_radius = float(p('turn_max_radius', 1.0).value)
        self.side = 0
        self.cmd = (0.0, 0.0)
        # RPP's received_global_plan (odom frame, from the robot on): a turn within plan_ahead m
        # turns the corner reach on before the command does, while the corner object is still far
        # enough to stop outside the blind zone (offline 25/11: on the command alone, too late).
        self.plan_ahead = float(p('plan_ahead', 1.0).value)
        self.plan_turn = math.radians(float(p('plan_turn_deg', 30.0).value))
        self.plan_side, self.plan_seen = 0, -1e9
        self.create_subscription(Twist, p('cmd_topic', 'cmd_vel_ctrl').value, self._on_cmd, 10)
        self.create_subscription(Path, p('plan_topic', 'received_global_plan').value, self._on_plan, 1)
        self.create_timer(1.0 / float(p('publish_rate', 10.0).value), self._publish_memory)
        self.create_timer(1.0, self._publish_footprint)
        # sonars gone (bridge or serial link down): collision_monitor still gets this node's cloud,
        # so the warning has to come from here
        self.silent_timeout = float(p('silent_timeout', 1.5).value)
        self.range_topics = topics
        self.last_range = {}      # set on the first check: under use_sim_time the clock is 0 until /clock
        self.silent_warned = -1e9
        self.create_timer(1.0, self._watch_sonars)
        self._publish_footprint()
        self._last_held = []
        self.get_logger().info(
            f'sonar memory on {topics}; footprint padded by {padding:.3f} m, '
            f'inner front corner reaches {corner_reach:.2f} m on a forward arc')

    def _on_static(self, msg):
        for t in msg.transforms:
            tr = t.transform
            self.static[t.child_frame_id] = (
                t.header.frame_id, (tr.translation.x, tr.translation.y, _yaw(tr.rotation)))
        self.mounts.clear()

    def _on_odom(self, msg):
        q = msg.pose.pose
        stamp = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        self.odom.append((stamp, q.position.x, q.position.y, _yaw(q.orientation)))

    def _on_cmd(self, msg):
        self.cmd = (msg.linear.x, msg.angular.z)
        self._update_shape()

    def _on_plan(self, msg):
        pts = [(ps.pose.position.x, ps.pose.position.y) for ps in msg.poses]
        self.plan_side = path_turn(pts, self.plan_ahead, self.plan_turn)
        self.plan_seen = self.get_clock().now().nanoseconds * 1e-9
        self._update_shape()

    def _update_shape(self):
        fresh = self.get_clock().now().nanoseconds * 1e-9 - self.plan_seen < 1.5
        side = reach_side(self.cmd[0], self.cmd[1], self.plan_side if fresh else 0,
                          self.turn_w, self.turn_radius)
        if side != self.side:
            self.side = side
            self._publish_footprint()

    def _publish_footprint(self):
        self.footprint_pub.publish(self.shapes[self.side])

    def _on_scan(self, msg):
        self.scan = (self.get_clock().now().nanoseconds * 1e-9, msg.header.frame_id,
                     msg.angle_min, msg.angle_increment, msg.ranges)

    def _mount(self, frame):
        mount = self.mounts.get(frame)
        if mount is None:
            mount = mount_in_base(self.static, frame, self.base_frame)
            if mount is not None:
                self.mounts[frame] = mount
        return mount

    def _sensor_pose(self, frame, stamp):
        mount = self._mount(frame)
        if mount is None:
            return None
        robot = pose_at(self.odom, stamp)
        return compose(robot, mount) if robot is not None else None

    def _lidar_explains(self, msg, now):
        if self.scan is None or now - self.scan[0] > self.scan_max_age:
            return False          # no fresh scan: treat the echo as sonar-only (the safe side)
        sonar, lidar = self._mount(msg.header.frame_id), self._mount(self.scan[1])
        if sonar is None or lidar is None:
            return False
        return lidar_explains(sonar, msg.range, msg.field_of_view, lidar, self.scan[2], self.scan[3],
                              self.scan[4], self.lidar_tol)

    def _watch_sonars(self):
        now = self.get_clock().now().nanoseconds * 1e-9
        if now <= 0.0:
            return
        for topic in self.range_topics:
            self.last_range.setdefault(topic, now)
        silent = silent_topics(self.last_range, now, self.silent_timeout)
        if silent and now - self.silent_warned >= 10.0:
            self.silent_warned = now
            self.get_logger().warn(
                f'no message on {silent} for more than {self.silent_timeout:.1f} s: the sonar guard '
                'does not see there (stm32_bridge or its serial link down?)')

    def _on_range(self, topic):
        def callback(msg):
            now = self.get_clock().now().nanoseconds * 1e-9
            self.last_range[topic] = now
            pose = None
            if self.memory.needs_pose(topic, msg.range, msg.min_range):
                # The first frame carrying a new value arrives right after the firmware
                # measured it, so its stamp is the best measurement time there is.
                stamp = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
                pose = self._sensor_pose(msg.header.frame_id, stamp)
            near = math.isfinite(msg.range) and msg.min_range <= msg.range < self.live_max
            explained = near and self._lidar_explains(msg, now)
            if explained:
                self.memory.forget_near(topic)
            event = self.memory.observe(topic, now, msg.range, msg.min_range,
                                        msg.field_of_view, pose)
            if explained:
                self.memory.forget_near(topic)
                self.explained += 1
            if event:
                self.get_logger().info(event)
            if near and not explained:
                stamp = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
                sonar = pose or self._sensor_pose(msg.header.frame_id, stamp)
                if sonar is not None:
                    self.live[topic] = (now, sonar, msg.range, msg.field_of_view)
            else:
                self.live.pop(topic, None)
        return callback

    def _publish_memory(self):
        now = self.get_clock().now()
        robot = self.odom[-1][1:] if self.odom else None
        t = now.nanoseconds * 1e-9
        pts = self.memory.points(t, robot)
        for seen, sonar, rng, fov in list(self.live.values()):
            if t - seen <= self.live_ttl:
                pts += self.memory.arc(sonar, rng, min(fov, self.live_fov))
        header = Header(stamp=now.to_msg(), frame_id=self.odom_frame)
        self.cloud_pub.publish(point_cloud2.create_cloud_xyz32(
            header, [(x, y, self.point_z) for x, y in pts]))
        held = self.memory.held_sensors()
        if held != self._last_held:
            self.get_logger().info(f'sonar memory: holding {held}' if held else 'sonar memory: clear')
        self._last_held = held


def main(args=None):
    rclpy.init(args=args)
    node = SonarMemoryNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
