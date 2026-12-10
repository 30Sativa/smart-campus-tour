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
  - The bridge waits up to a bounded **60 s** for Nav2 lifecycle nodes to become active.
  - On success, the bridge reports `TERMINAL ARRIVED` with payload `{ "navActive": true }`.
  - On failure or timeout, the bridge reports `TERMINAL FAILED` with reason `NAV_LAUNCH_FAILED` or `NAV_TIMEOUT` together with the **last 20 log lines** from the nav launcher log so Technical Staff can diagnose the failure from the web.
- **`StopNav`:**
  - `fleet_bridge` invokes `robot nav-control stop`, which sends `SIGINT` to the nav process group and waits for it to exit cleanly.
  - On success, the bridge reports `TERMINAL ARRIVED` with payload `{ "navActive": false }`.
- **`nav-transition.lock`:**
  - Starting or stopping `robot nav --fleet` normally triggers `fleet_service` to switch `fleet_bridge` between telemetry-only mode and commands mode by restarting `fleet_bridge`.
  - During `StartNav` or `StopNav`, `fleet_bridge` holds `nav-transition.lock` until the `TERMINAL` result has been acknowledged by `/api/fleet/commands/v1/{commandId}/results`. `fleet_service` respects this lock and waits before killing/restarting `fleet_bridge`, preventing lost terminal results.
  - `nav-transition.lock` has a hard maximum TTL of **90 s**; the `fleet_service` supervisor automatically deletes an expired lock so a hung nav start never freezes `fleet_bridge`.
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
