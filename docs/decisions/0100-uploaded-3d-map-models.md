# ADR-0100: Technical Staff upload a 3D model for a map version, stored on Cloudinary

- **Status:** Proposed 13/12/2026 at the request of team member Thanh ("lưu map trên cloudinary", after asking how a
  3D map made from the robot's 2D scan gets onto the system); implemented 13/12/2026 at the same request ("duyệt code
  đi"), schema v1.37. **Pending the repository owner's acceptance**, including Decision 9.
- **Date:** 2026-12-13
- **Related / updates:**
  - Extends [ADR-0091](0091-viewer-digital-twin.md) (3D Twin, its calibration in
    `web/src/features/digital-twin/map-config.ts`) and [ADR-0099](0099-viewer-2d-map-from-robot-scan.md) (every map
    version already has a 2D map for Viewers; this ADR only adds optional 3D).
  - Uses the map versions of ADR-0041/ADR-0092 (`MapVersions`, immutable once uploaded) and the signed Cloudinary
    direct upload already used by ADR-0063 (fallback video), ADR-0064 (avatar) and ADR-0078 (evidence photos).
  - `web/docs/digital-twin-performance.md` (download and draw-call budget).

## Context

A Tour has a 3D Twin only when `map-config.ts` holds an entry for its `MapKey`. Today that means three hand-built
models committed to the repository (`web/public/models/simulator-map/NVHSV_Tang6_V3_modern_v2.opt.glb`,
`web/public/models/fpt-hcm/fpt-hcm-tang1.glb`, `web/public/models/fpt-beta/fpt-beta-lobby.glb`), each with a
transform measured by a developer and pasted into code, then a web redeploy.

Nothing else can add 3D:

- The robot only produces the 2D SLAM map (PGM + YAML). No endpoint, table or storage accepts a 3D model.
- Every rescan or edited package gets a new `MapKey`, so even an existing model needs a new code entry
  (`map2-v1`, `map2-v2` and `test123-v1` are three entries for one NVH model).
- A model built 1:1 on the scan (as Beta was) needs no landmark fitting at all, yet still needs a developer.

The team wants Technical Staff to build a 3D model from the scanned 2D map (outside the system, in any 3D tool) and
put it on the system themselves, stored on Cloudinary like the other uploaded media.

## Decision

1. **One optional 3D model per map version.** A Technical Staff user may attach a `.glb` to any map version that is
   not retired. The map version itself stays immutable; the model is a separate record that can be replaced or
   removed. At most one model is active per version.
2. **What a model must be.** glTF 2.0 binary (`.glb`), self-contained (no external `uri`), metres, Y up, the floor
   at the lowest point. Meshopt compression is allowed (the web loader already decodes it); Draco and KTX2 are not.
   At most **10 MB** (the Cloudinary Free plan image limit). Above 4 MB, the budget in
   `web/docs/digital-twin-performance.md`, the page warns but accepts it. The browser checks the `glTF` magic header,
   the version and the size before uploading.
3. **Signed direct upload to Cloudinary.**
   `POST /api/technical/map-versions/{id}/model-upload` (Technical Staff) signs one upload with
   `resource_type: image`, `format: glb`, public ID `smartcampus/map-models/{random:N}`. The browser posts the file
   to Cloudinary and gets back the delivery URL. The backend never receives the model bytes. Without Cloudinary
   configuration it returns 503 `MAP_MODEL_UPLOAD_UNAVAILABLE`, as the other uploads do.
4. **Calibration is saved with the model, as a similarity fit.** The ROS `map` frame maps to the model plan by
   rotation, uniform scale and translation:
   `plan = s · R(θ) · (x, y) + (x0, y0)`, drawn at glTF `(plan.x, floor, −plan.y)`. This is the same form as the
   three fits now written in `map-config.ts`. Two ways to give it:
   - `IDENTITY`: the model was built 1:1 on the scan (θ = 0, s = 1, x0 = y0 = 0), as Beta was.
   - `LANDMARKS`: three or more pairs of (map x, y) and (model x, z) points, for example building corners read in
     RViz "Publish Point" and in the 3D tool. The **server** computes the least-squares fit and its residuals and
     stores the pairs, θ, s, x0, y0, the median and maximum residual. It refuses collinear points
     (`MAP_MODEL_LANDMARKS_INVALID`) and accepts any residual, but the page shows it.
5. **Check before saving.** The Technical page loads the uploaded model, draws the version's 2D scan flat on its
   floor with the proposed fit and lets the user turn the scan on and off. Saving
   (`POST /api/technical/map-versions/{id}/model` with `requestId`, the Cloudinary URL, the file SHA-256 computed in
   the browser, the size and the calibration) is idempotent on `requestId` and accepts only a URL of this cloud
   under `smartcampus/map-models/`. Saving over an active model removes the old one in the same transaction.
   `DELETE /api/technical/map-versions/{id}/model` removes the active model. A removed model is kept for audit.
6. **Reuse after a rescan or an edit.** A model URL is not tied to one version, so the same model and fit can be saved
   on a new version of the same area (the page offers "Dùng lại mô hình của phiên bản trước" when the previous
   version has one). The user must still check it on the new scan; an edited package usually keeps the frame, a
   rescan usually does not.
7. **Who reads it.**
   - `GET /api/maps/versions` and `GET /api/maps/versions/{id}` (Staff and Technical Staff) add nullable
     `model { url, sha256, sizeBytes, theta, scale, x0, y0, fitMethod, medianResidualMeters, uploadedAt }`.
   - Student `GET /api/student/tours/{tourId}/view` adds nullable `model { url, theta, scale, x0, y0 }` for the
     Tour's route revision's map version. Nothing else about the record is exposed.
8. **How the web chooses.** A `map-config.ts` entry, hand-tuned with its own lighting and decor, still wins for its
   `MapKey`. Otherwise an active uploaded model gives the map a 3D Twin: the web loads the URL, fits it to the view by
   its bounding box (the generic path of `prepareCampusModel` already does this), applies the saved fit and treats it
   as calibrated. Without either, the map stays 2D only, as ADR-0099 describes. Staff twins and the Viewer use the
   same rule.
9. **Public, hard-to-guess links.** As with avatars and evidence photos, the model is a public Cloudinary asset whose
   random public ID is its only protection. Cloudinary's `authenticated` delivery would not help: every Viewer
   browser must download the file, and a signed delivery URL does not expire on the Free plan, so it leaks as easily
   as the public one. Anyone holding the URL can download a 3D model of the indoor area. **The owner should accept
   this exposure explicitly.**
10. **Schema v1.37 (additive).** New table `dbo.MapVersionModels`: `Id`, `MapVersionId` (FK), `ModelUrl`,
    `ModelSha256 BINARY(32)`, `SizeBytes`, `FitMethod` (`IDENTITY`/`LANDMARKS`), `Theta`, `Scale`, `X0`, `Y0`,
    `LandmarksJson` (null for `IDENTITY`, `ISJSON` check), `MedianResidualMeters`, `MaxResidualMeters`,
    `UploadedByUserId`, `UploadRequestId` (unique), `UploadedAt`, `RemovedAt`, `RemovedByUserId`, plus a filtered
    unique index on `MapVersionId WHERE RemovedAt IS NULL`. Patch `upgrade-v1.36-to-v1.37-map-version-models.sql`.
11. **No cleanup on Cloudinary.** A removed or never-saved upload stays on Cloudinary, as in ADR-0078.

## Rejected alternatives

- **Keep committing models to the repository.** Works for three venues, but every rescan or new area needs a
  developer and a redeploy, which is the problem this ADR solves.
- **Store the model bytes in SQL Server**, as map packages are. A model is 1 to 10 MB, read by every Viewer and Staff
  twin. Serving it from the API costs EC2 bandwidth, and the database grows with every replacement. Cloudinary is
  already set up for larger media.
- **Generate the 3D model automatically from the PGM** (extrude occupied cells into walls). Gives a grey maze without
  doors, furniture or materials; it can come later as one more way to make a `.glb`. This ADR only decides how a
  model gets stored, fitted and shown. *Update 16/12/2026:* [ADR-0103](0103-scan-generated-3d-model.md) adds it as
  that other way, in the browser, saved through this same flow.
- **A full affine fit** (`fitAffine` with six free values). It can shear and stretch one axis, which hides a wrong
  landmark. A model built to scale needs only rotation, scale and translation, the form every current fit uses.
- **Calibrate in the browser only and store the result.** The server would then trust numbers it cannot explain;
  storing the landmark pairs and computing the fit on the server keeps the record reviewable.

## Consequences

- A newly scanned area can get a 3D Twin without a code change: build the `.glb`, upload, fit, check, save.
- The quality of the 3D view depends on who built the model. The page can warn about size but not about draw calls;
  a heavy model makes the Viewer's 3D slow, and the existing slow-device fallback to 2D (ADR-0099) still applies.
- Uploaded models get generic lighting and no decor; the three hand-built venues keep their own.
- Cloudinary's free storage and bandwidth now also carry 3D models. Each Viewer downloads the model once per Tour
  (browser cache); at 10 MB and a class of 40 phones that is 400 MB per Tour, so models near the 4 MB budget matter.
- The model is public by URL (Decision 9).
- This is an integration change: backend (schema v1.37, three Technical endpoints, two read fields), web (upload,
  fit-check page, model loading in the Staff and Viewer twins) and `docs/architecture.md`. The robot is unchanged.

## Status

Implemented 13/12/2026 at the request of team member Thanh; **pending the repository owner's acceptance** of the schema
change and of Decision 9. `docs/architecture.md` records the endpoints and fields.

## Implementation notes (13/12/2026)

Where the implementation is more precise than the decisions above:

- **Fit limits.** `LANDMARKS` takes 3 to 12 pairs, each coordinate within ±10000 m. Points whose smaller spread is
  under 0.1 m (on a line) and a solved scale outside 0.5 to 2 are refused with 422 `MAP_MODEL_LANDMARKS_INVALID`;
  the scale limit catches a model in centimetres or a swapped pair. The page solves the same fit to show it before
  saving; the server solves it again and keeps its own.
- **Read fields.** The map version `model` also carries `id`, `mapVersionId`, `landmarks` and `maxResidualMeters`,
  so the Technical page can reopen a fit. The Student `/view` gets only `url`, `theta`, `scale`, `x0`, `y0`.
- **Address check.** A `modelUrl` that is not this cloud's `smartcampus/map-models/` delivery URL is 422
  `MAP_MODEL_URL_INVALID`. Any uploader's model in that folder may be reused (Decision 6).
- **Idempotency.** `UploadRequestId` is unique per uploader (`UQ_MapVersionModels_UploaderRequest` on
  `UploadedByUserId, UploadRequestId`), as the other per-caller request IDs are, not across all users.
- **Area delete.** Deleting an empty map area (ADR-0097) also deletes its versions' model rows; the Cloudinary files
  stay (Decision 11).
- **Removing.** Allowed on a retired version; a save is not.
- **Staff twins.** Decision 8 names Staff twins too. This change wires the Viewer Twin only; the Staff Live Twin still
  draws `map-config.ts` entries and is a follow-up.

## Update 17/12/2026: the page no longer offers a landmark fit

At the request of team member Thanh ("thế tôi thấy ko cần chức năng đó lắm bỏ nó đi"), the Technical "Mô hình 3D"
popup drops the "Khớp bằng điểm mốc" choice and its pair table. "Tạo từ bản quét" (ADR-0103) and a model built on the
scan already sit 1:1 on it, so every new or picked model is saved as `IDENTITY`. A model saved earlier as `LANDMARKS`
keeps its fit: reopening or reusing it previews and saves the stored pairs unchanged, and the read-only 3D view still
names the fit. Web only: the API, the server-side fit and `MAP_MODEL_LANDMARKS_INVALID` are unchanged, so restoring
the page choice needs no backend work.

## Update 18/12/2026: hand alignment in the preview

At the request of team member Thanh ("làm theo cách làm mà khi add map 3d lên nếu sai lệch có thể chỉnh sửa luôn"),
the "Mô hình 3D" popup gains a "Căn chỉnh bản quét trên mô hình" panel under the open preview: an angle in degrees
(with ±1° and ±90° buttons), "Dời X/Y" in metres and a scale from 0.5 to 2, plus "Đặt lại". Turning and scaling keep
the middle of the loaded scan where it is on the model, so the scan does not swing around a far map origin.

The adjusted fit is saved without a new fit method or schema change: as `LANDMARKS` with four generated pairs, the
corners of a 10 m square of the map frame, `(0,0) (10,0) (10,10) (0,10)`, and where the fit puts them on the model
(model point `(x, z)` = plan `(x, -y)`, rounded to 0.1 mm). The server solves the same similarity back from them, its
residual is only rounding, and the scale stays inside its 0.5..2 check. An alignment turned back to 1:1, or undone with
"Đặt lại", saves `IDENTITY` again. Those exact map points mark a model as aligned by hand: the popup and the read-only
3D view name it "căn chỉnh tay" and print no residual, while pairs measured on both sides keep "khớp bằng điểm mốc".
Web only: the API, the server-side fit and `MAP_MODEL_LANDMARKS_INVALID` are unchanged.

**Mouse drag and walls on top (18/12/2026).** At Thanh's request ("có cách nào sử dụng bằng tay được không và cái
phần đường đen của map 2d tôi muốn nó hiển thị đè trước lên map 3d"), the preview gains a "Kéo bản quét" toggle: while
on, a left drag on the view moves the scan along the model floor and a Shift+drag turns it about the scan centre; the
wheel still zooms the view. It edits the same hand fit as the panel, so saving is unchanged. With the scan shown, its
wall cells are also drawn a second time over the model without depth test, so they stay visible through 3D walls and
floors. Web only.

## Update 20/12/2026: "Dời Z" lifts the scan on the model (schema v1.43)

At the request of team member Thanh, the "Căn chỉnh bản quét trên mô hình" panel gains "Dời Z (m)" next to the angle,
"Dời X/Y", scale and "Đặt lại": it raises (+) or lowers (−) the scan along the model's up axis (glTF y), measured from
the model's lowest point, for a model whose floor of this map is not its lowest point (for example one storey of a
whole building). The value is kept between −50 and 50 m.

The height is not part of the similarity fit: `plan = scale·R(theta)·(x, y) + (x0, y0)`, its landmarks and residuals,
`IDENTITY`/`LANDMARKS` and `CK_MapVersionModels_Fit` are unchanged. It is stored beside the fit in a new column
`dbo.MapVersionModels.Z0 FLOAT NOT NULL DEFAULT 0` (schema v1.43, patch `upgrade-v1.42-to-v1.43-map-model-z-offset.sql`),
so an `IDENTITY` model can carry it too and existing rows stay on the floor. The save body takes optional `z0`
(default 0; outside ±50 m or not finite is 400), it takes part in the idempotency comparison and the `MAP_MODEL_SAVED`
audit, and `model` of `GET /api/maps/versions*` and of Student `/view` gains `z0`. Changing only the height keeps the
placement the model had (measured landmark pairs stay; a hand alignment back at 1:1 is still `IDENTITY`). "Đặt lại"
returns to the saved height. The preview draws the scan at `lowest point + z0`, and the Twin stands the robot, route and
markers at that height (`groundY`); a client that reads no `z0` uses 0.
