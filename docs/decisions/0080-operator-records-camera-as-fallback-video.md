# ADR-0080: The Operator records the robot camera as a fallback video

- **Status:** Proposed 02/12/2026 by Thành at the owner's request (a record button on Live Operations whose recording
  becomes a Tour's fallback video). Implemented in web only, with no API or schema change; needs the owner's
  acceptance because it lifts "no routine recording" of `docs/requirements/campus-tour-scope.md` for this one case.
  Amended 05/12/2026 at the owner's request: the recording carries the stop narration (see "Amendment: narration
  sound"), which adds one read-only field to GET Tour.
- **Related:** ADR-0063 (Staff upload the fallback video to Cloudinary), ADR-0075 (the Operator switches Viewers to
  it, marks per stop), ADR-0052 / ADR-0055 (camera lease and relay), ADR-0054 §4 (a run without Viewers is not a
  Tour), ADR-0077 (Viewer personal data erasure), `docs/architecture.md` (fallback video).

## Context

A Tour's fallback video is a prerecorded walk of the route that Viewers watch when the robot cannot run. Staff film
it some other way and upload the file in the Tour form (ADR-0063). The robot already films the same route on every
Tour, and the Operator watches that camera on Live Operations. Recording it there is the cheapest way to get a
fallback video that matches the route.

Three things stood in the way:

1. The scope excludes "routine recording" (`campus-tour-scope.md` §1 and §8).
2. The fallback video belongs to a Tour, and a Tour can only be edited while it is SCHEDULED and has never been
   operated (`TourPreparation.Permissions.CanEditMetadata`, otherwise 409 `TOUR_LOCKED`). The running Tour cannot
   take its own recording. Routes have no fallback video (`SaveRouteRevision` clears the old field, ADR-0031).
3. The camera may film people on campus who are not part of the Tour.

## Decision

1. **Deliberate, not routine.** Nothing is recorded unless the Tour's Operator presses "Bắt đầu ghi" on Live
   Operations while the Tour is RUNNING, and recording ends when they press "Dừng ghi", when the size limit is
   reached, or when the page is left. Only the Operator of that Tour sees the button (a web rule: the upload endpoint
   stays Staff-wide, as in ADR-0063). The scope line "no routine recording" still holds for everything else.
2. **In the browser, picture only.** The browser copies the live camera picture onto a 1280x720 canvas and records
   that canvas with `MediaRecorder` (MP4/H.264 where the browser can, else WebM), 24 frames per second, about
   600 kbit/s, no sound. While the camera has no picture the recording pauses, so the file holds no frozen frame. The
   recording stops by itself near 95 MB, under the 100 MB a fallback upload takes (about 20 minutes). The recording
   lives only in that browser tab until it is saved; leaving the page asks first and then loses it.
3. **Review, then save or discard.** After stopping, the Operator plays the recording back and either discards it
   (with a confirmation) or saves it as the fallback video of **another SCHEDULED Tour on the same route** in the
   next 60 days that can still be edited. Saving uploads the file with the existing signed direct upload
   (`POST /api/staff/manage/tours/fallback-video-upload`, an `authenticated` Cloudinary asset) and puts the reference
   on that Tour with the existing `PUT /api/staff/manage/tours/{id}`. The new video replaces the Tour's current one
   and starts without marks (ADR-0075); the Operator sets the marks in that Tour's edit page. A failed save can be
   retried, or sent to another Tour, without uploading again. The Operator can also download the recording as a file
   (`ghi-hinh-{tourId8}.webm|mp4`) to that computer, for example when no later Tour exists yet, and upload it later in a
   Tour's edit page; a downloaded or saved recording no longer makes leaving the page ask first.
4. **Same storage and playback as an uploaded video.** A saved recording is an ordinary fallback video: private on
   Cloudinary, played to Viewers only through the relay path `fallback-{tourId}`, switched by the Operator. A
   recording that is uploaded but not attached to any Tour (the save failed after the upload) is left on Cloudinary,
   like an abandoned upload in the Tour form.
5. **People in the picture.** The camera points along the route, but passers-by and the safety attendant may be in
   it. Before saving, the Operator reviews the recording and discards it if it shows people who did not agree to be
   filmed. ADR-0077 erases Viewer roster data only; it does not cover camera footage, and a fallback video stays
   until Staff replace it. Whether recordings need consent signs on the route or a retention limit is left to the
   owner.

## Consequences

- No API, schema or contract change: the recorder uses the fallback upload and the Tour update that exist.
- The recording cannot become the fallback of the Tour it was made on, nor of a route; a later Tour on the same route
  must exist (Staff can create it in another tab while the recording waits), or the Operator downloads the file and
  uploads it once that Tour exists. A downloaded file is outside the system: deleting it is up to whoever holds it.
- A Tour that ends while a recording is in progress or unsaved keeps the recorder on the page until it is saved or
  discarded; closing the tab or reloading still loses it.
- Recording depends on the Operator's browser (Chrome or Edge recommended) and keeps the file in memory, about
  4.5 MB per minute.

## Not decided here

- Recording a rehearsal run without Viewers (not a Tour, ADR-0054 §4).
- Attaching one recording to several Tours, or a fallback video per route.
- Retention of fallback videos and any consent signage on the route.

## Amendment: narration sound (05/12/2026)

The first recordings had no sound: the camera stream carries none, and the narration is voiced only in each Student's
browser. A fallback video without the narration does not show the Tour Viewers saw. The owner chose to use the
narration file the server already has, rather than recording system sound or a microphone.

1. **Same file, same moment.** While a RUNNING Tour presents a stop (OBSERVING), Staff GET Tour
   (`/api/staff/manage/tours/{id}`) adds `narration: {poiId, audioUrl, startsAt, serverTime}`: the file the Student
   page plays at that stop (the POI's own audio file, else the server voice `/api/narration-audio/{revisionId}` of
   ADR-0081) and the narration clock's start. It is null in every other step and when the stop has no file.
2. **Mixed in the browser, into the recording only.** The recorder opens a Web Audio track from the Operator's "Bắt
   đầu ghi" click and adds it to the canvas stream; the MIME types naming AAC or Opus come first and the sound is about
   64 kbit/s. Each arrival's file is played into that track once, at the narration clock's start plus the live video's
   delay (1.2 s, as on the Student page), so the voice lands with the recorded picture; a recording started late picks
   the narration up where the Viewers are. It is not sent to the speakers, so the Operator does not hear it twice.
3. **What stays silent.** A stop read by the browser voice (no POI file and no server voice configured) has no file,
   so that part of the recording has no sound. A file that cannot be loaded (for example a POI file on another site
   without CORS) leaves that part silent and the recorder says so. Q&A answers, Operator speech and room sound are
   never recorded.
4. **Size.** Picture and sound together are about 664 kbit/s (about 5 MB a minute), so the 95 MB stop comes after
   about 19 minutes instead of 20.
