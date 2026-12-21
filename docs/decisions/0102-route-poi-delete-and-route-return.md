# ADR-0102: Delete a route or POI nothing uses; Technical Staff return a route to Staff

- **Status:** Implemented 16/12/2026 at the owner's request (prompt "route-poi-delete-and-return"), pending owner acceptance
- **Date:** 2026-12-16
- **Updates:** [ADR-0051](0051-staff-discard-never-passed-poi.md) / [ADR-0062](0062-poi-discard-in-no-route-and-retirement.md) (the web "Xóa POI" now deletes for
  good instead of hiding; the discard endpoint stays for old clients), [ADR-0098](0098-route-test-by-real-robot-run.md)
  (a returned revision is not run), [ADR-0034](0034-tour-from-tested-route-revision.md) (a returned revision takes no Tour).
  Schema v1.39.

## Context

The owner asked for the same rule the map area got in ADR-0097: "chưa có Tour thì xóa được, có Tour thì chỉ ngừng sử
dụng". A route revision waiting for its test run can also be wrong in a way only Technical Staff see on site; it needs a
way back to Staff with a reason, the way a POI reads "Không đạt · chờ Staff". No "từ chối vĩnh viễn": only return.

## Decision

1. **Delete a route:** `DELETE /api/technical/routes/{routeId}` (Staff or Technical Staff). Under the route row lock,
   allowed only while no Tour in any state (CANCELLED and COMPLETED included) names the route or one of its revisions.
   It deletes, in the caller's transaction, the revisions, stops, submissions, returns, manual test records
   (`RouteTestRuns`), robot test runs with their legs and the `RobotLegEvidence` of those runs, legacy stops and the
   route. A route that passed is deleted the same way. Robot commands are kept. Otherwise 409 `ROUTE_HAS_TOURS`, message
   and `errors.blockers` naming up to three Tours (`TOUR`) and how many more (`MORE_TOURS`). Audit `ROUTE_DELETED` with
   the route name and the numbers of revisions, test records and robot runs deleted.
2. **Delete a POI:** `DELETE /api/staff/poi-proposals/{id}` (Staff). Allowed only while no `RouteRevisionStops` row of
   any route, retired routes included, stops at a revision (or a narration) of the POI. Deletes its revisions,
   submissions, verification records, robot check runs, import receipts and narration revisions with their receipts.
   Otherwise 409 `POI_IN_ROUTE` naming the routes (`ROUTE`). Audit `POI_PROPOSAL_DELETED` with the name and counts.
3. **DTOs:** the route view (`GET /api/routes`, `/api/routes/{id}/revisions`) adds `canDelete`, `deleteBlockedBy`
   (up to three Tour names) and `deleteBlockedMore`; the POI view adds `canDelete` and `deleteBlockedBy` (route names).
4. **Return a route:** `POST /api/technical/route-revisions/{revisionId}/return` `{ reason }` (Technical Staff), reason
   at least 10 characters after trimming (400 otherwise). Allowed only on the current submitted revision, not PASS, not
   already returned, with no robot test run Queued/Running on it: 409 `ROUTE_NOT_SUBMITTED`, `ROUTE_ALREADY_PASSED`
   (retire or delete instead), `ROUTE_RETURNED`, `ROUTE_TEST_RUN_OPEN`, `STALE_ROUTE_REVISION`. Writes one
   `dbo.RouteRevisionReturns` row (`ReturnedByUserId`, `ReturnedAt`, `ReturnReason`), audit `ROUTE_REVISION_RETURNED`.
   The revision then reads `verificationStatus = RETURNED` with `returnReason`/`returnedBy` on the view and in the
   history; the run preview and start refuse with `ROUTE_RETURNED`; Tour create refuses with 409 `ROUTE_RETURNED`; the
   Technical queue leaves it out. Staff save a new revision as before and submit it; it waits for its run normally. The
   returned revision stays as history.
5. **Least privilege:** the runtime role gets no `DELETE` on any route or POI table (the `DENY UPDATE, DELETE` on the
   route revision tables stays). Deleting goes only through two procedures owned by `dbo`, `dbo.DeleteVersionedRoute`
   and `dbo.DeletePoiProposal`, which check the rule again (THROW 51392 / 51393, translated to the same 409) and delete
   through ownership chaining; the role gets `EXECUTE` on them and `SELECT, INSERT` on `RouteRevisionReturns`.

## Consequences

- Deleting removes test evidence for good; the audit row keeps what was deleted.
- The web: Staff route page "Xóa tuyến" and Staff POI card "Xóa POI" appear only when `canDelete` and need one
  confirmation (since 2026-12-21; the exact name was typed before); otherwise one line names what keeps it ("Đã dùng trong Tour …/tuyến …, chỉ ngừng sử dụng được"). Technical
  route page: "Trả lại Staff" beside "Chạy thử tuyến" (reason dialog), label "Bị trả lại · chờ Staff" with the reason,
  run button off, and a "Bị trả lại" figure/filter. Staff route page: "Bị trả lại", the reason and "Sửa và gửi lại".
