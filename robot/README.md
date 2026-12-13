# CampusTour DT-AMR — robot

For a new contributor, read [robot/AGENTS.md](AGENTS.md), then the
[robot documentation index](docs/README.md) and its
[current status and handoff page](docs/project-status.md). The status page
distinguishes code, offline tests, hardware tests, readiness and deployment;
its machine observations are dated snapshots.

**Current state (2026-11-11):** the real robot runs the
[2026-11-02 baseline](docs/robot-baseline-2026-11-02.md) (Nav2 V2 +
`lidar_yaw:=-3.0695`). DDS isolation S3 is deployed (2026-10-19). How the three
workflows MANUAL, BUILD MAP and NAV2 are built and run:
[docs/workflows.md](docs/workflows.md). What may run on the robot now:
[docs/test-readiness-2026-11-10.md](docs/test-readiness-2026-11-10.md). How the
MiniPC runtime differs from source and how to deploy a commit:
[docs/runtime-deploy.md](docs/runtime-deploy.md).

## Architecture

This repository contains the robot-side software for the **CampusTour DT-AMR**
autonomous mobile robot (ROS 2 Humble + Nav2).

ROS 2 packages under `robot/ros2_ws/src/`:

| Package | Role |
|---|---|
| `stm32_bridge` | `/cmd_vel` -> STM32 over USB CDC; publishes wheel odometry, BNO085 orientation, and sonar |
| `robot_control` | mode manager (cmd_vel mux), manual / manual-mapping / auto-explore launches, Nav2 + SLAM configs, frontier explorer |
| `robot_description` | URDF/xacro robot model, Gazebo + display launches |
| `robot_navigation` | localization (map_server + AMCL) and navigation on a saved map |
| `robot_nav_plugins` | Nav2 plugins (C++): `LatchedGoalChecker`, used by `nav2_params_v2.yaml` (Nav2 V2, the real-robot baseline: [docs/robot-baseline-2026-11-02.md](docs/robot-baseline-2026-11-02.md)) |
| `orbbec_bringup` | Astra Pro depth camera bringup + mount TF + Phase 2 depth diagnostics |
| `robot_perception` | Phase 4 person perception -> Nav2 speed limit |
| `gazebo_preview_bridge` | Development-only Gazebo telemetry -> local backend `SimulationPreview` |
| `fleet_bridge` | R1 telemetry-only TF observation -> Backend Fleet Sync v1 over HTTPS; execution status stays UNKNOWN |
| `bus_manager` | `go_to_stop` action: drive to named bus stops via Nav2 |
| `bus_interfaces` | action/msg definitions for the bus system |
| `simulation` | Gazebo worlds/models for testing without hardware |

## Robot identity and namespaces

Use `robot_01` as the first robot's canonical ID. The ID is also its ROS
namespace and its `BusStatus.bus_id`; do not mix in aliases such as `bus1` or
`amr1`. Launch files accept an optional `robot_id` argument. Leaving it empty
preserves the existing single-robot graph, while this runs the real stack under
`/robot_01`:

```bash
ros2 launch robot_navigation navigation.launch.py \
  robot_id:=robot_01 map:=/path/to/campus_floor_1.yaml
```

Robot-owned endpoints are relative names, so the same stack exposes
`/robot_01/cmd_vel`, `/robot_01/wheel/odom`, `/robot_01/imu/data`,
`/robot_01/odom`, `/robot_01/scan`, and
`/robot_01/go_to_stop` when namespaced. The simulator keeps its single global
Gazebo entity/controller behind relays for now; this is not multi-entity
Gazebo support.

The shared global frame is `map`. The required future multi-robot TF layout is
`map -> robot_NN/odom -> robot_NN/base_footprint -> robot_NN/base_link`.
Frame prefixing is not enabled in this milestone, so do not run two robot
stacks in the same ROS domain yet.

Robot geometry is authoritative in
`robot/ros2_ws/src/robot_description/urdf/common_properties.xacro`.
`robot/ros2_ws/src/robot_description/config/diff_drive_controller.yaml` and
the URDF use the physical/CAD driven-wheel separation of `0.4325` m for
simulation. The real STM32 wheel odometry intentionally uses the calibrated
effective `wheel_base` of `0.4714` m. Wheel radius remains common to both;
tests enforce these relationships.

`robot/firmware/stm32/motor_controller` is the STM32G431 firmware for the HBS57H
STEP/DIR motor controller.

The miniPC runs the ROS 2 side; the STM32 is a separately flashed real-time
motor board. ROS 2 sends wheel-speed commands over USB serial; the STM32 owns
the stepping logic.

## Sensors & architecture

