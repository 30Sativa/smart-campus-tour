# ADR-0092: Technical Staff scan a map with the robot from the web

- **Status:** Accepted (owner spec PROMPT-FIX robot-mapping-from-web, 09/12/2026)
- **Date:** 2026-12-09
- **Update 2026-12-09 (schema v1.31):** `MappingSessions.FirstPreviewAt` and `firstPreviewAt` on the session views (decisions 2, 6, 8, 9).
- **Update 2026-12-16 (a start lost with its bridge, no schema change):** unloading a map edits the MiniPC's fleet
  configuration, and `sct-fleet` restarted the bridge for it seconds later. A StartMapping received in between was lost:
  the web waited, and the robot stayed `ROBOT_COMMAND_OPEN` until `LegResultTimeoutSeconds`, also after Hủy.
  - Robot: while a LoadMap, StartMapping or StopMapping is worked on (until its result is delivered, `nav-transition.lock`)
    and while `robot map` runs, the supervisor does not restart the bridge; a configuration change settles and applies afterwards.
  - Backend: a StartMapping that was delivered but never `ACCEPTED` closes as `FAILED` `STREAM_CHANGED` when another stream
    polls more than 10 s after the delivery. A running session fails with it, an ended one keeps its result, and the
    robot gets a discard StopMapping because the lost bridge may have started `robot map`. An `ACCEPTED` start still
    waits for its answer or the timeout.
- **Supersedes / updates:**
  - Updates [ADR-0090](0090-robot-self-loads-assigned-map.md) (two more configuration kinds, `StartMapping`/`StopMapping`, on the same `RobotCommands` channel; `Purpose = 'MAPPING'`, already allowed by the v1.28 CHECK, is now used).
  - Updates [ADR-0066](0066-robot-ready-on-map-one-rule.md) (a scanning robot is MAPPING: not ready and takes no map; "connection confirmed" no longer needs an accepted Fleet Sync report).
  - Updates [ADR-0042](0042-m2-command-transport-and-start-readiness.md) (poll delivers the mapping kinds before the stream check, like LoadMap).

## Context

A new area's map was made on the MiniPC by hand: SSH in, run `robot map`, drive, run
`map_saver_cli`, copy the files off, zip them, upload the ZIP on Maps. The owner asked that
Technical Staff do it from the web: pick a robot that holds no map, start a scan, watch the map
grow, press Kết thúc, and find the new version on Maps, ready to assign. Driving the robot during
the scan stays manual (joystick/teleop on the robot side); the web does not drive it.

Two gaps stood in the way:

- **A robot without a map is never "connected".** `Robots.FirstAcceptedSyncAt` was set only by
  the first accepted Fleet Sync report, and Fleet Sync refuses every report of a robot without an
  assigned map (`MAP_CONTEXT_UNCONFIGURED`). A freshly set-up robot that holds no map could never
  satisfy "connected with the current key", which a scan requires.
- There was no way to bring a map from the robot to the backend other than a person uploading it.

## Decisions

### 1. Scan only with a robot that holds no map

