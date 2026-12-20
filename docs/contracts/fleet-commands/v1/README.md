# Fleet Commands v1

**Status: Accepted in [ADR-0042](../../../decisions/0042-m2-command-transport-and-start-readiness.md) (03/11/2026). Implemented by the backend from M2.2-d.**
Fleet Sync v1 stays telemetry-only and always returns `commands: []`. Dispatch
stays off until the M2.3 safety evidence.

The robot pulls its one current movement command over HTTPS and reports results
per command. Fleet Sync v1 ([`../../fleet-sync/v1/`](../../fleet-sync/v1/)) is
unchanged and is still the only telemetry path.

## Authentication and enable flag

Same robot scheme as Fleet Sync v1: `Authorization: Bearer <credential>` and
`X-Robot-Code: <RobotCode>` over HTTPS. User JWTs are refused.
`FleetCommands:Enabled = false` (the default) gates movement only: poll still
answers, checks the stream, applies timeouts and returns an open Cancel, but never
a GoTo; results are always recorded. The backend no longer answers
`503 COMMAND_TRANSPORT_DISABLED` on these endpoints; a bridge still treats that code
like any `5xx` (keep terminal results and retry later).

## Poll — `POST /api/fleet/commands/v1/poll`

Request: [`poll-request.json`](poll-request.json).

| Field | Rule |
|---|---|
| `streamId` | UUID of the bridge's current Fleet Sync stream. Must equal the stream of the robot's latest accepted telemetry report, received by the server no more than `FleetCommands:MaxTelemetryAgeSeconds` ago (default 2, SRS §7; Fleet Sync `SyncFreshness` is not used), otherwise `409 STREAM_NOT_CURRENT` and nothing is delivered. |

Response `data.command` is `null` ([`poll-response-empty.json`](poll-response-empty.json)),
a GoTo ([`poll-response-goto.json`](poll-response-goto.json)), a Cancel
([`poll-response-cancel.json`](poll-response-cancel.json)), a LoadMap (ADR-0090), a
StartMapping/StopMapping (ADR-0092), or a StartNav/StopNav (ADR-0094, below).

| Field | Rule |
|---|---|
| `commandId` | UUID. Idempotency key: the same `commandId` must never create a second Nav2 goal. |
| `kind` | `GoTo`, `Cancel`, `LoadMap`, `StartMapping`, `StopMapping`, `StartNav`, or `StopNav`. |
| `legId` | UUID of the leg attempt (for Tour `GoTo`/`Cancel`); `null` for non-tour commands (`LoadMap`, `StartMapping`, `StopMapping`, `StartNav`, `StopNav`, `POI_CHECK` and `ROUTE_TEST` `GoTo`). A retry is a new leg. |
| `targetCommandId` | `Cancel` only, nullable UUID. Set to the `commandId` of the target `GoTo` when `legId` is `null` (e.g. `POI_CHECK`, ADR-0095; `ROUTE_TEST`, ADR-0098) so the bridge can cancel the active Nav2 goal without a `legId`. |
| `mapKey`, `frameId` | GoTo only. Must equal the map the robot actually loaded; otherwise reject with `MAP_MISMATCH`. Never copy them into robot configuration. |
| `x`, `y`, `yaw` | GoTo only. Metres / radians in that map frame; maps to Nav2 `NavigateToPose`. |
| `stopId` | GoTo only, nullable metadata (`RouteRevisionStops.Id`). Not a robot-local lookup key; `null` for the end leg. |
| `issuedAt` | UTC time the backend committed the command. |
| `acceptBy` | GoTo only. If the robot receives the GoTo after this time by its own clock, it rejects it with `EXPIRED`. |

Poll behavior:

- The same stream gets the same command again until it is resolved; deduplicate by `commandId`.
- When the open GoTo has a Cancel, poll returns the Cancel.
- A new stream never receives a command that an earlier stream already received; that command becomes `UNKNOWN` on the backend.
  Exception (ADR-0094 update 2026-12-20): an open `StartNav`/`StopNav` goes to the stream that polls, so a restarted bridge gets it;
  deduplicate by `commandId`.
- The example `mapKey` `tang-6-v1` is illustrative and approves no map.

## Result — `POST /api/fleet/commands/v1/{commandId}/results`

Requests: [`result-accepted.json`](result-accepted.json),
[`result-rejected.json`](result-rejected.json),
[`result-terminal-arrived.json`](result-terminal-arrived.json).

