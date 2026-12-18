# ADR-0103: Technical Staff build a 3D model from the scan, in the browser

- **Status:** Proposed and implemented 16/12/2026 at the request of team member Thanh ("làm phương án A đi, tường cao
  1,2 m"). **Pending the repository owner's acceptance.**
- **Date:** 2026-12-16
- **Related / updates:** Extends [ADR-0100](0100-uploaded-3d-map-models.md) (one optional `.glb` per map version on
  Cloudinary). It removes the "generate from the PGM" item from ADR-0100's rejected alternatives: that is now one more way
  to make the `.glb`. Uses the decoded scan of [ADR-0099](0099-viewer-2d-map-from-robot-scan.md).

## Context

Under ADR-0100 a map version gets a 3D Twin only after someone builds a `.glb` by hand in a 3D tool. A newly scanned
area therefore has no 3D until that work is done, often never. The scan itself already holds the walls: every occupied
cell of the occupancy grid (0.05 m) is where the lidar hit something.

## Decision

1. The "Mô hình 3D" popup of a map version on the Technical Map Management page gains **"Tạo từ bản quét"**. It builds a
   `.glb` from that version's own scan, in the browser, with a fixed algorithm (no AI, no server work):
   - occupied cells of the decoded raster (pixel value 0) are walls; free and unknown cells are not;
   - a morphological closing of radius 1 cell joins 1-cell gaps in a wall, ORed with the original so no wall is lost;
   - 8-connected wall clusters smaller than 6 cells are dropped as lidar noise;
   - wall cells are merged greedily into rectangles, each extruded to a box **1.2 m** high (top and four sides, no
     bottom), plus one floor quad over the bounding box of the seen (free or occupied) cells;
   - the scene is exported with three.js `GLTFExporter` as binary glTF, named `{mapKey}-tu-ban-quet.glb`.
2. The model is built in the scan's own frame (map point (x, y) at glTF (x, height, −y), origin and yaw of the YAML),
   so it is saved with `fitMethod: IDENTITY`. The popup selects `IDENTITY` and opens the preview on the scan.
3. Saving is the ADR-0100 flow unchanged: the same `.glb` checks, the signed Cloudinary upload, the same endpoint. The
   server cannot tell a built model from a picked file.
4. The popup offers "Tải về .glb" for a built model, so Technical Staff can finish it in a 3D tool (doors, glass,
   furniture) and upload it back as a picked file.
5. Wall height is fixed at 1.2 m: high enough to read as walls, low enough that a Viewer's camera above the robot still
   sees over them. It is not a setting.

## Rejected alternatives

- **Build the walls at display time from the PGM** instead of saving a `.glb`. Every Viewer phone would redo the work,
  and the 3D could not be edited or replaced; the stored `.glb` reuses the whole ADR-0100 path.
- **Build on the server or the robot.** Needs a new endpoint and a 3D library in the backend; the browser already has
  three.js and the decoded scan.
- **Ask an AI model to build it.** Not reproducible, costs a key and a request per build, and would invent geometry the
  lidar never saw.
- **A Web Worker.** Not needed at today's sizes (see notes); can be added if larger scans appear.

## Consequences

- Any scanned area can get a basic 3D Twin in about a second, with no 3D tool.
- The model has only walls and floor: no doors, glass, furniture or materials. Glass and open doorways are wherever
  the lidar saw them; clutter scanned as obstacles (tables, people) becomes wall.
- No API, schema, robot or `docs/architecture.md` change.

## Implementation notes (16/12/2026)

- Code: `web/src/features/technical/map-model/scan-model.ts` (loaded on demand) and `MapModelDialog.tsx`.
- A scan with no wall left after cleaning is refused ("Bản quét không có tường nào…"); one needing more than 60 000
  boxes is refused as too noisy, which keeps the file inside the 4 MB budget.
- Measured on the maps in `robot/robot_maps/` (Node, one core):

  | Map | Size (cells) | Boxes | Build | `.glb` |
  |---|---|---|---|---|
  | campus_map | 1024×726 | 2 893 | 235 ms | 0.60 MB |
  | map2 | 1419×1949 | 5 440 | 383 ms | 1.12 MB |
  | map4 | 2008×1705 | 5 685 | 590 ms | 1.17 MB |
  | map3 | 3299×1624 | 12 765 | 857 ms | 2.63 MB |

## Update 17/12/2026: straight walls

At the request of team member Thanh ("Làm thẳng tường"). Lidar walls are jagged rows of cells, so the rectangles of the
first version drew them as staircases. Before the rectangles, the build now straightens walls with a fixed line-fitting
step (still no AI); it is on by default and the popup reports how many straight walls it made.

- **Directions.** The main wall direction is the angle (0–90°, whole degrees, then 0.25° steps) at which the wall cells'
  projections pile up most (sum of squared histogram bins). Up to 4 rounds look for further directions, each at least
  4° from the ones already used, so a building with slanted wings gets each wing straight.
- **Segments.** For each direction and its perpendicular, cells on a 3-cell band are split into runs at gaps over
  **0.15 m**; a run is a wall when it is at least **0.5 m** long, drifts less than 0.05 across per unit along, and is thin
  (cells 3–4 cells to the side are at most half its length; a solid blob is not a wall). Cells within 2 cells of the
  line join it; the wall sits on their median.
- **Corners.** Wall ends within **0.3 m** of another wall's line, crossing it at 20° or more, are moved to the
  intersection and extended by half the thickness, so corners close.
- **Output.** Each wall is one box **0.1 m** thick along its line. Cells left over (pillars, furniture, noise) go through
  the original cleaning and rectangles, so they keep their scanned shape.
- **Measured** on the same maps (Node, one core):

  | Map | Straight walls | Boxes | Build | `.glb` |
  |---|---|---|---|---|
  | campus_map | 305 | 379 | 200 ms | 0.08 MB |
  | map2 | 135 | 4 405 | 1 062 ms | 0.91 MB |
  | map4 | 218 | 3 521 | 1 061 ms | 0.73 MB |
  | map3 | 561 | 8 829 | 2 247 ms | 1.82 MB |

  The largest map now takes about 2 s; a Web Worker stays the remedy if that becomes a problem.
- No API, schema or `docs/architecture.md` change.

## Update 18/12/2026: thick walls, pillars, furniture

At the request of team member Thanh ("Làm luôn", after asking how to clean jagged scans where tables and chairs appear
only as legs). Still a fixed algorithm, no AI; on by default.

- **Thick walls.** A wall band may grow sideways up to **0.3 m** while the neighbouring bins still hold at least a quarter
  of the run; the wall box keeps that thickness (at least 0.1 m), so a jagged wall becomes one straight box.
- **Absorb.** Cells left over within **0.15 m** of a straight wall's scanned edge are taken into the wall (spikes and
  jitter beside walls).
