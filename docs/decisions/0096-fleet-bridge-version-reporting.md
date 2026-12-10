# ADR-0096: The robot reports which fleet_bridge runtime it runs

- **Status:** Accepted
- **Date:** 2026-12-10
- **Owner request (2026-12-10):** "bridge gửi phiên bản runtime (commit ngắn) trong telemetry; backend lưu
  Robots.BridgeVersion; web trang Robot hiện "Bridge <commit>" và cảnh báo "MiniPC chạy bridge cũ hơn bản server cần"
  khi commit cũ hơn mốc cấu hình FleetCommands:MinBridgeCommit."
- **Updates:** [ADR-0019](0019-https-fleet-sync.md) (two optional Fleet Sync fields), [ADR-0042](0042-m2-command-transport-and-start-readiness.md)
  (`FleetCommands:MinBridgeCommit` / `MinBridgeBuild`). Schema v1.33.

## Context

On 2026-12-10 a robot map scan waited forever at "Chờ MiniPC nhận lệnh". The MiniPC ran runtime `84adbfedde`, older
than StartMapping; it could not parse the command and dropped it (fixed separately: it now answers
`BAD_COMMAND`). Twenty minutes went into finding out which bridge the MiniPC was running. The server has no way to
know, and no git to compare commits with.

## Decision

1. **Source on the robot.** `robot/scripts/stage-runtime` writes `PROVENANCE` at the overlay root (next to
   `install/`) with `commit:` and `describe:`; from now on it also writes `build: <n>`, the commit count
   `git rev-list --count robot-baseline-20261102..<sha>` when the tag is an ancestor. `fleet_bridge` finds that file
   from its own installed path (`fleet_bridge/bridge_version.py`), takes the first 10 hex characters of `commit` and
   `build` (or, for runtimes staged before this ADR, the `<n>` of `describe: robot-baseline-20261102-<n>-g<sha>`).
   No PROVENANCE (run from a source checkout) or an odd file reports nothing; it never stops the bridge.
2. **Wire.** Fleet Sync v1 gains optional `bridgeCommit` (7..40 lowercase hex) and `bridgeBuild` (integer >= 0,
   only with a commit), sent with `hostId`/`hostname` until a report is accepted. Older bridges omit them. The
   backend ignores a malformed value instead of refusing telemetry, and records it from refused reports too
   (`MAP_CONTEXT_MISMATCH`, `MAP_CONTEXT_UNCONFIGURED`), so an outdated bridge that cannot sync still shows its version.
3. **Storage (v1.33).** `dbo.Robots.BridgeCommit VARCHAR(40)`, `BridgeBuild INT`, `BridgeSeenAt DATETIMEOFFSET(3)`, all
   nullable, under `CK_Robots_BridgeVersion`. Written by one conditional UPDATE only when the pair changes. The CHECK compares hex with `COLLATE Latin1_General_BIN2` and requires `DATALENGTH = LEN`, so only lowercase hex without trailing blanks passes, so steady
   telemetry never bumps `Robots.RowVersion`. The owner's "BridgeVersion" is these columns: the commit people read and
   the build the server compares.
4. **Minimum.** `FleetCommands:MinBridgeCommit` (short sha, shown to people) and `FleetCommands:MinBridgeBuild` (its
   build number, compared). A commit without its build is refused at startup. Unset: nothing is flagged.
5. **Read.** `GET /api/technical/robots` (PhysicalRobotStatus) gains
   `bridge {commit, build, seenAt, status, requiredCommit, requiredBuild}` with status `CURRENT` (at or above the
   minimum, or no minimum), `OUTDATED` (build below the minimum), `UNVERIFIABLE` (commit without build) or
   `UNREPORTED`. The Technical robot page shows "Bridge <commit>" and, for `OUTDATED`, "MiniPC chạy bridge cũ hơn bản
   server cần (cần <requiredCommit> trở lên)"; for `UNREPORTED` with a minimum set, that nobody can tell which bridge runs.

## Limits

- The build only grows along main. A runtime staged from a side branch whose base contains the tag still gets a count,
  roughly right; one without the tag as ancestor has no build and is `UNVERIFIABLE` (shown, never flagged).
- If another tag is created later, `describe` of an older runtime may name it: its build is then unknown. Runtimes
  staged after this ADR carry `build:` and are not affected.
- The version is sent once per bridge start (until accepted). A backend that gains v1.33 after the bridge started sees
  it at the next bridge restart (every LoadMap restarts it).
- It identifies the runtime, not that it is healthy; the robot never refuses work because of it.
