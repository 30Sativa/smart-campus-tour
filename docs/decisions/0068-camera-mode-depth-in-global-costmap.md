# ADR-0068: In camera mode the planner sees the depth camera, and recoveries keep the robot's surroundings

Status: **proposed** 2026-11-25 (owner asked on the robot: "nó thấy vật cản né ra chứ", the robot
should go around an obstacle it can see, not stop like an AGV). Partially supersedes ADR-0001 for
camera mode only (`robot nav --camera`). LiDAR-only runs are unchanged.

## Context

ADR-0001 puts the Astra Pro depth cloud into the **local costmap only**. The global planner sees
the static map and the LiDAR. RPP follows the planned path and checks it for collisions against
the local costmap; it does not search for detours (`docs/architecture.md` section 2). So a box
lower than the LiDAR plane gets no path around it: the planner routes straight through, and the
best the robot can do is stop in front of it.

On the robot, 25/11/2026 (`robot nav --camera`, runtime `4a0c8e5045`, RPP T = 4 s), it did not
even do that. A 15-20 cm box lay in the path. RPP reported "collision ahead" three times and the
robot stopped each time. Each stop made the behaviour tree clear the local costmap entirely, which
also erased the camera's mark of the box. While the box was still 0.6 m or more from the camera,
the next frame marked it again. After a recovery Spin and the turn back, the robot was closer.
Once the box was inside the camera's 0.6 m blind zone, the next clear erased the mark for good and
the robot drove into the box (`robot/docs/depth-camera.md` section 6.4). Humble cannot exclude one
layer from a clear (`clearable_layers` arrived after Humble).

## Decision

Only when the depth camera is on, `robot_navigation/launch/navigation.launch.py` hands Nav2 a copy
of the configured params and trees with these changes (and the existing RPP T = 4 s):

1. **Depth in the global costmap.** The local `depth_obstacle_layer` is copied into the global
   costmap, before inflation, with `obstacle_max_range` 2.0 m (local: 3.0 m). The planner replans
   at 1 Hz, so a low box seen up to 2 m ahead gets a path around it when there is room. Without
   room, the planner keeps a path through the box, RPP stops in front of it and the robot waits.
2. **Recoveries keep the robot's surroundings.** Every `ClearEntireCostmap` in both trees (local and
   global) becomes Nav2's `ClearCostmapExceptRegion` with `reset_distance` 2.2 m. It clears only
   outside a 2.2 m square centred on the robot, which is 1.1 m around the centre: the camera sits
   0.394 m ahead of it and is blind for 0.60 m. What the camera can no longer see stays marked.
   Farther marks are still cleared, and the camera draws them again if they are real.
3. **The camera clears one cell past where it marks.** Both depth layers start ray-tracing at 0.65 m
   instead of 0.60 m, while they still mark from 0.60 m. With both at 0.60 m, a box that slid into
   0.55-0.60 m is no longer marked, yet the rays to whatever is behind it cross its cell at the
   0.6 m edge and erase it, before any BT clear. At the usual ~0.7 m stop, a removed box is still
   cleared by the rays, so the robot moves on.

Added 2026-11-28, after marks of people who had walked past kept the robot recovering in front of
nothing (robot 25/11 17:57, 26/11 17:14 and 17:18; bag 26/11 16:14; `robot/docs/depth-camera.md`
sections 6.5-6.7):

4. **Depth marks only what the LiDAR misses.** A node, `depth_lidar_filter`, republishes the cloud as
   `camera/depth/points_unexplained` without the points within 0.15 m of where the LiDAR saw something
   from 0.4 s before to 0.15 s after the cloud's stamp (odom frame, so a walking person's track counts),
   and without the points within 1.5 degrees of the field's edge. What is left is widened by 5 cm in the
   horizontal plane, to the sides and away from the camera, never towards it (nothing clears under 0.65 m). Both depth layers mark from that topic, from 0.60 m, and no longer clear along it.
   Walls, posts and people's legs are the LiDAR layer's, which clears them itself. The global copy also marks
   the low things that have stayed put for 1 s (10 cm odom cells) widened by 0.20 m
   (`camera/depth/points_unexplained_wide`, the footprint's circumscribed minus its inscribed radius), only
   where decision 5's scan clears them again (0.70-2.99 m, inside the field), in a layer of their own
   (`depth_wide_layer`) that the scan clears from 0.60 m: Nav2 starts a ray a truncated whole number of cells
   out, and from 0.65 m a few cells 0.66-0.74 m out lie on no ray while the robot stands, where a wide mark
   outlived the box and the planner found no path. Smac 2D keeps a path's centre only
   the inscribed radius from a mark, and in sim planned round a low box through a gap the rectangular robot
   could not take, so RPP stopped it 0.5 m from the box, inside the camera's blind zone, where it could not see
   the box being removed. Moving things are not widened: planned round at 1 Hz, a rolling one led the robot
   across its way; RPP's stop and wait handles them.
5. **The depth layers clear along what the camera observed, never where it has no data.** The same node
   publishes `camera/depth/scan_low`, a LaserScan over the camera's measured field (+28.9 / -27.1 degrees,
   0.5 degree bins): per bin the nearest point 0.08-1.2 m high, else the farthest point the camera
   returned there at any height, else NaN (no claim), capped at 2.99 m. Both depth layers take it as a
   clearing-only source from 0.65 m (decision 3).
