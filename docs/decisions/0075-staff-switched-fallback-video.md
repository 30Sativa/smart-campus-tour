# ADR-0075: Staff switches Viewers to the fallback video, kept in step by POI

- **Status:** Proposed 28/11/2026 by team member Thành; stage 1 implemented (switch, history, Viewer notice and label).
  Stage 2 point 7, first half (Staff set the POI marks with the video), implemented 28/11/2026; seeking on the relay and
  point 8 are not. Needs the repository owner's acceptance.
- **Partially supersedes:** ADR-0063 decision 2 (the Viewer's browser switched to the fallback video by itself whenever
  the live picture was lost, played it from the start in a loop and played its sound).
- **Keeps:** ADR-0063 decisions 1 and 3–6 (Cloudinary `authenticated` asset, relay path `fallback-{tourId:N}`, token
  kind `F`, reaper, End Early ends it, the browser never learns the address).
- **Related:** FR-25/FR-38, `campus-tour-scope.md` §6 ("During RUNNING fallback: mute live audio … return to live at a
  waiting POI and replay that POI guide").

## Context

When the Quest headset loses its picture, every Viewer's browser switched on its own, each at its own moment. A
flickering headset made the picture and the label change back and forth. The recording always started at its first
second, so it showed a corridor the robot had left long ago. Staff could not tell what Viewers were seeing, and
nothing in the Tour history said that Viewers had watched a recording.

Losing the headset picture is not a safety event: the robot, its map position, the approved narration and Q&A keep
working. Only the picture is missing.

## Decision

1. **Staff decides, not the browser.** A RUNNING Tour has a video mode, `LIVE` (default) or `FALLBACK`. Only the
   Tour's Operator changes it, with `PUT /api/staff/manage/tours/{id}/video-mode` `{mode, reason}` (reason 1–500
   characters). Switching to `FALLBACK` needs an uploaded fallback video (ADR-0063 decision 1). Asking for the mode
   the Tour already has is 409 `VIDEO_MODE_INVALID`, as is any request outside RUNNING. No automatic switching in
   either direction: the console offers "Chuyển sang video dự phòng" and, while on the recording, "Chuyển về trực tiếp".
2. **History.** Every switch writes a Tour event, `VIDEO_FALLBACK_STARTED` or `VIDEO_LIVE_RESTORED`, with the actor,
   the time and the reason (`ReasonNote`). The mode is the newest of these two events; a Tour with none is `LIVE`.
   There is no new column: the mode survives an API restart because it is the history.
3. **Who may watch the fallback.** ADR-0063 decision 3, plus: the Tour's mode is `FALLBACK`. Switching back to `LIVE`
   therefore makes the relay's reaper cut every open fallback connection within its 5 s check, copied URLs included.
4. **Viewer.** The Student view carries `progress.videoMode` and `progress.videoModeSince`. On `FALLBACK` the page
   first shows a notice ("Hình trực tiếp tạm gián đoạn. Đang chuyển sang bản ghi hành trình…") for a few seconds, then
   plays the recording with the label **"Bản ghi hành trình – không phải trực tiếp"**. On `LIVE` it shows a short
   "Đã trở lại hình trực tiếp" notice. A lost live picture in `LIVE` mode shows the reconnecting message, never the
   recording.
5. **Sound.** The recording always plays muted. The approved POI narration (ADR-0060) keeps playing on the page as
   usual, so the guide's words follow the POI the robot is really at.
6. **Back to live.** The console recommends switching back while the robot stands at a POI, so Viewers hear that POI's
   narration again with the live picture. It is a recommendation, not a check.

### Stage 2 (marks and relay seek implemented; "stay on recording" not)

7. Staff enter, at upload, the start second of each POI in the recording.
   **Implemented (marks only):** the create/update Tour `configuration` takes `fallbackVideoMarks
   [{revisionStopId, startSeconds}]` and GET Tour returns them in recording order. They are stored without a schema
   change as a `FALLBACK_VIDEO_MARKS_SET` TourEvent (actor = Staff who saved; DataJson names the video URL and the
   marks). Only the newest such event counts and only while its URL is still the Tour's `fallbackVideoUrl`, so a new
   video starts without marks. Rules: a mark needs a fallback video, one mark per stop of the Tour's route revision,
   0–86 400 s, at most 100; stops may be left without a mark (not in the recording), and the order is not forced to
   follow the stop order because a voting route may be recorded in another order. Omitting the field on update keeps
   the marks. In the form Staff type phút:giây per stop, or play the file just uploaded locally and take the current
   moment; a mark past the end of that file blocks saving.
   **Implemented (relay seek, 2026-12-02):** on `FALLBACK` the recording starts at the mark of the POI the robot is
   driving to (or, when not driving, the POI it last reached) and jumps to the next POI's mark when the robot reaches
   it. The relay's publisher asks `GET /api/internal/stream-relay/fallback-position` at start and every 3 s; the answer
   is `<segment> <seconds|->`, where the segment changes only on arrival at a POI (a new stop visit). It starts ffmpeg
   with `-ss <seconds>` and stops and restarts it when the segment changes to a mark it is not already playing from, so
   the drive between two POIs keeps showing the previous POI's footage (the drive in the recording) and a publisher
   started mid-leg begins at the POI ahead. Before the first POI, at a POI without a mark, or with no marks, it plays
   from the beginning or keeps playing. A restart drops the relay publisher for a moment, so Viewers see the player
   reconnect at each jump. A failed ask keeps the video playing.
8. Only then the console adds "Ở lại bản ghi đến hết Tour". **Not implemented.** Staff should still switch back as
   soon as the headset works again.

