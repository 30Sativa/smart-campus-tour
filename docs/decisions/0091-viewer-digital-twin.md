# ADR-0091: Viewers watch the robot on a 3D Digital Twin and vote by tapping a POI

- **Status:** Accepted 08/12/2026 by the repository owner. **Implemented** (backend and web, 08/12/2026); see
  [Status](#status) for what is not covered yet.
- **Related:** ADR-0065 (Viewer vote for the next POI, kept unchanged here), ADR-0075 (fallback video and its update
  2026-12-02 "no vote while the fallback video plays"), ADR-0082 (Fleet Sync planned path), ADR-0021 (Viewer push),
  `docs/requirements/campus-tour-ui-flow.md` §4, `web/docs/digital-twin-performance.md`.

## Context

The Viewer page (`/tour/:id`) shows the livestream, the narration, private Q&A and, on a voting route, the next-POI
ballot (ADR-0065). It has no source for the robot's position:

- `web/src/features/student/invitation/student-tour-view.ts` fills `robotPose` with a fixed stale value
  (`{ x: 0, y: 0, isStale: true }`), so the 2D map never shows the robot.
- `docs/architecture.md` says the SQL Viewer page "hides the 2D map (no pose feed yet)".
- `StudentTourStop` in `GET /api/student/tours/{tourId}/view` has no coordinates and the view has no map key, so the
  web cannot place POIs on a map or a 3D scene.

Staff already watch robots on the 3D Digital Twin (`web/src/features/digital-twin/`, Fleet/Live/Operational Twin)
fed by Fleet Sync telemetry. The owner wants Viewers to see where the robot is on the same 3D model and to vote for the
next POI by tapping it there. Viewers still never command the robot.

## Decision

> **Update 08/12/2026 (owner): Twin-first layout.** The owner asked for the Viewer page to lead with the Digital Twin.
> While the Twin is open it is the page's main view and the robot camera floats in a lens over its top corner, tied
> to the robot by a dotted line; the lens swaps with the Twin or folds to a button, without reconnecting the stream or
> reloading the scene. The side panel (a bottom sheet on a phone) holds the current stop and progress, the next-stop
> ballot and the tabs; the 2D map tab is left out while the Twin is open, because the Twin is the map. "Tắt bản đồ 3D"
> returns to the video-first page below. Who gets the Twin, when it is downloaded and the slow-device guard are
> unchanged: a wide screen opens on it, a phone only after "Xem 3D", and a device without 3D, or one found too slow,
> keeps the video as the main frame with the 2D map in its tab. This replaces the "Main frame" row and "smaller than
> the video" in the table below for an open Twin; the rest of this decision stands.
>
> **Update 08/12/2026 (owner): vote on the map.** The owner asked for the next-POI vote to be cast on the 3D map itself.
> While the ballot takes votes, each `VOTABLE` candidate on the Twin carries its own **"Bầu"** button under its label;
> one press casts or changes the row's vote, and the candidate that holds it reads **"Đã bầu"** (pressing it again sends
> nothing). The button is separate from the label, so tapping a POI still only opens its card, and a press that moved
> like a camera drag is ignored (the same check as the labels), which keeps the reason behind "Vote on the first tap"
> below. When a ballot opens the camera stops following the robot and draws back to show the robot and every candidate
> (further on a portrait screen, so they clear the camera lens and the sheet); it returns to the robot when the ballot
> ends without a decision or when the Viewer presses "Bám theo robot". A refused vote is said over the map. The card's
> "Bầu điểm này" and the ballot buttons in the panel stay. ADR-0065 rules and `PUT /api/student/tours/{tourId}/vote` are
> unchanged. This replaces rules 2 and 3 of section 3 for the Twin.
>
> **Update 08/12/2026 (owner): viewer layout and dark theme.** The owner asked for a dashboard-like page that keeps
> students engaged, in a light and a dark theme. While the Twin is open on a wide screen (from 1180 px) the page has
> three columns: on the left the journey as a stepper with its progress and "Hoạt động của bạn" (stops seen, ballots
> this row voted in, questions to the AI assistant on an individual invitation); in the middle the Twin; on the right the
> panel above (current stop, "Nghe thuyết minh", the ballot, the tabs). Under the Twin a "Dòng sự kiện" strip tells what
> changed while the page was open (joined, the robot leaving for and reaching a stop, a ballot opening, the row's vote,
> the result, the way back). The strip and the counts are read from the `/view` and ballot polls the page already
> makes: nothing new is fetched or stored, and a reload starts them again. The Twin's camera has three views in one
> group, **"Theo robot"** (formerly "Bám theo robot"), **"Toàn cảnh"** and **"Từ trên cao"**, and its other tools sit
> in a separate group. The header switches the Student page between light and dark on the app-wide theme store, so
> the choice carries over to the public pages. A phone keeps the bottom sheet and leaves out the rail and the strip.
> No API, permission or ballot rule changes.
>
> **Update 08/12/2026 (owner): no journey column.** The owner asked to drop the left "Hành trình" column. The page has
> two columns at every width from a tablet up: the Twin, and the panel, which now shows the stop count, progress,
> time left and next stop at every width (the stop chips on the Twin and the "Lộ trình" tab still list the stops). The
> "Hoạt động của bạn" counts move to small chips at the end of the "Dòng sự kiện" strip; under 1280 px the chips show
> only the icon and the number. This replaces the left column of the viewer layout update above.
>
> **Update 08/12/2026 (owner): tabs on top of the panel.** The owner reported that picking another tab left almost no
> room for its content. From a tablet up the panel's tabs now sit at its top. With "Thuyết minh" the current stop, the
> progress and the ballot come first and scroll together with the narration; any other tab gets the whole panel under
> the tabs, and while a ballot is open a "Xem phiếu bầu" bar there switches back to "Thuyết minh". The phone sheet and
> its bottom tab bar are unchanged.
>
> **Update 09/12/2026 (owner): full-screen Twin.** The owner approved a demo in which the Twin fills the whole live
> Tour page and everything else floats over it. The page header, the corner lens, the panel and the "Dòng sự kiện"
> strip are cards on top of the Twin, which no longer sits in a column of its own. The page measures how far those cards
> cover each edge and the camera's view offset (`web/src/features/digital-twin/view-inset.ts`) slides the image so the
> robot and the framed stops are drawn in the uncovered part; a view with several points is framed for the uncovered
> part's shape. From a tablet up the panel folds to a 72 px rail of tab icons, and any tab opens it again. On a phone
> the sheet has three heights (tabs only, about half the screen, almost the whole screen): the handle can be dragged or
> tapped, "Thuyết minh" opens it half way and any other tab opens it fully; the event strip shows only the newest event
> as a short toast above the sheet. The device rules above are unchanged: a phone still opens on the 2D map and loads
> the 3D model only after "Xem 3D", and the slow-device guard still falls back to 2D.
>
> **Update 09/12/2026 (owner): full-screen Twin in the waiting room and on the end screen.** The owner asked for the
> same layout around the Tour. The route preview ("Xem trước tuyến") and the journey ("Hành trình của bạn") still start
> folded and download no 3D model until opened, on every device. Opened, the Twin fills the window like the live page:
> the header floats as a card along the top and the covered edges are measured into the view offset. In the waiting
> room the camera lens at the top left holds the countdown where the robot's picture will appear, and the welcome, the
> stops ahead and the tabs float in a panel on the right that folds to its rail (a sheet along the bottom on a phone).
> On the end screen the result card floats on the left, where its text starts, with the replay on the Twin beside it;
> on a phone it is a sheet opened half way. "Thu gọn bản đồ 3D" folds the map and brings back the page as it was. The
> slow-device guard applies here too: below 24 FPS for 5 s the map closes and a notice takes its place until a reload,
> since these screens have no 2D map. A Tour cancelled before it started shows no map, as before.

