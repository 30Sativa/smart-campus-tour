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
   the robot has no active navigation goal, no plan, or no new plan to send (item 5). It is additive: a backend that
   does not know the field ignores it, so v1 is not versioned again.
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
4. **Web.** The Live Operations mini map draws the path on the same map in place of the straight "Đang tới" leg,
   while the Tour is driving and only for the leg the Tour is on: right after a leg changes, the last report can still
   carry the previous goal's plan. A robot that reports a `legId` must report the Tour's `currentLegId`. Without the
   fleet command path (`commands_enabled: false`, the default until M2.3) the robot reports no `legId`; its path then
   counts when it ends within 1 m of the leg's target, because Nav2's plan ends at its goal. The path is cut at the robot by the plan
   segment nearest to it, not the nearest point, so a corner the robot has not turned yet is kept. A stale path is
   still the robot's last plan, closer to its way than a line through walls: it is drawn faded, like a stale pose,
   until a new path replaces it, and the caption says it is old. A missing path or a path for another leg falls back
   to the straight leg and says so. The map draws no other leg, driven or ahead (owner, same date): only the stops
   mark the rest of the route, so the one line on the map is the robot's way to its next stop.
5. **Less data on an unchanged path** (refinement, same date). While one stream stays NAVIGATING on one leg, the
   backend carries the last accepted path over to a report that leaves it out, keeping that path's own `capturedAt`
   (so it still goes stale after the freshness window). A new path replaces it; another stream, another leg, another
   status or a null leg drops it. The carried path is not part of the stored report, so a retry is still an exact
   duplicate. The robot (`planned_path_resend_sec`, default 2 s; `planned_path_change_m`, default 0.1 m) leaves the
   path out only while the backend holds one for the same leg, the new plan ends at the same goal and lies within
   `planned_path_change_m` of the held path, and less than `planned_path_resend_sec` has passed since the held path
   was sent; then it sends the path again, which renews `capturedAt` well inside the 5 s window. It learns what the
   backend holds only from ACKed reports and forgets it on stream rotation or an uncertain skip, so it sends the path
   again whenever it is unsure. `planned_path_resend_sec: 0` sends the path with every report.

6. **Viewers** (ADR-0091 update 11/12/2026). The Student `robot-position` read of the Tour's own robot carries the
   points of a fresh path (within `PoseFreshness`) as `plannedPath`, and the Viewer Twin draws it from the robot to
   the stop the Tour drives to by the rule in item 4. A stale path is left out rather than drawn faded: the Viewer
   then sees the straight line to the stop. No capture time, leg or other robot field is exposed.

7. **Technical route test** (owner, 13/12/2026). `GET /api/technical/robots/{robotCode}/diagnostics` carries the same
   `plannedPath`, `plannedPathAgeSeconds` and `plannedPathFresh` as the Staff projection, from the same in-memory
   snapshot and the same `PoseFreshness` window, so the route-test map on `/technical/route-tests` draws the real path
   the robot is following by the rule in item 4 instead of a straight line to the stop. The robot reports a plan
   whenever a Nav2 goal is active, Tour or not, so a route test produces one without any robot change. This stays
   telemetry: it does not decide a leg's Arrived/Deviated verdict, which remains the distance check in ADR-0098.

## Consequences

- Staff see the real planned route, including replans around obstacles the global costmap knows. Obstacles seen only
  by the local costmap (the depth camera outside camera mode, ADR-0068) can still make the robot deviate from it.
- The path is telemetry. It never gates Start, a leg or readiness, and it is not proof the robot will reach the goal.
- The robot's behaviour tree replans at 1 Hz (`navigate_to_pose_no_backup.xml`, `_v3.xml`), so a driving robot keeps
  the path well inside the 5 s freshness window. During a recovery Nav2 may publish no new plan; the path then goes
  stale and the web map draws it faded and says so.
- A report grows by about 2 KB at 50 points, inside the 16 KB request limit. With item 5 a robot following its plan
  sends it about once per `planned_path_resend_sec` instead of with every 0.5 s report.
- Deploy order: the backend with the carry-over first, then the robot. A robot with item 5 against an older backend
  makes the path blink out between resends; set `planned_path_resend_sec: 0` on the robot until the backend is
  updated.
- If a goal ends while the robot still reports NAVIGATING on the same leg, the backend keeps the last path and the map
  draws it faded until the leg or the status changes. After a backend restart the robot can leave the path out for up to `planned_path_resend_sec`, so the
  map draws the straight leg briefly.
- Fleet Emulator and Gazebo bridges that do not send the field keep working; their robots show the straight leg.

## Verification

- Robot: unit tests for thinning, frame checks, goal-status handling, path pacing (omit, resend, leg change, ACK-only
  learning, unchanged retry body); `scripts/verify robot` tier 1. Tier 2 and the physical behaviour need a ROS 2
  Humble machine: on the robot, compare the web line with RViz `/robot_01/plan` while a goal runs, block the
  corridor, and check that the line follows the replanned path, never blinks out while driving, and disappears after
  the goal ends.
- Backend: validation, duplicate, carry-over and projection tests; `scripts/verify backend`.
- Web: unit tests (leg binding, segment trimming at a corner, the route-test map's Nav2/straight source and its stale
  fading) and a rendered screenshot of the Staff mini map and of the Technical route-test map.
