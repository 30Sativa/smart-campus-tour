# ADR-0094: Technical Staff start and stop robot navigation from the web

- **Status:** Accepted
- **Date:** 2026-12-09
- **Supersedes / updates:**
  - Updates [ADR-0090](0090-robot-self-loads-assigned-map.md) (adds `StartNav` and `StopNav` to `dbo.RobotCommands` with `Purpose = 'NAV'`; `LoadMap` now stops any running navigation and leaves it off instead of restarting it).
  - Updates [ADR-0092](0092-robot-scans-map-from-web.md) (`StartMapping` resets `navActive = false`; `StopMapping` never auto-starts navigation).
  - Updates [ADR-0042](0042-m2-command-transport-and-start-readiness.md) (poll delivers `StartNav`/`StopNav` without requiring `FleetCommands:Enabled` or `navActive = true`, like configuration commands).

## Context

Even after [ADR-0090](0090-robot-self-loads-assigned-map.md) automated map package download/reload and [ADR-0092](0092-robot-scans-map-from-web.md) automated map scanning from the web, Technical Staff still had to SSH into the robot MiniPC to run or stop `robot nav --fleet`. Without remote navigation control, Technical Staff could not bring Nav2 up for POI verification runs ([ADR-0095](0095-poi-check-by-real-robot-run.md)), route tests, or Tours, nor shut it down cleanly from the console.

In addition, two safety and reliability requirements became clear:
1. Telemetry must report whether navigation is **truly** running (`navActive`), derived from the real launcher process and Nav2 lifecycle state — never a remembered boolean flag.
2. When `StartNav` or `StopNav` transitions the bridge between telemetry-only and commands mode, the `fleet_service` supervisor must not kill `fleet_bridge` before the `TERMINAL` command result has flushed to the backend.

## Decisions

### 1. Schema v1.32 (`dbo.RobotCommands` and `dbo.Robots`)

- `dbo.RobotCommands`:
  - `Kind` adds `'StartNav'` and `'StopNav'`.
  - `Purpose` uses `'NAV'` (with `TourId`, `LegId`, and `LegKind` `NULL`, obeying `CK_RobotCommands_PurposeTour` and `UX_RobotCommands_OneOpenPrimary`).
- `dbo.Robots` adds navigation state and last-error columns:
  - `NavActive BIT NOT NULL DEFAULT 0`
  - `NavChangedAt DATETIMEOFFSET NULL`
  - `LastNavErrorCode NVARCHAR(64) NULL`
  - `LastNavErrorMessage NVARCHAR(500) NULL`
  - `LastNavErrorAt DATETIMEOFFSET NULL`

### 2. Technical Staff API (`PUT` / `POST /api/technical/physical-robots/{id}/nav`)

- Technical Staff toggle navigation via `PUT /api/technical/physical-robots/{id}/nav` or `POST /api/technical/physical-robots/{id}/nav` with body `{ "active": true | false }`.
  - `active: true` enqueues a `StartNav` command (`Purpose = 'NAV'`).
  - `active: false` enqueues a `StopNav` command (`Purpose = 'NAV'`).
- Precondition checks return `409 Conflict` with specific error codes:
  - `NAV_NO_MAP`: the robot has no assigned map (`AssignedMapVersionId IS NULL`).
  - `NAV_MAPPING`: the robot is currently scanning a map (an active `MappingSessions` row in `RUNNING` or `SAVING`).
  - `NAV_BUSY`: the robot has an open primary command, an active Tour, or another incompatible busy state preventing navigation toggle.
- When `NavActive` or the last nav error changes, SignalR `/hubs/technical` emits `RobotNavUpdated`.

### 3. Robot bridge, `nav-control`, and `nav-transition.lock`

- **Poll delivery:** `POST /api/fleet/commands/v1/poll` delivers `StartNav` and `StopNav` without requiring `FleetCommands:Enabled` or an active Nav2 stack (the robot may be in telemetry-only mode).
- **`StartNav`:**
  - `fleet_bridge` invokes `robot nav-control start`, which launches `robot nav --fleet` in its own process group.
  - The bridge waits up to `startTimeoutSec` of the command (240 s by default) for Nav2 to become active; see the 2026-12-16 update.
  - On success, the bridge reports `TERMINAL ARRIVED` with payload `{ "navActive": true }`.
  - On failure or timeout, the bridge reports `TERMINAL FAILED` with reason `NAV_LAUNCH_FAILED` or `NAV_TIMEOUT` together with the **last 20 log lines** from the nav launcher log so Technical Staff can diagnose the failure from the web.
