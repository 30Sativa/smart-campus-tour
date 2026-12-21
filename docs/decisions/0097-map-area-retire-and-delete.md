# ADR-0097: Retire or delete a whole map area

- **Status:** Accepted
- **Date:** 2026-12-10
- **Owner request (2026-12-10):** "Trang Bản đồ: thêm hai thao tác ở mức khu vực. Luật: chưa ai dùng thì xóa được, đã
  dùng thì chỉ ngừng. Không thêm trạng thái mới cho phiên bản." The owner chose, when asked, to grant the runtime DELETE
  needed for this and to delete a finished scan session's StartMapping/StopMapping commands with it.
- **Updates:** [ADR-0041](0041-map-version-retirement.md) (a version can now also be deleted with its whole area),
  [ADR-0042](0042-m2-command-transport-and-start-readiness.md) / ADR-0043 ("commands are never deleted": except the scan
  commands of a finished session in an area being deleted), [ADR-0092](0092-robot-scans-map-from-web.md) (finished scan
  sessions of a deleted area are deleted). No schema change: v1.33 stays; only runtime grants change.

## Decision

1. **Ngừng sử dụng khu vực:** `PUT /api/technical/map-areas/{id}/retire` (`id` is the area key), optional `{ reason }`
   (default `Ngừng sử dụng cả khu vực`). Under the area lock and, lowest id first, every active version's map-preparation
   lock, it refuses with 409 `AREA_IN_USE` while an active robot is assigned a version of the area or a SCHEDULED,
   READY or RUNNING Tour uses a route revision on one; `errors.blockers` lists `ROBOT` codes and `TOUR` names. Otherwise
   it retires every active version exactly as the single-version retire stamps one (shared `MapRetirement.ApplyRetireAsync`:
   the three ADR-0041 columns and a `MAP_VERSION_RETIRED` audit each), plus one `MAP_AREA_RETIRED` audit. Unlike the
   single-version retire it does not wait for pending POI/route reviews: the owner's rule names robots and Tours only.
   An area with no active version answers `retiredVersionCount: 0` and writes nothing. No new version state.
2. **Khôi phục:** `PUT /api/technical/map-areas/{id}/restore` (updated 2026-12-11, schema v1.35) remembers the version
   that was active when the whole area was retired (`dbo.MapAreas.ActiveVersionIdAtRetire`, FK to `dbo.MapVersions(Id)`,
   cleared on restore and before deleting an empty area). Restore tries that remembered version first (when absent or not
   retired, the newest retired version descending by version number). Any version that cannot reopen because another
   active version carries the same package checksum is skipped instead of failing the whole area with 409; restore
   returns HTTP 200 with `restoredVersion`, `restoredVersions`, `skippedVersions`, and a Vietnamese `summary` such as
   `"đã mở: v1; bỏ qua: v2 (trùng gói Betea · v1)"` (or `"đã mở: không có; bỏ qua: ..."` when none could reopen), and
   audits `MAP_AREA_RESTORED`. Other retired versions can still be reopened one by one.
3. **Xóa khu vực:** `DELETE /api/technical/map-areas/{id}` only when nothing refers to the area, counted in SQL in the
   handler under the area lock and every version's map-preparation lock (not from a flag):
   map assignment ever (a robot holding the area or a version now, any `LoadMap` command for a version, a reported
   `RobotMapLoads` load, so a cleared assignment still counts), deployment checks, POIs (proposals by source area,
   revisions, verifications, import receipts, check runs, counted once per proposal), route revisions (per route),
   Tours on those revisions (any state), running scan sessions, and versions or sessions of another area based on one
   of its versions. Any non-zero count gives 409 `AREA_HAS_DATA` with one blocker per kind and its count. Otherwise,
   in the same transaction: the area's finished sessions are closed as `CANCELLED/AREA_DELETED` with no command links
   or result (the session and its commands point at each other and `CK_MappingSessions_End` keeps a COMPLETED session's
   links), their `MAPPING` commands are deleted, then the sessions, every version of the area (the package bytes are
   its columns) and the area. Audit `MAP_AREA_DELETED` carries the area name and the number of versions deleted.
4. **List:** `GET /api/technical/map-areas` adds `canDelete`, computed by the same counting code; the web shows "Xóa
   khu vực" only when it is true and the delete counts again.
5. **Grants:** `smart-campus-tour-runtime-permissions.sql` grants `DELETE` on `MapAreas`, `MapVersions`,
   `MappingSessions` and `RobotCommands`. The `init-db.sh --check-only` gate now requires those grants, so a deployed
   database is regranted (no DDL, no data change) by the existing `upgrade-db-schema-ec2.sh --if-needed` path. No
   migration deletes existing data.

## Consequences

- The runtime role can delete rows in four tables it could not before. Only the area-delete handler issues those
  deletes, and only after its counts are zero; every other writer is unchanged.
- Robot command history of a deleted area's scans is gone; its audit row records how many commands were deleted.
- Web: the area detail (and the row's "..." menu) offers "Ngừng sử dụng khu vực" (one confirmation) and "Xóa khu vực"
  (one confirmation since 2026-12-21; the exact area key was typed before); the "Ngừng sử dụng" tab lists areas, counts areas, and offers "Khôi phục" per area.
  Since 2026-12-19 an area with several retired versions offers it on each version instead (the single-version reopen), so
  the user picks which one comes back; the area restore API is unchanged.

## Cập nhật 16/12/2026 (BR-50, QA B10)

- `GET /api/technical/map-areas` trả thêm `versionCount` (mọi phiên bản, kể cả đã ngừng) và `deleteBlockedBy`
  (`[{ code, count }]`, cùng loại và số đếm với `errors.blockers` của 409 `AREA_HAS_DATA`). Luật xóa không đổi.
- Web: menu "…" của hàng khu vực có "Xóa khu vực" khi `canDelete`; không thì mục đó mờ kèm dòng "Đã có <số lần gán
  robot/POI/tuyến/Tour/...>, chỉ ngừng sử dụng được", cùng câu trong phần thao tác ở chi tiết khu. Khu chưa có phiên bản nào
  được liệt kê cuối danh sách với nhãn "Chưa có bản đồ", nút tải lên và nút Xóa ngay trên hàng.

## Cập nhật 16/12/2026 (rà soát lỗi logic TB-2)

- Ngừng sử dụng khu vực còn bị chặn khi có phiên quét RUNNING hoặc SAVING của khu: 409 `AREA_IN_USE` thêm blocker
  `MAPPING_SESSION` (thông điệp "Robot <mã> đang quét khu vực này"). Trước đây gói quét về sau vẫn thành một phiên bản
  đang dùng của khu đã ngừng. Hàm đọc blocker chạy dưới cùng khóa khu với bắt đầu quét và tải gói lên.
- Khu đã ngừng (có phiên bản và mọi phiên bản đều đã ngừng) không nhận việc quét mới: `POST /api/technical/mapping-sessions`
  trả 409 `AREA_RETIRED`; gói quét gửi về cho khu đó (`POST /api/fleet/maps/v1/packages`) bị từ chối 409 `AREA_RETIRED`,
  phiên quét đóng FAILED với lý do `AREA_RETIRED` và không tạo phiên bản. Khôi phục khu trước rồi quét lại.
