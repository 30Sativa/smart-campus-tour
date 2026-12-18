# ADR-0098: Route test by a real robot run

- **Status:** Accepted (team lead's decision of 10/12/2026)
- **Date:** 2026-12-10
- **Supersedes / updates:**
  - Updates [ADR-0023](0023-versioned-routes-and-manual-route-verification.md) and [ADR-0065](0065-viewer-vote-next-poi.md): the manual
    route test record (`POST /api/technical/routes/{routeId}/revisions/{revisionId}/test-runs`) is retired with `410 Gone`
    (`ROUTE_TEST_MANUAL_RETIRED`); the robot drives the route instead. Recorded manual runs stay and keep counting.
  - Updates [ADR-0095](0095-poi-check-by-real-robot-run.md) §5: the server arrival threshold is 0.7 m (was 0.5 m), shared by
    the POI check and the route test; the heading stays recorded only (180°).
  - Uses the ADR-0090 purpose `ROUTE_TEST` already reserved in `CK_RobotCommands_Purpose` (schema v1.34 lets `GoTo` and
    `Cancel` carry it).

## Context

A route revision was PASS when Technical Staff typed a PASS with three ticks, a participating Staff account and photos. That
proves nothing the machine measured. Since ADR-0095 the POI itself is verified by the robot driving to it and the server
measuring the arrived pose, and every `GoTo ARRIVED` carries `arrivedPose`. A voting route (ADR-0065) still asked a person to
drive and record one full run; the earlier leg matrix (n(n-1)+1 legs) had already been dropped as impractical.

## Decisions

### 1. One run in the default order is the test

A route test run is the robot driving the revision's whole default order once:

| Leg | From → To | Target | Scored |
|---|---|---|---|
| 0 (approach) | `CURRENT` → `S` | the revision start pose `StartX/StartY/StartYaw` | no, but a deviation or failure here still fails the run (the robot did not reach S) |
| 1 | `S` → p1 | stop 1's saved pose (the pinned POI revision's x, y, yaw) | yes |
| i | p(i-1) → p(i) | stop i's saved pose | yes |
| n+1 | pn → `S` | the start pose | yes |

The robot returns to S whatever the end mode: a `POSE` route's end pose is S already (`ROUTE_END_POSE_NOT_START`), and a
`LAST_POI` route still ends its test at S so the robot is back where the next run or Tour starts.

**Why one run suffices.** The map was checked on the robot (deployment check, ADR-0066), every POI was reached by the robot
and confirmed (ADR-0095), and Nav2 plans each leg on that map by itself; the route adds only the order between points the
robot has already reached. A voting route (ADR-0065) therefore needs no leg matrix: what it adds is the order the Viewers
choose, and the legs actually driven in Tours are kept as evidence (§4). No cross runs, no photos, no ticks. The voting rule
of Tours itself (BR-31/BR-32) is unchanged.

### 2. Arrival is measured, not ticked

Each leg is one `GoTo` with `Purpose = 'ROUTE_TEST'`, no Tour and no `LegId`, exactly the shape of the POI check's `GoTo`
(ADR-0095 §7: `Cancel` by `targetCommandId`, delivered before `FleetCommands:Enabled` is asked, the same timeout and
`MAP_MISMATCH` rules). On `ARRIVED` the server compares `arrivedPose` with the leg target through the POI check's
`PoiArrivalEvaluator`:

- within `FleetCommands:ArrivalToleranceMeters` (0.7 m): the leg is `Arrived` and the next leg's `GoTo` is queued;
- beyond it: the leg is `Deviated` and the run `Failed` with `FailureCode = DEVIATED` and "Lệch x m (ngưỡng 0,70 m) …";
- wrong frame or map version, or no `arrivedPose`: `Failed` with `MAP_MISMATCH` / `MISSING_ARRIVED_POSE`;
- `FAILED`/`REJECTED`/`CANCELLED` from the robot: `Failed` (or `Cancelled`) with the robot's code;
- no result within `FleetCommands:LegResultTimeout`: `TimedOut`, and a delivered `GoTo` gets a `Cancel`.

