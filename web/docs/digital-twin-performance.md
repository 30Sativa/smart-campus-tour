# Digital Twin performance

What keeps the 3D view cheap, the thresholds it must stay under, and how to
measure it. Applies to the shared scene in `features/digital-twin/`. The Staff
page `/staff/digital-twin` (`FleetTwin.tsx`), which carried the `?perf=1`
overlay, was removed on 2026-12-10; the steps below that open it describe the
former setup and need a new host page before they can be repeated.

## Thresholds

| Measure | Threshold |
|---|---|
| Draw calls per rendered frame (`renderer.info.render.calls`) | under 300, in both modes (real robots only; simulation on) |
| Campus model download | under 4 MB |
| Frame rate at 1366×768 | 60 FPS on a discrete GPU; above 30 FPS on integrated graphics |

`src/features/digital-twin/campus-model-optimized.test.ts` enforces the
model's size, compression and material names in `scripts/verify`. Draw calls
and FPS need a real GPU, so measure them with `?perf=1` as described below.

## How the view stays under them

- **Model built ahead of time.** `web/scripts/optimize-twin-model.mjs`
  (`npm --prefix web run model:optimize`) turns
  `public/models/simulator-map/NVHSV_Tang6_V3_modern_v2.glb` into
  `NVHSV_Tang6_V3_modern_v2.opt.glb`. It runs dedup (distinct material names
  kept), GPU instancing, flatten, join by material, weld, and meshopt
  quantisation and compression. The two transmission glasses become plain
  blended glass of the same colour at opacity 0.30, and clearcoat is dropped:
  transmission costs three.js a whole extra render pass. The script loads its
  output with three's GLTFLoader and refuses to write it if the drawn bounds
  move by more than 1 cm or a drawn material name disappears.
  `prepareCampusModel` picks shadow casters by material name. `CampusModel`
  loads the result with three's own `MeshoptDecoder` and fits it with
  `NVH_V3_FIT`, the source bounds that `map-config.ts` places robots with. A
  Box3 fit would grow around rotated instances and move the building away from
  the robots.
- **Shadows drawn once.** The campus does not move. `shadowMap.autoUpdate` is
  off, and the map is drawn once after the model loads. Robots cast no map
  shadow; each has a soft contact blob instead.
- **Frames only when needed** (`features/digital-twin/frameloop.ts`):
  - `demand` with real robots only. A frame is drawn on a telemetry, label or
    route change, on camera or OrbitControls movement, during a camera
    flight, and while a robot is still easing or pulsing.
  - `always` while the simulation runs.
  - `never` while the view is off screen (IntersectionObserver) or the tab is
    hidden.
  - A running Tour forces the simulation off, so the view is then on demand.
- **Resolution follows speed.** drei's `PerformanceMonitor` moves DPR between
  1 and 1.5, and `AdaptiveDpr` drops to 1 while the camera moves.
- **Patrol outside React.** `useSimulatedPatrol` steps the patrol in a ref.
  Robots read an interpolated pose every frame (`livePose`), and React (lists,
  traffic rings) gets a snapshot at most 4 times a second. Each CAD patrol
  robot's 142 parts are merged into one mesh per colour group, shared by all
  six robots.
- **Stable props.** The robot list passed to `TwinScene` keeps its identity
  while nothing drawn changes, and `TwinScene` is memoised.
- **Camera point feed** (`FleetCamera`, workbench only): no shadows, drawn on
  demand when its view or the patrol snapshot changes, at most 4 times a second.

## Measuring

Open `/staff/digital-twin?perf=1`. The overlay shows FPS (frames actually
drawn), draw calls, triangles and textures of the last frame, and the loop mode.
While `demand` and idle, FPS reads 0: nothing is drawn.

### Before and after (2026-11-15)

Measured with Playwright in headless Chromium at 1366×768 on an **NVIDIA GeForce
RTX 4060 Laptop GPU** (ANGLE / Direct3D 11, Windows 11). Draw calls and triangles
were counted per rendered frame by wrapping the WebGL draw functions. The page
used sample data: one physical robot on map2-v2; simulation off or on. "Close" is
the default flight to the robot; "wide" is zoomed out over the whole floor.
"Orbiting" means the camera was being dragged while measuring.