`POST /api/technical/mapping-sessions` starts a scan when the robot is active, has confirmed its
current key (`CredentialHash` set and `FirstAcceptedSyncAt` set; a key change clears it), is online
(it polled `POST /api/fleet/commands/v1/poll` with that key within `Mapping:OnlineWindowSeconds`,
default 30), has `AssignedMapVersionId = NULL`, is not already scanning, is not in a Tour
(`CurrentTourId`), has no effective Tour hold (an unreleased `TourRobotReservations` row that has not
ended) and has no open command other than an undelivered LoadMap (decision 11). Otherwise 409 with
the first unmet condition, in this order: `ROBOT_DEACTIVATED`, `ROBOT_CREDENTIAL_NOT_CONFIRMED`,
`ROBOT_OFFLINE`, `ROBOT_MAP_ASSIGNED` ("Bỏ gán bản đồ cho robot trước khi quét."), `ROBOT_MAPPING`,
`ROBOT_IN_TOUR`, `ROBOT_RESERVED`, `ROBOT_COMMAND_OPEN`; then one session per area (`AREA_MAPPING`).
An existing area whose versions are all retired (ADR-0097) is refused first with `AREA_RETIRED`.
`ROBOT_CREDENTIAL_NOT_CONFIRMED` replaced the earlier `ROBOT_NOT_CONNECTED` (same meaning; only this
repo's web used it).

These robot conditions live in one function (`MappingStartRules`). The physical robot list returns
its answer as `mappingStart {allowed, reasonCode}` (`reasonCode` is null when allowed, otherwise the
409 code above), next to `lastPollAt`, so the web greys "Quét" and shows the reason for exactly the
robots the server would refuse. `lastPollAt` is held in memory per API instance (like telemetry and
preview frames), recorded only for a poll the FleetRobot scheme authenticated with the robot's current
key. It is never written to `dbo.Robots`: a write per poll would bump `Robots.RowVersion` every
second (false `STALE_VERSION` on map assignment) and add one SQL write per robot per second. After an
API restart it is null, so robots read `ROBOT_OFFLINE` until their next poll, within seconds. The area is an existing one or a new
one (`newArea`), created in the same transaction under the existing new-area name rules
(`MAP_AREA_EXISTS`, `MAP_AREA_NAME_TAKEN`). The start is idempotent on `(actor, requestId)`.

The robot holds no map, so it is never READY and never in a Tour while it scans: the existing
readiness rule (ADR-0066) already refuses Tour create, Start and Mark READY for it
(`MAP_NOT_ASSIGNED`). No second readiness rule was added.

### 2. While a session is RUNNING or SAVING the robot is MAPPING

"MAPPING" is derived from the robot's active session, not stored on `Robots`, so a scan never bumps
`Robots.RowVersion` (ADR-0090 §2 reasoning) and needs no new `Robots` grant. While MAPPING:

- `PUT …/physical-robots/{id}/map-assignment` with a map → 409 `ROBOT_MAPPING` (checked behind
  the robot deployment lock the start also takes, so neither passes the other).
- No LoadMap is queued (assignment refused; reload needs an assigned map) or delivered (poll skips
  the LoadMap branch while a session is active).
- The robot list carries `activeMappingSession {id, areaKey, areaName, state, startedAt, firstPreviewAt}`.

### 3. Map versions record where they came from

Schema **v1.29** adds to `MapVersions`: `Source VARCHAR(20) NOT NULL DEFAULT 'UPLOAD'`
(`UPLOAD | ROBOT_SCAN | EDITED`), `SourceMapVersionId` (FK, EDITED only), `ScannedByRobotId`
(FK `Robots`), `ScanStartedAt`, `ScanEndedAt` (ROBOT_SCAN only), enforced by
`CK_MapVersions_Source` and `CK_MapVersions_SourceDetail`. Every existing row becomes `UPLOAD`.
A scanned version is "uploaded by" the Technical Staff who started the scan and is usable at once,
like a manual upload; the package duplicate rules are unchanged.

### 4. Tải bản chỉnh

`POST /api/technical/map-versions/{id}/edited-package` (multipart `requestId`, `package`) stores an
edited copy as the next version of the **same** area with `Source = EDITED` and
`SourceMapVersionId = id`. Only a `ROBOT_SCAN` or `EDITED` version accepts it
(409 `MAP_SOURCE_NOT_EDITABLE`); an uploaded map is replaced by uploading a new package as before.
It has its own endpoint so the area always comes from the source version.

Owner decision 2026-12-10: a package uploaded with `POST /api/technical/map-versions` to an area
that already has versions is an edit of that area's newest version, so the card reads "Tải lên ·
chỉnh từ vN" with no picker: `Source = EDITED`, `SourceMapVersionId` = the version with the highest
`VersionNumber`, **retired or not** (the version the new one follows). It is read under the area
lock the upload already holds, so two simultaneous uploads each name the version they follow. The
first version of a new area stays `UPLOAD` with no source; versions stored before this decision keep
their `UPLOAD`. The duplicate-package rules are unchanged. `MapVersionView` (also `map` inside a map
version list item) carries `source`, `sourceMapVersionId`, `sourceVersionNumber`.

### 5. Cancel and failure

A session ends without a version when Technical Staff cancel it (`CANCELLED_BY_STAFF`, optional
note ≤ 500), when the robot reports a failure, when its step times out, or when the sweeper gives
up (decision 12). Every end is audited (`MAPPING_SESSION_CANCELLED` / `_FAILED`) with its reason.
An undelivered StartMapping/StopMapping of the session is withdrawn; when "robot map" may be
running, one discard StopMapping is queued (decision 7).

### 6. `dbo.MappingSessions`

One row per scan: `RobotId`, `AreaKey`, `StartedByUserId`, `RequestId`, `StartedAt`, `EndedAt`,
`State (RUNNING | SAVING | COMPLETED | CANCELLED | FAILED)`, `EndReason`, `EndNote`,
`ResultMapVersionId`, `StartCommandId`, `StopCommandId`, `LastPreviewAt`, `FirstPreviewAt` (v1.31), `RowVersion`.
Filtered unique indexes `UX_MappingSessions_ActiveRobot` and `UX_MappingSessions_ActiveArea`
(`WHERE State IN ('RUNNING','SAVING')`) are the final guard for one session per robot and per
area; `UQ_MappingSessions_StarterRequest` makes the start idempotent. Runtime may SELECT and INSERT
and UPDATE only `State, EndedAt, EndReason, EndNote, ResultMapVersionId, StartCommandId,
StopCommandId, LastPreviewAt` (the session and its StartMapping point at each other, so
`StartCommandId` is linked right after the insert); nothing is deleted. Migration:
`backend/database/patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql`
(`upgrade-db.sh --upgrade-to-v1.29`).

v1.31 (`backend/database/patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql`, `upgrade-db.sh
--upgrade-to-v1.31`) adds nullable `FirstPreviewAt` with `CK_MappingSessions_FirstPreview`
(`FirstPreviewAt IS NULL OR LastPreviewAt IS NOT NULL`) and a column `UPDATE (FirstPreviewAt)` grant. It
is the server time of the first accepted preview frame, set in the same statement as the first
`LastPreviewAt` and never changed. Sessions created before v1.31 keep NULL: the first frame time was never
stored, and a session that already has `LastPreviewAt` is not stamped later (no backfill, no guess).

### 7. Two command kinds on the existing channel

`RobotCommands.Kind` widens to `VARCHAR(20)` and gains `StartMapping` and `StopMapping`, with
`Purpose = 'MAPPING'`, a new nullable `MappingSessionId` (FK) and every target field NULL. They obey
`UX_RobotCommands_OneOpenPrimary` (one open command per robot), so a start and a stop never
overlap. StopMapping is "save first, stop after"; the same kind also discards: the wire's
`discard` is true for every StopMapping that is not the session's `StopCommandId`, and the robot
then stops without saving or uploading and answers `CANCELLED`. A delivered mapping command closes
`FAILED` (`START_TIMEOUT` / `STOP_TIMEOUT`) past `FleetCommands:LegResultTimeoutSeconds` from
`DeliveredAt`, like LoadMap; a pending one has no clock (the sweeper's decision 12 covers a robot
that never polls). Results reuse LoadMap's rules (no `legId`, the receiving stream, repeats judged by
state). Wire: `docs/contracts/fleet-commands/v1/README.md`.

