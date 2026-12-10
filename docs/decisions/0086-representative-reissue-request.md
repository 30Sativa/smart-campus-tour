# ADR-0086: A Representative requests a new code, Staff approves it

- **Status:** Decided 05/12/2026 by the owner ("cho hiện nút đó để là nút yêu cầu staff cấp lại mã mới sau đó staff
  duyệt để cấp mã mới chứ không tự cho người đại diện tự cấp lại được"; storage "Dùng AuditLogs", reason "Chọn từ
  danh sách"). Implemented in backend and web with no schema change.
- **Related:** ADR-0083 (only Staff revokes or reissues), ADR-0010, ADR-0015, `docs/architecture.md` §3.2.3,
  `backend/docs/invitations-resend.md`.

## Context

ADR-0083 made reissue Staff only and told the Representative to call or message Staff when a code leaks or stops
working. Staff then have no record of who asked, why, or whether the request was handled, and the Representative
cannot see an answer. ADR-0083 rejected a request queue because it would need schema; the append-only `AuditLogs`
table already carries the same kind of request/result pair for invitation email (`EMAIL_SEND_REQUESTED/_RESULT`).

## Decision

1. The owning Representative may **request** a new code for one invitation:
   `POST api/registrations/{id}/invitations/{invitationId}/reissue-request` with `requestId`, `expectedRowVersion`
   and a `reason` from a fixed list: `CODE_LEAKED`, `DEVICE_CONFLICT`, `CODE_NOT_WORKING`, `OTHER`. No free text, so
   no personal data reaches the audit row. The request is allowed only while Staff could reissue
   (`InvitationPolicy.CanReissue`) and no request for that invitation is pending. Staff get 403 on this path; they
   reissue directly.
2. A request is the audit row `INVITATION_REISSUE_REQUESTED` (EntityId = invitation, CorrelationId = `requestId`,
   ResultCode `PENDING`, data `{reason, accessVersion}`). The decision is a later row
   `INVITATION_REISSUE_REQUEST_DECIDED` on the same invitation with ResultCode `ACCEPTED` or `REJECTED`
   (data `{reason}` for a rejection). The newest of the two rows for an invitation says its state.
3. **Approve** is the existing Staff `/reissue`: when a request is pending, the same commit appends the `ACCEPTED`
   decision. The Representative still never changes a code.
4. **Reject** is `POST .../{invitationId}/reissue-request/reject` (Staff only) with `requestId`,
   `expectedRowVersion` and a reason from `CODE_STILL_VALID`, `STAFF_WILL_CONTACT`, `OTHER`. Code and sessions are
   unchanged.
5. A pending request whose `accessVersion` no longer matches the invitation (the code changed another way, such as an
   accepted email change) is reported `RESOLVED` and is no longer pending.
6. `GET .../invitations` adds per item `reissueRequest {state, reason, requestedAt, decidedAt, rejectReason}` (null
   when never requested), `canRequestReissue` (Representative only) and `canRejectReissueRequest` (Staff only).
   `GET api/staff/manage/invitation-reissue-requests` lists every pending request for the Staff work queue.
7. The Representative panel shows "Yêu cầu cấp mã mới" with the reason list and the request's state; Staff see the
   request beside the row with "Duyệt và cấp mã mới" and "Từ chối", and in the Staff home work queue.

## Rejected alternatives

- **A new table for requests.** Needs an ADR'd schema change, SQL patch and re-scaffold for a low-volume, append-only
  record that `AuditLogs` already models.
- **Free-text reason.** Could carry emails or names into the audit log, which must not hold personal data.
- **Let the Representative reissue again.** Reverses ADR-0083.

## Consequences

- Staff see who asked and why, and the Representative sees the answer, without a phone call.
- A request does not expire by itself: it stays pending until Staff decide, the code changes, or the Tour no longer
  allows reissue (then the queue reports it as not reviewable).

## Status

Supersedes ADR-0083's rejected alternative "Let a Representative request a reissue for Staff to approve". ADR-0083
otherwise stands. Backend: `ReissueRequestCommand`, `ManageInvitationCommand`, `GetInvitationsQuery`,
`GetReissueRequestsQuery`; web: `InvitationPanel`, Staff `WorkQueue`.
