# ADR-0095: POI verification by real robot run

- **Status:** Accepted
- **Date:** 2026-12-09
- **Supersedes / updates:**
  - Updates [ADR-0021](0021-map-package-and-poi-verification.md) and [ADR-0028](0028-map-technical-check-before-poi-preparation.md) (retires the manual POI verification tick endpoint with `410 Gone`; replaces it with a real robot navigation run + camera confirmation, while preserving historical `PoiVerificationRecords`).
  - Updates [ADR-0042](0042-m2-command-transport-and-start-readiness.md) (adds `Cancel.targetCommandId` for cancelling non-tour `GoTo` commands where `LegId IS NULL`; attaches `arrivedPose` to all `GoTo` `ARRIVED` results).

## Context

Previously, Technical Staff verified a submitted POI revision by manually ticking reach, stop, localization, and camera checkboxes at `POST /api/technical/poi-proposals/{id}/revisions/{revisionNumber}/verification`. Those records were human-entered assertions and did not prove that the backend could dispatch a `GoTo` command to the physical robot, have Nav2 drive to the exact POI coordinates on the assigned map, and verify the arrived pose within tolerance.

With web-controlled navigation ([ADR-0094](0094-navigation-start-stop-from-web.md)) in place, POI verification can be backed by a real robot run followed by Technical Staff camera confirmation.

## Decisions

### 1. Schema v1.32 (`dbo.PoiCheckRuns`)

- Add `dbo.PoiCheckRuns` to track each physical POI verification attempt:
  - `Id` (`UNIQUEIDENTIFIER` PK)
  - `PoiRevisionId` (FK `dbo.PoiRevisions`)
  - `MapVersionId` (FK `dbo.MapVersions`)
  - `PhysicalRobotId` (FK `dbo.Robots`)
  - `RobotCommandId` (FK `dbo.RobotCommands`)
  - `StartedByUserId` (FK `dbo.Users`)
  - `StartedAt` (`DATETIMEOFFSET`)
  - `Status` (`Queued | Running | Arrived | Deviated | Failed | TimedOut | Cancelled`)
  - `ArrivedX`, `ArrivedY`, `ArrivedYawDeg` (nullable)
  - `DistanceErrorM`, `YawErrorDeg` (nullable)
  - `FailureCode`, `FailureMessage` (nullable)
  - `CameraConfirmedAt`, `CameraConfirmedByUserId`, `CameraNote` (nullable)
  - `Result` (`NULL | PASS | FAIL`)
  - `FinishedAt` (nullable)
- Index: `(PoiRevisionId, StartedAt DESC)` for fast lookup of a revision's check-run history.

### 2. Technical Staff APIs

- `GET /api/technical/poi-revisions/{id}/check-runs`: list check runs for the POI revision (newest first).
- `POST /api/technical/poi-revisions/{id}/check-runs`: enqueue a `GoTo` command (`Purpose = 'POI_CHECK'`, `LegId = NULL`) and create a `PoiCheckRuns` row (`Queued`).
  - Precondition failures return `409 Conflict`:
    - `POI_NOT_PENDING`: the POI revision is not in a pending verification state.
    - `NO_READY_ROBOT`: no active, ready robot is assigned to the POI's map version.
    - `NAV_OFF`: the robot's `NavActive` is false.
    - `ROBOT_BUSY`: the robot has an open primary command, active Tour, or other busy state.
  - A prior `FAIL` check run does **not** block starting a new check run — Technical Staff can re-run immediately.
- `GET /api/technical/poi-check-runs/{id}`: retrieve the current state and measurements of a check run.
- `POST /api/technical/poi-check-runs/{id}/camera`: submit Technical Staff camera confirmation (`{ "confirmed": true | false, "note"?: string }`).
  - Allowed **only** when `Status == 'Arrived'`.
  - `confirmed: true`: sets `Result = 'PASS'` and reuses the existing POI `PASS` transition with `VerificationMethod = 'ROBOT_RUN'`.
  - `confirmed: false`: sets `Result = 'FAIL'` with `FailureCode = 'CAMERA_REJECTED'`.
- `POST /api/technical/poi-check-runs/{id}/cancel`: cancel an in-flight check run (`Queued` or `Running`), marking it `Cancelled` and enqueuing a `Cancel` command targeting the check run's `RobotCommandId`.

### 3. Retirement of manual POI verification

- `POST /api/technical/poi-proposals/{id}/revisions/{revisionNumber}/verification` is retired and returns `410 Gone` with error code `MANUAL_POI_VERIFICATION_RETIRED`.
- Existing historical `dbo.PoiVerificationRecords` rows are preserved untouched for audit and historical read views.