LiDAR + wheel/IMU state estimation are the navigation backbone; the Astra Pro is a
supplementary RGB-D perception sensor, **not** the primary localization source.

```
RPLiDAR A3M1       -> /scan                         -> costmaps, AMCL, SLAM
STM32 STEP counts  -> stm32_bridge -> /wheel/odom -\
BNO085 Game Rotation Vector       -> /imu/data   -> EKF -> /odom + odom TF
Astra Pro -> /camera/depth/points    -> local costmap ONLY (3D obstacles)
Astra Pro -> RGB                     -> Phase 4 person detection
```

## Historical build phases

The original bring-up was recorded in four phase documents under `docs/`.
These describe phase-specific evidence, not necessarily the current runtime
configuration. In particular, Phase 3 is historical; use
[`docs/nav2-baseline-v2.md`](docs/nav2-baseline-v2.md) for the current Nav2
development baseline (V1, frozen for rollback: [`docs/nav2-baseline-v1.md`](docs/nav2-baseline-v1.md)) and [`docs/project-status.md`](docs/project-status.md) for deployment
evidence:

1. **Phase 1 — Camera** (`docs/phase1-camera.md`): Astra Pro streaming
   RGB/Depth/CameraInfo/TF reliably into RViz2.
2. **Phase 2 — 3D perception** (`docs/phase2-perception.md`): depth ->
   PointCloud2, with quantitative checks (depth accuracy, TF, ground-plane
   tilt, ground noise) via `orbbec_bringup depth_check`.
3. **Phase 3 — Nav2** (`docs/phase3-nav2.md`): historical Astra point-cloud
   local-costmap experiment. It does not define the current V1 deployment.
4. **Phase 4 — person perception** (`docs/phase4-ai.md`): RGB person detection
   (YOLO / OpenVINO on the mini PC) -> Nav2 speed limit. This is navigation
   perception, not the WP4 AI tour-guide assistant in `ai-assistant/`.

## Current Deployment Workflow

The one physical miniPC runs the complete ROS 2 graph natively on Ubuntu 22.04 +
ROS 2 Humble. Docker remains for CI image builds, laptop debug tooling and
Gazebo simulation; it is not used to start the physical robot. See
[`docs/native-runtime.md`](docs/native-runtime.md).

1. Provision the host with `robot/scripts/install-native`.
2. Run the optional Astra host setup, then `robot/scripts/build-native` (a
   symlink install that follows its checkout, for development). To run a
   reviewed commit on the robot, stage an immutable overlay with
   `robot/scripts/stage-runtime <ref>` instead
   ([docs/runtime-deploy.md](docs/runtime-deploy.md)).
3. Source `robot/scripts/source-minipc` in every runtime terminal.
4. Bring up base/odom, LiDAR, localization and LiDAR-only Nav2 in layers, with
   `robot/tools/preflight/preflight.py` before anything moves
   ([docs/workflows.md](docs/workflows.md)).
5. Add Astra and person perception only after the baseline is stable.
6. Flash STM32 manually with ST-Link when required.

The R1 `fleet_bridge` package is an additional telemetry-only node; it does
not start or modify Nav2. Follow [the Fleet Bridge guide](docs/fleet-bridge.md)
for Backend deployment gates, the Python HTTPS preflight and a later authorized
stationary test. Do not send EC2 traffic until the proxy and rate-limit gates
are met.

## Docker Compose Environments

`robot/docker-compose.yml` is retained for laptop `debug` and standalone `sim`
profiles. It has no physical `hardware` service. `docker-compose.preview.yml`
remains the separate Gazebo → SimulationPreview integration path.

| Profile | Service | Purpose |
|---|---|---|
| `debug` | `ros2-debug` | RViz, rqt, PlotJuggler and graph inspection |
| `sim` | `ros2-sim` | Gazebo standalone simulation |

Both profiles have no USB device mappings. Never launch the physical stack from
the debug container.

### DDS networking between the native miniPC and laptop

The documented miniPC snapshot still has the original Discovery Server and
`ROS_LOCALHOST_ONLY=0`; the DDS graph is **not isolated** and has no
authentication. A remote DDS reader previously caused `/scan` stalls during
Wi-Fi disruption. Do not leave a laptop DDS subscriber connected while the
robot is moving. Query known data on the robot itself when debugging.

R3 keeps laptop RViz in a separate local DDS graph and reaches the robot only
through SSH-forwarded loopback ports. On the current laptop, run
`amr-rviz --r3` to opt in. Bare `amr-rviz` still uses the legacy direct-DDS
script for rollback and pre-isolation use; do not change that default until
the R3 gates have been accepted. The wrapper is present on the current laptop
but comes from the post-`main` R3 commits (integration branch
`feature/claude/r3-hardening`). Until that branch merges, a fresh checkout of GitHub `main` does
not contain the wrapper.