| Field | Rule |
|---|---|
| `commandId` | Must equal the path value. |
| `legId` | Must equal the command's leg. |
| `streamId` | Must equal the stream that received the command. |
| `reportedAt` | UTC time the robot created this result. |
| `phase` | `ACCEPTED`, `REJECTED` or `TERMINAL`. A Cancel reports only `ACCEPTED`/`REJECTED`; the leg's terminal outcome is reported on its GoTo command. |
| `outcome` | `ARRIVED`, `CANCELLED` or `FAILED` when `phase = TERMINAL`; otherwise `null`. If arrival beat the cancel, report `ARRIVED`. A local stop on connectivity loss is `FAILED` with its own reason, never `CANCELLED`. For all `GoTo` `ARRIVED` results (Tour and non-tour, ADR-0095), attach `payload.arrivedPose`: `{ x, y, yawDeg, frameId, mapVersionId }`. |
| `reason` | Nullable UPPER_SNAKE code, e.g. `MAP_MISMATCH`, `BUSY`, `EXPIRED`, `UNKNOWN_LEG`, `BAD_COMMAND`. |

**A command the bridge cannot parse** (a kind it does not know because it is older than the backend, or a
malformed field) is never dropped silently: when its `commandId` is still a UUID the bridge answers
`TERMINAL` / `FAILED` / `BAD_COMMAND` with `legId: null` and its current `streamId`
([`result-terminal-bad-command.json`](result-terminal-bad-command.json)), through the normal result queue,
once per command. The backend accepts that terminal straight from `DELIVERED` (no `ACCEPTED` first); a
StartMapping/StopMapping fails its mapping session with reason `BAD_COMMAND`. Without a readable
`commandId` the bridge can only log and ignore the poll. The poll fixtures `poll-response-*.json` are
exactly what the backend serializes (`FleetCommandsWireContractTests`) and what the bridge parses
(`test_commands.py`). Non-tour kinds (`LoadMap`, `StartMapping`, `StopMapping`, `StartNav`, `StopNav`) carry
no `legId` key at all.

The backend answers `200` only after the resulting state change and its
`TourEvents` row are committed. Like every API response this is in the `data` field
of the standard envelope:

```json
{"accepted":true,"duplicate":false,"commandState":"ACCEPTED"}
```

| Response | Meaning and bridge action |
|---|---|
| `200 duplicate:true` | Exact repeat of a recorded result. Stop retrying it. |
| `400` | Invalid shape. Fix; do not retry unchanged. |
| `401` | Credential problem. Stop until corrected. |
| `404 COMMAND_NOT_FOUND` | Unknown command or another robot's. Drop it. |
| `409 RESULT_CONFLICT` | Different content for a phase already recorded. Producer bug; drop it. |
| `409 RESULT_STREAM_MISMATCH` | `streamId` is not the stream that received the command. Drop it. Never for `StartNav`/`StopNav`, whose result any stream of the robot may send (ADR-0094 update 2026-12-20). |
| `409 RESULT_PHASE_NOT_ALLOWED` | Transition not allowed (e.g. TERMINAL on a Cancel, any result for an expired command). Drop it. |
| `503 COMMAND_TRANSPORT_DISABLED` | Not sent by current backends (M2.2-f). Keep terminal results and retry later. |
| network error / `5xx` | Outcome unknown. Retry the exact body with bounded backoff. |

Terminal results are kept by the bridge and retried until a `200` or a
definitive `4xx`. An `ACCEPTED` or later `IDLE` report never replaces a
terminal result.

## StartMapping / StopMapping (ADR-0092)

Technical Staff scan a map with a robot that holds no map
([ADR-0092](../../../decisions/0092-robot-scans-map-from-web.md)). Like LoadMap,
these are configuration, not movement: poll delivers them **before** the stream
check (a robot without a map has no accepted telemetry) and whatever
`FleetCommands:Enabled` says. The `streamId` of the poll is still recorded and the
results must come from it. While a mapping command is open, no LoadMap is delivered.

Poll `data.command` ([`poll-response-startmapping.json`](poll-response-startmapping.json),
[`poll-response-stopmapping.json`](poll-response-stopmapping.json)):