### 8. Technical Staff API

Under `api/technical/mapping-sessions` (TechnicalStaff only): `POST` start, `POST {id}/stop`
(Kết thúc: queues the save-first StopMapping, the session goes SAVING; refused with
`MAPPING_NOT_STARTED` until the robot reported the scan running), `POST {id}/cancel {reason}`,
`GET {id}`, `GET ?active=true` (otherwise the newest 20), `GET {id}/preview` (the newest PNG,
`no-store`). `MappingSessionView`: `id, robotId, robotCode, robotDisplayName, areaKey, areaName, state,
endReason, endNote, startedAt, startedByUserId, startedByName, endedAt, firstPreviewAt, lastPreviewAt,
resultMapVersionId, resultVersionNumber, robotMapRunning, rowVersion` (timestamps ISO 8601 with offset;
`firstPreviewAt` null until the first accepted preview frame, so a page can show "waiting for the robot"
from `startedAt` and count the scan time from `firstPreviewAt`). Live status, all null when unknown:
`startCommand` / `stopCommand` `{id, status, failureReason, updatedAt}` (`status` is `RobotCommands.State`:
PENDING, DELIVERED, ACCEPTED, ARRIVED = success, FAILED, CANCELLED, REJECTED, EXPIRED, UNKNOWN, RECONCILED;
`failureReason` its `ReasonCode`; `updatedAt` its newest timestamp), `lastPollAt` (the robot's newest
command poll, ADR-0092 start gate), and from the newest preview frame `knownCells`, `resolution` (m per
cell; area m² = knownCells × resolution²), `lastMapChangeAt` (when `knownCells` last changed: the scan
stands still after it), `robotPose {x, y, yaw}` (map frame, radians) and `previewImage {width, height,
capturedAt, gridWidth, gridHeight, originX, originY, cellsPerPixel}`: map point (x, y) is PNG pixel
((x − originX) / resolution / cellsPerPixel, height − (y − originY) / resolution / cellsPerPixel). These
live fields are held in memory with the frame, not in `dbo.MappingSessions` (no schema change): they
describe a running scan whose preview is already memory-only, and an API restart loses them until the
robot's next frame, seconds later. On `/hubs/technical`: `MappingPreview {sessionId, capturedAt}` (coalesced to one per
session per second), `MappingSessionUpdated {sessionId, state}`, `MappingCompleted {sessionId,
mapVersionId}`, all sent after the commit; pages keep polling as the fallback. `MapVersionView`
gains `source`, `sourceMapVersionId`, `sourceVersionNumber`, `scannedByRobotId`,
`scannedByRobotCode`, `scanStartedAt`, `scanEndedAt`.