### 4. `arrivedPose` on all `GoTo` `ARRIVED` results

- `fleet_bridge` attaches `arrivedPose` to **all** `GoTo` `TERMINAL ARRIVED` result payloads:
  ```json
  "arrivedPose": {
    "x": 1.23,
    "y": 4.56,
    "yawDeg": 90.0,
    "frameId": "map",
    "mapVersionId": "..."
  }
  ```
- Sending `arrivedPose` on every `GoTo` `ARRIVED` (not only `POI_CHECK`) makes the contract reusable for future automated route tests and post-run diagnostics.

### 5. Tolerance pair and rationale

- **Server acceptance tolerances:**
  - `ArrivalToleranceMeters = 0.5` m
  - `ArrivalToleranceDegrees = 180`° (body heading check is relaxed to match V4 where the robot stops without spinning in place; `YawErrorDeg` is still computed and stored for reference, and the camera pan/angle is verified in the subsequent camera confirmation step)
- **Robot Nav2 V4 tolerances (active default in `robot/scripts/robot`):**
  - `xy_goal_tolerance: 0.25` m (`latched_xy_tolerance: 0.35` m, both `< 0.5` m server tolerance)
  - `yaw_goal_tolerance: 3.15` rad (head camera aims ±170° instead of spinning the 0.80 × 0.56 m body on the spot)
- **Rationale:** `nav2_params_v4.yaml` (`sha256sum`: `758df3384721ce3e8005413ef7d3a4d5a5a2a15f3e462f0be6fa23447b4ff905`) is frozen from real-robot field runs. Its XY tolerance (`0.25` m / `0.35` m latched) is stricter than the server (`0.5` m), and setting `ArrivalToleranceDegrees = 180`° prevents false `Deviated` rejections when V4 intentionally stops at its arrival heading.

## nav2_params v4

`nav2_params_v4.yaml` (from `robot/docs/nav2-baseline-v4.md`) keeps V3's behaviour trees and `failure_tolerance: 0.3` s, and changes five parameters from V3:

1. `velocity_smoother.ros__parameters.max_accel`: `[0.50, 0.0, 0.50]` → `[0.35, 0.0, 0.50]` m/s² — gentler linear acceleration on start; linear braking (`max_decel[0] = -0.50`) stays unchanged.
2. `velocity_smoother.ros__parameters.max_decel`: `[-0.50, 0.0, -1.20]` → `[-0.50, 0.0, -0.80]` rad/s² — gentler angular deceleration.
3. `planner_server.ros__parameters.GridBased.tolerance`: `0.25` → `0.50` m — when a person stands on the POI cell, the planner finds a path to the nearest free cell (~0.55 m out) instead of failing 2 m away.
4. `controller_server.ros__parameters.goal_checker.xy_goal_tolerance`: `0.15` → `0.25` m (with `latched_xy_tolerance: 0.35` m) — matches real-robot stopping accuracy without unnecessary retries.
5. `controller_server.ros__parameters.goal_checker.yaw_goal_tolerance`: `0.30` → `3.15` rad — skips in-place body rotation at the POI (which triggered collision-ahead aborts near people or glass) because the pan-tilt head (`±170°`) aims the camera at the POI from any arrival heading.

### 6. Map mismatch check (`MAP_MISMATCH`)

- Before comparing `arrivedPose` coordinates against the target POI pose, the backend validates that `arrivedPose.frameId == "map"` and `arrivedPose.mapVersionId == run.MapVersionId` (when `mapVersionId` is provided).
- If either check fails, the run is marked `Deviated` / `FAIL` with `FailureCode = 'MAP_MISMATCH'`.

### 7. Timeout, `Cancel.targetCommandId`, and `dbo.RobotCommands` indexes

- If a delivered `POI_CHECK` `GoTo` receives no terminal result within `FleetCommands:LegResultTimeout`, `RobotCommandSweeper` transitions the `PoiCheckRuns` row to `TimedOut` (`Result = 'FAIL'`) and enqueues a `Cancel` command.
- Because `POI_CHECK` `GoTo` commands have `LegId IS NULL` ([ADR-0090](0090-robot-self-loads-assigned-map.md)), `Cancel` payloads include `targetCommandId` (set to the `RobotCommandId` of the `GoTo` being cancelled) so `fleet_bridge` can identify and cancel the active Nav2 goal without a `legId`.
- **`dbo.RobotCommands` indexes (v1.32):**
  - `UX_RobotCommands_OneOpenPrimary` stays unchanged (`RobotId WHERE Kind <> 'Cancel' AND IsOpen = 1`).
  - `UX_RobotCommands_OneGoToPerLeg` and `UX_RobotCommands_OneOpenCancelPerLeg` are keyed on `(TourId, LegId)` filtered by `Purpose = 'TOUR'`.
  - `UX_RobotCommands_OneOpenCancelPerTarget` guards open `Cancel` commands per `TargetCommandId`.

