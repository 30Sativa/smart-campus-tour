# ADR-0065: Viewers vote for the next POI (Workflow C), replacing branch requests

- **Status:** Proposed 21/11/2026 by the group after the advisory board's review ("a fixed POI order feels like a
  pre-recorded video"). Needs the repository owner's acceptance and a real Workflow C run on the robot.
- **Related:** ADR-0005 (one leg at a time), ADR-0009 (Review 1 scope, branch part replaced here), ADR-0021 (Viewer
  push), ADR-0023 and its addendum (route test results), ADR-0042/0043 (commands, Tour runtime, D13 release),
  ADR-0061 (one stop per POI), BR-14 (branch requests, replaced here).
- **Supersedes:** the branch-request part of ADR-0009 and BR-14. `BranchRequests` and `TourAllowedBranches` remain in
  the schema as legacy tables with no runtime; nothing reads or writes them. The open question on the branch
  request cutoff is closed.

## Context

The robot still receives one leg at a time (ADR-0005) and `TourAdvance.GoAsync` already accepts any target. Only
`TourLegDispatch.NextTarget`/`After` pick the next stop by `StopOrder`. The Representative branch flow never had a
runtime. The group replaces it with a vote by the invited Viewers at each POI, decided by fixed server rules.

## Business rules

1. **Scope.** A route revision has the flag "Cho Viewer chọn điểm tiếp theo" (`ViewerChoosesNextStop`). When set:
   the route has 3–4 POIs; the first POI (`StopOrder` = 1) is fixed; every dwell is at least 30 s
   (`RouteRuleSettings.MinVoteDwellSeconds`); the end is `POSE` equal to the start pose ("Quay về điểm bắt đầu").
   A route without the flag runs exactly as before.
2. **Choice.** The candidates at each turn are the route's POIs not yet visited (arrived or skipped) and not locked.
   Each POI is visited exactly once; votes only change the order.
3. **Opening.** A ballot opens when the robot ARRIVES at a POI (a new stop visit) and at least 2 candidates remain.
   With exactly 1 candidate no ballot opens; that POI is next (`SINGLE_CANDIDATE`).
4. **Closing.** A ballot closes when the dwell ends (`DwellDeadlineAt`, whether auto-advance is on or off), when the
   Operator leaves early (Next), when the Tour is paused or ended early, or when the server restarts
   (`InterruptByRestart` clears the dwell deadline, so the ballot closes with the votes already stored).
5. **Votes.** Each active roster row (invitation row) has one vote per ballot; a shared-screen row also has one.
   A vote may be changed until the ballot closes. The vote belongs to the roster row, not to the browser session:
   reloading or re-issuing a code neither loses nor adds a vote. Votes of a revoked row are not counted.
6. **Decision.** The server decides by server time: the candidate with the most votes wins. A tie, including no votes
   at all, goes to the candidate with the smallest `StopOrder`. Reasons: `VOTE`, `TIE_DEFAULT`, `NO_VOTES`,
   `LOCKED_FALLBACK`, `SINGLE_CANDIDATE`.
7. **Moving on.** Auto-advance on: it goes to the decided POI. Auto-advance off: the robot waits and the Operator's
   Next goes to the decided POI. The Operator never picks or changes the destination.