Legs already arrived stay `Arrived`. After the last leg the run is `Passed` and the route's PASS is written (§3).

### 3. Table naming and the PASS record

`dbo.RouteTestRuns` already holds the route's PASS/FAIL records that Tours reserve against (`TourRobotReservations.RouteTestRunId`),
so it keeps that role and gains `VerificationMethod` (`NULL` = old manual record, `ROBOT_RUN`). The run by the robot gets its own
tables, named so they cannot be confused with it:

- `dbo.RouteRobotTestRuns` (status `Queued | Running | Passed | Failed | Cancelled | TimedOut`, and `Aborted` since v1.41 (§7), current leg, failure, the
  `RouteTestRunId` written on PASS; one open run per robot);
- `dbo.RouteRobotTestLegs` (one row per leg: nodes, target, its `RobotCommandId`, `Pending | Running | Arrived | Deviated | Failed`,
  arrived x/y and distance);
- `dbo.RobotLegEvidence` (§4).

On `Passed` the existing PASS writer (shared with the retired manual handler) appends one `RouteTestRuns` row: `ResultCode PASS`,
`VerificationMethod ROBOT_RUN`, `CheckedByUserId = ParticipatingStaffUserId` = the Technical Staff who started the run, the
robot's current PASS deployment check on the map, `MeasuredDurationSeconds` = elapsed time, the three observations true,
`EvidenceNote` "Robot … đi trọn tuyến theo thứ tự mặc định; lệch lớn nhất x m", no photo, `MeasurementBasis TOTAL_WITH_DWELL`
(so it does not enter the ADR-0048 rerun queue), and on a voting route the default order as the driven order. The robot's
readiness on the route (ADR-0066) is asked again first; without it the run fails instead of writing a PASS. A newest
`ROBOT_RUN` PASS is the PASS of a voting route without leg coverage; old manual runs keep the ADR-0065 rule.

### 4. Cumulative leg evidence

Every leg a real robot drives is kept in `dbo.RobotLegEvidence` (map version, `FromNode`, `ToNode`, distance, within the
threshold or not), from a route test run (route legs, not the approach) or a Tour (`GoTo Purpose TOUR` `ARRIVED` with an
`arrivedPose` on the Tour's map: from the stop of the Tour's previous arrival, S before the first, to this stop, or to S for
the end leg). Node encoding: `S`, `CURRENT` (approach only), otherwise the POI revision id. It only records; nothing reads it
to block a Tour. `GET /api/technical/route-revisions/{id}/leg-evidence` counts, per leg of a revision, how often robots drove it
on the same map version and how often within the threshold. `fleet_bridge` already attaches `arrivedPose` to every `GoTo`
`ARRIVED` (ADR-0095 §4), whatever the purpose; no robot change.

### 5. Start conditions (409)

`POST /api/technical/route-revisions/{id}/test-runs`, in this order: `ROUTE_NOT_SUBMITTED`; `ROUTE_ALREADY_PASSED` (a last
result FAIL, or none, may run); `POI_NOT_VERIFIED` when a pinned POI is not "Đã kiểm" (`errors.blockers` and the preview's
`unverifiedPois` name them); then the robot conditions shared with the POI check: `NO_READY_ROBOT` (no active robot ready on
the route's map by `RobotMapReadiness.EvaluateForRoute` that has loaded it), `NAV_OFF`, `ROBOT_HELD_FOR_TOUR` (in a Tour, held
after one, or reserved for a Tour whose hold overlaps the run), `ROBOT_BUSY` (scanning, an open command, an open POI check or
route test run). The POI check returns the same codes and messages from the same code.

### 6. When a route stops being PASS

- A new route revision that changes the order, the POIs or the start is another path (ADR-0023 addendum: the stop fingerprints
  and the start are part of it) and is `NOT_TESTED` until it is run.
