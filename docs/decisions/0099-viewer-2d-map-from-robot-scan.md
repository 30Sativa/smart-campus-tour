# ADR-0099: Viewers see the robot's own scanned 2D map

- **Status:** Proposed 13/12/2026 at the request of team member Thanh; implemented 13/12/2026 at the same request.
  **Pending the repository owner's acceptance.**
- **Date:** 2026-12-13
- **Related / updates:**
  - Updates [ADR-0091](0091-viewer-digital-twin.md): the Viewer 2D map stops using the hand-drawn campus drawing and
    its `student2d` calibration; it draws the occupancy raster of the map version the Tour's route revision runs on.
    The 3D Twin, its calibration in `web/src/features/digital-twin/map-config.ts` and the vote are unchanged.
  - Uses the map versions of ADR-0041/ADR-0092 (`MapVersions` rows, immutable once uploaded) and the Student session
    of the Viewer page (`/api/student/tours/{tourId}/view`, `/robot-position`).
  - Implements the requirement in `docs/requirements/campus-tour-ui-flow.md`: the Viewer receives an "actual-robot
    2D map", the 2D map marks each POI visited, skipped, current, next or remaining.

## Context

A Viewer has two possible maps:

- **The 3D Twin** (ADR-0091). Drawn only where `map-config.ts` fits the map to one of three hand-built campus models
  (`nvh-v3`, `fpt-hcm-f1`, `fpt-beta`). A newly scanned map version gets a new `MapKey` and has no 3D until a developer
  adds and calibrates it in code and redeploys.
- **The 2D map** (`web/src/features/student/components/Student2DMap.tsx`). A hand-drawn SVG campus (grid, buildings,
  a lake) placed through `student2d` affine transforms. ADR-0091 "Not covered yet" records that **no map has a
  calibrated `student2d`**, so stops have no `x/y` and the 2D tab says it cannot draw stops or the robot.

So on any map without 3D, and on every phone that has not opened 3D, the Viewer sees no stop and no robot at all. The
waiting room and the end screen have no 2D map, so they show no map.

Meanwhile every map version already carries the map the robot itself built: the ROS `map.yaml` + PGM inside the package
(`MapVersions.PackageBytes`), with `ImageFileName`, `ImageWidth`, `ImageHeight`, `Resolution`, `OriginX/Y/Yaw`,
`Negate` and thresholds already stored as columns. Robot poses, POI poses and the Nav2 planned path are in that same
`map` frame, so they land on that raster with no calibration. Staff already watch a running Tour on it
(`web/src/features/staff/operations/live/LiveMiniMap.tsx`, `useMapRaster`). Viewers cannot: the raster is only reachable
through `GET /api/maps/versions/{id}/package`, which needs a Staff/TechnicalStaff JWT.

## Decision

1. **A Student read endpoint for the Tour's map image.**
   `GET /api/student/tours/{tourId}/map` with the same Student session cookie, exact-origin check and generic 401 as
   `/view`. It resolves the Tour → its route revision → `MapVersionId` and returns:
   - `200` with the stored **image file only** (the PGM bytes extracted from the package; never the ZIP or its YAML),
     `Content-Type: image/x-portable-graymap`, an `ETag` from the package SHA-256 and
     `Cache-Control: private, max-age=86400, immutable`. The API has no response compression today; this endpoint
     sends the PGM gzip-encoded when the browser accepts it (a PGM scan compresses well).
   - `404 MAP_NOT_AVAILABLE` for a legacy Tour without a route revision or a version without a stored package.
   It is allowed for any valid session of the Tour in any Tour state, like `/view`, so the waiting room and the end
   screen can use it. Shared-room rows get it too.
2. **`/view` gains `map` (additive, nullable):** `{ width, height, resolution, originX, originY, originYaw, negate,
   occupiedThreshold, freeThreshold, sha256 }` from the `MapVersions` columns, null when (1) would be 404. Nothing else
   about the version (area key, uploader, status, robots) is exposed.
3. **The web draws the Viewer 2D map on that raster.** It reuses the PGM → PNG conversion and `rosToImage` already used
   by Technical and Staff (`web/src/features/administration/pois/map/`), drawn read-only in the Viewer palette: stops by
   their `stops[].position` with the ADR-0065 states, the robot from `/robot-position` only when its `mapKey` equals the
   view's `mapKey`, and the planned path when fresh. A stop still opens the same card and vote as today.
4. **Where it appears.**
   - Running Tour: the 2D tab always has this map; "Xem 3D" and the 3D stage stay exactly as ADR-0091 describes for maps
     with a 3D model.
   - Waiting room and end screen: where the 3D route preview is left out (no 3D model, no WebGL, slow device), a 2D
     route card on the same raster takes its place.
5. **The hand-drawn campus drawing and `student2d` are retired** from the Viewer page. `map-config.ts` keeps only the 3D
   `scene` fit.

No schema change: every field already exists in `MapVersions`. The new route and the `/view` field are public interface
changes and are recorded in `docs/architecture.md` when implemented.

## Rejected alternatives

- **Calibrate the hand-drawn drawing for each map.** Needs three landmarks per map version, by a developer, after every
  rescan; nobody has done it for any map so far. The drawing also does not show the real walls the robot drives along.
- **Give Viewers the package endpoint.** The ZIP carries the YAML and the whole package; Viewers need only the image.
- **Render a PNG on the server.** The backend has no image encoder and adding one is a new dependency; the browser
  already converts PGM to PNG for Technical and Staff.
- **A robot-made PNG uploaded beside the package.** Changes the robot/Fleet contract for something the server already
  holds.
- **Uploadable 3D models now.** Far larger (storage, optimisation, calibration tool) and only three venues have 3D; it
  can come later and does not remove the need for a 2D map that works on every map.

## Consequences

- Every map that has a stored package gets a working Viewer 2D map the moment it is uploaded, including after rescans.
- Viewers see the scanned floor plan of the area the Tour runs in (walls and free space, no labels), only through a
  valid invitation session of that Tour. The owner should accept this exposure explicitly.
- A large scan costs bandwidth on a phone: a 2000 × 2000 PGM is 4 MB raw; compression and the immutable cache keep it
  to one download per Tour map. If that is still too large, a later change may cap the size or crop to the route.
- An occupancy raster is harder to read than a drawing. The Viewer page must style it (soft walls, light free space)
  and lean on the stop markers; this is a UI task, not a calibration one.
- The 3D Twin keeps its separate, per-map calibration; a map can have 2D without 3D but never the reverse problem of
  3D without 2D.

## Status

Implemented 13/12/2026 at the request of team member Thanh, pending the owner's acceptance:

- Backend: `GET /api/student/tours/{tourId}/map` (`StudentTourController.Map`, `GetStudentTourMapQuery`,
  `EfStudentTourMapReader`, `MapPackageImage.ReadPgm`) and the `map` field on `/view`; unit and integration tests for
  session refusal, legacy Tours, the ETag/304 and gzip.
- Web: `web/src/features/student/viewer-twin/scan-map.ts` and `ScanMap2D.tsx` draw the Viewer 2D tab, the waiting-room
  route card and the end-screen journey card on the raster; `Student2DMap.tsx` and `student2d` are removed.
- Docs: `docs/architecture.md` (Student endpoints), ADR-0091 "Not covered yet".
