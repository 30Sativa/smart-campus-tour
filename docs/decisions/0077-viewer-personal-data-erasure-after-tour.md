# ADR-0077: Erase viewer personal data 30 days after the Tour

- **Status:** Proposed 30/11/2026 by the repository owner's request (Phiếu v1.14, Report 3 FR-40d / NS-07, Must; SRS
  BR-20 / NFR-PRIV-01). Implemented in backend; no schema change. Needs the owner's acceptance.
- **Implements:** the retention part of ADR-0011 ("xóa hoặc khử định danh bản sao vận hành", period now fixed by
  configuration).
- **Related:** ADR-0071 (engagement report must keep its numbers), ADR-0015 / ADR-0010 (invitation codes), ADR-0048
  (the RosterExpiryWorker pattern), `docs/architecture.md` §3.2.

## Context

Report 3: 30 days after a Tour the system deletes the personal fields (name, email, class) of the rows of that Tour,
keeping row ids, states and counts so the engagement report (WF-E, ADR-0071) stays correct. No job did this.

Where viewer personal data lives (reviewed in this change):

| Table / column | Holds | Erasure |
|---|---|---|
| `RosterRows.DisplayName` (NOT NULL) | person's or room's name | fixed `Đã xoá dữ liệu cá nhân` |
| `RosterRows.Email` (NOT NULL) | invitation address | fixed `erased@erased.invalid` |
| `RosterRows.ClassName` | class | NULL |
| `RosterRows.ReviewReason` | Staff free text, may name the viewer | NULL |
| `RosterEmailChangeRequests.CurrentEmail` / `ProposedEmail` (NOT NULL, CHECK different) | addresses | fixed `erased-current@erased.invalid` / `erased-proposed@erased.invalid` |
| `RosterEmailChangeRequests.ReviewReason` | Staff free text | NULL |
| `GroupRegistrations.RejectionReason` | may copy a row's reason | NULL |
| `Invitations.AccessCodeProtected` (NOT NULL) | the access code, decryptable for resend | empty bytes; `RevokedAt` set if unset |
| `BrowserSessions` | token hashes, times, no IP or user agent | open sessions closed (`INVITATION_REVOKED`) |
| `Invitations.AccessCodeHash`, `BrowserSessions.*Hash` | hashes of random secrets | kept (unique, not personal) |
| `TourStopVotes` | row id and stop only | kept |
| `AuditLogs.DataJson`, `TourEvents.DataJson` | no writer stores a name, email, class or code (each writer checked) | kept |
| Email queue | `AuditLogs` rows carrying ids and `accessVersion` only; the worker reads the address from `RosterRows` at send time | kept; a late send reaches only the `.invalid` address |
| Student questions, Operator talk (ADR-0070) | in memory only, never in SQL | not applicable |

Not viewer rows, so kept: the School Representative's account and the registration's `ContactName`, `ContactEmail`,
`SchoolName`, `GroupName`. Staff free text that is not about a row (`Tours.EndReason`, `TourEvents.ReasonNote`,
`TourStopLocks.Reason`) is kept as well.

## Decision

1. **Which Tours.** `COMPLETED` or `CANCELLED` (End Early is `CANCELLED` with `StartedAt`) with at least one
   registration, whose `EndedAt` (or `ScheduledStartAt` for a cancelled Tour without `EndedAt`) is at least
   `Tours:PersonalDataRetentionDays` ago. Default **30**, between 1 and 3650 (startup fails otherwise).
2. **What.** The table above: fixed neutral values, the same for every row, in NOT NULL columns; NULL in nullable free
   text; no row is deleted, and ids, `RowType`, `ParticipationState`, `IsActive`, `RegistrationId` and the
   row → invitation → session chain stay, so ADR-0071's counts are unchanged.
3. **Access code unusable.** The invitation is revoked (if not yet), its open sessions are closed and its protected
   code emptied, so the code neither admits anyone nor can be resent.
4. **Worker.** `PersonalDataRetentionWorker` (Api, hosted beside `RosterExpiryWorker`) runs at start and then every
   hour: `ListToursDueForPersonalDataErasureQuery` (at most 50 Tours per run, oldest first), then one
   `ErasePersonalDataCommand(tourId)` per Tour, each in its own Tour-mutation transaction under the Tour root lock.
   A failure is logged with the error type only and retried next run.
5. **Idempotent, one audit row with counts.** The command writes one `AuditLogs` row `PERSONAL_DATA_ERASED` (Tour,
   no actor, `ResultCode` `SYSTEM`, `DataJson {retentionDays, registrations, rows, emailChanges, invitations,
   sessionsClosed}`). That row is also the mark: a Tour that has it is no longer listed, and the command returns 0
   without writing. Running it twice leaves the same data and one audit row.
6. **No schema change.**

## Rejected alternatives

- **Delete the rows.** It breaks the engagement report, the vote and session history and their foreign keys.
- **NULL the NOT NULL columns.** Needs a schema change; fixed values are as unreadable.
- **Per-row placeholders (e.g. `erased-{rowId}@…`).** Not needed: no unique index or CHECK on the row columns, and
  identical values say nothing about the row.
- **A marker column on Tours.** Needs a schema change; the audit row already records the erasure.

## Consequences

- A Tour's roster, registration review and invitation screens show "Đã xoá dữ liệu cá nhân" for its rows after the
  period; resend and reissue are impossible for it.
- Backups and database copies made before the erasure still hold the data; their retention is an operational matter.
- The Representative contact fields of a registration are not erased; whether they fall under NS-07 is for the owner
  to decide.
- Not verified here: the worker on the deployed host (only the command and query are tested, against SQL Server).
