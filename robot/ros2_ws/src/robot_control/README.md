# robot_control

Mode manager, launch files, and a small frontier explorer for the AMR real
robot flow.

## Command Architecture

```text
Manual:
teleop/joystick -> /cmd_vel_manual -> mode_manager -> /cmd_vel -> stm32_bridge

Auto explore:
simple_frontier_explorer -> Nav2 -> /cmd_vel_nav -> mode_manager -> /cmd_vel
  -> stm32_bridge
```

Only `mode_manager_node` should publish the final `/cmd_vel`. The STM32 bridge
subscribes only to `/cmd_vel`.

## Main Topics

| Topic | Type | Role |
|---|---|---|
| `/cmd_vel_manual` | `geometry_msgs/msg/Twist` | Manual keyboard/joystick input |
| `/cmd_vel_nav` | `geometry_msgs/msg/Twist` | Nav2 velocity output |
| `/cmd_vel` | `geometry_msgs/msg/Twist` | Final selected velocity for STM32 |
| `/robot_mode` | `std_msgs/msg/String` | Command mode: `manual` or `explore` |
| `/robot_mode_state` | `std_msgs/msg/String` | Current mode state |
| `/emergency_stop` | `std_srvs/srv/SetBool` | `true` engages, `false` releases |
| `/emergency_stop_state` | `std_msgs/msg/Bool` | Emergency stop state |
| `/motion_permit` | `std_msgs/msg/Bool` | From `fleet_bridge`; read only with `require_motion_permit` |
| `/motion_gate_state` | `std_msgs/msg/String` | Motion gate state |
| `/motion_inhibit_reset` | `std_srvs/srv/Trigger` | A person clears the motion gate latch |
| `/scan` | `sensor_msgs/msg/LaserScan` | RPLiDAR scan |
| `/wheel/odom` | `nav_msgs/msg/Odometry` | Wheel-only odometry from STM32 STEP counts |
| `/imu/data` | `sensor_msgs/msg/Imu` | BNO085 Game Rotation Vector yaw (no magnetometer) |
| `/odom` | `nav_msgs/msg/Odometry` | EKF output consumed by SLAM/Nav2 |
| `/ultrasonic/sonar1/range` | `sensor_msgs/msg/Range` | SR04T SONAR1 |
| `/ultrasonic/sonar2/range` | `sensor_msgs/msg/Range` | SR04T SONAR2 |
| `/ultrasonic/sonar3/range` | `sensor_msgs/msg/Range` | SR04T SONAR3 |
| `/ultrasonic/sonar4/range` | `sensor_msgs/msg/Range` | SR04T SONAR4 |
| `/map` | `nav_msgs/msg/OccupancyGrid` | SLAM map |

## TF Frames

Expected real-robot tree:

```text
map -> odom -> base_footprint -> base_link -> lidar_link
```

The real launch files run `robot_state_publisher` and `robot_localization`.
`stm32_bridge` publishes measurements without TF; the EKF is the only publisher
of `odom -> base_footprint`. SLAM or AMCL publishes `map -> odom`, and the URDF
publishes fixed robot frames below `base_footprint`.

The EKF reads `config/ekf.yaml` (wheel twist + BNO085 relative yaw) unless
`ekf_params_file:=...` is passed to `manual_mode.launch.py` or
`robot_navigation/navigation.launch.py`. `config/ekf_wheel_only.yaml` is a
heading experiment that drops `imu/data`; it is not the default. Omitting the
argument rolls back to `ekf.yaml`.

The real robot runs `config/nav2_params_v2.yaml` (Nav2 Baseline V2) through
`nav2_params_file:=...` on `navigation.launch.py`; `nav2_params.yaml` stays the
launch default and the config for simulation and auto-explore. Launch steps:
[robot/docs/robot-baseline-2026-11-02.md](../../../docs/robot-baseline-2026-11-02.md).

The RPLiDAR launch default uses `frame_id=lidar_link` to match the current URDF.
If your hardware driver is already publishing `laser`, either set
`lidar_frame:=laser` or update the URDF/static transform consistently.

## Build

```bash
cd robot/ros2_ws  # from the repository root
rosdep install --from-paths src --ignore-src -r -y
colcon build --packages-select robot_control stm32_bridge robot_description
source install/setup.bash
```

## Manual Mode

```bash
ros2 launch robot_control manual_mode.launch.py \
  port:=/dev/ttyACM0 \
  baudrate:=115200
```

