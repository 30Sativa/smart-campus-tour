# ADR-0083: The server allocates the robot code; the robot name can be changed

- **Status:** Accepted 05/12/2026 by the group (owner-authorized). Backend and web implemented with no schema change;
  the runtime role gains column `UPDATE (DisplayName)` on `Robots`.
- **Related:** ADR-0019 (HTTPS Fleet Sync), ADR-0039 (robot integrity), `docs/architecture.md` §3 (physical robots),
  `docs/requirements/campus-tour-ui-flow.md` (SCR-TECH-ROBOT), `web/docs/technical-robots.md`.

## Context

Technical Staff typed the robot code (`RobotCode`) when registering a robot. The code is then copied to the MiniPC as
`FLEET_ROBOT_CODE` in `~/.config/campustour/fleet-sync.env` and becomes the robot's identity for Fleet Sync
(`X-Robot-Code`), its key and its files. Typed codes drifted apart in real data: `amr_01` sits next to `amr-04` and
`claude-test-01`, and the rule allowed both `amr_01` and `amr-01`. The display name (`DisplayName`) could not be
changed after registration, so `amr_01` still reads "Robot tham quan tầng 6" while it runs Betea.

The ROS 2 namespace on the robot is `robot_01`, fixed in the launch files and not derived from the robot code.

## Decision

1. **The server allocates the code.** Registration takes `displayName` only. The code is `amr_` + (highest number
   among existing codes matching `^amr[_\-.]?(\d+)$`, case-insensitive) + 1, at least two digits (`amr_05`,
   `amr_100`), starting at `amr_01`. Every row counts, every source type and retired robots included, so a number is
   never handed out twice. A `robotCode` sent by an older client is ignored, not refused.
2. **Existing codes stay.** `amr_01`, `amr-04`, `claude-test-01` and every other registered code keep their spelling;
   MiniPCs are installed with them. Nothing rewrites them.
3. **Concurrent registrations.** Two registrations at once may compute the same code. `UQ_Robots_RobotCode` stays the
   last guard: the loser recomputes and retries, up to 3 attempts, then gets 409 `ROBOT_CODE_CONFLICT`
   ("Mã robot vừa được cấp cho một robot khác. Bấm Đăng ký robot lại.").
4. **The name can be changed; the code cannot.** `PUT /api/technical/physical-robots/{id}/display-name`
   (`requestId`, `expectedRowVersion`, `displayName`; Technical Staff) renames a PHYSICAL robot in any state, audited
   as `PHYSICAL_ROBOT_RENAMED` with the old and new name. The name is display only: it does not affect dispatch,
   readiness or Fleet Sync. The runtime database role may update `DisplayName`, never `RobotCode`.
5. **Fleet Sync v1 is unchanged.** The new codes fit the existing robot-code format, and old codes stay valid under it;
   `robot/scripts/setup_fleet_sync.py` keeps its current check.

## Rejected alternatives

- **Normalise existing codes.** Every installed MiniPC, key file and audit row would have to follow; a missed one
  stops reporting.
- **Validate the typed code harder.** It would still be typed twice (web, then MiniPC) and could still collide or be
  mistyped; the server already knows which numbers are taken.
- **Show the next code before registering.** It can change if someone else registers at the same time; the code is
  shown only after it is saved.

## Consequences

- Codes of new robots look alike and cannot collide or be mistyped at registration; the result screen shows the code
  to copy and label on the robot.
- Old codes with other spellings stay as they are, so the fleet keeps mixed spellings until those robots are retired.
- A retired number is never reused, so numbers can have gaps.
- The deploy needs the runtime grant: the check-only gate refuses a runtime without `UPDATE (DisplayName)` or with
  `UPDATE (RobotCode)`, and the regrant step adds it.