8. **Locking a POI.** The Operator of the Tour locks or unlocks a not-yet-visited POI, always with a reason that every
   Viewer sees. Locking during a ballot removes the POI from it and clears the votes for it. If the decided POI is
   locked before the robot leaves, the decision is taken again over the open candidates by rule 6
   (`LOCKED_FALLBACK`). If only locked POIs remain, Next and auto-advance refuse (`ALL_REMAINING_STOPS_LOCKED`) and
   the robot waits: the Operator unlocks one, or uses Skip to drop all remaining POIs and go to the end. On a voting
   route Skip is allowed only in that case.
   - **The target of the current leg.** While its leg really runs (the GoTo is open or its result unknown, a Pause
     asked but not yet reported included; exactly when `RetryTourLegCommandHandler.CanRetry` is false) it cannot be
     locked (`STOP_LOCK_INVALID`). Once the leg has really stopped (PAUSED, or NEEDS_ASSISTANCE after
     FAILED/REJECTED/EXPIRED; `CanRetry` true) the Operator may lock it, with a reason as always. In the same
     transaction the visit the robot left (`Tour.CurrentStopVisitId`) decides again by rule 6 (`LOCKED_FALLBACK`,
     with a `NEXT_STOP_CHOSEN` event).
   - **Retry/Resume on a voting route** goes to that visit's decision: normally the old target; the re-chosen POI
     once the old target was locked; still the re-chosen POI if the old target is unlocked again (a decision taken
     stays). With no candidate left Retry is refused (`ALL_REMAINING_STOPS_LOCKED`) and Skip is allowed, since the
     old target is among the locked remaining POIs. A leg to the end, a route without the flag and the first leg from
     the start (the first POI cannot be locked) keep the old target.
9. **End.** After the last POI the robot returns to the end (= start). On arrival the Tour is COMPLETED and the robot
   is released as today (ADR-0043 D13).

Out of scope: the Representative branch flow, a separate "hold" button (turning auto-advance off already holds),
a Staff-to-Viewer channel (since revised by ADR-0070, Tour talk), letting Viewers skip a POI, pick a POI outside the route, or end the Tour.

## Route rules for every new save

- `EndMode` is `LAST_POI`, or `POSE` equal to the start pose. A `POSE` elsewhere is refused with 409
  `ROUTE_END_POSE_NOT_START`. Revisions already saved with a separate end pose stay readable and runnable and are not
  changed; only a new save must choose again.
- With the flag set, `SaveRouteRevision` returns 409 `ROUTE_VOTE_STOP_COUNT` (POIs outside 3–4),
  `ROUTE_VOTE_DWELL_TOO_SHORT` (a dwell under 30 s) or `ROUTE_VOTE_END_MUST_RETURN` (end not the start pose), each
  with a Vietnamese message. The minimum distance rule (`ROUTE_STOP_TOO_CLOSE`) compares every pair of POIs instead
  of only neighbours in `StopOrder`.
- The flag is part of `ConfigurationFingerprint` and of the shared-result path key: switching it changes the path and
  needs a new test run. It enters the fingerprint only when set, so routes without it keep their existing fingerprints.
- A missing or invalid `traversedStopIds` on a voting route is 409 `ROUTE_TEST_ORDER_INVALID`.

## Estimated duration

`TourSchedule.EstimatedDurationSeconds` stays the only formula. On a voting route it takes the longest of all valid
orders (first POI fixed, at most 3! = 6 orders, then the end). Route views, test runs, reservations, the quick Tour
preview and `TourTarget` all call it; the web never computes a second one.

## Test-run coverage

`RouteRunRequest.TraversedStopIds` (the revision stop ids in the order driven) is required on a voting route: it starts
with the first POI and names every POI exactly once. It is stored in `RouteTestRuns.TraversedStopIdsJson`. The legs to
cover are start → first POI, first POI → each other POI, every directed pair among the other POIs, and each POI other
than the first → end: 7 legs for 3 POIs, 13 for 4. The effective result of a voting route (still shared by saves with
the same path): the newest run is FAIL → `FAIL`; the PASS runs since the newest FAIL cover all legs → `PASS`;
otherwise `LEGS_INCOMPLETE`, which can neither create a Tour nor mark one READY. The view returns
`legCoverage { requiredCount, coveredCount, missingLegs[{ fromStopId, fromName, toStopId, toName }] }` (`fromStopId`
null for the start, `toStopId` null for the end).

## Runtime

