# Admin console (`/admin/*`): Tour administration

Aligned on 2026-09-21 with **"CampusTour DT-AMR: Đặc tả phạm vi, nghiệp vụ và
tích hợp tham quan từ xa" (19/09/2026)**, §2, §3, §5.2, §5.5, §11.1. The scope is
the source of truth; this file maps it onto the web area.

## Current implementation boundary

The current Staff create page, `/staff/manage/tours/new`, opens the form directly
with **Tour theo ca** selected when `kind` is absent or unrecognized. Its inline
kind selector switches to **Tour nhanh** without clearing entered values; there
is no separate kind-selection screen or “Đổi loại” action. Explicit `kind=quick`
and legacy `kind=short` links still open a quick Tour. Route/date/shift presets
and the existing validation, create and media-upload flows are preserved.

`/admin/routes` now provides live SQL Route CRUD, separate from the Tour demo
route selector. See `web/docs/route-management.md` and ADR-0017.

`/admin/tours`, `/admin/tours/new`, `/admin/tours/:id` and `/admin/tours/:id/edit`
now use the live `/api/admin/tours` API (ADR-0018) through
`src/features/tours/`: list/search, tabs by phase beside the state filter, create from an
active Route (route revision + idempotency key), metadata/schedule/Route edit
within server permissions, and Cancel with a reason. READY (Chốt / Mở lại) uses
`POST /api/staff/manage/tours/{id}/ready|reopen` (ADR-0042) on `/staff/manage/tours/:id`,
following `permissions.canMarkReady/canReopen/readyBlockers` (2026-11-04). The dashboard and `/admin/history`
remain labelled simulation consumers.

`/admin/registrations` and `/admin/registrations/pending` now use the real SQL
review API; see `web/docs/admin-registration-review.md`. Their row counts
represent invitation rows, including shared viewing, rather than attendance.
The dashboard/READY/invitation screens described below remain labelled
simulation consumers. Their review drawer still reviews only demo records.
Live review does not issue access codes or send email, and never falls back to
that simulation. Admin account and POI screens also use their existing APIs.

## What Admin does (and does not)