- **`StopNav`:**
  - `fleet_bridge` invokes `robot nav-control stop`, which sends `SIGINT` to the nav process group and waits for it to exit cleanly.
  - On success, the bridge reports `TERMINAL ARRIVED` with payload `{ "navActive": false }`.
- **`nav-transition.lock`:**
  - Starting or stopping `robot nav --fleet` normally triggers `fleet_service` to switch `fleet_bridge` between telemetry-only mode and commands mode by restarting `fleet_bridge`.
  - During `StartNav` or `StopNav`, `fleet_bridge` holds `nav-transition.lock` until the `TERMINAL` result has been acknowledged by `/api/fleet/commands/v1/{commandId}/results`. `fleet_service` respects this lock and waits before killing/restarting `fleet_bridge`, preventing lost terminal results.
  - `nav-transition.lock` has a hard maximum TTL: 90 s plus, for `StartNav`, its wait for Nav2 (330 s by default); the `fleet_service` supervisor automatically deletes an expired lock so a hung nav start never freezes `fleet_bridge`.
- **`StartMapping`:**
  - `StartMapping` stops any running navigation and resets `navActive = false` before launching `robot map`.

### 4. Truthful `navActive` in Fleet Sync v1

- Fleet Sync v1 (`POST /api/fleet/v1/sync`) carries an optional boolean field `navActive`.
- On the robot, `navActive` is derived from **both** the real launcher process (`robot nav-control status` / workflow lock) **and** Nav2 lifecycle active state — never a remembered or cached boolean flag. If the nav process crashes or Nav2 deactivates, `navActive` immediately becomes `false` on the next telemetry report.

### 5. Never auto-start navigation

- `fleet_bridge` and `fleet_service` **never** auto-start navigation:
  - Not on MiniPC boot.
  - Not after `LoadMap` (`LoadMap` stops any running nav and leaves it off).
  - Not after `StopMapping` (the robot returns to `AWAITING_MAP` with nav off).
- Navigation is started only when Technical Staff explicitly trigger `StartNav` from the web (or when an operator starts `robot nav --fleet` locally for manual/field work).

## Consequences

- **Positive:** Technical Staff can start and stop Nav2 from the web console with full diagnostic feedback (`NAV_LAUNCH_FAILED` / `NAV_TIMEOUT` + last 20 log lines) and without SSH access.
- **Positive:** `navActive` reflects live process + Nav2 lifecycle ground truth, and `nav-transition.lock` guarantees `StartNav`/`StopNav` terminal results are not dropped by a mode-switch restart.
- **Negative / Trade-off:** `LoadMap` no longer restarts navigation automatically; after reloading a map, Technical Staff must press Start Nav before running a POI check ([ADR-0095](0095-poi-check-by-real-robot-run.md)) or Tour.

## Update 2026-12-16: StartNav does not wait for a position

On the real robot every `StartNav` without an initial pose failed with `NAV_TIMEOUT` after 60 s, and the initial pose could
not be set from the web because that needs `navActive`. Nav2 activates its nodes in order, and `planner_server` stays in
`on_activate` until the `map` -> `base_footprint` transform exists, i.e. until AMCL has an initial pose. `bt_navigator`, which
the bridge waited for, comes after it.

1. `navActive` (and the success of `StartNav`) means: the `robot nav --fleet` process lives and the `controller_server` and
   `amcl` lifecycle nodes are active. `controller_server` is the first node of the navigation group to activate, after all of
   them were configured, and needs no position. No position or "localized" condition applies. `planner_server` and
   `bt_navigator` finish activating by themselves a few seconds after the initial pose (ADR-0100).