> **Update 09/12/2026 (owner): the 3D model of the Tour's map.** The owner asked for the Twin to show the model of the
> map the Tour runs on, not always the NVH model. The live page, the waiting room and the end screen draw the model
> the map is fitted to in `map-config.ts` (`scene.modelKey`): NVH for map2 and test123, FPT HCM floor 1 for
> `tang-1-khu-1-v1`, the Beta café for the Betea and Beta maps. A map fitted to none of these campus models, or not
> fitted at all, keeps the 2D map or the notice, as before. The robot, the stops and the camera use that map's own fit.
>
> **Update 10/12/2026 (owner): vote in the mode the viewer is in.** The owner asked for a switch between the stream and
> the 3D map, and for the vote not to pull the viewer to another view. Where the Twin can open, a "Xem 3D" / "Xem nhẹ"
> switch sits above the picture and the choice is kept per Tour as before. In "Xem nhẹ" the ballot lies over the bottom
> of the video: each candidate shows the first sentence of its stop, a bar runs down with the clock, and the card folds
> to one line to clear the picture. It offers "Xem trên bản đồ 3D" only where the Twin can open and the slow-device
> guard has not tripped; opening it keeps the vote already cast. In 3D the ballot stays beside the map with the camera
> flight and the "Bầu" buttons above. The page never switches mode by itself when a ballot opens. While the fallback
> video plays the card says the vote is paused, as in ADR-0075. A shared room gets larger choices and "Phòng đã bầu".
> While votes are taken the browser tab reads "(Đang bầu) ...". A device the guard switched to 2D gets "Thử lại 3D",
> which clears the guard and opens the Twin again. In "Xem nhẹ" the guide tab keeps only the locked POIs. No API or
> schema change; the waiting room does not open the Twin by default because of this update.
>
> **Update 10/12/2026 (owner): console layout on a wide screen.** The owner approved a console demo in which nothing
> floats over the Twin. From 1200 px wide the live Tour page in "Xem 3D" has three columns under the header: on the
> left the current stop with the progress, the "Lộ trình" list and the "Dòng sự kiện" log running down (with the
> "Hoạt động của bạn" counts); the Twin alone in the middle; on the right the robot camera in a card with its swap and
> minimise buttons, and under it the panel with the ballot and the tabs. The "Lộ trình" tab is dropped there, since the
> left column lists the stops, and the panel does not fold to a rail. Swapping still trades the two boxes in place: the
> video takes the middle and the Twin the camera card, so neither the stream nor the scene reloads. The Twin needs no
> view offset and draws no dotted line to the lens. This replaces the no-journey-column update and the full-screen
> live page from 1200 px only; below 1200 px, in "Xem nhẹ", in the waiting room and on the end screen the page stays as
> before. The light and dark themes and the device rules are unchanged. No API or schema change.
>
> **Update 10/12/2026 (owner): the mode switch goes with the camera.** In "Xem 3D" the "Xem 3D" / "Xem nhẹ" switch
> moves out of the current-stop card to the camera, so it is pressed where the viewer watches the stream: in the
> console it heads the camera column above the camera card, with both halves as wide as the card; below 1200 px it sits
> under the camera lens (under "Hiện camera robot" once the lens is folded); on a phone it sits beside the lens head as
> two icons that keep their labels as names. In "Xem nhẹ" it stays above the picture. The Twin's camera also stops
> farther from what it flies to when no distance is given ("Theo robot" and "Từ trên cao"): 8 m, or 11 m looking
> straight down, instead of 3 m. No API or schema change.
>
> **Update 11/12/2026 (owner): the robot's way to its next stop.** The owner asked for the Twin to show, one leg at a
> time, where the robot is driving: while the robot drives to a stop a white dashed line runs from the robot to that
> stop; it disappears when the robot arrives and the next leg's line appears when it leaves. The line follows the
> robot's own Nav2 plan, so the owner chose to give Viewers the plan Staff already get (ADR-0082): the Student
> `robot-position` read gains an additive, nullable `plannedPath` (`[{ x, y }]` in the map frame), returned only while
> the plan is within the Fleet Sync pose freshness window, the same rule as the Staff `plannedPathFresh`. The web draws
> it from the robot on when it ends within 1 m of the stop the Tour drives to (the Staff mini map's rule, ADR-0082
> item 4), else a straight line to that stop, which shows where the robot will stop and not its way. While the line
> is drawn it replaces the stop-to-stop "next" leg. In "Theo robot" the line is wider, white and glows. Nothing else
> about the robot is exposed and no schema changes.

