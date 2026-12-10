# ADR-0090: Robot self-loads its assigned map

- **Status:** Accepted
- **Date:** 2026-12-07
- **Supersedes / updates:**
  - Updates [ADR-0042](0042-m2-command-transport-and-start-readiness.md) (adds `Kind = LoadMap`, `Purpose`, nullable `TourId`/`LegId`/`LegKind` on `RobotCommands`).
  - Updates [ADR-0049](0049-m2-3-robot-local-safety.md) §4 (replaces manual ZIP copy / hand-entered `MapKey`/`FrameId`/`SHA256` with robot self-download and checksum verification).
  - Updates [ADR-0066](0066-robot-ready-on-map-one-rule.md) (adds machine checks for map self-load before PASS deployment check; removes manual `DisplayPassed` human tick).

> **Update (2026-12-09, [ADR-0092](0092-robot-scans-map-from-web.md)):** the same channel carries `StartMapping`/`StopMapping` (`Purpose = 'MAPPING'`, `RobotCommands.MappingSessionId`, `Kind` widened to `VARCHAR(20)` in v1.29). They are delivered before the stream check like LoadMap, time out the same way (`START_TIMEOUT`/`STOP_TIMEOUT`), and no LoadMap is delivered while the robot is scanning.
>
> **Update (2026-12-09, [ADR-0094](0094-navigation-start-stop-from-web.md)):** `LoadMap` now stops any running navigation and **never** auto-restarts it. The Technical Staff workflow is: **gán -> nạp -> Bật dẫn đường -> đặt vị trí trong RViz -> kiểm triển khai** (the Deployment Check UI shows the machine check "Dẫn đường đang chạy" and hints "Bật dẫn đường ở mục trên" when navigation is off).

## Context

Previously, assigning or changing a map for a physical robot required Technical Staff to:
1. Assign the map on the web.
2. Manually download the ZIP package and copy it to `~/.config/campustour/maps/` on the MiniPC.
3. SSH into the MiniPC and run `robot map use ... --map-key ... --frame-id ... --sha256 ...`, then restart `robot nav`.
4. Tick two human checkboxes (`LocalizationPassed` and `DisplayPassed`) in the deployment check form.

Council feedback (07/12/2026) highlighted that this workflow was overly manual and CRUD-heavy. Assigning a map on the web should be sufficient: the robot should automatically download, verify, configure, reload navigation, and report back.

## Decisions

### 1. Reuse `dbo.RobotCommands` (no new command channel)

- Schema **v1.28** (`upgrade-v1.27-to-v1.28-robot-self-load-map.sql`) extends `dbo.RobotCommands`:
  - Add `Purpose VARCHAR(20) NOT NULL DEFAULT 'TOUR'` with CHECK `Purpose IN ('TOUR','LOAD_MAP','POI_CHECK','ROUTE_TEST','MAPPING')`.
  - Allow `TourId`, `LegId`, `LegKind` to be `NULL` when `Purpose <> 'TOUR'`, enforced by `CK_RobotCommands_PurposeTour`:
    `(Purpose = 'TOUR' AND TourId IS NOT NULL AND LegId IS NOT NULL AND LegKind IS NOT NULL) OR (Purpose <> 'TOUR' AND TourId IS NULL AND LegId IS NULL AND LegKind IS NULL)`.
  - Add `Kind = 'LoadMap'` alongside `'GoTo'` and `'Cancel'`.
  - Add `MapVersionId UNIQUEIDENTIFIER NULL` (FK `dbo.MapVersions`) and `PackageSha256 BINARY(32) NULL`.
  - Replace `UX_RobotCommands_OneOpenGoTo` with `UX_RobotCommands_OneOpenPrimary` (`WHERE Kind <> 'Cancel' AND IsOpen = 1`), preserving the one-open-primary-command-per-robot invariant across `GoTo` and `LoadMap`.
