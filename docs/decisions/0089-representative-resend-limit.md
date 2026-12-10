# ADR-0089: Representative resend limit and "Nhờ Staff gửi lại"

- **Status:** Decided 07/12/2026 by the owner ("Có, làm như đề xuất" to: 3 resends per invitation in 24 hours, then
  ask Staff; Staff unlimited; enforced by the backend). Implemented in backend and web with no schema change.
- **Related:** ADR-0015 (invitation email), ADR-0083 (only Staff revokes or reissues), ADR-0086 (reissue request),
  `docs/architecture.md` §3.2.3, `backend/docs/invitations-resend.md`.

## Context

The owning Representative may press "Gửi lại email" for an invitation as often as the one-minute cooldown allows,
about 60 emails an hour to one recipient. That annoys the recipient, spends the Resend quota, and spam reports hurt
the sending domain that every group's invitations share. Staff remain the place to handle a real delivery problem.

## Decision

1. **Limit.** The owning Representative may resend one invitation at most **3 times in any rolling 24 hours**. A
   resend counts when its `INVITATION_RESEND` audit row has the Representative as actor; the first issue, a Staff
   resend, and the email sent by a reissue or an accepted email change do not count. The one-minute cooldown stays.
   A fourth resend gets 409 `RESEND_LIMIT_REACHED`, checked in the backend, not only by hiding the button. Staff are
   not limited.
2. **Ask Staff.** Once the limit is reached, the Representative may ask Staff to resend:
   `POST api/registrations/{id}/invitations/{invitationId}/resend-request` with `requestId` and
   `expectedRowVersion`. Allowed only while the invitation can be sent (`InvitationPolicy.CanSend`), the limit is
   reached and no resend request is pending (409 `RESEND_REQUEST_NOT_ALLOWED` / `RESEND_REQUEST_PENDING`). Staff get
   403; they resend directly.
3. A request is the audit row `INVITATION_RESEND_REQUESTED` (EntityId = invitation, CorrelationId = `requestId`,
   ResultCode `PENDING`, data `{accessVersion}`). The answer is `INVITATION_RESEND_REQUEST_DECIDED` on the same
   invitation: `ACCEPTED` (Staff resent), `REJECTED` (data `{reason}`) or `WITHDRAWN` (the Representative resent
   after their 24 hours freed up). The newest of the two rows says the state, as in ADR-0086.
4. **Approve** is the existing Staff `/resend`: when a request is pending, the same commit appends `ACCEPTED`.
5. **Reject** is `POST .../{invitationId}/resend-request/reject` (Staff only) with `requestId`,
   `expectedRowVersion` and a reason from `ALREADY_SENT`, `STAFF_WILL_CONTACT`, `OTHER`. No free text.
6. A pending request whose `accessVersion` no longer matches (the code was reissued, which sends a new email) is
   `RESOLVED` and no longer pending.
7. `GET .../invitations` adds per item `resendRequest {state, requestedAt, decidedAt, rejectReason}` (null when never
   requested), `resendsLeft` and `resendLimitResetAt` (Representative only, null for Staff), `canRequestResend`
   (Representative only) and `canRejectResendRequest` (Staff only). `canSend` is false for the Representative once
   the limit is reached. `GET api/staff/manage/invitation-resend-requests` lists pending requests for the Staff bell.
8. `GET api/representative/notifications` adds `INVITATION_RESEND_REQUEST_DECIDED` (ACCEPTED/REJECTED, with the
   fixed reject reason).

## Rejected alternatives

- **A cap per registration as well (e.g. 20 a day).** A registration has at most 10 rows, so 3 per row already
  bounds it at 30; left out until it is needed.
- **Block the Representative entirely after the limit.** Leaves no way to get a lost email resent without a phone
  call; the request keeps it on record, like ADR-0086.
- **A new table.** `AuditLogs` already models request/decision pairs (ADR-0086).

## Consequences

- One recipient gets at most 3 Representative resends a day; more needs a Staff decision.
- A request does not expire: it stays pending until Staff decide, the Representative resends after the window, or
  the code changes.