### 9. Robot API: preview and package

Robot scheme only:

- `POST /api/fleet/mapping/v1/preview` JSON `{mappingSessionId, capturedAt, png, grid?, robotPose?}`
  (`grid {width, height, resolution, originX, originY, cellsPerPixel, knownCells}` and `robotPose
  {x, y, yaw}` optional; robotPose is left out without a TF, older bridges send neither, and the backend
  does not count cells from the PNG because a shrunk PNG pixel covers several cells): a PNG of at most
  512 px per side and 200 KB, at most one kept per second (`accepted: false` otherwise). The newest
  frame lives **in memory only** (like Fleet Sync telemetry); `LastPreviewAt` is written at most every
  30 s, and the first accepted frame also sets `FirstPreviewAt` (refused or too-fast frames do not count). 400 `PREVIEW_INVALID`, 404 `MAPPING_SESSION_NOT_FOUND`, 409 `MAPPING_SESSION_NOT_RUNNING`.
- `POST /api/fleet/maps/v1/packages` multipart `mappingSessionId`, `package`: for a SAVING session
  of this robot the package goes through `MapPackageValidator` and becomes the next version of the
  session's area (`ROBOT_SCAN`), completing the session. An exact retry answers the same version.
  422 `MAP_PACKAGE_INVALID` fails the session (`PACKAGE_INVALID`), 409 `MAP_PACKAGE_DUPLICATE` fails
  it too, and so does 409 `AREA_RETIRED` (end reason `AREA_RETIRED`) when every version of the area
  is retired (ADR-0097); 409 `MAPPING_SESSION_NOT_SAVING`. The refusal is answered after the FAILED state commits.

### 10. StopMapping result

StopMapping `ARRIVED` carries `{packageSha256, mapVersionId}`; when the package already arrived and
the checksum differs, 409 `RESULT_CONFLICT`. Failure reasons: StopMapping `SAVE_FAILED |
PACKAGE_INVALID | UPLOAD_FAILED | MAP_TOPIC_SILENT`, StartMapping `LAUNCH_FAILED |
NAV_STOP_FAILED`; either command `BAD_COMMAND` when the bridge cannot parse it (2026-12-10, e.g. a bridge
older than the backend; answered from `DELIVERED`). A failed step of the session fails the session with that reason.

