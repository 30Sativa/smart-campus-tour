# Staff console (`/staff/*`) — remote tours

## Operations on the real backend (M2, 2026-11-04)

The operations console no longer has a mock data source. The simulation
(`mocks/staff-sim.ts`, `staff-mock.ts`, `staff-realtime-mock.ts`), its binding
`features/staff/staff-hooks.ts`, the "Chế độ mô phỏng" label and the screens'
mock-only components were removed. Every Tour or robot value on these screens is
read from the backend; a value the backend does not provide is said to be missing.

Two vocabularies are kept apart on every screen:

- **Tour state**: `SCHEDULED → READY → RUNNING → COMPLETED | CANCELLED`, plus
  `operationalStatus` (`NORMAL` / `NEEDS_ASSISTANCE` with a reason / `PAUSED`) and
  `currentStep` (`INITIALIZING`, `NAVIGATING`, `OBSERVING`, `RETURNING_TO_END`; ADR-0043 D8, ADR-0059).
- **Robot command state** of the current leg (ADR-0042 §3): `PENDING`,
  `DELIVERED`, `ACCEPTED`, `ARRIVED`, `FAILED`, `CANCELLED`, `EXPIRED`,
  `REJECTED`, `UNKNOWN`, `RECONCILED`. A RUNNING Tour whose GoTo is still
  `PENDING` says "Đang gửi lệnh cho robot", and why the server holds it when the
  robot reports it is not localized or not ready.