- **Enqueuing:**
  - `PUT /api/technical/physical-robots/{id}/map-assignment` (when the assigned map changes) enqueues a `LoadMap` (`PENDING`) in the same transaction.
  - `DELETE /api/technical/physical-robots/{id}/map-assignment` enqueues a `LoadMap` with `MapVersionId = NULL` (unload / stop nav, keep telemetry).
  - Reassigning while a prior `LoadMap` is open marks the prior command `CANCELLED` (`SUPERSEDED`) before inserting the new one.
  - `POST /api/technical/physical-robots/{id}/reload-map` cancels any open `LoadMap` and enqueues a new `LoadMap` for the robot's currently assigned map without mutating `Robots.RowVersion`.
- **Polling & Sweeper:**
  - `POST /api/fleet/commands/v1/poll` delivers an open `LoadMap` without requiring `FleetCommands:Enabled` or an already-accepted telemetry snapshot on the new map (so a fresh or reassigned robot whose Fleet Sync receives `MAP_CONTEXT_MISMATCH` can still bootstrap its map).
  - `LoadMap` reuses `ARRIVED` as its terminal success outcome (with optional `payload: { mapVersionId, packageSha256, mapKey, frameId, navRunning }`; `navUp`, the first name of `navRunning`, is still accepted and robots send both) and `FAILED` with reason codes `DOWNLOAD_FAILED | CHECKSUM_MISMATCH | NAV_START_FAILED | CONFIG_WRITE_FAILED | LOAD_TIMEOUT`. Reusing `ARRIVED` avoids introducing a second terminal-success state into `RobotCommands` CHECK constraints and validators.
  - `RobotCommandSweeper` never treats `LoadMap` as a Tour leg: it never touches `Tours` or creates `NEEDS_ASSISTANCE`/`RobotDisconnected`. A `PENDING` `LoadMap` has no clock (amended 08/12/2026): a map may be assigned before the MiniPC ever connects with its key, or while the robot is in AWAITING_MAP, and the command waits for the robot's next poll; only a newer assignment cancels it (`SUPERSEDED`). A `DELIVERED`/`ACCEPTED` `LoadMap` closes as `FAILED` (`LOAD_TIMEOUT`) past `LegResultTimeout` counted from `DeliveredAt`, recording the failure on `RobotMapLoads`. The robot list's `mapLoad.openCommandDeliveredAt` lets the web say since when it is loading and offer Nạp lại after 10 minutes.

### 2. Separate `dbo.RobotMapLoads` satellite table

- Every web mutation on `Robots` verifies `ExpectedRowVersion` against `Robots.RowVersion`.
- Storing robot-reported load state directly on `dbo.Robots` would bump `Robots.RowVersion` asynchronously when the robot reports `LoadMap` results and cause spurious `STALE_VERSION` conflicts for Technical Staff.
- Following the `dbo.TourOperatorPresence` pattern (ADR-0073), we store `LoadedMapVersionId`, `LoadedPackageSha256`, `MapLoadedAt`, `LastMapLoadErrorCode`, `LastMapLoadErrorAt`, and `UpdatedAt` in a 1:1 satellite table `dbo.RobotMapLoads` (keyed by `RobotId`, column-limited `UPDATE`, no `DELETE`).
- On `FAILED`/`REJECTED`/`LOAD_TIMEOUT`, `Loaded*` columns are preserved (the robot keeps its previous map) and `LastMapLoadError*` is updated.

### 3. Robot-authenticated map package download

- `GET /api/maps/versions/{id}/package` accepts both Staff/TechnicalStaff JWT (`Bearer`) and robot machine auth (`FleetRobot`: `Authorization: Bearer <credential>` + `X-Robot-Code`).
- When called with `FleetRobot` auth, the handler verifies `robot.AssignedMapVersionId == id`; requesting any other map version returns `403 Forbidden`.

### 4. Deployment check simplification (`DisplayPassed` compatibility)

