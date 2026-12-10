# Representative registration submission slice

This integrates `backend/` and `web/`. The live contract is recorded in
`docs/architecture.md` Section 3.2.1; requirements remain the business authority.
The schema is v1.1, unchanged by this feature.

## Implemented

The Representative workspace uses a compact three-destination header: overview,
Tour catalog and owned registrations. Since 30/11/2026 the overview is an
agenda: "Cần bạn xử lý" lists refusals the Representative can still fix and
approved visits starting within a day (review expiry and closed Tours are never
offered), "Lịch tham quan của trường" lists open registrations still ahead or
running with recently ended ones below, and a side column holds the next visit
with a three-step progress track (sent, review, visit day) plus open Tours with
their registration deadline. Every value comes from the existing owned
registration and Tour queries; a pending review is counted, never as a task.
Phones stack the columns. The registration list and detail share a
workspace; selection, filters, pagination and detail tab survive in the URL.

The bell (`features/representative/RepBell.tsx`) merges registration news with
Staff decisions from `GET /api/representative/notifications` (polled every 20 s,
`rep-staff-notices.ts`): new-code request approved or rejected (with the listed
reason), code reissued or revoked by Staff, email change accepted or rejected. Each
links to the registration. "Đánh dấu đã đọc" and "Xóa đã đọc" are kept per account
on this browser (`rep-notices-read:<userId>` and `:cleared`); an action the screen
does not know is left out.

Phone layouts offer a registration chooser and labelled table values. Account
contact values come from owned records. Contact, account and password forms
have separate profile tabs; self-service account APIs retain their existing behavior.

The catalog can switch between cards and a list without losing search or pagination.
Registration forms keep the three steps and Tour context together. Route/tab
entries, button states and dialogs use short motion with a reduced-motion fallback.
Successful create/update/resubmit responses open one centred result popup;
dismissal consumes its navigation state. Failed and uncertain responses stay in
the form and never show success. This user-requested registration popup replaces
the former create-success banner and does not claim approval or email delivery.

- One registration per Representative/Tour. Opening a Tour checks existing
  ownership before offering a new registration; failed lookups block creation.
- Three steps: school/contact, invitation rows, then review and consent.
  Sending from the review step opens the personal-data rules popup
  (`PrivacyConsentDialog`: legal references, including the personal-data
  provisions of Luật Tiếp cận thông tin 01/2026/QH16, data collected, purpose, the
  (`PrivacyConsentDialog`: legal references, data collected, purpose, the
  Representative's commitment to student/parent consent and accurate data,
  data-subject rights, retention). The send button inside the popup stays
  disabled until the Representative ticks "đã đọc và đồng ý"; the rules can also
  be opened ahead from the review step. Editing the draft clears the agreement.
  The agreement is browser-only for that send and is not stored by the backend.
  The wording is a draft reference text that still needs review by someone with
  legal expertise and the project owner's approval before release.
  XLSX/CSV requires LoaiDong, HoTen and Email; Lop is optional. CA_NHAN maps to
  INDIVIDUAL and DIEM_XEM_CHUNG maps to SHARED_VIEWING. Maximum 10 viewing
  points and 2 MB per file. Viewing points are not a student attendance count.
- Imports require explicit acceptance. Invalid files preserve the accepted
  roster. Existing row IDs survive matching normalized emails; replacements
  show additions/removals and their access impact before submission.
- A 48-hour cutoff gates new registrations and additional rows. Existing
  updates, removals, cancellation and resubmission follow server capabilities.
  Missing identity/version data prevents unsafe editing.
- Detail separates per-row PENDING/ACCEPTED/REJECTED/REMOVED decisions,
  invitation access, email-service results and email-change review. Aggregate
  APPROVED means some rows were approved; it never implies every row passed.
- Accepted-row email corrections use the existing owner-scoped request API,
  with the old address remaining current until Staff approves the request.
  The request contains no unsupported reason field.
- Owner-scoped invitation support uses the existing capabilities and API.
  The Representative may resend the current code, or ask Staff for a new one
  ("Yêu cầu cấp mã mới", reason picked from a fixed list, ADR-0086); the row
  shows the request's state (pending, approved, rejected with Staff's reason).
  Only Staff revoke or reissue (ADR-0083).
  Provider acceptance is not proof of delivery. Submission itself issues no
  shared group code or personal access code.
