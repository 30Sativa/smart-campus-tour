# ADR-0104: Robot configuration writes compare a configuration version, not the row version

- **Status:** Proposed and implemented 18/12/2026 at the request of team member Thanh ("Sửa backend, không vá web",
  robot `ConfigVersion`). **Pending the repository owner's acceptance.**
- **Date:** 2026-12-18
- **Related / updates:** Schema v1.40 → v1.41 (`backend/database/patches/upgrade-v1.40-to-v1.41-robot-config-version.sql`).
  Changes the optimistic-concurrency token of every robot configuration endpoint (ADR-0039 assignment and deactivation,
  ADR-0049 dispatch, ADR-0043 D13 inspection release, ADR-0085 rename, the credential lifecycle). Keeps the Tour claim of
  ADR-0042/ADR-0066 as it is.

## Context

`dbo.Robots.RowVersion` is a SQL `ROWVERSION`: it changes on **every** write to the row. While Nav2 runs, telemetry writes
the robot row every few seconds: `LastSavedPoseJson`/`LastSavedPoseAt` (ADR-0100 update), `NavActive`/`NavChangedAt`,
`LastNavError*`, `LastInitialPoseAt`, `BridgeCommit`/`BridgeBuild`, host identity and the first accepted sync. Every robot
configuration dialog sent that row version back as `expectedRowVersion`, so a dialog left open for a few seconds was
refused as stale even though nobody had changed the robot.

Seen on 18/12/2026: "Tạo khu vực → Quét → Bỏ gán" failed with `ROBOT_MAP_ASSIGNMENT_STALE` every time while the robot was
navigating, because the scan dialog keeps the robot it opened with; "Bỏ gán" elsewhere worked only because those pages
re-read the robot just before. EF also treated `RowVersion` as a concurrency token, so a tracked telemetry save
(command results) could fail on a race with any other robot write.

Fetching the newest row version right before sending was rejected: it turns the check into "whatever is in the database
now", so two people would silently overwrite each other.

## Decision

1. `dbo.Robots` gains `ConfigVersion INT NOT NULL DEFAULT 1` with `CHECK (ConfigVersion >= 1)`. Existing robots get 1.
2. Only configuration writes compare it with the client's `expectedConfigVersion` and raise it by one, in the same
   conditional UPDATE (or under the robot row lock the write already holds): map assign/change/clear; key issue, rotate
   and revoke; rename; deactivate/activate; dispatch on/off; inspection release. A mismatch returns 409 with the same stale
   code as before (`ROBOT_MAP_ASSIGNMENT_STALE` for the map assignment, `ROBOT_CONCURRENCY_CONFLICT` for lifecycle, rename
   and keys, `STALE_VERSION` for dispatch and inspection release); the web reloads on it as it did. Turning dispatch off
   still needs no matching version (ADR-0049) but raises it.
3. System writes that change the configuration raise it without a client version: the scan that auto-assigns its new
   map, and a scan start that clears the robot's unchecked map (`reassignRobotAfterSave`). Both hold the robot row under
   `UPDLOCK, HOLDLOCK` until commit.
4. Telemetry never reads or writes `ConfigVersion`, and no write uses the row version as its condition. EF maps
   `Robot.RowVersion` with `IsConcurrencyToken(false)`. A Tour claim and release (`CurrentTourId`), marking a robot for
   inspection after a fault, and the deployment-check readiness are Tour/runtime state, not configuration; they do not
   raise it.
5. The Tour claim keeps its own guard: `UPDATE ... WHERE Id = @robot AND CurrentTourId IS NULL AND NeedsInspection = 0
   AND IsDispatchEnabled = 1 AND DeactivatedAt IS NULL`, plus the unique index `UX_Robots_CurrentTour`. It never used the
   row version. Inspection release now also requires `CurrentTourId` to be the one it checked.
6. Responses that carried the robot's `rowVersion` for a later write now carry `configVersion` (integer):
   `RobotMapAssignmentView`, `RobotLifecycleResult`, `RobotRenameResult`, `RobotCredentialView`. The robot list
   (`PhysicalRobotStatus`) and the technical dashboard keep `rowVersion` as a display refresh key and add `configVersion`.
7. Runtime access: `GRANT UPDATE (ConfigVersion) ON dbo.Robots TO campus_tour_app`; the credential provisioner role gets
   `SELECT` and `UPDATE (ConfigVersion)`. `init-db.sh --check-only` requires both.

## Inventory before the change (item 5 of the request)

Backend uses of the robot row version:

- Controllers: `PhysicalRobotsController` (assign/clear map, deactivate, activate, rename, issue/rotate key, dispatch,
  release inspection), `RobotCredentialsController` (issue, rotate, revoke).
- Requests and validators: `AssignPhysicalRobotMapRequest`, `ClearPhysicalRobotMapRequest`,
  `ChangePhysicalRobotMapAssignmentCommand` and validator, `Activate`/`Deactivate`/`RenamePhysicalRobotRequest` and
  validators, `ChangeRobotCredentialCommand`/`Request`/validator, `RevokeRobotCredentialRequest`,
  `SetRobotDispatchRequest`/validator, `ReleaseRobotInspectionRequest`/validator.
- Results: `RobotMapAssignmentView`, `RobotLifecycleResult`, `RobotRenameResult`, `RobotCredentialView`,
  `PhysicalRobotStatus`, `TechnicalRobotSummaryDto`.
- Writers: `EfRobotMapAssignmentManager` (tracked, row version compared, `DbUpdateConcurrencyException` caught),
  `EfRobotLifecycleManager` (`ExecuteUpdate WHERE RowVersion = @expected`), `EfPhysicalRobotCredentialManager`
  (`WHERE RowVersion = @read`), `FleetRobotCredentialProvisioner` (CLI, passed the row version it read),
  `EfTourManagementRepository.ReleaseInspectionAsync`/`SetDispatchEnabledAsync`, `SetRobotDispatchCommandHandler`,
  `ReleaseRobotInspectionCommandHandler`.
- Tracked robot saves guarded only by the EF token: `ReportCommandResultCommandHandler`, `SweepRobotCommandCommandHandler`,
  `StartMappingSession`, `EfMapVersionRepository` (scan auto-assign).
- Telemetry `ExecuteUpdate`s that change the row version but never compared it: `EfFleetRobotSavedPoseStore`,
  `EfFleetRobotNavStateStore`, `EfFleetRobotConnectionConfirmationStore`, `EfRobotBridgeVersionRecorder`,
  `EfRobotHostRepository`.
- `EfTourManagementRepository.TryClaimRobotAsync` (Tour Start): its own condition, no row version.

Web uses: `RobotMapAssignmentModal.tsx`, `RobotSetupModal.tsx` (rename, activate/deactivate, dispatch, release),
`RobotUnassignDialog.tsx` (also from `TechnicalMapsPage.tsx`), `ScanMapDialog.tsx`, `technical-hooks.ts` (keys, clear map),
`api/technical.ts`, `api/diagnostics-api.ts`, `routes/admin/AdminRobotCredentialsPage.tsx`; `use-robot-nav.ts` uses
`rowVersion` only as a display refresh key and keeps it.

## Consequences

- An open robot dialog stays valid while the robot reports; it goes stale only when someone changes the robot's
  configuration, which is what the check is for.
- Two people changing the same robot still serialize: the second gets the stale code.
- The request field changes from a base64 string to an integer. The web and backend deploy together; an older web
  against the new API is refused with 400 until it reloads.
- Robot rows that changed only by telemetry no longer conflict with tracked saves.
