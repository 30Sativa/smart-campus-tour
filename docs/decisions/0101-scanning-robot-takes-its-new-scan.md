# ADR-0101: The scanning robot takes its new scan

- **Status:** Implemented 16/12/2026 at the request of team member Thanh, pending owner acceptance
- **Schema:** none
- **Related:** ADR-0066, ADR-0092, ADR-0099 (0099-unchecked-map-version-replaced-checked-added.md)

## Context

ADR-0099 Rule A1 switches a robot to a new version only when that robot already holds an unchecked version of the same
area. A robot must hold no map to scan (ADR-0092, `ROBOT_MAP_ASSIGNED`), so the common scans left the area without a
robot on its newest map: scanning a new area, or scanning an area no robot holds. Technical Staff then had to open
"Gán robot" and pick the version they had just scanned. They asked that a finished scan be used right away.

## Decision

1. When `UploadScannedMapPackage` saves version `vN` of area X and Rule A1 replaced nothing, the server assigns `vN` to
   the robot that scanned it, in the same transaction, when all of these hold:
   - the robot is an active physical robot, holds no map and is in no Tour;
   - no other robot holds area X (one robot per area, `UX_Robots_AssignedArea`).
2. The side effects are those of a manual assignment and of Rule A1: dispatch off, Nav off, open `LoadMap` commands
   superseded, `LoadMap(vN)` queued, or, while `StopMapping` is still open, queued by the mapping lifecycle once it
   closes. Audit action `ROBOT_MAP_ASSIGNED_AFTER_SCAN` (actor: the Technical Staff who started the scan).
3. The session view returns `reassignedRobotCode`, and the lifecycle step queues the `LoadMap`, when the robot holds the
   session's result version. `ReplacedMapVersionId` stays null, so `replacedVersionNumber` is null.
   The scanned-package response returns `ReassignedRobotCode`.
   *Corrected 2026-12-16:* the save first set `ReassignRobotAfterSave = 1` on the session. That column is insert-only for
   `campus_tour_app` (no column UPDATE grant), so every such upload answered 500 and the scan ended `UPLOAD_FAILED`. The
   flag again means only "planned at the start of a rescan" (Rule A2); no grant was added.
4. Nothing else changes. An area held by another robot keeps that robot: an unchecked version is still replaced by
   Rule A1, and a checked (`PASS`) version is never displaced automatically; `vN` sits alongside it.

## Consequences

- After a scan the robot loads the new map without a "Gán robot" step; the result screen leads to the deployment check.
- A Technical Staff who wanted the robot on another area unassigns it afterwards ("Gỡ robot khỏi bản đồ").
- No public route or field is added; `reassignedRobotCode` may now be set with a null `replacedVersionNumber`.