- Mutations preserve request IDs and version snapshots across uncertain
  retries. Conflicts require explicit reload; polling never silently replaces
  the version attached to a draft. Definitive validation responses allow a
  corrected email request without losing its error or consent.
- Staff Tour changes now trigger a payload-free `TourUpdated` hint through the
  Representative-only `/hubs/representative-tours` connection. The shell
  refreshes its Tour catalog/detail queries on the hint and after reconnecting;
  both queries also poll every 15 seconds if the signal is missed. Registration
  forms display the latest seats and update file-preview/capacity errors without
  replacing the contact draft, accepted roster or original mutation versions.

All runtime data comes from the real API. There is no sample-data fallback,
mock account or simulated successful email delivery. Cache entries are scoped
to the signed-in owner and removed when the account changes. Timestamps display
in Vietnam time (UTC+7). Backend contracts and permissions remain authoritative.

See `web/docs/admin-registration-review.md` for Staff review and
`backend/docs/invitations-resend.md` for invitation/email configuration.

## Isolated manual end-to-end run

Provision an isolated `SmartCampusTourPoiDemo_<32-hex-guid>` database and apply
`backend/database/smart-campus-tour-schema-v1.1.sql`, following
`backend/database/README.md`. Do not apply the CREATE snapshot to an existing DB.
Point `ConnectionStrings__DefaultConnection` at that demo DB. Set Development
and a JWT signing key through environment/User Secrets.

1. Bootstrap `rep.demo.admin` using the existing `--seed-initial-admin` command.
   Supply InitialAdminSeed username, full name and password through environment
   or User Secrets; never put credentials on a command line or in this document.
2. Run `--seed-demo-pois` separately.
3. Apply `backend/database/fixtures/representative-registration-demo.sql` to the
   same DB. It requires that Admin and POI fixture, creates one prepared demo
   Route/Tour, refuses other DB names and never overwrites existing data.
4. Start the normal API against the demo DB with SimulationPreview disabled.
   Sign in as Admin and create two Representative accounts through the existing
   account UI/API. No user or roster is seeded on normal startup.
5. Set `VITE_API_BASE_URL` for the web dev process to that API origin. Use an
   origin permitted by backend CORS. Run `npm run dev` from `web/`.
6. Sign in as the first Representative, open the Tour, download the new template,
   replace its example rows, upload and explicitly confirm it, then submit.
   Reload detail/My Registrations; the same ID and roster must persist.
7. Reopen the same Tour and confirm it leads to the existing registration. Edit it,
   cancel it and re-register through its detail link. Each change persists.
8. Sign in as the second Representative. Lists must contain only their groups;
   opening the first account's registration must fail with 404.

9. Sign in as Staff and open `/staff/manage/registrations/pending`; inspect the SQL
   roster, reject with a reason, then confirm Representative can resubmit.
   Approve selected rows and confirm Representative sees their individual results.
   When invitation support is enabled, approval issues/queues private codes
   and emails; otherwise review continues without issuance.

## Automated checks

With a disposable SQL test instance configured:

```powershell
$env:SMARTCAMPUS_SCHEMA_TEST_CONNECTION = 'Server=localhost,1433;Integrated Security=true;TrustServerCertificate=true'
bash scripts/verify backend web
```

SQL endpoint tests cover transaction rollback, ownership/role, shared-only and
mixed groups, multiple groups, concurrent duplicate emails, concurrent retry,
restart replay, stale versions, cancel/resubmit and state gates. Frontend tests
use the real wire shape, never the legacy simulator. Import tests cover compressed
Excel/shared strings, normalized email uniqueness, source rows, limits and XML
expansion. Build and lint are included in verification.

If Visual Studio is running this checkout's API and locks output DLLs, run
verification with isolated outputs without stopping its debug session:

```powershell
$env:UseArtifactsOutput = 'true'
$env:ArtifactsPath = Join-Path (Get-Location) 'backend/bin/representative-check'
bash scripts/verify backend web
```

These are ignored build outputs; the normal verification checks are unchanged.