| Mode, view | Before: draw calls / triangles | After, idle | After, orbiting: draw calls / triangles |
|---|---|---|---|
| Real robots, close | 151 / 164k, 60 FPS drawn continuously | 0 frames drawn | 51–58 / 269k, 60 FPS |
| Real robots, wide | 1,560 / 352k, 60 FPS continuously | 0 frames drawn | 61–71 / 274k, 60 FPS |
| Simulation, close | 1,152 / 1.42M, 60 FPS | 79 / 438k, 60 FPS | 78–99 / 531k, 60 FPS |
| Simulation, wide | 2,988 / 2.14M, 60 FPS | 117 / 631k, 60 FPS | 136–170 / 990k, 60 FPS |
| Model download | 16.6 MB (`_modern_v2.glb`) | 1.7 MB (`.opt.glb`) | |

The 15/11 production reading (7,062 and 3,961 draw calls, about 36 FPS at
765 px) came from the earlier page, which drew two scenes. Integrated graphics
have not been measured yet.

### Visual comparison (same camera, same robots)

Taken in the same session as the numbers above. Two physical robots sit at
fixed map2-v2 poses, with the default fitted camera. *Before* is the source
model `_modern_v2.glb`; *after* is `.opt.glb`. The building outline, walls and
robot positions must match. Glass is plain blended glass after the change, so
it can look slightly different. **Needs the owner to check by eye.**

| | Before | After |
|---|---|---|
| 3D | ![3D before](images/digital-twin-performance/3d-before.png) | ![3D after](images/digital-twin-performance/3d-after.png) |
| Top-down | ![Top-down before](images/digital-twin-performance/overhead-before.png) | ![Top-down after](images/digital-twin-performance/overhead-after.png) |

## Viewer (`/tour/:id`)

ADR-0091 puts the same scene (`features/digital-twin/TwinScene.tsx`, model
`nvh-v3`) on the Student page, through `features/student/viewer-twin/`. The
thresholds above apply to it. What keeps it cheap on a Viewer's device:

- **Who gets 3D.** `device-capability.ts`: no WebGL2, or `navigator.deviceMemory`
  under 4 GB, gets no Twin at all, only the 2D map. A screen at least 1024 px wide
  opens on the Twin as the page's main view, with the robot camera in a lens
  over it, unless the Viewer turned 3D off (kept per Tour in `localStorage`).
  Swapping the lens and the Twin only trades class names, so neither the stream
  nor the scene is reloaded. A narrower screen gets the 2D map tab with "Xem 3D", and
  only on a map calibrated for the 3D model.
- **Nothing downloaded unasked.** `TwinScene` and the campus model load lazily
  (`React.lazy`), only when a Twin is open. A Twin turned off, a phone before
  "Xem 3D", and the waiting-room preview and the end-screen journey, which both
  start folded, unmount the scene and fetch no `.glb`.
  `web/e2e/viewer-twin.e2e.ts` checks this by recording `.glb` requests.
- **No frame off screen.** As on the Staff Twin, `twinFrameloop` +
  `useTwinVisibility` draw on demand and stop drawing when the Twin is scrolled
  out of view or the tab is hidden. The robot position is polled every 1.5 s
  only while the Tour runs.
- **Slow-device guard.** `useFpsGuard` counts frames actually drawn. If they stay
  under 24 FPS for 5 s of drawing (gaps over 0.5 s, when the loop was idle,
  don't count), the page turns the Twin off until the next reload and says so
  ("Bản đồ 3D chạy chậm trên thiết bị này…"). A phone goes back to the 2D map.
  This is a small guard of its own, not drei `PerformanceMonitor`, because it has
  to tell "slow" from "idle by design" on a demand frameloop.

Measuring: draw calls and FPS need a real GPU. The Viewer has no `?perf=1`
overlay; measure on `/staff/digital-twin?perf=1`, which draws the same model
and scene. The Viewer adds one robot, its view cone, the stops and at most one
next-leg line. `npx playwright test e2e/viewer-twin.e2e.ts` (run from `web/`)
renders the Viewer in headless Chromium at 1366×768 and 390×844 and saves
screenshots to `web/e2e-results/viewer-twin-*.png`. Headless Chromium renders
in software, so its frame rate is not a measurement.
