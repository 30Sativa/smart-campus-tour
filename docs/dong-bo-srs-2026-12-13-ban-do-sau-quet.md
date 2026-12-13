# Đồng bộ Report 3 / Report 5: luật thay/thêm bản đồ sau quét & đặt vị trí ban đầu trên web (13/12/2026)

Gửi người làm Report 3 (SRS) và Report 5 (kiểm thử). Quyết định: `docs/decisions/0099-unchecked-map-version-replaced-checked-added.md` và `docs/decisions/0100-initial-pose-from-web.md`. Schema v1.36.

## Report 3

- **Không thêm trạng thái mới.** Bản đồ vẫn chỉ có 2 trạng thái kiểm triển khai: `Chưa kiểm triển khai` (`Chờ kiểm tra triển khai` khi đang gán) và `Đã kiểm`. Ô tick đối chiếu tại chỗ trong Kiểm tra triển khai chính là duyệt bản đồ.
- **Luật thay / thêm phiên bản (ADR-0099):**
  - Khi tạo phiên bản mới `vN` cho khu vực X (từ quét xong hoặc tải `.zip` lên): nếu khu X có bản đang gán `vM` cho robot `R` và `vM` **chưa** có kiểm tra triển khai `PASS`, hệ thống tự chuyển `R` sang `vN`, xếp lệnh `LoadMap(vN)`, ngừng `vM` với lý do `replaced_by vN`, và ghi audit `"<robotCode> chuyển vM → vN (vM chưa kiểm)"` trong cùng transaction.
  - Nếu `vM` **đã** có kiểm tra triển khai `PASS`: không tự đổi robot, `vN` nằm cạnh `vM`.
- **Quét lại khu đang gán bản chưa kiểm (ADR-0099):** cho phép chọn lại chính robot `R`; server tự gỡ gán `R` (xếp lệnh unload), chờ `R` xác nhận hoặc tối đa 60 giây rồi mới xếp `StartMapping`, ghi `MappingSessions.ReassignRobotAfterSave = 1`, và tự gán lại `R` sang bản mới khi lưu xong. Khu đang gán bản đã kiểm thì không cho chọn `R` (`"đang gán bản đã kiểm, gỡ gán trước"`).
- **Đặt vị trí ban đầu trên web (ADR-0100):** trong hộp Kiểm tra triển khai, nhân viên kỹ thuật bấm `"Đặt vị trí ban đầu"`, click-và-kéo trực tiếp trên ảnh bản đồ để gửi lệnh `SetInitialPose` (`POST /api/technical/physical-robots/{id}/initial-pose`). Bridge publish `initialpose` (`PoseWithCovarianceStamped`, `frame_id = "map"`, covariance `x,y = 0.25`, `yaw = 0.068`). RViz chỉ còn là công cụ dự phòng.
- **Thao tác tại chỗ trên trang Bản đồ:** các nút cột `"Việc tiếp theo"` (`Gán robot`, `Kiểm tra triển khai`, `Xem robot`) và trong popup chi tiết (`Gán robot để kiểm`, `Gỡ gán`) mở popup tại chỗ dùng lại component của trang Robot, không nhảy trang. Riêng `"Kiểm POI"` chuyển sang `/technical/pois?area=<key>`.

## Report 5: kiểm thử tự động

- Backend unit (`backend/tests/SmartCampus.UnitTests/MapsFlowAfterScanTests.cs`): A1 hai nhánh (chưa kiểm → thay + `LoadMap` + retire + audit; đã kiểm → không đổi), A2 (cho phép quét lại bản chưa kiểm, gỡ gán + unload + chờ 60s → `StartMapping`, từ chối bản đã kiểm), A3 (409 `NAV_OFF`/`POI_CHECK_ACTIVE`/`ROUTE_TEST_ACTIVE`, 400 ngoài biên bản đồ, quy đổi pixel → map lật trục Y).
- Backend wire contract (`backend/tests/SmartCampus.IntegrationTests/FleetCommandsWireContractTests.cs`): khớp `docs/contracts/fleet-commands/v1/poll-response-setinitialpose.json`.
- Robot unit (`robot/ros2_ws/src/fleet_bridge/test/test_initial_pose.py`): parse fixture chung, `frame_id = "map"`, quaternion, covariance `[0]=0.25, [7]=0.25, [35]=0.068`, `ACCEPTED` → `TERMINAL ARRIVED`, `REJECTED BUSY`.
- Web Vitest (`web/src/features/technical/maps-flow-after-scan.test.tsx`): 5 trạng thái cột `"Việc tiếp theo"`, popup tại chỗ không đổi URL, combobox quét lại hiện đúng dòng hệ quả, tính toán `x, y, yawDeg` từ click+drag có lật trục Y, cảnh báo offline D6 khóa các nút.