- A pure `NextStopChooser` takes the stops, the visited set, the locked set and the votes and returns the winner,
  the reason and the counts. The visited set is read from `TourStopVisits`, never inferred from `StopOrder`, so it
  survives a restart. It replaces `NextTarget` on a voting route in Next, AutoAdvance and the first departure from
  `INITIALIZING` (always the first POI). Retry keeps its current target. With no POI left the target is the end.
- Closing the ballot and choosing the target happen in one transaction under the Tour root lock. A
  `NEXT_STOP_CHOSEN` TourEvent records the counts, the winner and the reason; `STOP_LOCKED` / `STOP_UNLOCKED` record
  locks. Auto-advance refused by locks writes `TOUR_AUTO_ADVANCE_BLOCKED` as today.
- With exactly one candidate at arrival the choice is stored at once as `SINGLE_CANDIDATE` (no ballot). If a visit
  opened no ballot and an unlock later adds candidates, the new choice is `LOCKED_FALLBACK`.
- The first POI cannot be locked, nor the target of a leg that really runs (rule 8). A caller who is not the Tour's
  Operator gets 403, as for Next and Skip.
- `TourVoting.RetryAsync` gives the Retry target: it stores the decision through `Settle` in Retry's transaction and
  only reads (`Preview`) for the Tour detail. A stopped leg's locked target is no longer `NEXT`; the re-chosen POI is,
  on the Student page and in `stopProgress`.
- The ballot closes by server time at `DwellDeadlineAt`; its stored close time is written when anything next acts on
  it (Next, a lock, a restart) and records the deadline if that has passed. End Early closes an open ballot without a
  choice; a restart closes it and stores the decision from the votes already cast. Pause needs a leg in progress, by
  which time the ballot is already closed.

## Schema v1.25 (Database First)

`smart-campus-tour-schema-v1.25.sql` and `patches/upgrade-v1.24-to-v1.25-viewer-vote.sql` (additive, rerunnable):

- `RouteRevisions.ViewerChoosesNextStop BIT NOT NULL` default 0.
- `RouteTestRuns.TraversedStopIdsJson NVARCHAR(1000) NULL`, `ISJSON` check.
- `TourStopVisits`: one row per POI a voting Tour visited or skipped. `Id` (= the Tour's `CurrentStopVisitId` for an
  arrival, a new id for a skip), `TourId`, `RouteRevisionStopId`, `Outcome` (`ARRIVED`/`SKIPPED`), `OccurredAt`,
  ballot columns `BallotClosesAt` (null when no ballot opened), `BallotClosedAt`, `ChosenRevisionStopId`,
  `ChosenReason`, `ChosenVoteCount`; unique `(TourId, RouteRevisionStopId)` (each POI once).
- `TourStopVotes`: `Id`, `TourId`, `StopVisitId` (FK `TourStopVisits`), `RosterRowId`, `RouteRevisionStopId` (null
  once cleared by a lock), `VotedAt`, `UpdatedAt`; unique `(StopVisitId, RosterRowId)`. Runtime updates the choice
  columns, never deletes.
- `TourStopLocks`: `Id`, `TourId`, `RouteRevisionStopId`, `Reason`, `LockedByUserId`, `LockedAt`, `UnlockedByUserId`,
  `UnlockedAt`, `UnlockReason`; filtered unique `(TourId, RouteRevisionStopId) WHERE UnlockedAt IS NULL`.

## API

- `POST /api/staff/routes/...revisions` input gains `viewerChoosesNextStop`; `RouteRevisionView` and summaries gain
  `viewerChoosesNextStop` and `legCoverage`; `VerificationStatus` may be `LEGS_INCOMPLETE`.
- `POST /api/technical/routes/{routeId}/revisions/{revisionId}/test-runs` gains `traversedStopIds`.
- `PUT /api/student/tours/{tourId}/vote` with `{ stopVisitId, stopId }` and the Viewer session (as Q&A). Accepted only
  while the Tour is RUNNING, observing at a POI, the visit is current, the ballot is open and before
  `DwellDeadlineAt`, for a valid candidate. Otherwise 409 `VOTE_CLOSED` or `VOTE_CANDIDATE_INVALID`. Returns the ballot.