After S2, direct-DDS laptop inspection and the old `remote_rviz` relay will no
longer work; use the SSH viewer or SSH into the robot for CLI inspection. The
older Docker/Discovery Server instructions below are retained as legacy
procedures for a pre-isolation setup or a reviewed rollback. They are not the
R3 procedure. See [`docs/dds-isolation.md`](docs/dds-isolation.md), the
[dated readiness report](docs/r3-dds-readiness-2026-10-17.md), and
[`docs/network-ros-discovery.md`](docs/network-ros-discovery.md).

### Chạy trên laptop Ubuntu 22.04 (debug + RViz2)

```bash
cd robot
cp .env.vmware.example .env
xhost +local:docker       # cho container nói chuyện với X server của laptop
docker compose --profile debug up -d --build
docker exec -it ros2-debug bash
```

Laptop lấy Discovery Server từ `.env.vmware.example` (giữ tên file cũ):

```text
ROS_DISCOVERY_SERVER=amr-minipc:11811
```

Không truyền IP LAN/Wi-Fi trực tiếp trên command line.


Kiểm tra đã thấy ROS graph của miniPC chưa (chạy trong `ros2-debug`):

```bash
ros2 node list
ros2 topic list
ros2 topic echo /scan
```

Mở RViz2:

```bash
rviz2
```

Source được mount live tại `/ros2_ws/src`, nên có thể sửa code trên laptop rồi
build lại trong container:

```bash
colcon build --symlink-install && source /ros2_ws/install/setup.bash
```

Không launch stack điều khiển robot thật từ container debug. Laptop dùng
`rviz2`, `rqt`, PlotJuggler, rosbag2 và các thao tác inspect ROS,
trong khi miniPC sở hữu phần cứng.

Khi xong, thu hồi quyền X11:

```bash
xhost -local:docker
```

### Chạy trên laptop Ubuntu 22.04 (simulation standalone)

```bash
cd robot
cp .env.sim.example .env
xhost +local:docker
docker compose --profile sim up -d --build
docker exec -it ros2-sim bash
```

Trong container, chạy launch simulation cần thiết, ví dụ:

```bash
ros2 launch robot_navigation sim_navigation.launch.py rviz:=true
```

Profile `sim` không map hardware device và không yêu cầu
`ROS_DISCOVERY_SERVER`. Khi xong, chạy `xhost -local:docker` trên laptop.


## How To Build Docker Image Locally

The Dockerfile defaults to ROS2 Humble because the current ROS2 packages and
docs in this repo target Humble.

```bash
docker build -t robot-ros2:local .
```

The default Docker target is the CI/reference hardware image; it is not a physical miniPC runtime. For development tools or Gazebo, use
`docker build --target debug -t robot-ros2:debug .` or
`docker build --target sim -t robot-ros2:sim .` (build context `robot/`).

Run the built image interactively:

```bash
docker run --rm -it --network host robot-ros2:local
```

Run the bridge from inside the container:

```bash
ros2 launch stm32_bridge stm32_bridge.launch.py port:=/dev/ttyACM0 baudrate:=115200
```

The commands below show the launch files in a container. On the physical
robot always pass `robot_id:=robot_01` and the current `lidar_yaw:=<rad>` and
follow [docs/workflows.md](docs/workflows.md).

Run the real-robot manual stack:

```bash
ros2 launch robot_control manual_mode.launch.py port:=/dev/ttyACM0 baudrate:=115200
```

The manual launch does not start keyboard teleop. In a second terminal, run:

```bash
ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -r cmd_vel:=/cmd_vel_manual
```

Run manual mapping:

```bash
ros2 launch robot_control manual_mapping.launch.py port:=/dev/ttyACM0 lidar_serial_port:=/dev/ttyUSB0
```

Run keyboard teleop separately in another terminal with the same
`/cmd_vel_manual` remap.

Run auto explore:

```bash
ros2 launch robot_control auto_explore.launch.py port:=/dev/ttyACM0 lidar_serial_port:=/dev/ttyUSB0
```

Navigate on a saved map (build a map first — there is no default real-world map):

```bash
ros2 launch robot_navigation navigation.launch.py map:=/path/to/my_map.yaml
```

Run standalone Gazebo navigation with the bundled `warehouse_12x12` map:

```bash
ros2 launch robot_navigation sim_navigation.launch.py
```