| Field | Rule |
|---|---|
| `kind` | `StartMapping` or `StopMapping`. |
| `mappingSessionId` | UUID of the Technical Staff session; repeat it on the preview and the package upload. |
| `areaKey` | Area being scanned (for the robot's log and package name; the backend decides the version). |
| `discard` | StopMapping only. `true`: stop "robot map" without saving or uploading, answer `TERMINAL CANCELLED` (also when no scan runs). `false`: save, upload the package to `POST /api/fleet/maps/v1/packages`, then answer. |
| `issuedAt` | UTC time the backend committed the command. |

Results use the same endpoint and phases with `legId: null`. StartMapping
`ARRIVED` means "robot map" runs and preview frames flow; `FAILED` reasons
`LAUNCH_FAILED`, `NAV_STOP_FAILED`. StopMapping (`discard: false`) `ARRIVED`
carries `payload: {packageSha256, mapVersionId}` of the package already uploaded
([`result-terminal-stopmapping.json`](result-terminal-stopmapping.json)); when the
package arrived first and `packageSha256` differs, `409 RESULT_CONFLICT`. Its
`FAILED` reasons are `SAVE_FAILED`, `PACKAGE_INVALID`, `UPLOAD_FAILED`,
`MAP_TOPIC_SILENT`. A delivered mapping command that gets no terminal answer
within `FleetCommands:LegResultTimeoutSeconds` of its delivery closes `FAILED`
`START_TIMEOUT` / `STOP_TIMEOUT` and the session fails with it. A delivered StartMapping
that was never `ACCEPTED` closes sooner: when another stream of the robot polls more
than 10 s after the delivery, the bridge that received it has restarted, so it closes
`FAILED` `STREAM_CHANGED` and the next poll delivers a `discard: true` StopMapping.

Scanning robot endpoints (same robot scheme):

| Endpoint | Body | Answers |
|---|---|---|
| `POST /api/fleet/mapping/v1/preview` | JSON `{mappingSessionId, capturedAt, png, grid?, robotPose?}`; `png` is base64 of a PNG at most 512 px per side and 200 KB; at most one frame per second is kept. Optional `grid {width, height, resolution, originX, originY, cellsPerPixel, knownCells}` describes the OccupancyGrid the PNG was drawn from (`knownCells` = cells ≠ -1; grid cell (cx, cy) is PNG pixel (cx / cellsPerPixel, height − cy / cellsPerPixel)); optional `robotPose {x, y, yaw}` is the map → base TF in metres/radians, left out when there is no TF. Older bridges send neither | `{accepted}` (`false` = dropped, too soon); `400 PREVIEW_INVALID`, `404 MAPPING_SESSION_NOT_FOUND`, `409 MAPPING_SESSION_NOT_RUNNING` |
| `POST /api/fleet/maps/v1/packages` | multipart `mappingSessionId`, `package` (the same zip a Technical Staff uploads) | `{mapVersionId, sha256, areaKey, versionNumber}`; `404 MAPPING_SESSION_NOT_FOUND`, `409 MAPPING_SESSION_NOT_SAVING`, `422 MAP_PACKAGE_INVALID` and `409 MAP_PACKAGE_DUPLICATE` (both fail the session), an exact retry answers the same version |

An authenticated poll with the current key also confirms the robot's connection
(`FirstAcceptedSyncAt`), so a robot that holds no map can be "connected" (ADR-0092
decision 13).

## StartNav / StopNav (ADR-0094)

Technical Staff start and stop `robot nav --fleet` from the web
([ADR-0094](../../../decisions/0094-navigation-start-stop-from-web.md)). Like `LoadMap`
and `StartMapping`/`StopMapping`, these are configuration/lifecycle commands (`Purpose = 'NAV'`,
`legId: null`): poll delivers them **before** checking `FleetCommands:Enabled` or `navActive = true`.

- **`StartNav`:** `fleet_bridge` runs `robot nav-control start` (launches `robot nav --fleet`),
  waits up to `startTimeoutSec` (optional positive number of seconds, `FleetCommands:NavStartTimeout`,
  default 240; a bridge that gets none uses its own 240 s) until the `controller_server` and `amcl`
  lifecycle nodes are active, **without waiting for a position**, and reports
  `TERMINAL ARRIVED` with `payload: { navActive: true }`. On failure or timeout, it reports
  `TERMINAL FAILED` with reason `NAV_LAUNCH_FAILED` or `NAV_TIMEOUT` plus the last 20 log lines.
- **`StopNav`:** `fleet_bridge` sends `SIGINT` via `robot nav-control stop` and reports
  `TERMINAL ARRIVED` with `payload: { navActive: false }`.
- During `StartNav`/`StopNav`, `fleet_bridge` holds `nav-transition.lock` so `fleet_service`
  does not kill/restart the bridge before the `TERMINAL` result has flushed.
- The bridge **never** auto-starts navigation on boot, after `LoadMap`, or after `StopMapping`.

## Not covered

Head/camera commands, Hold/Next (backend-only Tour operations, not robot
commands), E-stop and `/cmd_vel`. The robot-local safety prerequisites in
`docs/architecture.md` §6 remain required before any physical GoTo.
