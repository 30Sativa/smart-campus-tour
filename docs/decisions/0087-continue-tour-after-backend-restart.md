# ADR-0087: Continue a Tour after a backend restart from the leg result the robot reported

- **Status:** Proposed 05/12/2026 (branch `feature/claude/tour-resume-after-restart`, not pushed, not deployed). It changes
  Tour behaviour, so it needs the team's review and the owner's acceptance before merge.
- **Amends:** ADR-0042 §3, row "Backend restart" (nothing continues automatically, unchanged; the Operator may now act on
  a stored result), and `docs/architecture.md` §3.2, row "Backend restart". ADR-0043's Retry rule gains one reason.
- **Related:** ADR-0049 addendum of 14/11/2026 (only a new leg clears a `BOOT` or `PERMIT_LOST` latch), ADR-0059 (Resume is
  Retry; Skip), ADR-0065 (ballot on arrival), ADR-0071 (`STOP_ARRIVED`).
- **Schema:** none.

## Context

On 05/12/2026 around 21:16 the backend on EC2 stopped and started again within about 6 s (probably a deploy; main had
merge #612 that day) while the Tour "test map trường" on `amr_05` was driving to POI A2. Restart recovery did what
ADR-0042 §3 says: the Tour became `NEEDS_ASSISTANCE` (`BackendRestarted`) and the delivered GoTo was left to its
result. The robot kept its goal and reported `ARRIVED` at 21:17:26. The result was recorded but, by design, did not move
the Tour. Retry did not accept `BackendRestarted` and Next needs a NORMAL Tour, so the console said "Cần hỗ trợ: Máy chủ
vừa khởi động lại" and offered only End Early while the group stood at A2 with the robot.

The same dead end follows any restart during a Tour: at a POI (`OBSERVING`), at the start (`INITIALIZING`), with a
PENDING GoTo the recovery itself withdrew (`EXPIRED`, provably never received), or with a delivered leg that later ends
FAILED, CANCELLED or REJECTED. Only an UNKNOWN or RECONCILED leg really lacks the evidence to go on.

ADR-0042 §3 forbids automatic continuation and blind replay. It did not decide that the Operator may not use a robot
result the backend has stored.

## Decision

1. Restart recovery is unchanged: RUNNING → `NEEDS_ASSISTANCE` (`BackendRestarted`, an existing reason kept), PENDING GoTo
   → EXPIRED `BACKEND_RESTARTED`, delivered commands wait for their result or the sweeper, no dwell timer, open ballot closed.
2. While the reason is `BackendRestarted`, the stored state of the current leg's GoTo decides what the Operator may do:

   | Current leg | Operator action | Effect |
   |---|---|---|
   | none, `INITIALIZING` | **Continue** | NORMAL at the start. The departure still needs its four on-site confirmations and movement checks. |
   | ARRIVED, `OBSERVING` (applied before the restart) | **Continue** | NORMAL at the POI. The dwell timer is not restored; Next and Skip as usual. |
   | ARRIVED, `NAVIGATING` / `RETURNING_TO_END` (reported after the restart) | **Continue** | The arrival is applied now, as the result would have applied it: the POI visit opens (`STOP_ARRIVED`, dwell from now, ballot on a voting route), or the end leg completes the Tour and releases the robot. |
   | FAILED, CANCELLED, REJECTED, or EXPIRED never delivered | **Retry leg** / Skip (existing) | A new leg (new `legId`) to the same target after the movement checks, as for `NavigationFailed` / `CommandRejected` / `CommandExpired`. |
   | DELIVERED, ACCEPTED | none yet | Wait for the robot's result or the sweeper. |
   | UNKNOWN | Reconcile (existing) | Unchanged. A late valid TERMINAL from the delivering stream turns it into one of the rows above. |
   | RECONCILED | End Early only | Unchanged; the robot needs inspection. |

3. Continue is `POST /api/staff/manage/tours/{id}/continue-after-restart`, body `{requestId, expectedRowVersion}`, for the
   Tour's Operator only. It sends no command and runs no movement check. It records `TOUR_CONTINUED_AFTER_RESTART`
   (actor, leg, command id, command state) and an audit receipt; a refused state is `TOUR_CONTINUE_NOT_ALLOWED` (409).
   GET Tour adds `allowedActions.continueAfterRestart`.
4. Nothing continues without a press. Automatic departure stays off after a restart (in memory, ADR-0059). A late result
   still never advances the Tour by itself (ADR-0042 §3); it only makes Continue or Retry available.
5. The rule is limited to `BackendRestarted`. `CommandUnknown` with a late result, and `NavigationFailed` with an
   unrequested CANCELLED, keep their current behaviour.

Safety constraints kept:

- **No blind command.** Continue creates no command. Movement only comes from Next, Retry, Skip or the departure, each a new
  leg with a new `commandId` after the movement checks (telemetry ≤ 2 s, localized, motionReady, executionIdle, map,
  Operator console).
- **One goal owner.** Every state that allows Continue or Retry is closed, so the robot holds no open GoTo;
  `UX_RobotCommands_OneOpenGoTo` and the UNKNOWN block are unchanged.
- **Latches.** A backend restart does not clear anything on the robot. If the permit expired while Nav2 drove, the robot
  is `LATCHED:PERMIT_LOST` and its leg ends FAILED; only the Operator's Retry (a new leg) clears it, as in the ADR-0049
  addendum. `LATCHED:ESTOP` still fails `motionReady` and needs a person on the robot.
- **What ARRIVED proves.** It is Nav2's success, reported by the bridge from the stream that received the GoTo. It does not
  prove nobody moved the robot since, so the dialog asks the Operator to confirm on site, as for any arrival.

## Rejected alternatives

- **Apply late results by themselves when the reason is `BackendRestarted`.** The Tour would resume with nobody looking,
  against ADR-0042 §3 and the request that nothing continues without a person; the Operator may already be handling it.
- **Do not interrupt Tours on restart.** The restart loses the dwell timer, automatic departure, head mode and console
  presence; the Operator has to look before anything moves.
- **Use Retry for an ARRIVED leg.** It sends the robot to the place it already reached, and on the end leg a pointless move.
- **Reconcile an ARRIVED leg.** Reconcile is for an unknown outcome; it marks the robot for inspection and leaves only End
  Early, which is the dead end this ADR removes.

## Consequences

- No schema change. One new endpoint and one optional field in GET Tour. An older web ignores the field; a newer web
  against an older backend sees no field and keeps End Early only. Deploy the backend first.
- The Live Operations console shows "Tiếp tục từ trạng thái robot" for the Continue rows, Retry and Skip for an ended leg,
  and "wait for the robot's result" while a delivered leg is still open after a restart.
- Not covered here: the Tour engagement timeline does not list `TOUR_CONTINUED_AFTER_RESTART` yet, and the evidence
  snapshot `docs/api/openapi.v1.json` was not regenerated.

## Status / Notes

Implemented on the branch: domain rules `Tour.CanContinueAfterRestart` / `HasArrivalToApply` and the extra Retry reason
in `Tour.Behavior.cs`, the shared arrival step `TourLegArrival` (also used by the result handler), the
`ContinueTourAfterRestart` command, GET Tour gate, controller and API description, web console. SQL integration tests
cover the incident (late ARRIVED, Continue at the POI, no new command) and Retry of a GoTo the restart withdrew. Nothing
was compiled or run on the machine that wrote it (no .NET SDK or Node.js): `scripts/verify backend` and `scripts/verify web`
must pass in CI or on a developer machine before review. Not deployed.