The launch leaves keyboard teleop out so it does not share or take over the
launch terminal. In a second terminal, run:

```bash
ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args \
  -r cmd_vel:=/cmd_vel_manual
```

For joystick control, launch your joystick stack separately and remap its output
to `/cmd_vel_manual`.
Since PCB V2 (28/11/2026) the drivetrain runs forward with
`invert_left:=false invert_right:=false` (the default), so the `i` key
(positive ROS `linear.x`) moves the robot forward. The old PCB V1 needed `true`.
The firmware STEP count follows the command after inversion, so
`odom_invert_left/right` must always equal `invert_left/right` (both `false`
now); change all four together and re-check on the robot that forward motion
increases `odom` x and a left turn increases yaw.

## Manual Mapping

Use this first to build a map by driving manually.

```bash
ros2 launch robot_control manual_mapping.launch.py \
  port:=/dev/ttyACM0 \
  lidar_serial_port:=/dev/ttyUSB0
```

Manual mapping uses `speed_scale=1.0` and a `350 mm/s` peak wheel speed limit by
default. The limit can be adjusted at launch, for example:

```bash
ros2 launch robot_control manual_mapping.launch.py \
  max_wheel_speed_mm_s:=300
```

This launches:

- `stm32_bridge`
- `robot_localization` EKF
- `mode_manager_node`
- `rplidar_ros`
- `slam_toolbox` online async
- `robot_state_publisher`

In a second terminal, run `teleop_twist_keyboard` with the `/cmd_vel_manual`
remap shown above.

Save the map after a good mapping run:

```bash
ros2 run nav2_map_server map_saver_cli -f ~/maps/amr_map
```

### Manual Mapping With Gamepad + Astra Pro

For the current laptop/VMware hardware test, use the dedicated launch below.
It starts manual STM32 control, RPLiDAR, `slam_toolbox`, a Linux gamepad, and
the Astra Pro camera. Nav2 and frontier exploration are deliberately absent.

Install the gamepad packages once on the Ubuntu VM:

```bash
sudo apt install ros-humble-joy-linux ros-humble-teleop-twist-joy
```

```bash
ros2 launch robot_control manual_mapping_gamepad_camera.launch.py \
  port:=/dev/ttyACM0 \
  lidar_serial_port:=/dev/ttyUSB0 \
  joy_dev:=/dev/input/js0 \
  camera_x:=0.25 camera_y:=0.0 camera_z:=0.35 camera_pitch:=0.17
```

Before launching, verify the Linux device names:

```bash
ls -l /dev/ttyACM* /dev/ttyUSB* /dev/input/js*
```

During mapping, verify the data path in a second terminal:

```bash
ros2 topic echo /scan --once
ros2 topic echo /wheel/odom --once
ros2 topic echo /imu/data --once
ros2 topic echo /odom --once
ros2 topic echo /map --once
ros2 topic echo /joy --once
ros2 topic hz /camera/depth/image_raw
ros2 topic hz /camera/depth/points
```

Save the map after driving all required areas:

```bash
mkdir -p ~/maps
ros2 run nav2_map_server map_saver_cli -f ~/maps/amr_map
```

The gamepad mapping uses button `0` as a dead-man enable button, left stick
vertical for forward/backward, and left stick horizontal for rotation. Verify
the actual device first with `ls -l /dev/input/js*` and `ros2 topic echo
/joy --once`; VMware must pass the controller through to the Ubuntu guest.

The four SR04T sensors are carried in the STM32 feedback and exposed by the
bridge as `/ultrasonic/sonar1/range` through `/ultrasonic/sonar4/range`
(`sensor_msgs/msg/Range`). Check them while mapping:

```bash
ros2 topic echo /ultrasonic/sonar1/range
ros2 topic echo /ultrasonic/sonar2/range
ros2 topic echo /ultrasonic/sonar3/range
ros2 topic echo /ultrasonic/sonar4/range
```

