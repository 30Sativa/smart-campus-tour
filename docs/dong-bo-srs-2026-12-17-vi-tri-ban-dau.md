# Đồng bộ Report 3 / Report 6 / Workflow C: vị trí ban đầu từ web, nhớ vị trí cuối, Tour cần vị trí (17/12/2026)

Gửi người giữ Report 3 (SRS), Report 6 (hướng dẫn vận hành) và tab Workflow C. Quyết định: mục 6 của
`docs/decisions/0100-initial-pose-from-web.md`. Schema v1.40. Số hiệu BR mới để người giữ Report 3 đánh tiếp dãy hiện có.

Luật đã chốt 17/12:

- Sau khi tắt/bật robot, Technical Staff đặt lại vị trí trên web, không dùng RViz.
- Robot lưu vị trí cuối; sáng bật dẫn đường xong web hỏi "Dùng lại / Đặt lại". Máy không tự gửi, người bấm.
- Tour không Start được khi robot chưa có vị trí trên bản đồ.

## Report 3

### BR mới

- **BR "Tour starts only when robot has a pose on the route's map".** Tour chỉ mở (Start, kể cả mở Tour chưa đi chặng
  đầu) và chỉ khởi hành từ điểm xuất phát khi robot đang báo vị trí trên đúng bản đồ của tuyến trong 30 giây gần nhất.
  Đây là mục máy tự kiểm (`robotHasPoseOnRouteMap`), không phải ô người vận hành tick. Thiếu thì máy chủ từ chối, mã
  `ROBOT_NO_POSE`, thông điệp "Robot chưa có vị trí trên bản đồ. Technical Staff bật dẫn đường và đặt vị trí ban đầu ở
  trang Robot." Hệ thống không đánh giá độ chính xác định vị (covariance); người vận hành vẫn xác nhận tại chỗ robot ở
  đúng điểm xuất phát.

### BR-51 (thêm một câu)

> Robot lưu vị trí cuối trên bản đồ đang nạp khi đang dẫn đường; sau khi bật lại dẫn đường, Technical Staff có thể bấm
> "Dùng lại" để gửi đúng vị trí đó (chỉ khi nó thuộc bản đồ đang gán), hoặc "Đặt lại" để đặt mới trên bản đồ; hệ thống
> không bao giờ tự gửi vị trí khi không ai bấm. Đổi bản đồ thì vị trí đã lưu bị xóa.

### FR

- Fleet Sync nhận thêm trường tùy chọn `lastSavedPose { x, y, yawDeg, mapVersionId, savedAt }`; máy chủ lưu vào
  `Robots.LastSavedPoseJson` / `LastSavedPoseAt` khi đúng bản đồ đang gán và mới hơn; đổi gán bản đồ thì xóa.
- `POST /api/technical/physical-robots/{id}/initial-pose` nhận thêm `source` (`manual` mặc định, `lastSaved`). Với
  `lastSaved` máy chủ gửi vị trí đã lưu, 409 `NO_SAVED_POSE` khi không có; audit `ROBOT_INITIAL_POSE_SET` ghi nguồn.
- Danh sách robot vật lý trả `lastSavedPose` (chỉ khi thuộc bản đồ đang gán).
- Kiểm tra trước Start có mục `robotHasPoseOnRouteMap`; Start bị từ chối với `ROBOT_NO_POSE` khi đó là lý do duy nhất.

### Use case

- **UC robot (Technical Staff, trang Robot, bước Bản đồ):** luồng chính thêm "Đặt vị trí ban đầu" cạnh "Bật dẫn đường"
  (mờ kèm "Bật dẫn đường trước" khi dẫn đường tắt); dòng trạng thái "Dẫn đường: Đang chạy · Vị trí: chưa có / đã có lúc
  HH:mm". Luồng phụ "Dùng lại vị trí lần trước": sau khi bật dẫn đường, khi robot chưa báo vị trí mới, hiện "Vị trí lần
  trước: HH:mm DD/MM" với "Dùng lại" / "Đặt lại"; không có vị trí đã lưu thì chỉ "Đặt lại".
- **UC mở Tour / khởi hành (Operator):** mục "Robot đã có vị trí trên bản đồ của tuyến" hiện cùng chỗ 4 xác nhận tại
  chỗ, dạng máy tự kiểm ✓/✕, không có ô tick.

## Report 6: bước mỗi sáng (Technical Staff)

1. Bật robot, chờ trang Robot báo robot đã kết nối.
2. Mở robot, bước **Bản đồ**: bấm **Bật dẫn đường**, chờ dòng "Dẫn đường: Đang chạy".
3. Khung "Vị trí lần trước" hiện ra:
   - Robot vẫn đứng đúng chỗ hôm trước tắt máy: bấm **Dùng lại**.
   - Robot đã bị dời, hoặc không có vị trí lần trước: bấm **Đặt lại**, bấm vào chỗ robot đứng, kéo về phía mũi robot,
     bấm **Xác nhận vị trí**.
4. Đối chiếu chấm đỏ trên bản đồ với robot thật; lệch thì bấm **Đặt vị trí ban đầu** và đặt lại.
5. Dòng trạng thái phải là "Vị trí: đã có lúc HH:mm" trước khi bàn giao cho người vận hành Tour.

Không dùng RViz cho bước này. Tắt dẫn đường rồi bật lại thì phải làm lại bước 3.

## Tab Workflow C: Chuẩn bị trước demo

Thêm bước (trước khi người vận hành mở Tour): "Technical Staff bật dẫn đường và đặt vị trí ban đầu cho robot ở trang
Robot (Dùng lại hoặc Đặt lại), kiểm chấm đỏ khớp robot thật. Thiếu bước này Tour không mở được (`ROBOT_NO_POSE`)."

## Report 5: kiểm thử tự động

| Phần | Test | Kiểm |
|---|---|---|
| Robot | `robot/ros2_ws/src/fleet_bridge/test/test_last_pose.py` | ghi atomic và đọc lại; không ghi khi MAPPING hay nav tắt; xóa khi đổi bản đồ; telemetry chỉ kèm khi `mapVersionId` trùng |
| Backend unit | `RobotPoseStartCheckTests`, `MapsFlowAfterScanTests.InitialPose_FromLastSaved_PublishesTheStoredPose_AndAuditsTheSource` | mã `ROBOT_NO_POSE`, pose quá 30 s không tính; `lastSaved` gửi đúng pose đã lưu, audit `source` |
| Backend SQL | `TourStartPreflightSqlTests.ARobotWithoutAMapPose_IsBlockedWithRobotNoPose_AndAPoseOlderThan30SecondsDoesNotCount` | Start bị chặn với mã và thông điệp đúng |
| Web | `robot-map-pose.test.tsx`, `staff-operations.test.tsx` | nút theo `navActive`; khối Dùng lại/Đặt lại ba trường hợp; mục máy tự kiểm ở mở Tour và khởi hành |

Kiểm thử tay bắt buộc (READY FOR HARDWARE TEST): tắt robot, bật, Bật dẫn đường, "Dùng lại", chấm đúng chỗ xe; khiêng xe đi
2 m, "Đặt lại", đúng; chưa đặt vị trí thì mở Tour bị chặn với đúng thông điệp.