The separate `docker-compose.preview.yml` integration runs the
`map3d_preview` world and `gazebo_preview_bridge` to send read-only Gazebo
ground truth to the local backend `SimulationPreview` endpoint. This is
development preview data, not telemetry from the physical AMR. See
`robot/ros2_ws/src/gazebo_preview_bridge/README.md` for the package boundary.

Add `rviz:=true` to any launch above to open RViz with the matching layout
(off by default so a headless robot does not hang).

## How To Push Through GitHub Actions

The workflow lives at `.github/workflows/docker-build-push.yml`.

The workflow has an easy-to-edit `DOCKER_IMAGE` placeholder:

```yaml
env:
  DOCKER_IMAGE: dockerhub-username/robot-ros2
```

Example:

```yaml
env:
  DOCKER_IMAGE: yourname/robot-ros2
```

If you leave the placeholder unchanged, pushes to `main` or `master` resolve it
to `${DOCKERHUB_USERNAME}/robot-ros2` using the GitHub secret username. Edit
`DOCKER_IMAGE` if you want a different DockerHub repository name.

On pull requests, the workflow builds the image only. On pushes to `main` or
`master`, it pushes two tags:

- `latest`
- the short git SHA, for example `a1b2c3d`

### Robot CI image (`ghcr.io/30sativa/robot-ci:humble`)

`.github/workflows/robot-verify.yml` runs inside `ghcr.io/30sativa/robot-ci:humble`,
built from `robot/Dockerfile.ci` (ROS base + git/jq/pip/colcon/xacro, numpy/pyyaml/pytest,
ruff in `/opt/ruff` off PATH, and `rosdep install` for every `ros2_ws/src` package).
The `robot-ci` job of `docker-build-push.yml` rebuilds it with the GHA cache when
`robot/Dockerfile.ci`, `robot/.dockerignore`, that workflow or any
`robot/ros2_ws/src/**/package.xml` changes; it pushes `humble` and `humble-<sha>`
on `main` and on a manual run (PRs build without pushing). To rebuild by hand, run
**Actions > Build and Push ROS2 Docker Image > Run workflow** on `main`.

A PR that adds a dependency before the image is rebuilt still passes: robot-verify runs
`rosdep check` and installs only the missing keys. If the image cannot be pulled at all,
robot-verify falls back to `ros:humble-ros-base-jammy` and the old install steps (slow,
with a warning).

## Required GitHub Secrets

Set these secrets in the GitHub repository settings:

- `DOCKERHUB_USERNAME`
- `DOCKERHUB_TOKEN`

Do not commit DockerHub tokens, passwords, ST-Link credentials, or machine
secrets into this repository.

## Native miniPC configuration

The miniPC uses `robot/.env.minipc.example` for ROS domain, DDS and device names,
but runs native launch files. Follow [`docs/native-runtime.md`](docs/native-runtime.md);
there is no image pull or Compose hardware profile.

## Fleet Sync setup on the miniPC

### Danh tính (một lần)

Once per MiniPC, and again only for a lost or leaked key or a new MiniPC. The key is shown once on the web:

```bash
robot fleet setup
```

`robot fleet setup` runs `robot/scripts/setup_fleet_sync.py` from the installed launcher release
(`~/.cache/sct-runtime/tools-<sha>/`), never from the `~/smart-campus-tour` checkout: that checkout is not pulled
casually (the base `fleet_bridge` install links into it, `robot/docs/runtime-deploy.md`) and its copy can be older; on
09/12/2026 it still asked for the Fleet Sync URL. A MiniPC without the launcher installs it first
(`robot/docs/robot-launcher.md`, section 6). For debugging, the same script can be called directly from the release:
`python3 ~/.cache/sct-runtime/tools-<sha>/robot/scripts/setup_fleet_sync.py`.

It asks only `RobotCode` and `Robot credential` (hidden), writes the key file (0600) and updates only the three identity
lines of `~/.config/campustour/fleet-sync.env` (any existing map lines remain compatible). The Fleet Sync URL is
`https://api.fptcampustour.cloud/api/fleet/v1/sync`; another server is given with `--url <Fleet Sync URL>`. There is no
probe question: the `sct-fleet` service connects by itself, and on a robot that already has a map the script waits up to
45 s and prints the result. `Type OVERWRITE` is asked only when the MiniPC already carries another robot's identity, and
the script names that robot first; a new key for the same RobotCode just replaces the old one.

### Bản đồ (tự động từ web — ADR-0090)

Assigning or changing a map on the Technical web is sufficient. No manual ZIP copy, `MapKey`/`FrameId` entry, or SSH
restart is needed. This includes a new MiniPC whose `fleet-sync.env` holds only the identity: the bridge starts
without a map, logs `No map configured; waiting for LoadMap command.` and sends no telemetry until the map is loaded.