The schematic mapping is `SONAR1: PB0=TRIG, PB1=ECHO`,
`SONAR2: PB11=TRIG, PB12=ECHO`, `SONAR3: PB13=TRIG, PB14=ECHO`, and
`SONAR4: PB15=TRIG, PA6=ECHO` (SONAR4's ECHO is the only one on GPIOA);
connector pin 2 is TRIG and pin 3 is ECHO (SONAR4's TRIG is on connector
pin 1). The temporary URDF places all four sensors at the four corners of
the chassis (SONAR1 front-left, SONAR2 front-right, SONAR3 rear-left,
SONAR4 rear-right), each facing diagonally outward. LiDAR is at the centre
of the roof, matching the current physical mount.
Confirm the SR04T Echo electrical level before powering it: the schematic
shows a direct connection to PB1/PB12/PB14/PA6, while some SR04T modules
output 5 V. Use a divider or level shifter if the installed module does not
guarantee a 3.3 V Echo signal. These ranges are for hardware testing only
and are not fed into `slam_toolbox` yet.

## Auto Explore

```bash
ros2 launch robot_control auto_explore.launch.py \
  port:=/dev/ttyACM0 \
  lidar_serial_port:=/dev/ttyUSB0
```

This launches SLAM, Nav2 navigation-while-mapping, and
`simple_frontier_explorer`. Nav2 is remapped so its velocity output goes to
`/cmd_vel_nav`; only `mode_manager_node` publishes final `/cmd_vel`.

Optional manual override inside auto explore:

```bash
ros2 launch robot_control auto_explore.launch.py enable_teleop:=true
```

Manual input has priority over Nav2 while it is fresh. When manual input times
out, explore mode returns control to Nav2.

## Change Mode

Switch to manual:

```bash
ros2 topic pub --once /robot_mode std_msgs/msg/String "{data: manual}"
```

Switch to explore:

```bash
ros2 topic pub --once /robot_mode std_msgs/msg/String "{data: explore}"
```

When switching from explore to manual, `mode_manager_node` publishes zero
velocity and requests cancellation of the active Nav2 `NavigateToPose` goal.

## Emergency Stop

Engage:

```bash
ros2 service call /emergency_stop std_srvs/srv/SetBool "{data: true}"
```

Release:

```bash
ros2 service call /emergency_stop std_srvs/srv/SetBool "{data: false}"
```

While emergency stop is engaged, `mode_manager_node` forces `/cmd_vel` to zero
and blocks manual/Nav2 commands. The STM32 bridge converts zero Twist to the
firmware `STOP,<seq>` command.

## Motion Gate (fleet command mode)

`require_motion_permit` (default `false`, launch argument on `manual_mode`, `navigation` and
`sim_navigation`) must be `true` whenever `fleet_bridge` has `commands_enabled: true`. See
`docs/decisions/0049-m2-3-robot-local-safety.md`. `motion_gate_state` reports the gate:

| State | Meaning |
|---|---|
| `DISABLED` | Gate off; behaviour is unchanged |
| `OPEN` | Fresh permit, not latched; Nav2 velocity passes |
| `BLOCKED` | No fresh permit while Nav2 is silent; clears by itself when the permit returns |
| `LATCHED:BOOT` | Every start with the gate on |
| `LATCHED:PERMIT_LOST` | No fresh permit (0.6 s) while Nav2 was commanding |
| `LATCHED:ESTOP` | Software E-stop was engaged |

A latch holds Nav2 velocity at zero and never clears on reconnect. A person on the robot clears it:

```bash
ros2 service call /motion_inhibit_reset std_srvs/srv/Trigger
```

The reset is refused while the E-stop is on, without a fresh permit, while a Nav2 goal is
active, or when Nav2's action status has no publisher. It resumes nothing: motion needs a new
leg. Manual teleop keeps its behaviour under `BLOCKED` and `LATCHED`; the E-stop still blocks it.

## Test Order

1. Manual motor test:
   `ros2 launch robot_control manual_mode.launch.py`
2. Confirm LiDAR:
   `ros2 topic echo /scan --once`
3. Manual mapping:
   `ros2 launch robot_control manual_mapping.launch.py`
4. Nav2 click-goal in RViz:
   run auto launch with `enable_explorer:=false`, then send a Nav2 goal.
5. Auto explore:
   `ros2 launch robot_control auto_explore.launch.py`

## Important Tuning TODOs

- `robot/ros2_ws/src/robot_control/config/nav2_params.yaml`: both costmaps use
  the rectangular polygon projected from the chassis collision box in
  `robot/ros2_ws/src/robot_description/urdf/common_properties.xacro`:
  0.802199951 x 0.562799988 m, centred at XY (0, 0.000049973).
  `footprint` is a Humble string parameter, with `footprint_padding=0.0`
  to use the CAD envelope exactly. No `robot_radius` is configured.
  This geometry is independent of the calibrated odometry `wheel_base=0.4714`.
  Inflation stays at `inflation_radius=0.60`, `cost_scaling_factor=3.0` on both
  costmaps. Humble derives the inscribed radius from the polygon (~0.28135 m);
  inflation must cover that radius, but does not guarantee corner clearance.
  Verify the published polygon, turns and obstacle clearance on hardware;
  update the envelope only if a measured physical protrusion justifies it.
- `config/nav2_params.yaml`: planner is `nav2_smac_planner/SmacPlanner2D`,
  controller is `RegulatedPurePursuitController` at 0.22 m/s for a supervised
  forward-speed hardware trial (previously 0.20 m/s), with
  `allow_reversing: false`. Values marked `TUNE ON HARDWARE` in that file are
  the ones to touch after a real run - not before. Rationale in
  [ADR-0007](../../../../docs/decisions/0007-smac2d-rpp-no-autonomous-reverse.md);
  behaviour and limitations in `robot_navigation/README.md`.
  Smoother forward ceiling is 0.22 m/s; reverse remains -0.20 m/s,
  acceleration/deceleration and turn settings are unchanged. With the default
  bridge `speed_scale=1.0` and 250 mm/s wheel limit, straight travel at 0.22
  passes unchanged; turns can still trigger wheel-pair scaling. RPP regulation
  and an active `speed_limit` can also reduce speed. This trial does not
  diagnose or guarantee a fix for motor vibration/noise.
  Hardware check: compare straight starts, steady travel, goal stops and
  supervised obstacle stops at the same payload/route against 0.20 m/s; record
  vibration/noise, driver alarms, drift and measured stopping clearance.
  Verify runtime `FollowPath.desired_linear_vel=0.22` and smoother
  `max_velocity=[0.22, 0.0, 0.40]` after rebuilding/restarting. If behaviour
  worsens, stop and restore only these two forward values to 0.20, then
  rebuild/restart; do not raise wheel limits to force 0.22 through a turn.
- Any launch file that feeds `config/nav2_params.yaml` into
  `nav2_bringup/navigation_launch.py` MUST first
  `SetLaunchConfiguration('robot_ns', ...)` ('' or '/robot_01') and
  `PushRosNamespace(robot_id)`. Without the first, launch aborts on a
  substitution failure; without the second, every Nav2 server comes up with an
  empty parameter set. See `robot_navigation/README.md`.
- Real STM32 wheel odometry uses the calibrated effective
  `wheel_base=0.4714` m. The physical/CAD driven-wheel center-to-center
  separation remains `0.4325` m in `robot_description` and the simulation
  controller; do not substitute the odometry calibration into simulation
  geometry.
- `stm32_bridge` real wheel odometry uses `wheel_radius=0.09725`, matched to the
  URDF/controller geometry.
- STM32 feedback counts are generated STEP pulses, not physical encoder ticks.
  HBS57H closes its encoder loop internally, but ROS does not read encoder
  position. Wheel odometry still drifts with slip or motion not represented by
  STEP count; the EKF cannot remove all of that error. SLAM/AMCL provides the
  environment-based global correction through `map -> odom`.

## Troubleshooting

Robot does not move:

- Check `/emergency_stop_state` is `false`.
- Check exactly one final publisher on `/cmd_vel`: `mode_manager_node`.
- Check `stm32_bridge` opened the serial port and is receiving `/cmd_vel`.
- Check firmware receives `CMD` or `STOP` with `tools/motor_serial_debug.ps1`.

Map is distorted:

- Verify `/wheel/odom` and final `/odom` change in the correct direction.
- Tune `wheel_radius`, `wheel_base`, `odom_invert_left`, and
  `odom_invert_right`.
- Confirm `/scan` frame matches a valid TF under `base_footprint`.

Nav2 does not accept goals:

- Confirm TF exists: `map -> odom -> base_footprint -> base_link -> lidar_link`.
- Confirm `/map`, `/odom`, and `/scan` are publishing.
- Run with `enable_explorer:=false` and test an RViz click goal first.

TF missing:

- Check `robot_state_publisher` is running.
- Check `ekf_filter_node` is running and `stm32_bridge` has `publish_tf=false`.
- Check RPLiDAR `frame_id` matches `lidar_link` or your chosen frame.

Multiple `/cmd_vel` publishers:

- Teleop must publish `/cmd_vel_manual`.
- Nav2 must publish `/cmd_vel_nav`.
- Only `mode_manager_node` should publish `/cmd_vel`.

Serial STM32 not connected:

- In Linux/VM: `ls /dev/ttyACM* /dev/ttyUSB*`.
- Pass the actual port with `port:=...`.
- Add the user to `dialout`, log out, and log back in.
