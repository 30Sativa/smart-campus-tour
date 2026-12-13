# ADR-0099: Unchecked map version is replaced, checked is added

- **Status:** Accepted by project lead (2026-12-13)
- **Schema:** v1.36 (`dbo.MappingSessions.ReassignRobotAfterSave`, `dbo.MappingSessions.ReplacedMapVersionId`)
- **Related:** ADR-0040, ADR-0041, ADR-0066, ADR-0090, ADR-0092

## Context

After UX audit (2026-12-13) on `/technical/maps`, new Technical Staff repeatedly hit friction when iterating on a freshly scanned map:

- Editing a dirty unchecked `v1` and uploading `v2` left the robot stuck on `v1`, requiring manual unassign/reassign.
- Rescanning an area whose robot held an unchecked `v1` required manually unassigning the robot first and manually reassigning it after `StopMapping`.
- Conversely, once a map version has a `PASS` deployment check (used by POIs/Routes/Tours), replacing it automatically would disrupt verified operations.

## Decision

1. **No new status or workflow step.** Only two check states exist on maps: `"Chưa kiểm triển khai"` (or `"Chờ kiểm tra triển khai"` when assigned) and `"Đã kiểm"`. Ticking the on-site verification checkbox in Deployment Check is map approval.
2. **Replace vs Add rule (A1):** When a new version `vN` is created for area X (from `StopMapping`/scan upload OR manual/edited `.zip` upload):
   - If area X has an active version `vM` currently assigned to robot `R` and `vM` has **no** `PASS` deployment check: in the **same transaction**, switch `R`'s assignment to `vN`, queue `LoadMap(vN)`, retire `vM` with reason `"replaced_by vN"`, and write audit `MAP_VERSION_REPLACED_UNCHECKED` (`"<robotCode> chuyển vM → vN (vM chưa kiểm)"`).
   - If `vM` already has a `PASS` deployment check: leave `R` and `vM` untouched; `vN` sits alongside.
3. **Rescan area holding an unchecked version (A2):** When starting a scan on an existing area X whose robot `R` holds an unchecked version `vM`:
   - `R` stays selectable in the scan picker.
   - Server auto-unassigns `R`, queues unload `LoadMap(null)`, records `MappingSessions.ReassignRobotAfterSave = 1` and `ReplacedMapVersionId = vM.Id`, and leaves `StartCommandId = NULL`.
   - Once the unload command closes (or after **60 seconds**), the server queues `StartMapping`.
   - On successful scan save (`UploadScannedMapPackage`), Rule A1 automatically assigns `R` to `vN` and retires `vM`.
   - If `vM` is already checked (`PASS`), `R` is refused with 409 `ROBOT_MAP_ASSIGNED` (`"đang gán bản đã kiểm, gỡ gán trước"`).

## Consequences

- Clean single-path iteration for unchecked maps with zero extra manual steps.
- Existing checked maps and any POIs/Routes/Tours pinned to them are never silently displaced.
- In-place popups on `/technical/maps` reuse Robot page components (`RobotMapAssignmentModal`, `DeploymentCheckForm`, `RobotSetupModal`, `RobotUnassignDialog`) so Technical Staff complete the flow without navigating away.