- A POI the revision pins getting a revision with another navigation fingerprint (map, pose or camera preset) is the rule that
  sends the POI itself back to "chờ kiểm"; the same comparison makes the route `NOT_TESTED` with eligibility issue
  `POI_MOVED:{poiRevisionId}`, so no new Tour is created on it, and the route cannot be tested until Staff saves a revision on
  the new POI revision.

### 7. A light leg error fails the leg and the robot drives on (rule of 18/12/2026, schema v1.41)

This updates §2. A run now drives to the end and collects its errors; only a heavy error stops it.

| What the robot reports | Kind | Leg | Run |
|---|---|---|---|
| `ARRIVED` within 0.7 m | - | `Arrived` | next leg |
| `ARRIVED` beyond 0.7 m | light | `Deviated`, `DistanceErrorM`, `FailureCode = DEVIATED`, evidence `Within = false` | next leg, its target unchanged, from where the robot stands |
| `FAILED` with a Nav2 code (e.g. `NAV2_ABORTED`) | light | `Failed`, `FailureCode` = the robot's code | next leg |
| no result within `FleetCommands:LegResultTimeout` | heavy | `Failed` | `Aborted`, `AbortReason = TIMEOUT`; a delivered `GoTo` gets a `Cancel` |
| robot silent for 30 s on a delivered leg (in-memory last poll) or a new command stream (`STREAM_CHANGED`), or `LOCAL_LINK_LOSS` | heavy | `Failed` | `Aborted`, `DISCONNECTED` |
| Technical Staff presses Hủy | heavy | `Failed` (`CANCELLED_BY_STAFF`) | `Aborted`, `CANCELLED` |
| `FAILED`/`REJECTED` with an e-stop or safety code (contains `ESTOP`, `E_STOP`, `EMERGENCY` or `SAFETY`, e.g. `ESTOP_ENGAGED`) | heavy | `Failed` | `Aborted`, `ESTOP` |

After the last leg the run is `Passed` (and the route PASS is written, §3) only when every leg is `Arrived`; otherwise it is
`Failed` with `FailureCode = LEGS_FAILED` and "Tuyến chưa đạt · N điểm lỗi". The approach leg counts as a leg here: a robot
that reached S off the threshold drives on, but the run cannot pass. Two runs are never merged into a PASS; reruns are not
limited. A route that did not pass does not change the POIs' check state, and the threshold does not change.

Kept as before: a wrong frame or map version, a missing `arrivedPose` and a non-safety `REJECTED` still end the run `Failed`
at once, since the next leg would be measured on a wrong basis or the robot refuses the command itself.

Schema v1.41: `RouteRobotTestRuns.AbortReason` (`TIMEOUT | DISCONNECTED | CANCELLED | ESTOP`, `NULL` otherwise), status
`Aborted` (old `Cancelled`/`TimedOut` rows stay readable), `RouteRobotTestLegs.FailureCode`. The run view returns
`abortReason`, each leg's `failureCode`, and `failedStops` (the `Deviated` legs and the `Failed` legs the robot drove on from;
not the leg an `Aborted` run stopped on): `{ legIndex, poiRevisionId, proposalId, poiName, fromPoiName, reason, offsetM }`.
Every leg change is pushed as `RouteTestRunUpdated` to `TechnicalStaffHub`. Audit: `ROUTE_TEST_RUN_LEG_ARRIVED` /
`ROUTE_TEST_RUN_LEG_FAILED` per leg, `ROUTE_TEST_RUN_ABORTED` (or `ROUTE_TEST_RUN_CANCELLED` for Hủy) with the reason.

## Consequences

- **Positive:** a route PASS is a measured fact on the real robot; one run per revision instead of a person's form; the evidence
  of Tours accumulates per leg.
- **Negative:** a route cannot be tested without a robot ready on its map with Nav2 on; a run waits for the robot to take each
  next `GoTo` within `FleetCommands:AcceptWindowSeconds` after the previous arrival.
- **Not decided here:** using the evidence to warn or block; a separate end pose other than S.