### 1. Two device levels

| | Computer / screen ≥ 10 inch (`full`) | Phone |
|---|---|---|
| Main frame | The livestream video | The livestream video |
| Twin 3D | On by default, smaller than the video, can be collapsed | Off by default; can be turned on when the device is capable (`phone-capable`) |
| Map instead of the Twin | — | A small 2D map showing the robot's real position |
| How to vote | Tap a POI on the Twin; the ballot buttons stay | The ballot buttons, as today |

"Capable" means: WebGL2 is available; `navigator.deviceMemory` ≥ 4 when the browser reports it (not reported counts
as capable); while the Twin runs, a frame rate below 24 FPS for 5 seconds in a row switches it back to the 2D map with
a one-line notice. The 3D model is downloaded only when the Twin is turned on (expanded); a collapsed or off Twin loads
nothing.

User documentation states: **"Trải nghiệm đầy đủ trên màn hình từ 10 inch; điện thoại được hỗ trợ ở mức xem và
bầu."** This is a limit of the experience, not a ban on any device.

### 2. State of one POI on the Twin

When several states apply, the highest one is shown (1 = highest):

| Priority | State | Meaning | Look |
|---|---|---|---|
| 1 | `CURRENT` | The robot stands at this POI | Bright, a guiding ring and the POI name |
| 2 | `LOCKED` | Locked by the Operator (ADR-0065 rule 8) | Lock icon; tapping shows the reason |
| 3 | `VOTABLE` | A candidate of the open ballot | Gentle pulse, vote count shown |
| 4 | `NEXT` | Decided, the robot is going there | Highlighted outline, the next leg drawn |
| 5 | `VISITED` | Already visited | Faded, check mark |
| 6 | `SKIPPED` | Skipped | Faded, strike mark |
| 7 | `REMAINING` | Not yet visited, no other state | Normal |

