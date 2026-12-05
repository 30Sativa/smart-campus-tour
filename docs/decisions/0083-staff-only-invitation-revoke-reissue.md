# ADR-0083: Only Staff revokes or reissues an invitation code

- **Status:** Decided 05/12/2026 by the owner ("chỉ để staff thu hồi và cấp mã mới thôi và chỉ cho gửi lại mail").
  Implemented in backend and web with no schema change.
- **Superseded in part:** ADR-0086 (05/12/2026) lets the Representative *request* a new code for Staff to approve,
  replacing the rejected alternative below; only Staff still revoke or reissue.
- **Related:** ADR-0010 (invitation support actions), ADR-0020 (SRS v0.2, Representative acts on own rows),
  `docs/architecture.md` §3.2.3, `backend/docs/invitations-resend.md`.

## Context

ADR-0010 and ADR-0020 let the owning Representative resend, reissue and revoke the invitation codes of their own
registration. Reissue and revoke end a viewer's live session and invalidate the code. After Staff has approved a
group, a Representative could therefore cut any invited student or shared room out of a Tour on their own, with no
review, which the owner judged too much power for a role that should only help viewers get in.

## Decision

1. A Representative (`api/registrations/{id}/invitations`) keeps **issue** (fill missing codes for accepted rows)
   and **resend** (same code, same session).
2. **Reissue** and **revoke** are Staff only. On the Representative path the backend returns 403 after the ownership
   check, so another Representative still gets 404. `GET` returns `canReissue` and `canRevoke` false for a
   Representative; Staff reads are unchanged.
3. The Representative invitation panel shows only resend per row, no "Cấp mã mới" hint on a disconnected viewer, and
   a line telling the Representative to contact Staff when a code leaks or a viewer must be blocked.
4. Codes still close as before when the Representative removes a row (roster replace or resubmit) or cancels the
   registration; those are registration changes, not support actions.

## Rejected alternatives

- **Keep the actions behind a confirm dialog.** Still lets the Representative end a student's session alone.
- **Let a Representative request a reissue for Staff to approve.** Adds a queue and schema for a rare case; a call or
  message to Staff covers it.

## Consequences

- A leaked code or a blocked viewer needs a Staff action; Staff use the existing registration console.
- The public API keeps its routes; only the Representative's permission on two of them changes (403).

## Status

Supersedes ADR-0010 and ADR-0020 only on who may reissue and revoke. Backend: `ManageInvitationCommand` and
`GetInvitationsQuery`, covered by `InvitationEndpointTests`. Web: `InvitationPanel` representative variant, covered by
`invitations.test.tsx`.