### 11. What a start withdraws

An undelivered LoadMap (typically the unload queued by Bỏ gán) is cancelled with reason
`MAPPING_STARTED`; any delivered command refuses the start (`ROBOT_COMMAND_OPEN`).

### 12. Sweeper

`FleetCommandSweeper` also ends sessions: a RUNNING session (or a SAVING one whose StopMapping is
still undelivered) with no sign from the robot (start, preview, or the issue of its pending step)
for `Mapping:AbandonAfterMinutes` (default 10) fails `ROBOT_LOST`; a SAVING session whose
StopMapping ARRIVED but whose package did not come within `LegResultTimeout` fails
`UPLOAD_MISSING`. A delivered step is left to its own timeout (decision 7).

### 13. Connection confirmed by the command poll

An authenticated `POST /api/fleet/commands/v1/poll` with the robot's **current** key sets
`FirstAcceptedSyncAt` when it is NULL (`IFleetRobotPollConfirmationStore`, one conditional UPDATE in
its own statement, before and outside the poll transaction, so a poll answered
`STREAM_NOT_CURRENT` still confirms). `FirstAcceptedMapKey/FrameId` stay NULL until the first
accepted Fleet Sync report, which now fills them while keeping the earlier time.
`CK_Robots_FirstAcceptedSync_Complete` is relaxed in v1.29 to allow that state. This is the smallest
change that lets a freshly set-up robot without a map satisfy "connected" (its connection column
reads `AWAITING_DATA`); readiness still needs a report on the assigned map (ADR-0066), so nothing
else becomes easier to pass. A key change still clears the confirmation.

### 14. Robot side (robot branch)

The bridge treats StartMapping/StopMapping like LoadMap: StartMapping stops nav if it runs, starts
"robot map" (the existing SLAM launch) under a map-control lock, waits for `/<ns>/map`, answers;
while MAPPING it sends no Fleet Sync pose, renders `/<ns>/map` (OccupancyGrid: unknown 127, free 255,
occupied 0) to a grayscale PNG ≤ 512 px and posts it every 2 s, with the grid geometry, the count of
known cells and the newest map → base TF pose (left out when there is none). StopMapping saves with
`map_saver_cli`, checks and zips the two files, uploads, stops "robot map", answers, and returns to
AWAITING_MAP (never starts nav on its own). Details: `robot/docs/fleet-service.md`.

## Consequences

- One more Technical Staff workflow without SSH. Manual upload (`UPLOAD`) is unchanged.
- The scan itself (driving, SLAM quality, saved files) is only verifiable on the robot; see the
  hardware tests in the robot branch.
- The preview frame is lost on an API restart until the robot's next frame (≤ 2 s while scanning).
- A bridge restart mid-scan does not recover the session: Technical Staff cancel it or the sweeper
  ends it (`ROBOT_LOST`), and the discard StopMapping is answered `CANCELLED` by a bridge that is not
  scanning.
- Not done: branch/F-14 and project YAML (still pending under ADR-0020); no frame transform.
- Known side effect, not changed here: the connection marks `FirstAcceptedSyncAt` / `FirstAcceptedMapKey` /
  `FirstAcceptedFrameId` are columns of `dbo.Robots`, so recording them (on the first accepted Fleet Sync, and now
  also on the first poll by decision 13) bumps `Robots.RowVersion`. It happens once per issued key, but a dialog
  opened before the MiniPC connects with a new key then saves with a stale `ExpectedRowVersion`
  (`ROBOT_MAP_ASSIGNMENT_STALE`). The web reloads and asks for Lưu again. Proposed follow-up: move these marks to a
  side table keyed by robot, as ADR-0090 §2 did for `RobotMapLoads`, so asynchronous robot reports never touch the
  row that Technical Staff edit under optimistic concurrency.