- **Pillars and boxes.** A cluster (judged on the scan grown by 0.15 m, so a broken ring counts as one) that fits within
  **1.2 m** and is roughly round (principal-axes ratio ≥ 0.6) is not straightened: the robot cannot have driven inside,
  so it is a pillar or box and keeps its scanned shape.
- **Furniture.** Specks of at most **0.25 m** (legs) closer than **1.2 m** to each other are grouped; a group of at
  least **3** specks becomes one low box **0.75 m** high over its minimum-area rectangle. Groups longer than **3 m** or
  wider than 1.5 m (classroom rows) are tiled by 1.5 m, keeping tiles with at least 2 specks. These boxes are a separate
  `ScanFurniture` mesh with their own colour, and the popup reports how many were made.
- **Lone specks.** Specks that join no group are dropped as noise and counted with the dropped cells.
- **Measured** on the same maps (Node, one core):

  | Map | Straight walls | Furniture | Boxes | Build | `.glb` |
  |---|---|---|---|---|---|
  | campus_map | 254 | 2 | 387 | 343 ms | 0.09 MB |
  | map2 | 169 | 119 | 3 593 | 2 125 ms | 0.78 MB |
  | map4 | 264 | 131 | 2 578 | 1 215 ms | 0.56 MB |
  | map3 | 666 | 309 | 6 464 | 2 086 ms | 1.40 MB |

- **Limits.** A group of people or a row of posts scanned during mapping can become a "table"; on the synthetic
  `campus_map` (0.1 m cells) some small round pillars still come out as short dashes. The model remains a starting
  point to finish in a 3D tool. The navigation map itself is unchanged.
- No API, schema or `docs/architecture.md` change.