- `RecordMapDeploymentRequest` removes `DisplayPassed` and keeps only `LocalizationPassed` (the single human checkbox: "Robot định vị đúng vị trí trên bản đồ"), `EvidenceNote`, and optional `EvidencePhotoUrls`. Web sends the assigned map's `packageSha256` automatically.
- The `DisplayPassed` column in `dbo.MapDeploymentChecks` is retained untouched (no destructive migration or impact on historical rows) and written as `true` for new checks.
- Before recording `PASS`, the handler enforces machine checks with dedicated `409 Conflict` codes:
  - `MAP_LOAD_PENDING` (an open `LoadMap` command exists)
  - `MAP_LOAD_FAILED` (load failed after `MapAssignedAt` and map is not loaded)
  - `MAP_NOT_LOADED` (`LoadedMapVersionId`, `LoadedPackageSha256`, or `MapLoadedAt >= MapAssignedAt` does not match the assigned map)
  - Existing `ROBOT_CONNECTION_UNCONFIRMED` and `ROBOT_NOT_REPORTING` (fresh telemetry on the assigned map received at or after `MapLoadedAt`).

### 5. Dispatch safety (ADR-0066 preserved)

- Changing or clearing a map assignment still disables `IsDispatchEnabled` atomically. Completing a `LoadMap` never re-enables dispatch automatically.

### 6. Robot & MiniPC setup

- `setup_fleet_sync.py` (run as `robot fleet setup`, the copy of the installed launcher release, since 09/12/2026) asks only for identity (`FLEET_ROBOT_CODE` and the one-time credential; `FLEET_SYNC_URL` is the default, changed with `--url`, since 08/12/2026); map variables are written automatically by `fleet_bridge` upon receiving `LoadMap`. Legacy `fleet-sync.env` files containing map lines remain compatible.
- `sct-fleet.service` runs `fleet_bridge` even before a map is assigned (polling for `LoadMap` commands), downloads and verifies the ZIP to `~/.config/campustour/maps/<sha256>.zip`, extracts YAML+PGM into `robot_maps/`, updates `fleet-sync.env` and `runtime.env` (`MAP=`), restarts/stops `robot nav --fleet` via a controlled subprocess/service helper, and reports the result on `/api/fleet/commands/v1/{commandId}/results`.
- Nav is restarted only if it was running (amended 08/12/2026 after the first live run): `robot nav-control restart` restarts `robot nav --fleet` only when the workflow lock shows a running `nav` workflow; when nav is off (a telemetry-only robot, or the STM32 unplugged) it leaves nav off, exits 0 and prints `NAV_STATE=off`, and the next `robot nav` uses the new map. A LoadMap is therefore successful without starting nav, and its `ARRIVED` payload reports `navRunning` truthfully (`true` only when nav was restarted); the bridge logs `map <key> installed; nav not running, start it with robot nav --fleet when ready.` `robot nav-control stop` (unassign) is unchanged.
- AWAITING_MAP (amended 08/12/2026): `MAP_CONTEXT_MISMATCH` is not a fatal bridge error. The bridge stops sending telemetry, keeps polling Fleet Commands every 0.5 s in telemetry-only mode (LoadMap only; GoTo still needs `robot nav --fleet`), and keeps head/camera polling. The 409 body carries the robot's own assignment in `errors.fields.assignedMapKey`/`assignedFrameId`, so the bridge logs `Map on MiniPC (<old>) differs from assigned map (<new>); waiting for LoadMap command.` After a load it re-reads MapKey/FrameId, leaves AWAITING_MAP and sends telemetry again. Since the bridge stays up, `sct-fleet.service` does not restart it for this reason.
- `fleet-sync.env` map lines (`FLEET_ROBOT_MAP_KEY`, `FLEET_ROBOT_FRAME_ID`, `FLEET_MAP_PACKAGE_PATH`, `FLEET_MAP_PACKAGE_SHA256`) are replaced in place, with or without `export `, and appended only when absent (a MiniPC with the identity only); other lines and the file mode are kept and the file is written atomically.
- No map yet (amended 08/12/2026): the map lines are optional for `robot fleet`/`sct-fleet.service`. With none, the bridge starts in AWAITING_MAP from the first second (`No map configured; waiting for LoadMap command.`), sends no telemetry and polls for `LoadMap`; after the load it reports on the new map. `robot nav --fleet` is refused until a MapKey is present.
