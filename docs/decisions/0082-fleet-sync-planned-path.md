# ADR-0082: Fleet Sync carries the robot's Nav2 planned path

- **Status:** Proposed 02/12/2026 by Thành at the owner's request ("the map should show the path the robot will
  actually take"). Implemented in robot (`fleet_bridge`), backend and web with no schema change. The robot part is
  READY FOR HARDWARE TEST, not verified on the physical robot.
- **Related:** ADR-0019 (HTTPS Fleet Sync), `docs/contracts/fleet-sync/v1/`, `docs/architecture.md` §3.1.2,
  `robot/docs/fleet-bridge.md`, `web/docs/staff-operations.md` (live map).

## Context

The Live Operations mini map draws the Tour's route as straight lines between its points, from the Tour state, plus
the robot's reported pose. The robot does not drive straight lines: Nav2's global planner (`SmacPlanner2D`) plans
around walls and known obstacles and replans while it drives (`/robot_01/plan`, `nav_msgs/Path`). Staff saw a line
crossing walls and could not tell where the robot was going when it detoured.

Fleet Sync v1 reported only the pose; nothing carried the plan to the backend or the browser.

## Decision

1. **One optional report field.** Fleet Sync v1 reports may carry `plannedPath`:
   `{ "capturedAt": "<UTC>", "points": [{ "x": m, "y": m }, ...] }` in the report's `frameId`, or null/absent when
   the robot has no active navigation goal or no plan. It is additive: a backend that does not know the field ignores
   it, and a report without it means "no path", so v1 is not versioned again.
2. **Robot.** `fleet_bridge` (`planned_path_enabled`, default true) subscribes to Nav2's `plan` topic and the
   `navigate_to_pose` goal status in its namespace. It keeps the latest plan only while a goal is ACCEPTED, EXECUTING
   or CANCELING, drops it when the goal ends, and drops a plan in another frame than `map_frame`. Before sending it
   thins the plan (points at least `planned_path_min_spacing_m` apart, at most `planned_path_max_points`, both ends
   kept) and rounds to millimetres. `capturedAt` is the bridge's wall clock when the plan arrived, so the field works
   the same in Gazebo (sim time) and on the robot. The bridge only reads; it never sends or cancels a goal.
3. **Backend.** Validates the field (2 to 100 points, finite coordinates within ±10,000 m, UTC `capturedAt` not in
   the future), keeps it with the latest report in memory and includes it in `FleetUpdated` as `plannedPath` with
   `plannedPathAgeSeconds` and `plannedPathFresh` (age within `FleetSync:PoseFreshnessSeconds`, default 5 s). Two
   reports with equal points are equal, so retry duplicates still ACK as duplicates. No SQL write.
4. **Web.** The Live Operations mini map draws a fresh path on the same map in place of the straight "Đang tới" leg,
   while the Tour is driving. A stale or missing path falls back to the straight leg and says so. The later legs stay
   dashed straight lines: Nav2 plans only the current goal.

## Consequences

- Staff see the real planned route, including replans around obstacles the global costmap knows. Obstacles seen only
  by the local costmap (the depth camera outside camera mode, ADR-0068) can still make the robot deviate from it.
- The path is telemetry. It never gates Start, a leg or readiness, and it is not proof the robot will reach the goal.
- The robot's behaviour tree replans at 1 Hz (`navigate_to_pose_no_backup.xml`, `_v3.xml`), so a driving robot keeps
  the path well inside the 5 s freshness window. During a recovery Nav2 may publish no new plan; the path then goes
  stale and the web map falls back to the straight leg and says so.
- A report grows by about 2 KB at 50 points, inside the 16 KB request limit.
- Fleet Emulator and Gazebo bridges that do not send the field keep working; their robots show the straight leg.

## Verification

- Robot: unit tests for thinning, frame checks and goal-status handling; `scripts/verify robot` tier 1. Tier 2 and
  the physical behaviour need a ROS 2 Humble machine: on the robot, compare the web line with RViz `/robot_01/plan`
  while a goal runs, block the corridor, and check that the line follows the replanned path and disappears after
  the goal ends.
- Backend: validation, duplicate and projection tests; `scripts/verify backend`.
- Web: unit tests and a rendered screenshot of the mini map.