- `GET /api/student/tours/{tourId}/view` gains `ballot` and per-stop progress. `StudentTourStop` gains `stopId` and
  `progress` (`VISITED`, `SKIPPED`, `CURRENT`, `NEXT`, `REMAINING`) and `lockReason`. `ballot`:
  `{ stopVisitId, open, closesAt, candidates[{ stopId, poiId, name, votes }], myVote, locked[{ stopId, name, reason }],
  decision{ stopId, name, reason, votes } | null }`. A null `ballot` means the route does not vote or no POI is current.
- `GET /api/staff/manage/tours/{id}` gains the same `ballot` plus `leadingStopId`, `nextTarget { kind (POI/END),
  stopId, name }` for the Next button label (also on routes without the flag, while the Tour is at the start or a
  POI), `stopProgress[{ stopId, order, progress, lockReason }]` and, on a voting route whose current leg has stopped,
  `retryTarget { kind, stopId, name }` for the Retry/Resume label (null when only locked POIs remain; then
  `allowedActions.retryLeg` is refused with `ALL_REMAINING_STOPS_LOCKED`).
- `RouteRevisionView.testRuns[]` gains `traversedStopIds`.
- `POST /api/staff/manage/tours/{id}/stops/{stopId}/lock` `{ reason }` and `.../unlock` `{ reason }`: only the
  Tour's Operator, Tour RUNNING, POI not yet visited; 409 `STOP_LOCK_INVALID` otherwise.
- Next and auto-advance on a voting route with only locked POIs left: 409 `ALL_REMAINING_STOPS_LOCKED`. Skip on a
  voting route while an unlocked POI remains: 409 `SKIP_NOT_ALLOWED`.