## Rejected alternatives

- **Automatic switching on picture loss (ADR-0063).** A flickering headset makes the picture jerk and the label change
  constantly; each Viewer switches at a different time; Staff do not know what Viewers see.
- **One looped recording for the whole Tour.** The picture drifts away from the robot's real place on the route.
- **Second-accurate sync.** The robot's speed differs from the rehearsal run; POI granularity is enough.

## Consequences

- One API call and one Tour event per switch; the mode read is one indexed query on `TourEvents` per Student view poll
  and per fallback relay check.
- Viewers who never get a switch never see the recording, even if their own connection to the relay fails; they see the
  reconnecting message.
- The Staff detail returns `video {mode, since, actorName, reason, hasFallbackVideo}` for a RUNNING Tour.
- Recordings are stored in an external media storage service (Cloudinary); the platform keeps only the URL and POI
  timestamps.
- POI-synchronised playback is implemented at POI granularity (decision 7); "stay on recording" is deferred (Could,
  out of V1 acceptance).
- Not verified here: the relay on the real host, reaper timing after switching back, browser autoplay of the muted
  recording. The hardware test must cover them.

## Update 2026-11-30

Implementation checked against the code at `223c0310` (no behaviour change in this update):

| Part | State |
|---|---|
| Decision 1, Operator switches `LIVE` / `FALLBACK` (`PUT /api/staff/manage/tours/{id}/video-mode`, 409 `VIDEO_MODE_INVALID`) | Implemented (`SetTourVideoModeCommand`) |
| Decision 2, Tour events `VIDEO_FALLBACK_STARTED` / `VIDEO_LIVE_RESTORED` with actor and reason; mode read from them | Implemented |
| Decisions 3–5, relay entitlement by mode, Viewer notice and label "Bản ghi hành trình – không phải trực tiếp", recording muted, narration kept | Implemented (backend and web); relay timing on the real host unverified |
| Decision 6, recommendation to switch back at a POI | Implemented as console text |
| Decision 7 first half, per-POI marks `fallbackVideoMarks` stored as `FALLBACK_VIDEO_MARKS_SET` and returned by GET Tour | Implemented |
| Decision 7 second half, **the recording starts at the POI the robot is at and jumps at the next POI** (relay seek, ffmpeg `-ss`, restart on POI change) | **Not implemented.** Playback starts from the beginning of the recording |
| Decision 8, "Ở lại bản ghi đến hết Tour" | **Not implemented** (deferred, Could, out of V1 acceptance) |

Status unchanged: Proposed, needs the repository owner's acceptance.

## Update 2026-12-02

Decision 7 second half implemented: `GetFallbackVideoPositionQuery` (backend) and the generated
`mediamtx-relay-fallback` script (`robot/quest-stream/relay/install-relay.sh`) seek the recording to the robot's POI
and restart it on arrival at the next POI, as described under decision 7. No schema change; the relay host must
re-run `install-relay.sh` to get the new publisher (an old publisher with a new backend, or a new publisher with an old
backend, plays from the beginning as before). Not verified here: ffmpeg `-ss` with `-stream_loop` on the real Cloudinary
source, how long Viewers' players take to reconnect after a jump, and the relay on the real host. The hardware test
must cover them.

## Update 2026-12-02: no vote while the fallback video plays

Requested by the user on 02/12/2026: Viewers watching the recording do not see the robot's real surroundings, so they
must not vote for the next POI (ADR-0065) while the Tour is in `FALLBACK`.

- `PUT /api/student/tours/{id}/vote` answers 409 `VOTE_PAUSED` for an open ballot while the mode is `FALLBACK`. The check
  runs under the Tour root lock that the switch also takes, so no vote lands after the switch.
- The Student view's `ballot` gains `paused` (true for an open ballot in `FALLBACK`). The page keeps the options and the
  counts on screen but disables them, says "Đang phát bản ghi hành trình nên tạm dừng bầu chọn. Bạn bầu lại được khi hình
  trực tiếp trở lại." and drops the vote mark on the guide tab. The Staff detail's ballot is unchanged (`paused` false).
- Nothing else changes: votes cast before the switch still count, the ballot still closes at the dwell deadline or at
  Next and is decided by ADR-0065 rule 6 from the votes it has (no votes gives `NO_VOTES`). Switching back to `LIVE`
  before the close lets Viewers vote again.
- Tests: `TourVotingSqlTests.WhileTheFallbackVideoPlays_TheOpenBallotIsPaused_AndVotesAreRefused_UntilLiveReturns`
  (SQL) and `StudentBallotBox.test.tsx` (web).

Status unchanged: Proposed, needs the repository owner's acceptance.

## Update 2026-12-03: Operator selects the current POI

Owner-requested correction: when switching to FALLBACK, the Operator must explicitly select
`revisionStopId`, a stop of this Tour's route revision with a mark in its current fallback video.
Missing/empty selection is a validation error; a stop without a current-video mark is 409
`VIDEO_MODE_INVALID`. Existing Operator, RUNNING, video and reason checks still apply.
The switch event stores the selected stop, video URL and start second in DataJson; no schema change.
The relay uses the switch event id formatted as 32 lowercase hexadecimal digits as its segment and the saved second as its initial seek.
Robot arrivals no longer change that segment, so the recording continues without automatic POI jumps.
Switching back to LIVE is unchanged. Legacy switch events without selection retain their old
robot-derived position until the next Operator switch. The console blocks FALLBACK if no route
stops have video marks. Real relay playback and transition latency still require a host test.