| Route | Screen | Backend |
|---|---|---|
| `/staff` | Tổng quan, the one Staff home, ordered by urgency. "Bây giờ": Tours needing assistance or a reconcile, then the running Tours with step, command state and robot (or one line naming the next Tour today). Then today's Tours filtered by state (`?view=`), each with its held robot's own report ("Đang báo cáo" / "Báo cáo cũ" / "Chưa báo cáo", never "ready") and one next step, beside the preparation queue: registrations waiting (oldest first, with calendar time waited; "Xem & duyệt" opens the review drawer here via `?review=`), SCHEDULED Tours to make READY, POIs Staff must finish (draft or failed; those waiting for Technical are only counted), roster email changes and new-code requests from Representatives (ADR-0086; "Xem yêu cầu" opens the review drawer, where the invitation list approves with "Duyệt và cấp mã mới" or rejects with a listed reason). The queue folds to one line while anything needs a person now. Below: robot reports and the not-ended Tours of the next 7 days. A freshness line says when Tour data was read | `GET /api/staff/manage/tours` (today, the 7 days after, `phase=RUNNING`, `state=SCHEDULED`), `GET /api/staff/manage/registrations?state=SUBMITTED`, `GET /api/staff/poi-proposals`, `GET /api/staff/manage/invitation-reissue-requests`, `/hubs/operations` |
| `/staff/manage` | Redirect to `/staff` with its query: "Tổng quan chuẩn bị" merged into the home on 2026-11-07 | — |
| `/staff/tours` | Redirect to `/staff` with its query: "Buổi hôm nay" merged into the overview on 2026-11-05 | — |
| `/staff/tours/:id` | Redirect to the screen that fits the Tour's state | Tour detail |
| `/staff/tours/:id/start` | Mở Tour (ADR-0059): a verdict first (before the window opens: when it opens and how long until then), then only the root causes grouped by who clears them; the full list folded per group; one **Mở Tour** button (no confirmation, it moves nothing), the camera preview, robot and route. Opening sends no command; robot localization and motion readiness are shown, not required | `GET …/start-checks?holdAtStart=true` (polled 3 s), `POST …/start` with `holdAtStart: true` |
| `/staff/live[/:id]` | Điều hành trực tiếp: one short line with back and the four Tour steps, then the title with its state, date, route, robot and Operator and the freshness line; then, across the page, the situation band (what is happening and the one step it calls for: Khởi hành with the 4 on-site confirmations at the start, Tạm dừng on a leg, Đi tới at a POI with the dwell countdown, Tiếp tục after a pause, Cho robot đi lại after a failure, Bỏ qua as the smaller step, or Reconcile; the robot's own reason code leads the explanation; with nothing to press, the message takes the whole band and, when only End Early remains, links to it). Below it, from 1024px, the main column holds the camera (Staff camera lease, ADR-0055), then the route (with the Operator's "Tự đi tiếp khi hết giờ dừng" switch, a setting of the whole run), then "Chi tiết kỹ thuật" folding the Tour state, the command card and the robot's raw report; the side column holds one card with a "Bầu chọn | Đầu camera | Bản đồ | Trò chuyện" switch (Bầu chọn only on a route where Viewers choose the next stop, Đầu camera only while running: camera head buttons, Operator only, locked on `HEAD_CONTROL_DISABLED`/`HEAD_ROBOT_NOT_CONNECTED`, and the turning buttons also while the Tour's step is not `OBSERVING` (the robot drives), with "Tự canh chỉnh" allowed at the start too and the AUTO switch untouched; a `HEAD_ROBOT_MOVING` refusal only says so, ADR-0045 addendum 5; Bản đồ is `LiveTwin`: on a map calibrated for the NVH V3 model a compact 3D view following the Tour's robot with its trail and the route's stops, with a "3D | 2D" switch to the flat mini map; an uncalibrated map shows only the flat map; the flat map draws, from the Tour state, only the leg the robot is on or leaves for next, blue with an arrow (while it drives, from its reported position along the path Nav2 planned and replans, `plannedPath` of ADR-0082, cut at the robot by the nearest plan segment, while the robot is on the same map and the path is for the Tour's current leg: the robot's reported `legId` is that leg, or, when the robot reports no leg (fleet commands off), the path ends within 1 m of the leg's target; a path more than 5 s old is drawn faded until a new one arrives; without a path for this leg a straight leg; the caption says when the path is old, and for a straight leg why: no path sent, a path for another leg, or how far from the stop the path ends), with every stop, the start and a separate end marked; the legs driven and the legs ahead are not drawn (owner, 02/12/2026); both open `/staff/digital-twin?robot=<code>`; it stays mounted while another tab shows, so the trail keeps growing; Trò chuyện is ADR-0070: the Operator sends text or a ≤ 30 s voice clip to every Viewer and reads their text replies, other Staff read only). Each tab puts its icon beside its label when the card is wide enough for every label on one line, otherwise above it (four tabs in the side column, a phone). The card opens on its first tab, jumps to the vote when a ballot opens, and a tab not shown carries a small sign, named in words for screen readers: a dot for an open ballot, the number of talk messages since the talk was last shown, and "!" on Bản đồ while the Tour robot's report has no position, says it is not localized, or is more than 5 s old or not Live (a 2 to 5 s delay is only greyed on the map); opening the tab counts it as seen, and a warning that clears and returns is marked again. Under it the robot telemetry, then End Early (for a Staff who is not the Operator it follows `allowedActions.endEarly`, locked with the server's reason until the Operator's console has been away long enough, ADR-0073; nothing else opens for them) and the note that the page is not an Emergency Stop. Each column runs on without waiting for the other. Below 1024px: situation, camera, the switch card, robot, End Early, route, technical details. Without a running Tour: the next READY Tour with its pre-start check, or "Xem lịch" | Tour detail `execution`/`allowedActions` (polled 3 s), `POST …/next` (with `confirmation` from the start), `…/pause`, `…/skip`, `PUT …/auto-advance`, `…/retry-leg`, `…/end-early`, `…/commands/{commandId}/reconcile`, `POST …/head-commands`, `PUT …/head-mode`, `GET …/head` (2 s), `POST /api/staff/manage/robots/{code}/camera-lease`, `/hubs/operations` |
| `/staff/manage/tours/:id` | Tour preparation, with **Chốt Tour**, then **Mở Tour** in place once READY (when `allowedActions.open` allows it; otherwise why not and the link to its conditions) and **Mở lại** | `permissions.canMarkReady/canReopen/readyBlockers`, `POST …/ready`, `POST …/reopen` |
| `/staff/schedule` | Lịch Tour: week grid, day by robot (and every Tour of the day below it), or the list view (`?view=list`): every Tour across time, paged, by phase (`?tab=`) or state (`?state=`), with search. The list view is the former Danh sách Tour page. In the shift views a quick Tour (ADR-0053) is marked "Nhanh" at its latest Start | `GET /api/staff/manage/tours` (`from&to` for week and day, `phase`/`state` for the list), `GET .../tours/shifts` |
| `/staff/manage/tours` | Redirect to `/staff/schedule?view=list`, keeping `tab`/`state` | — |
| `/staff/robot`, `/staff/history` | unchanged, already API-backed | — |

Rules the screens follow:

- One Tour, one flow. Its three pages (`/staff/manage/tours/:id`,
  `/staff/tours/:id/start`, `/staff/live/:id`) open with the same
  `TourStepper`: back to the list the Tour was opened from, then four steps
  (Chuẩn bị & chốt, Mở Tour, Điều hành, Kết quả) read from the
  Tour state only. A step links only when its page has something to show (the
  check while READY, the console once started). The Start panel itself is two
  steps: the server allows Start, then the four on-site confirmations.
- "Back" is the last Staff page that is not a Tour page, remembered by the
  shell (`operations/tour-origin.ts`); moving between a Tour's own pages keeps
  it, and a Tour opened straight from a link goes back to Lịch Tour. The sidebar
  and header breadcrumb light that same list while a Tour page is open.
- Buttons follow the server: READY follows `permissions.canMarkReady`, Start
  follows `start-checks.canStart` plus the four confirmations, Next, Retry leg,
  End Early and Reconcile follow `allowedActions.next/retryLeg/endEarly/reconcile`.
  A disabled button prints the server's reason and the failing check labels.
  The browser decides nothing; the server rechecks everything under its locks.
- The situation card (`operations/situation.ts`) reads the command state before
  the assistance reason: an UNKNOWN GoTo points at Reconcile, never Retry; a
  RECONCILED one leaves only End Early. For any other ended leg (FAILED,
  REJECTED, or EXPIRED before the robot took it, as allowed since PR #187)
  Retry is shown, enabled or held by a movement check, only when `retryLeg` is
  not refused with `TOUR_RETRY_NOT_ALLOWED`; otherwise only End Early remains.
  The console never decides retryability itself. Any action the server allows that the card did not
  expect is still offered, so the screen cannot hide a way forward.
- Only the Tour's Operator gets controls; other Staff see the same console and
  are told who operates. End Early sits in its own panel, needs a reason, says
  what happens to the open command (withdrawn if never taken, a Cancel queued
  otherwise, an UNKNOWN one kept for Reconcile) and that it is not an Emergency
  Stop. Reconcile needs a note of what was seen on site and is offered on an
  ended Tour too, because its UNKNOWN command keeps the robot held.
- A failed poll keeps the last answer on screen with a "không cập nhật được"
  notice instead of replacing the console with an error. While the Tour or the
  start checks are older than 10 s or the last poll failed, the actions that
  make the robot move (Start, Next, Retry) are locked; End Early and Reconcile
  stay available. An open confirmation cannot be confirmed once the server
  withdraws the action or the screen falls behind.
- The Operator's console presence (`operatorConsoleConnected`, a movement check)
  is this browser's `/hubs/operations` connection, so the console says when it is
  not connected.
- A check the server did not run because a prerequisite failed (not in
  `blockedBy`) reads "Chưa kiểm tra", so root causes come first. `batteryInfo`
  is informational.
- When `commandTransportEnabled` or `robotDispatchEnabled` fails, a notice says
  the system itself does not allow robot motion yet (M2.3 safety evidence,
  ADR-0043 D11). There is no override.
- Every write sends `requestId` and, except Reconcile (it targets one command),
  `expectedRowVersion`. The request id is kept per intent (action, row version
  and, for End Early and Reconcile, the typed reason, which the server
  fingerprints), so a retry after a lost response replays instead of acting
  twice, and a changed reason is a new request. Success is announced only after the server answers
  200; a 409 shows the server's code in words (`COMMAND_TRANSPORT_DISABLED`,
  `START_PRECONDITION_FAILED`, `MOVE_PRECONDITION_FAILED`, `TOUR_COMMAND_OPEN`,
  `ROBOT_CLAIM_FAILED`, `READY_PRECONDITION_FAILED` with its blockers, `STALE_VERSION`,
  `TOUR_RETRY_NOT_ALLOWED`, `COMMAND_STATE_INVALID`). A 403 on an Operator action
  says only the assigned Operator may act.
- Telemetry comes from `FleetUpdated` on `/hubs/operations`, connected once by
  the shell with the in-memory JWT (`accessTokenFactory`). A closed connection
  restarts after 5 s. Ages keep counting between broadcasts and a lost
  connection is shown, so old values never look current. Telemetry is the
  robot's own report, not a Tour state and not proof that a command ran.
- The web page is not an Emergency Stop (web/AGENTS.md §7); the live console says so.

### Not available yet, and why

| Missing | Cause | Suggested resolution |
|---|---|---|
| Ended Tours needing Reconcile beyond the newest 100 | The overview reads `execution.needsReconcile` on the newest 100 FINISHED list rows; the list has no `needsReconcile` filter | Add the filter if older ended Tours must be found |
| Notifying groups and revoking live/fallback/Q&A on End Early | FR-48 consequences are a follow-up (ADR-0043 D14) | The End Early dialog tells the Operator to inform groups by the usual means |
| Tour event log | No Tour event read API | `GET …/tours/{id}/events` (TourEvents) |
| Push updates of Tours | `TourUpdated`/`AssistanceRequired` hub events are planned only | Emit them on the hub; screens then refetch instead of polling |
| Start can succeed | `FleetCommands:Enabled=false`, nothing sets `IsDispatchEnabled` | M2.3 safety evidence and the D11 writer |
| Operational Twin with real pose | Needs the measured ROS map → Twin transform | Calibrate, then feed `FleetUpdated.pose` to the twin |

Done since the first M2 console, listed so these rows are not re-opened:

- End Early, Retry leg and Reconcile: `POST …/end-early`, `…/retry-leg`,
  `…/commands/{commandId}/reconcile`, gated by `allowedActions`.
- After a backend restart (ADR-0087, proposed): "Tiếp tục từ trạng thái robot"
  (`POST …/continue-after-restart`, gate `allowedActions.continueAfterRestart`) when the robot
  is at the start or its leg ARRIVED; Retry/Skip when the leg ended otherwise; a wait message
  while a delivered leg has no result yet. It sends no command.
- Current stop on the route: `RouteRevisionStopView.id` matches
  `execution.currentRevisionStopId`/`lastArrivedRevisionStopId`, marked only while RUNNING.
- Execution summary in the Tour list: each `TourSummary` carries `execution`
  (`operationalStatus`, `assistanceReason`, `currentStep`, `commandState`,
  `needsReconcile`); `useRunningTours` reads a detail only when an older server
  omits it. Ended Tours that still need Reconcile raise an overview alert and a bell item.
- The bell (`features/staff/StaffBell.tsx`) has three parts. "Cần chú ý" is open Tour work;
  it shows a loading or failed state instead of "Không có việc cần chú ý." until every
  Tour query answered. "Từ Technical Staff" reads `GET /api/staff/notifications` every
  20 s: POI verified/rejected, Route test PASS/FAIL, map deployment check and robot
  inspection released, each linking to the POI, Route, POI page or robot page. Read
  state is per account in this browser (`staff-notices-read:<userId>`), like the
  Representative bell; the count is open work plus notices not yet seen. Opening the
  bell counts as seeing them: the count drops to the open work, and what was new stays
  highlighted until the panel closes. Once read, "Xóa đã đọc (n)" takes those notices
  off the panel for good on this browser (`staff-notices-read:<userId>:cleared`);
  later ones still arrive.
- The bell's "Đăng ký đoàn" part (`features/staff/notifications/registration-attention.ts`)
  is open registration work, one row per kind, never one per registration. In order:
  SUBMITTED registrations whose review closes within 24 h (closing at Tour start minus
  24 h, BR-05; quick Tours have no close and are left out using the Tour list's
  `isShortNotice`), pending roster email changes (the one expiring first is linked),
  new-code requests from Representatives (ADR-0086; the one whose Tour starts first is
  linked, urgent when that Tour starts within 3 h), and the SUBMITTED total with the newest group. A close or email expiry within 3 h is
  urgent (red). Rows link to the registration drawer (`?review=<id>`) or the
  newest-first "Chờ duyệt" queue. It reads existing endpoints only; a failed read
  shows an error instead of "Không có đăng ký hay yêu cầu nào chờ duyệt.".
- Releasing a held robot: `/technical/robots` marks a robot that needs inspection,
  or whose holding Tour has ended, as "Chờ kiểm tra tại chỗ" (a robot in a running
  Tour shows "Đang chạy Tour") and offers "Trả robot về sử dụng" behind a required
  on-site note (`POST /api/technical/physical-robots/{id}/release-inspection`,
  Technical Staff only, ADR-0043 D13).
- Operator console presence: `operatorConsoleConnected` counts the Operator's
  `/hubs/operations` connections.

## One Staff home (2026-11-07)

- The operations overview and the preparation overview were two dashboards for
  the same role. They are one home at `/staff`; `/staff/manage` redirects there.
- Navigation: Vận hành (Tổng quan, Điều hành trực tiếp, Robot & thiết bị),
  Tour & đăng ký (Lịch Tour, Đăng ký đoàn), Nội dung tham quan (POI, tuyến),
  Lịch sử. "Đăng ký đoàn" opens the pending queue its badge counts.
- The running-Tour card and the robot channel chip show on every Staff page.
- Since the same day's API additions (`docs/architecture.md`, Tour list row):
  - "Chỉ Tour tôi vận hành" (`?mine=1`) narrows the running, today and next-7-day
    lists to the signed-in account's Tours, from each row's `operator`. Alerts
    are never filtered. Rows and alerts say who operates ("Bạn vận hành" /
    "Vận hành: …").
  - The queue's "Tour chưa chốt" rows show the server's READY blockers
    (`readyBlockers=true`, page of 5).
  - Tours needing a reconcile are read with `needsReconcile=true` instead of
    scanning the newest finished Tours; the row flag is still checked.
  - `TourUpdated` on `/hubs/operations` makes every open Staff screen re-read
    Tours at once; the existing polling stays as the fallback.
- Not done, waiting for a decision: an incident record (safety stop) beyond
  NEEDS_ASSISTANCE, and a working-day calendar for the 2-working-day review
  target (the queue shows calendar time waited and says so).

## Staff interface update (2026-10-30)

- Navigation has three sections: operations, Tour preparation, and history.
  Creating a Tour is a page action; pending/all registrations share one navigation
  entry and retain both existing URLs with links between the views.
- The preparation overview reads the live Tour, registration-review and POI
  APIs. Summary totals use pagination metadata, not the preview row count.
  Loading/failure never becomes a zero total; sections fail independently.
- Schedule views are exclusive: week, day timeline, or list (`?view=week|day|list`).
  Selecting a week cell opens that day. History puts its searchable list before
  optional charts.
- POI summaries, rows and map markers share an explicit map-version selection.
  Empty filters and API errors are distinct. Route cards keep revision history
  collapsed and support server pagination.
- The POI list has a sort control for its original order, Vietnamese name A–Z/Z–A,
  and newest/oldest current-revision timestamp. The `sort` URL parameter restores
  the choice. Sorting preserves the selected point, map numbers and fitted view,
  and applies to the points matching the existing filters without changing POI data.
- POI create/details use the map-first workbench: a large map and coordinate
  fields on the left, with `Thông tin điểm` / `Camera` in the right inspector
  (`?panel=info|camera`, independently of the existing `?tab=` page sections).
  Both inspector panels stay mounted so switching preserves the draft; arrow
  keys, Home and End switch tabs. Native validation opens the panel containing
  an invalid field before focusing it. The two camera views sit side by side.
  On phones the inspector follows the map and save actions stay below the form,
  rather than covering the canvas. Save/submit, verification locks and narration
  approval keep their existing API contracts and rules.
  The map selector stays on one line; its tooltip and options retain the full
  map label. Helper text keeps internal notes separate from student narration.
- A Tour runs the route revision it was created on (ADR-0034); saving a route
  makes a new revision and moves no Tour. The route editor names the Tours
  scheduled on the route (`GET /api/staff/routes/{id}/scheduled-tours`) before a
  save, and the detail of a Tour still to run says when its route has a newer
  revision (`GET /api/routes/{id}/revisions`), with links to both. The Tour edit
  page shows its time and route as facts, not locked inputs. Moving a Tour to a
  newer revision still means cancelling and creating it again.

## Roles

Business ownership follows ADR-0020; preparation routes follow ADR-0025/0027.
Any Staff prepares Tours, marks READY and reopens. Only the Tour's assigned
Operator (`Tours.OperatorUserId`) may Start or operate it (ADR-0042 D6); for any
other Staff the start checks report `callerIsOperator` as the root cause.
Admin never prepares, starts or operates a Tour.

## Code layout

```
src/features/administration/tours/api/tours.ts   Tour API, incl. ready/reopen/start-checks/start/next
src/features/administration/tours/TourReadyPanel.tsx   Chốt Tour / Mở lại on the preparation detail
src/features/staff/operations/hooks.ts           operation queries (polling), freshness, write mutations, per-intent request ids
src/features/staff/operations/fleet-telemetry.ts /hubs/operations FleetUpdated, connection state
src/features/staff/operations/operation-labels.ts check, step, command-state and reason vocabulary
src/features/staff/operations/operation-errors.ts structured 4xx refusals
src/features/staff/operations/OperationParts.tsx  execution, command card, telemetry, system-gate notice
src/features/staff/operations/StartCheckList.tsx  grouped server checks
src/features/staff/operations/situation.ts       what is happening and the one suggested step, from server state
src/features/staff/operations/TourActions.tsx    Next/Retry/Reconcile/End Early behind server gates and confirmations
```

`/staff/digital-twin` ("Digital Twin", in Vận hành right after Điều hành trực
tiếp; `features/staff/components/FleetTwin.tsx`) was removed on 2026-12-10 and
restored on 2026-12-18 as a fleet control room around one 3D scene, so Staff can
see where every robot is once there are several. `/admin/digital-twin` redirects
here again, and the live mini map and each row of Robot & thiết bị link here with
`?robot=<code>`. Layout (three columns from 1280px; below that the map first,
then the robot in view, then the fleet):

- top bar: the real-robot summary ("2 robot thật · amr_01 đang chờ"), the 3D model
  picker (NVH tầng 6, ĐH FPT HCM tầng 1, Quán Cafe Beta), the "Robot mô phỏng"
  switch and full screen (Escape closes it);
- left: counts by state ("Đang chạy Tour", "Sẵn sàng", "Cần chú ý", "Mất tín
  hiệu"; a robot without a fresh pose is always the last), the robot list (select,
  "Bay tới" while it is on the model shown), the system card (hub connection,
  robots reporting a pose, robots on this model, simulation on/off) and the alerts
  (fault code, Tour needs help, needs a Technical check, no pose, stale pose, not
  localized; danger first, a click selects the robot);
- centre: the 3D view with "Bản đồ 3D | Nhìn từ trên | Giao thông | Mật độ di
  chuyển" (the last two only with the NVH simulation, labelled as simulation
  data), follow, trail and stop-label buttons, the Tour progress card and, on the
  FPT/Beta models, the camera spots; under it the running Tours (link, robot,
  situation, "Xem trên bản đồ") and the status donut;
- right: the robot in view (map, pose age, battery, Tour link, stop it is heading
  to, the uncalibrated-map note, ROS pose under "Chi tiết kỹ thuật"), its camera
  ("Xem camera robot", off by default because it takes the Staff camera lease,
  ADR-0055) and the event log.

Everything counted or alerted on comes from `/hubs/operations` and the running
Tour list; simulated robots (dimmed S1–S6, off by default, locked off while a
Tour is `RUNNING`) are never counted. The event log
(`features/staff/components/fleet-dashboard.ts`) only lists the changes this page
saw while open (first report, Tour taken or finished, state change, stopped
reporting); it is not the Tour event log and nothing is stored. Pure helpers are
in `fleet-dashboard.ts`, the panels in `FleetTwinPanels.tsx`. Staff-only, as
`/hubs/operations` is. See `web/docs/physical-digital-twin.md` and
[local patrol fleet](patrol-demo.md).