### 8. SignalR realtime events (`/hubs/technical`)

- `/hubs/technical` emits:
  - `RobotNavUpdated`: when a physical robot's `NavActive` or nav error state changes ([ADR-0094](0094-navigation-start-stop-from-web.md)).
  - `PoiCheckRunUpdated`: when a `PoiCheckRun` is created or transitions state.

## Consequences

- **Positive:** POI verification is now backed by actual robot navigation and measured pose error (`DistanceErrorM`, `YawErrorDeg`) plus human camera confirmation, eliminating unverified manual ticks.
- **Positive:** `arrivedPose` on all `GoTo` `ARRIVED` results and `Cancel.targetCommandId` establish reusable primitives for future automated route verification.
- **Negative / Trade-off:** Pending POI revisions can no longer be verified offline without a ready robot with `NavActive = true` on the target map version.

## Update 2026-12-10: the starter confirms on site with a photo

After the field test of 10/12/2026 the team lead changed the confirmation step. Sections 2 and 5 above stay as history
where they differ; this section is the current rule.

- **Starter = confirmer.** There is no separate companion or second account (no `CompanionUserId`, no companion
  endpoint). The Technical Staff member who presses "Chạy tới điểm" walks with the robot holding the e-stop and is the
  only one who may answer for the run: `POST /api/technical/poi-check-runs/{id}/camera` by anyone other than the run's
  `StartedByUserId` is `403` with `errors.code = STARTER_ONLY`. "Chạy tới điểm" asks nothing: one click starts.
  `PoiCheckRunView` gains `startedByName` (and the list query returns it) so the page can say who confirms.
- **Photo required on PASS.** The body is `{ "confirmed": true | false, "note"?: string, "photoUrl"?: string }`. The photo
  is not sent as multipart: as for deployment checks (ADR-0078) the browser uploads it through the signed
  `POST /api/technical/evidence-photo-upload` and sends the delivery URL, validated with
  `TechnicalEvidencePhotos.Normalize` (exactly one photo, uploaded by this account to this cloud). `confirmed: true`
  without it is `400` with `errors.code = PHOTO_REQUIRED`; `confirmed: false` takes an optional photo and records
  `Result = 'FAIL'`, `FailureCode = 'ON_SITE_REJECTED'` (replaces `CAMERA_REJECTED` for new rows; old rows keep theirs).
  The photo is stored in `dbo.PoiCheckRuns.PhotoRef` (schema v1.34) and returned as `photoRef`; the note stays in
  `CameraNote`, and `CameraConfirmedAt` / `CameraConfirmedByUserId` record when and by whom. On PASS the photo is also
  written to the `PoiVerificationRecord`'s `EvidencePhotoUrlsJson`, so the POI's "Đã kiểm" result shows it.
- **Threshold.** `FleetCommands:ArrivalToleranceMeters` becomes `0.7` m, shared by the POI check and the route test.
  `ArrivalToleranceDegrees` stays `180`: the body heading is recorded (`YawErrorDeg`) but not checked, because the head
  camera pans ±170° and aims at the POI from any arrival heading. The web shows the distance only
  ("Đã tới · lệch 0,12 m"), never the angle. The server's Deviated reason keeps its form
  ("Lệch 0,82 m / 12° (ngưỡng 0,70 m)").
- **Page (mobile, 390 px).** While the run is Queued/Running the confirmation block is shown dimmed with
  "Hiện khi robot đã tới · người xác nhận: <tên>". On Arrived the starter gets one camera input
  (`accept="image/*" capture="environment"`), a note and two finger-size buttons "Xác nhận" (disabled until the photo is
  uploaded) and "Không đạt"; any other account sees "Chờ <tên> xác nhận tại chỗ". Deviated/Failed/TimedOut hide the
  block and keep the reason with "Chạy lại". The run history lists time, robot, starter, result, distance (m) and the
  photo thumbnail.
- The initial pose is still set by hand in RViz after Start Nav (`robot/README.md`); `nav2_params` are unchanged.