1. `sct-fleet.service` polls `POST /api/fleet/commands/v1/poll` and receives the `LoadMap` command.
2. `fleet_bridge` downloads the assigned map ZIP from `GET /api/maps/versions/{id}/package` using the robot credential,
   verifies its SHA-256, saves it to `~/.config/campustour/maps/<sha256>.zip`, extracts YAML+PGM into `robot_maps/`,
   and updates `FLEET_ROBOT_MAP_KEY` / `FLEET_ROBOT_FRAME_ID` in `fleet-sync.env` and `MAP=` in `runtime.env`.
3. `fleet_bridge` stops any running navigation (`LoadMap` never auto-restarts nav under ADR-0094), reports `ARRIVED`
   (or `FAILED` with reason code) to `/api/fleet/commands/v1/{commandId}/results`, and `sct-fleet` reloads
   `fleet_bridge` on the updated `fleet-sync.env`.
4. **Updated deployment workflow (ADR-0094, ADR-0100):** **gán -> nạp -> Bật dẫn đường -> Đặt vị trí ban đầu trên web -> kiểm triển khai**
   (Technical Staff start navigation from the web via `StartNav`, click-and-drag the initial pose directly inside the
   Deployment Check map which publishes `initialpose` via `SetInitialPose`, and then record the deployment check.
   RViz / `robot viewer` is now fallback/debug only.)

### Quét bản đồ từ web (ADR-0092)

A robot without an assigned map can build one from the Technical web
(`docs/decisions/0092-robot-scans-map-from-web.md`). The team still drives it by hand; the web never drives the robot,
there is no auto explore, and Nav2 is never started after a scan.

1. `StartMapping` (polled like `LoadMap`, telemetry-only bridge): `fleet_bridge` runs `robot nav-control stop`, then
   `robot map-control start`, which starts `robot map` (slam_toolbox) in its own process group (`MAP_STATE=up`). The
   bridge reports `ARRIVED` once `/<ROBOT_ID>/map` publishes (≤ 60 s, `mapping_start_timeout_sec`), else `FAILED`
   `LAUNCH_FAILED` / `NAV_STOP_FAILED`.
2. While MAPPING the bridge sends no Fleet Sync pose and posts the newest map as a grayscale PNG (≤ 512 px) to
   `POST /api/fleet/mapping/v1/preview` every 2 s (`mapping_preview_interval_sec`). Drive with `robot teleop`
   (`teleop_twist_keyboard` remapped to `/<ROBOT_ID>/cmd_vel_manual`) in a second SSH terminal.
3. `StopMapping`: save first, stop after. `map_saver_cli` writes `<areaKey>-<yyyymmdd-hhmm>.yaml/.pgm` to
   `~/.config/campustour/scans/` (`mapping_scan_dir`), the bridge checks them, zips exactly those two files at the ZIP
   root, uploads to `POST /api/fleet/maps/v1/packages`, stops `robot map` (`robot map-control stop`) and reports
   `ARRIVED` with `packageSha256` and `mapVersionId`. A failure still stops `robot map` and keeps the files.
   `discard: true` (cancel) stops `robot map` without saving or uploading (`CANCELLED`). The bridge then waits in
   AWAITING_MAP for a map assignment. Scans are never deleted by the bridge: prune old ones by hand.

Details: [docs/fleet-service.md](docs/fleet-service.md).

## STM32 Firmware Build Check

The STM32 workflow lives at `.github/workflows/stm32-build.yml`.

It only compiles the firmware and uploads artifacts. It does not flash the
board.

The current firmware project has a generated STM32CubeIDE makefile under:

```text
robot/firmware/stm32/motor_controller/Debug/makefile
```

The generated makefile contains a Windows absolute linker-script path, so the
CI job patches that path inside the GitHub Actions runner before running
`make`. This patch is only for CI portability and does not change the checked-in
firmware source code.

The workflow uploads these artifacts when build succeeds:

- `MotorController_G431.elf`
- `MotorController_G431.bin`
- `MotorController_G431.hex`
- `MotorController_G431.map`
- `MotorController_G431.list`

## STM32 Flashing Policy

- STM32 flashing is manual through ST-Link.
- GitHub Actions must never flash the STM32.
- The miniPC must not auto-flash the STM32.
- This workflow does not include a CAN bootloader.
- Do not change the STM32 serial protocol or motor-control logic unless a
  separate task explicitly asks for it.

Current ROS2 serial defaults:

- `SERIAL_PORT=/dev/ttyACM0`
- `BAUDRATE=115200`
