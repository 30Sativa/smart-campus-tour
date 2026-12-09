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
  - `ArrivalToleranceDegrees = 20`°
- **Robot Nav2 overlay tolerances:**
  - `xy_goal_tolerance: 0.30` m
  - `yaw_goal_tolerance: 0.26` rad (~14.9°)
- **Rationale:** The robot's Nav2 goal checker is intentionally stricter than the server's acceptance threshold so that the robot never reports `ARRIVED` to the backend only to have the backend reject the arrival as `Deviated`.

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