- Live updates use the existing paths (the Viewer page and the Staff page poll as today); no new transport.
- **Addendum 25/11/2026 (owner's request: Staff sees votes without delay).** Each committed vote is pushed on the
  existing `/hubs/operations` hub as `BallotUpdated` with the ballot (no `myVote`), `leadingStopId`, `votesCast`,
  `viewers { accepted, joined }` and `at`, sent at once and folded per Tour only while a send is in flight
  (`TourBallotBroadcaster`). The vote handler queues the signal and `TourBallotNotificationBehavior` hands it on only
  after the request committed. The Staff vote panel shows the turnout, each candidate's share and whether it is live.
  `GET /api/staff/manage/tours/{id}` gains `viewers` while a ballot shows. The Viewer page reads the ballot every 2 s
  while it is open (5 s otherwise); Viewers get no push channel.

## Consequences

- Tours become less predictable: the reservation uses the longest order, so a Tour can finish early, never late by
  route length.
- Four test runs are needed to cover a 4-POI voting route (two for 3 POIs); the web shows the missing legs.
- Camera head turning on the demo machine needs `FleetHead:Enabled` and `head_enabled` after ADR-0045 is accepted;
  that is configuration, not part of this change.

## Update 2026-11-28

### Context

Phiếu v1.12 §3.2.b/c and Report 3 BR-31–33 replace Representative branch requests (removed BR-14).
UC-VOTE-01/02 cover the Viewer ballot and Operator lock/unlock; the remaining route must already be tested.

### Decision

A viewer-choice route has at most four POIs, a fixed first POI, dwell at least 30 seconds, and returns to its start.
Main validates 3–4 POIs as the runnable implementation range.
Each active invited row has one changeable vote per open ballot; a shared-screen row also has one vote.
A ballot opens with at least two unvisited/unlocked candidates and closes by the dwell deadline or a permitted
early departure. Most votes wins; a tie or no votes follows Staff's default StopOrder.
Only the assigned Operator locks/unlocks a remaining POI with a reason; locking removes it and clears its votes.
A locked selected POI is reselected by the fixed rule. With only locked POIs the robot waits.
The Operator cannot choose an arbitrary replacement destination; Viewers cannot skip or add off-route POIs.
There is no V1 Representative branch-request/allowed-branch runtime.

### Rejected alternatives

- Representative requests and Staff picks a branch: conflicts with the adopted row-vote decision rule.
- Arbitrary Viewer destinations or skipping: escapes the pretested route and its reservation evidence.
- One vote per browser session: reissue/reconnect could multiply a row's vote.

### Consequences

The server fixes the result deterministically, but every possible permitted leg needs test coverage and the
reservation must cover the longest order. Locked remaining POIs can require Operator intervention.
Legacy branch tables and their SQL constraints remain for stored compatibility; no table deletion is authorized.

### Status / Notes

The Phiếu/Report 3 vote decision is adopted for V1 and implemented on main `1b586a70`; the initial Proposed
status is superseded by this update without rewriting its date or deciders. Physical Workflow C acceptance is separate.
**Supersedes the branch-request/allowed-branch decisions in ADR-0009 and the related operation assumptions
in ADR-0012/0018/0024**, only in that scope. It does not supersede their retained SQL, transaction or history rules.
Narration approval is ADR-0060/BR-36; short-notice Tour timing is ADR-0053/BR-34, not a branch feature.

The original "nothing reads or writes" wording is too broad: compatibility/usage protections in
`EfTourManagementRepository`, `EfRouteManagementRepository` and `EfPoiManagementRepository` still query branch
tables. There is no Representative branch-request runtime; retaining these protective reads is not branch authoring.


## Owner update 2026-12-02: use all selected route POIs

The owner requested removal of the separate four-POI voting cap. This supersedes the 3–4 implementation range above:
a voting route uses all selected route POIs, at least three and at most the existing route limit (`RouteRuleSettings.MaxStops`,
100). The first POI remains fixed, dwell is at least 30 seconds, the route returns to its start and every permitted directed
leg still needs PASS coverage before scheduling/READY. For n POIs the required leg count is n(n-1)+1 (21 for five).

Exact duration enumeration is retained through eight POIs. Larger routes use a conservative O(n²) travel upper bound:
the fixed start-to-first distance plus the smaller of the sums of each vertex's longest permitted incoming or outgoing
edge. Every valid path is bounded by each sum. This can overestimate the longest order but avoids factorial request
work and does not under-reserve the distance estimate. Fixed routes and existing 3/4-POI estimates keep their calculation.

The existing 1000-character test-order column stores GUID arrays when they fit; longer orders use a compact object
`{ "stopOrders": [...] }` resolved against that test run's own immutable revision. API responses still expose stop GUIDs
and names; both formats are read. No schema change is required. Physical Workflow C acceptance remains separate.

## Update 2026-12-08: Viewer Digital Twin

ADR-0091 (accepted by the owner 08/12/2026, implemented) lets Viewers see the robot on a 3D Digital Twin and vote by
tapping a POI there, then pressing "Bầu điểm này" on its card. It uses this ADR's ballot, vote endpoint and refusals
unchanged; the Twin and the ballot buttons read one shared ballot source. The leg-coverage rule is kept as is: a voting
route stays `LEGS_INCOMPLETE` until PASS runs cover every permitted leg, so every remaining POI of a running voting Tour
is reachable and the Twin has no "Chưa tới được" state.

## Addendum 2026-12-10: one run is enough

Covering every permitted leg (n(n-1)+1 legs, 91 for 10 POIs, hundreds of runs in practice) is withdrawn. A voting route
passes when one PASS run since the newest FAIL records a valid driven order (first POI first, every POI once). The path
between two POIs is Nav2's own planning, not something to prove pair by pair. `RequiredLegs(n)` is now the n+1 legs of one
run, `legCoverage` keeps its shape, and `LEGS_INCOMPLETE` now only means "no PASS run with a valid order yet". The sentences
above that require full leg coverage are superseded.