The state comes from the server's data (`stops[].progress`, `lockReason`, `ballot`), never inferred from `StopOrder`.
A POI that is also the row's own vote (`myVote`) carries the mark "Phiếu của bạn" in addition to its state.

The whole ballot also has a phase:

- `PAUSED`: the fallback video plays (ADR-0075 update 2026-12-02, `ballot.paused`). The candidates stay visible with
  their counts but cannot be voted for.
- `CLOSING`: `closesAt` has passed and the page waits for the server's `decision`.

**No "Chưa tới được" (unreachable) state.** Under ADR-0065 a voting route is `LEGS_INCOMPLETE` until PASS runs cover
every permitted leg, and a `LEGS_INCOMPLETE` route can neither create a Tour nor mark one READY. Every remaining POI of
a running voting Tour is therefore reachable from where the robot stands; ADR-0065's coverage rule stays unchanged.

### 3. Voting on the Twin

1. Tapping a POI opens its card: name, short description, state in words, vote count, "Phiếu của bạn" when it is the
   row's vote, and the lock reason when locked.
2. Only the card's **"Bầu điểm này"** button sends the vote, and only while the POI is `VOTABLE` and the ballot is
   open (not `PAUSED`, not `CLOSING`). A tap never votes by itself, so rotating the camera cannot change a vote by
   mistake.
3. Changing a vote = opening another POI's card and pressing "Bầu điểm này". ADR-0065 rules (one vote per roster row,
   changeable until close, refusals `VOTE_CLOSED`, `VOTE_CANDIDATE_INVALID`, `VOTE_PAUSED`) are unchanged; the Twin
   uses the existing `PUT /api/student/tours/{tourId}/vote`.
4. The ballot buttons and the Twin read one shared source of ballot data in the web and always agree.
5. On a shared-screen row the card says the vote counts once for the whole room ("Một phiếu cho cả phòng").

### 4. Position source for Viewers

- **New endpoint:** `GET /api/student/tours/{tourId}/robot-position`, authenticated with the Student session cookie
  exactly like `/view`.
- It returns only the robot assigned to that Tour, and only while the Tour is `RUNNING`; otherwise the data is null
  (not an error). A session not valid for that Tour gets the same refusal as `/view`.
- Response fields: `x`, `y`, `yaw`, `headYaw` (nullable), `stale`, `at` and `mapKey`, in the robot's map frame.
  `stale` follows the existing Fleet Sync freshness rule (`FleetSyncFreshness`), not a new threshold. No robot code,
  address or technical status is returned.