2. `FleetCommands:NavStartTimeout` (seconds, default 240) is how long the robot waits. The poll sends it as `startTimeoutSec`
   on `StartNav`; a bridge that gets none uses its own `nav_start_timeout_sec` (240). The server closes a delivered `StartNav`
   as `NAV_TIMEOUT` after `NavStartTimeout` + `NavCommandTimeoutSeconds` (90 s for launch, stop and the result).
3. A GoTo still needs a position. The bridge refuses one (`NOT_LOCALIZED`), the server does not deliver one, and starting a POI
   check or a route test on a robot whose latest report is not `localized` is now `409 NOT_LOCALIZED` at once.
4. No new state: the web shows `navActive` and, separately, "Robot đã báo vị trí trên bản đồ này", which now needs a report
   that carries a pose (`mapLoad.reportingAfterLoad`).
5. `nav-transition.lock` expires after the Nav2 wait plus 90 s, so it outlives a slow start. The bridge retries for 1 s when the
   supervisor is probing the lock (it used to go on without one, silently), logs when it cannot get it, and the supervisor
   also honours a lock whose contents are not written yet.
6. A bridge that restarts beside a running Nav2 (the telemetry -> commands switch after `StartNav`) leaves `navActive` out of
   its reports until it has asked the nodes, at most 15 s. It used to report `false` and the web fell back to "off".
7. `SetInitialPose` (ADR-0100) accepts the `amcl_pose` that arrives after the request even when its scan was taken up to 1 s
   before it. A stationary AMCL publishes only once after an initial pose, often from such a scan, and the bridge reported
   `NO_AMCL_UPDATE` although the pose was set.

## Update 2026-12-20: a StartNav taken by a restarting bridge is redelivered

On robot `amr_02` (20/12 17:35) a map was assigned and "Bật dẫn đường" pressed right after the robot installed it. Installing
the map rewrote `fleet-sync.env`, so `fleet_service` stopped the bridge (not busy yet: no `nav-transition.lock`). Half a second
after the SIGTERM the stopping bridge still polled the `StartNav` and ran it. Nav2 came up, but that bridge died before it could
answer and the next bridge, on a new stream, never got the command. The web showed "Đang bật..." for 330 s
(`NavStartTimeout` + `NavCommandTimeoutSeconds`), and the initial pose was refused all that time because a nav command was open.

1. **Supervisor drain.** Before it stops the bridge for a mode switch or a configuration change, `fleet_service` writes
   `fleet-bridge-drain.json` (`{pid}`) in the state directory and waits up to `SCT_FLEET_DRAIN_SEC` (12 s) for the bridge to
   answer in `fleet-bridge-drained.json`. The poll thread answers between two polls, so no poll is in flight and none follows;
   results still go out. If the bridge took a command meanwhile (`nav-transition.lock`, map scan), the request is withdrawn,
   the bridge polls again and the restart waits until it is free. A bridge that never answers (older runtime) is stopped after
   the wait, as before. This needs no backend change, so it already holds against a backend without item 3.
2. **Bridge.** Shutting down, the bridge stops taking commands first (`FleetCommandWorker.request_stop()` at the start of
   `destroy_node`, before the other workers wait for their own HTTPS calls). A command that a poll already in flight returns
   afterwards is left untouched, neither run nor answered.
3. **Backend.** A `StartNav`/`StopNav` that is DELIVERED or ACCEPTED on one stream is redelivered to the stream that polls next
   (`RobotCommand.Redeliver`): only `DeliveredStreamId` changes. State and `DeliveredAt` stay, so the answer window of item 2
   above is not extended. `robot nav-control start|stop` is idempotent (it answers `NAV_STATE` at once when Nav2 is already up
   or already off), and a bridge that already took the command ignores the repeated `commandId`.
4. **Results.** A `StartNav`/`StopNav` result is accepted from any stream of the robot, because the bridge that took the command
   answers on the stream it took it on even after its stream rotated (uncertain report) and the command was redelivered. It
   states a fact about this robot's Nav2. The first TERMINAL still wins; a different second one is `RESULT_CONFLICT`. Every
   other command kind keeps the exact-stream rule (`RESULT_STREAM_MISMATCH`).
5. No schema, endpoint or web change. `SetInitialPose` is unchanged: a repeated placement already supersedes the open one.
