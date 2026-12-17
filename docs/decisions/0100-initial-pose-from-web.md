# ADR-0100: Initial pose from web

- **Status:** Accepted by project lead (2026-12-13)
- **Schema:** v1.36 (`dbo.RobotCommands` CHECK constraints allow `Kind = 'SetInitialPose'`, `Purpose = 'NAV'`); v1.40 (`dbo.Robots.LastSavedPoseJson`, `LastSavedPoseAt`, update 2026-12-17)
- **Contract:** `docs/contracts/fleet-commands/v1/poll-response-setinitialpose.json`
- **Related:** ADR-0042, ADR-0094, ADR-0095

## Context

Previously, after starting navigation (`StartNav`, ADR-0094), Technical Staff had to SSH into the MiniPC and run `robot viewer` / RViz 2D Pose Estimate to initialize AMCL before completing Deployment Check on the web.

## Decision

1. **New backend endpoint:** `POST /api/technical/physical-robots/{id}/initial-pose` (`TechnicalStaff` role) accepting `{ x, y, yawDeg }`.
   - Preconditions (409 otherwise): robot active, `navActive == true` (`NAV_OFF`), map assigned (`NAV_NO_MAP`), no open `PoiCheckRun` (`POI_CHECK_ACTIVE`), no open `RouteTestRun` (`ROUTE_TEST_ACTIVE`), not mapping/in-Tour/busy (`ROBOT_BUSY`).
   - Validates `(x, y)` lies inside the assigned map's dimensions (400 otherwise).
   - Supersedes any previous open `SetInitialPose` command so operators can re-place as many times as needed.
   - Enqueues `RobotCommand` (`Kind = "SetInitialPose"`, `Purpose = "NAV"`, `MapKey`, `FrameId`, `X`, `Y`, `Yaw` in radians).
2. **Fleet Commands v1 delivery:** Delivered before the telemetry stream check (same path as `StartNav`/`StopNav`, because AMCL may not yet have localized telemetry). Result handling does **not** mutate `Robots.NavActive`.
3. **Robot `fleet_bridge`:** Parses `SetInitialPose` in telemetry-only and commands modes, checks Nav2/AMCL is active, then publishes one `geometry_msgs/PoseWithCovarianceStamped` message on relative topic `initialpose` with `header.frame_id = "map"`, planar quaternion from `yaw`, and covariance (`x = 0.25`, `y = 0.25`, `yaw = 0.0685`; all other entries zero). It waits up to 5 seconds for a newer `/amcl_pose`; success reports the observed pose, otherwise it reports `FAILED NAV_OFF` or `FAILED NO_AMCL_UPDATE`.
4. **Web UI (Deployment Check):** Inside the shared `DeploymentCheckForm` (used on both `/technical/robots` and the in-place popup on `/technical/maps`), Mục 4 offers `"Đặt vị trí ban đầu"` (disabled with `"Bật dẫn đường trước"` when `!navActive`). Clicking enters click-and-drag mode on the embedded map: click sets position, drag sets heading arrow, release converts pixel → ROS map coordinates (Y-axis flipped) via `occupancy-grid.ts` and calls the endpoint. Status reads `"Đã gửi vị trí, chờ robot báo về…"` until telemetry arrives.
   - *Update 2026-12-16 (web only):* a release no longer sends. The first press places the robot, a drag or a second press sets the heading, later presses turn the arrow, "Chọn lại" starts over and "Xác nhận vị trí" sends. Without a heading nothing can be sent (a plain click used to send yaw 0). The arrow stays until the robot reports its pose; from the send on, the pose is re-read every second.
5. **RViz fallback:** RViz (`robot viewer`) remains documented as a fallback/debug tool only.
6. **Update 2026-12-17 (owner rules): remember the last pose, place it outside the check, Start needs a pose.**
   - After a power cycle Technical Staff set the pose on the web, never in RViz. The robot remembers its last pose; when
     navigation is on again the web asks "Dùng lại / Đặt lại". The machine never publishes it by itself: a person presses.
   - *Robot:* while nav runs (not mapping) and AMCL has a pose in `map` received since nav came on, `fleet_bridge` writes
     `{x, y, yawDeg, mapVersionId, savedAt}` to `~/.config/campustour/last_pose.json` every 5 s (temp file, `fsync`,
     `os.replace`). Fleet Sync sends it as `lastSavedPose` only when `mapVersionId` is the loaded map version. LoadMap of
     another version or an unload deletes the file. Code: `robot/ros2_ws/src/fleet_bridge/fleet_bridge/last_pose.py`.
     The optional `robot_navigation` `pose_bootstrap` (off by default) is a separate mechanism and is not used here.
   - *Backend:* schema v1.40 adds nullable `dbo.Robots.LastSavedPoseJson NVARCHAR(400)` and `LastSavedPoseAt
     DATETIMEOFFSET(3)` (column-limited UPDATE grant). Telemetry stores a valid pose that is on the assigned map and newer;
     a map assignment change, or a scan that clears the assignment, clears it. The robot list returns `lastSavedPose` only
     for the assigned map version. `POST …/initial-pose` takes `source`: `lastSaved` publishes the stored pose (409
     `NO_SAVED_POSE` without one), and the audit records the source.
   - *Tour:* `TourStartPreflight` adds the machine check `robotHasPoseOnRouteMap`: the robot reports a pose (received and
     sampled within 30 s) on the route's map (`mapKey`/`frameId`, after `mapContextMatches`). It applies to Start, also
     when opened with `holdAtStart`, and to the departure from `INITIALIZING`. Missing, Start is refused; when it is the
     only precondition the code is `ROBOT_NO_POSE` with "Robot chưa có vị trí trên bản đồ. Technical Staff bật dẫn đường
     và đặt vị trí ban đầu ở trang Robot." No Operator tick is added; localization quality (covariance) is not judged.
   - *Web:* the robot page Map section has "Đặt vị trí ban đầu" beside "Bật dẫn đường" (the deployment check's placement
     and map, shared through `RobotPoseMiniMap` and `useInitialPosePlacement`), the line "Dẫn đường: Đang chạy · Vị trí:
     chưa có / đã có lúc HH:mm", and after nav comes on, until a new pose arrives, "Vị trí lần trước: HH:mm DD/MM" with
     "Dùng lại" / "Đặt lại" (only "Đặt lại" without a saved pose). The Operator's departure shows the pose check as ✓/✕
     beside the four on-site ticks.
   - Not done: no automatic `/initialpose` at nav start, no covariance judgement, no Nav2 parameter change, no new robot
     state.

## Verification

- Unit tests cover 409 gates, bounds validation, Y-flip conversion, wire fixture parity, and robot-side message/covariance construction.
- End-to-end AMCL convergence on the physical robot / Gazebo requires hardware verification (`READY FOR HARDWARE TEST`).