- The web polls it every 1–2 seconds while the Tour is `RUNNING` and the tab is visible, and interpolates between
  samples for drawing.
- `/view` gains an optional `position` per stop and the view's `mapKey` (the map of the route revision the Tour runs).
  Both are additive and nullable, so older clients keep working.
- The calibration from map coordinates to the 3D scene and to the 2D map image stays in
  `web/src/features/digital-twin/map-config.ts`. An uncalibrated map shows a notice instead of drawing the robot in a
  wrong place.

### Out of scope

- Any Viewer command to the robot or its camera head.
- Emoji or reactions from Viewers (needs new backend work).
- SignalR or any push channel for Viewers (ADR-0065 addendum: Viewers poll).

## Rejected alternatives

- **Vote on the first tap.** Rotating or panning the camera on a touch screen easily lands on a POI and would change a
  vote by accident.
- **Twin 3D on by default on every device.** Phones with weak GPUs drop frames and drain the battery while the video
  must keep playing; the 2D map gives the position at a fraction of the cost.
- **An "unreachable" POI state with a relaxed leg-coverage rule.** It would let a voting Tour run on legs never tested
  on the robot, against ADR-0065's coverage evidence and its reservation estimate.
- **Reusing the Staff Fleet Sync hub for Viewers.** It carries every robot and technical fields; a Tour-scoped,
  session-checked read exposes only what a Viewer may see.

## Consequences

- One more Student read polled every 1–2 seconds per open Viewer page; it must stay light (in-memory telemetry plus the
  minimum session and Tour checks).
- The Viewer page gains a lazily loaded 3D bundle and model; the performance limits in
  `web/docs/digital-twin-performance.md` apply to it as to the Staff Twin.
- The 2D map and the Twin show the robot only after the map has been calibrated in `map-config.ts`; until then the
  page says the position is not available, which is the correct behaviour.
- No schema change is expected (stop poses and map keys are already stored for routes and their POIs); if implementation finds
  one necessary, it is a separate decision.

## Status

Accepted 08/12/2026 by the repository owner. Implemented 08/12/2026:

- Backend: `/view` `mapKey` and `stops[].position`, and the Student `robot-position` endpoint
  (`docs/architecture.md`, "Viewer robot position and Twin 3D").
- Web: `web/src/features/student/viewer-twin/`. The Twin is the main view (Twin-first update above) on a wide capable
  screen and behind "Xem 3D" on a capable phone, with the 2D fallback and the slow-device guard. The stop card is shared by 3D and 2D.
  The camera flies to the stop the vote decided, draws the next leg and returns to the robot after 3 s; the robot head's
  view cone is drawn when the head reports. The waiting room has a route preview and the end screen a journey replay.
  Each candidate carries its own "Bầu" button on the map, and the camera frames the robot and every candidate while a
  ballot is open (vote-on-the-map update above). The event strip with the activity chips, the three camera views and
  the dark theme follow the viewer layout and no-journey-column updates above. The live Tour page, the waiting room
  and the end screen follow the full-screen Twin updates above (09/12/2026). Each screen draws the 3D model of the
  Tour's map (model-of-the-map update above). The mode switch, the ballot over the video, "Thử lại 3D" and the
  "(Đang bầu)" tab title follow the vote-in-the-mode update above (10/12/2026). From 1200 px the live page in
  "Xem 3D" is the three-column console (console update above, 10/12/2026).
  Covered by `web/e2e/viewer-twin.e2e.ts` and unit tests.

Not covered yet:

- ~~No map has a calibrated 2D drawing (`student2d.calibrated` in `map-config.ts`), so the 2D map draws no stop or robot
  and says so.~~ Superseded by [ADR-0099](0099-viewer-2d-map-from-robot-scan.md): the 2D map is the robot's scanned
  map, which needs no calibration.
- The journey replay flies the camera along the visited stops. Nothing records the robot's real path.
- The view cone is drawn on the light robot marker only; the CAD head model does not turn.
- Draw calls and FPS on Viewer devices have not been measured on real hardware.