6. **Recoveries wait instead of spinning.** The BT's `Spin` becomes `Wait` 5 s in both trees. The robot
   keeps facing what blocks it, so the camera sees it leave; it never turns towards a wall it then
   cannot arc away from. It still never reverses (ADR-0007).
7. **The camera's yaw is measured, not assumed.** `camera_yaw` defaults to 0.144 rad, the robot's
   measured mount (`robot/tools/depth_camera/mount_check.py`, 26/11: as mounted the depth points lay a
   median 0.21 m off the LiDAR's, after the correction 0.01 m). The profile key `CAMERA_YAW` sets it
   per robot without a build.

The configured params file and trees are never edited. The copies are written into the session's
`$ROS_LOG_DIR/camera_nav2_*/` and named in the launch log.

## Consequences

- The robot goes around a low box seen early enough when there is room. When there is not, it stops
  0.6-0.7 m in front of it and waits. If someone moves the box away, the robot continues on the same
  goal. If the box stays, the BT runs its recoveries and the goal ends ABORTED; the robot never
  drives into it because of a clear.
- A mark the camera cannot clear stays longer:
  - a box removed while it was inside the blind zone;
  - a box removed with nothing behind it for the camera's rays (glass, open space);
  - a mark beside the robot, outside the camera's 58 degree field of view.

  Such a mark makes the robot wait or the goal abort instead of moving on. This trades a
  collision for a false stop. It must be measured on the robot.
- Global depth marks do not leave with a rolling window. Floor noise or a passer-by can leave
  marks along the route. The planner routes around them, and a planner failure clears everything
  outside the square. The 2.0 m range limits floor noise, which grows with range squared.
- Planner and global costmap CPU on the J5005 grow a little: the global costmap updates at 1 Hz
  and keeps only the latest cloud.
- Still not covered: an obstacle that appears inside 0.6 m in front of the camera, and anything
  lower than 8 cm (`min_obstacle_height`). The corner sonars do not look at the path ahead
  (`robot/docs/sonar-perception.md`).
- With decisions 4-7, a person who stops in front of the robot and walks away no longer leaves marks,
  and neither does a crowd walking past: the robot waits and moves on. The prices:
  - a low object within 0.15 m of something the LiDAR sees (a low base right at a post) is left to the
    LiDAR layer, which marks only what reaches its plane;
  - where the camera has no data (glossy floor, glass, open space, a camera that stopped), nothing is
    cleared: a mark there stays until the camera sees the spot or it leaves the 2.2 m square;
  - a box removed while inside 0.65 m of the camera stays marked: the robot waits, then the goal
    aborts;
  - the recovery no longer tries a spin when the robot is truly boxed in.
- `depth_lidar_filter` is one Python node on the J5005 (13 % of a core on the robot, 26/11, at the 8 cm
  first version). If it dies, the depth layers neither mark nor clear; their marks stay, LiDAR and RPP
  keep working.
- Rollback: `robot nav --no-camera`. LiDAR-only Nav2 uses the params file and trees byte for byte.

## Alternatives not chosen

- **Another controller** that searches local detours (DWB, MPPI): retuning V2/V3 from scratch, and
  MPPI is heavy on the J5005.
- **Only change the clears** (decision 2 alone): no collision, but the robot always stops in front
  of a low box, even with room to pass.
- **Depth in the global costmap with full clears**: the planner would forget the box too, and keep
  sending the robot back towards it.
- **Collision Monitor / VoxelLayer / STVL**: see `robot/docs/depth-camera.md` section 6.3.

## Verification

- `robot/ros2_ws/src/robot_navigation/test/test_camera_nav2_params.py`: exactly these changes for
  V2, V3 and `nav2_params.yaml`; every shipped tree has all its clears swapped; LiDAR-only untouched.
- `robot/tools/depth_camera/stop_sim.py --clear except` (real Humble costmap) and
  `robot/tools/depth_camera/avoid_sim.sh` (real Nav2 stack, simulated robot and depth box). Results
  in `robot/docs/depth-camera.md` section 6.4:
  - room to pass: the old camera mode crept into the box and hit it; the new one goes around;
  - blocked: the new one waits and moves on when the box is removed, or aborts without contact;
  - a box appearing 0.65-0.7 m ahead is kept only with both decisions 2 and 3;
  - a box appearing inside 0.6 m is still hit: that is the camera's physical limit.
- `test_depth_scan.py`, `test_depth_filter.py`: the scan (no data is NaN, nearest low, farthest,
  cap, field, edge, frames, widening) and the filter core.
- Decisions 4-7 in a closed-loop sim with people on two legs and shoes, a ray-cast depth image with a
  glossy floor and the mount error, against LiDAR-only and the robot's runtime
  (`robot/docs/depth-camera.md` section 6.7).
- Acceptance on the robot: `robot/docs/depth-camera.md` section 7.
