# ADR-0100: Initial pose from web

- **Status:** Accepted by project lead (2026-12-13)
- **Schema:** v1.36 (`dbo.RobotCommands` CHECK constraints allow `Kind = 'SetInitialPose'`, `Purpose = 'NAV'`)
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

## Verification

- Unit tests cover 409 gates, bounds validation, Y-flip conversion, wire fixture parity, and robot-side message/covariance construction.
- End-to-end AMCL convergence on the physical robot / Gazebo requires hardware verification (`READY FOR HARDWARE TEST`).