| Admin does | Not Admin's |
|---|---|
| Create a Tour (name, time, description, prepared route) → **Scheduled** | Start / Hold / Next / End Early / recovery: Staff (`/staff/*`) |
| Edit it while Scheduled | Robot, camera or head control, choosing or swapping a robot |
| Review groups: **Approve**, or **Reject** with a reason | Robot control, arbitrary drawn navigation geometry |
| Manage Route/ordered POIs/Start/End/dwell/head steps via `/admin/routes` (ADR-0017) | Editing referenced itineraries, certifying physical safety, variant authoring |
| Manage POI catalog, content and unused map/pose values at `/admin/pois` (ADR-0014) | Changing geometry after a route/history reference; claiming a stored pose was verified on hardware |
| Send / re-send the participation e-mail (representative only) | Fleet, scenario editor, what-if, maintenance, analytics, marketing |
| **Chốt Tour** Scheduled → Ready, **Mở lại** Ready → Scheduled (before Start) | Student accounts, attendance, self-booking, capacity, schedule optimisation |
| **Hủy Tour** Scheduled/Ready → Cancelled, with a reason | Cancelling a Running Tour (that is Staff's End Early) |
| Read Running / Completed / Cancelled Tours | Feedback / rating: PENDING GVHD (Phụ lục A), not built |

READY means "content and groups locked". It never means "robot ready": the
robot, head and stream are checked by Staff at Start.

POI `IsActive` means selectable for a newly prepared Route. It is not a
verification state or proof the point is ready to navigate. The web form marks
pose unverified and provides an occupancy-map position/heading picker with
numeric x/y/yaw fine-tuning. The map package is derived from ROS YAML/PGM, not
the Student drawing or Twin model. Updates keep the same POI ID. There is no
hard-delete action. See `web/docs/poi-map-picker.md` for the workflow and map
release checks.

## Screens

| Route | Screen |
|---|---|
| `/admin` | Tổng quan quản trị: KPIs (today, pending review, Ready, still preparing), "Cần xử lý" with direct actions, upcoming Tours, pending registrations |
| `/admin/tours` | Quản lý Tour: search, state filter, date filter (today / this week / range) |
| `/admin/tours/new` | Tạo Tour mới: form + read-only route preview |
| `/admin/tours/:id` | Chi tiết Tour: tabs Tổng quan (info, registration summary, READY checklist) · Đăng ký · Tuyến · Hoạt động; Sửa / Chốt / Mở lại / Hủy by state |
| `/admin/tours/:id/edit` | Sửa Tour (Scheduled only; otherwise says why) |
| `/admin/registrations/pending` | Review queue (Submitted), drawer via `?review=<id>` |
| `/admin/registrations` | All registrations, state filter |
| `/admin/routes` | Live Route catalog, search/status/paging and create |
| `/admin/routes/new` | Create inactive Route through the four-step form, optionally copy an existing Route |
| `/admin/routes/:routeId` | Detail, reference locks, activate/deactivate and delete unused Route |
| `/admin/routes/:routeId/edit` | Edit metadata and unreferenced itinerary configuration |
| `/admin/pois` | POI catalog, search/status filter/paging; create inactive; content and eligible pose edits; usage lock details |
| `/admin/pois/new` | Create inactive POI; select pose on the ROS occupancy map or fine-tune numerically; optional narration/media metadata |
| `/admin/pois/:id` | Edit POI, inspect route/history/READY-RUNNING use, activate/deactivate with confirmation |
| `/admin/history` | Lịch sử Tour: startedAt, endedAt, endReason |
| `/admin/roles` | Role/area matrix (read-only reference, sidebar footer) |

## Rules the screens rely on (the server's)

- Every "may I" comes back from the server: `allowedActions` on Tours and
  registrations, `readyChecklist` (10 checks, each with its detail). A disabled
  action always shows its reason.
- Every change sends the object's `version`. A mismatch is `409 StaleData`:
  the registration drawer shows "Danh sách đã được cập nhật. Vui lòng tải lại dữ
  liệu trước khi duyệt." with "Tải lại"; Tour dialogs show "Dữ liệu đã thay đổi.
  Vui lòng tải lại." and reload.
- Tour creation carries an idempotency key, so a double submit creates one Tour.
- A failed e-mail is `502 EmailFailed`: the registration stays Approved, the UI
  shows "Không thể gửi email." and "Gửi lại". `InvitationSentAt` is the mail
  service's acceptance time, not a read receipt.

## Code layout

```
src/features/tours/                     Tour API, hooks, create/edit form, list, detail, READY blockers
src/features/tours/route-usage/         Tours that hold a route or a POI, shift-length warning
src/features/tour-routes/               route API, builder, preview, versions and messages
src/features/pois/                      POI and narration API, hooks, pose picker, labels
src/features/staff/registrations/       registration review and roster email changes
src/features/staff/operations/TourReadyPanel.tsx   Chốt Tour / Mở lại
src/features/maps/                      map versions, raster and map names shared with Technical Staff
src/routes/staff/manage/                the pages, one per address
```

## Mock data (`admin/admin`)

Historical: the simulation (`src/mocks/`, `admin-hooks.ts`) was removed on 2026-11-04. This section and the next one
only record what it covered.

| Tour | State | Scenario |
|---|---|---|
| T-03 | Scheduled | **A**: 2 approved + 1 waiting (THPT Bùi Thị Xuân replaced its roster after approval) + 1 rejected; cannot finalize. The first e-mail to THPT Trần Phú fails once (retry works). |
| T-05 | Scheduled | **B**: 2 approved, none waiting; can finalize. |
| T-02 | Ready | **C**: can re-open (approved groups stay approved). |
| T-01 | Running | **D**: read-only (Staff's demo run). |
| T-06 | Scheduled | No registrations yet. |
| T-07 | Scheduled | Route config incomplete (missing narration); approving THPT Chuyên Trần Đại Nghĩa first meets a concurrent roster change → reload. |
| T-00, T-04, history | Completed / Cancelled | Tour History. |

All names, e-mails (`@truong-mau.example`) and rosters are fabricated (scope §6.3).

## Switching to the real backend

Agree `/api/admin/*` with `backend/` (paths and the `AdminErrorBody` shape are in
`api/contracts/admin.ts`), swap the four `mock…Service` bindings in
`admin-hooks.ts`, then delete `src/mocks/admin-*`. The backend must enforce every
rule above, including role checks. The UI only hides and disables actions.
