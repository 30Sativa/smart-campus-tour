# Phân tích lại các lỗi MED trên nhánh `main` — 06/12/2026

> **Phạm vi:** đọc code tại `origin/main` = `f5b6c3c5` (sau PR #617). Mọi số dòng trong tài liệu này là số dòng **trên
> `main`**, không phải trên nhánh `feature/thanh/fe-digital-twin-live` (nhánh đó thiếu 50 commit so với `main`).
> Chỉ đọc code: chưa sửa, chưa chạy test, chưa tái hiện runtime. Nguồn lỗi: `docs/reviews/2026-12-02-qa-workflow-report.md`.
> Đường dẫn tính từ gốc repo.

## Tóm tắt

| Lỗi | Nội dung | Trạng thái trên `main` | Mức độ hiện tại |
|---|---|---|---|
| MED-1 | Robot mất kết nối giữa chặng, Tour vẫn `NORMAL` tới 10 phút | **Còn mở.** Phát hiện thêm: nếu chỉ thêm cảnh báo mất kết nối thì Tour sẽ **kẹt** khi robot quay lại | MED (an toàn vận hành) |
| MED-2 | Representative tự cấp lại mã Staff đã thu hồi | **Đã sửa** (ADR-0083 #589, ADR-0086 #608/#611/#614). Còn một khe nhỏ ở giao diện Staff | LOW |
| MED-3 | ~10.000 username rác/phút khoá đăng nhập toàn hệ thống | **Còn mở**, code không đổi | MED (bảo mật) |
| MED-4 | Viewer bị khoá 15 phút nhưng UI báo "đợi một phút" | **Còn mở**, code không đổi | MED nhỏ (chỉ web) |
| MED-5 | Tour READY nhận thuyết minh dài hơn thời gian dừng | **Phần lớn đã chặn** (addendum ADR-0076, #616). Còn khe với dữ liệu cũ | LOW |

**Đính chính so với bản trước:** bản trước ghi "robot kết nối lại và báo FAILED thì lý do Tour đổi thành
`NavigationFailed`, nút Thử lại dùng được". **Sai.** Kết quả của robot chỉ được áp vào Tour khi Tour đang `NORMAL`
(xem MED-1, mục "Phát hiện mới"). Sai này có từ trước, không phải do `main` thay đổi.

---

## MED-1 · Robot mất kết nối khi lệnh di chuyển đã được nhận

### Triệu chứng
Tour `RUNNING`, robot đang đi tới POI (GoTo ở `ACCEPTED`). Robot ngừng gửi telemetry (mất Wi-Fi, bridge treo, MiniPC
sập). Trong tối đa **600 giây**, Tour vẫn `NORMAL`, lệnh vẫn `ACCEPTED`, console không báo gì.

### ADR yêu cầu gì
ADR-0042 §3 (`docs/decisions/0042-m2-command-transport-and-start-readiness.md`, dòng 115): robot mất kết nối → Tour
`NEEDS_ASSISTANCE` (`RobotDisconnected`); **không** đổi trạng thái lệnh chỉ vì telemetry cũ. Code chưa làm vế đầu.

### Luồng code trên `main`
1. Worker quét mỗi 5 giây gọi `ListDueRobotCommandsQuery`, rồi `SweepRobotCommandCommand` cho từng lệnh "đến hạn"
   (`backend/src/SmartCampus.Application/Features/Tours/Commands/SweepRobotCommand/SweepRobotCommandCommand.cs`).
   Một lệnh chỉ "đến hạn" khi `RobotCommandTimeouts.Decide` trả khác null (dòng 27).
2. `Decide` (`backend/src/SmartCampus.Application/Features/Tours/RobotCommandTimeouts.cs:17-34`) chỉ có 4 nhánh:
   PENDING quá `AcceptBy` → EXPIRED; stream đổi → UNKNOWN `STREAM_CHANGED`; DELIVERED quá 30 giây → UNKNOWN
   `ACK_TIMEOUT`; **ACCEPTED quá 600 giây → UNKNOWN `LEG_RESULT_TIMEOUT`**.
3. Biến `fresh` (`SweepRobotCommandCommand.cs:45`) chỉ dùng **sau khi** `Decide` đã quyết định, để chọn lý do
   `CommandExpired` hay `RobotDisconnected` cho lệnh EXPIRED (`RobotCommandTimeouts.cs:50-52`).

**Nguyên nhân gốc:** không có nhánh "GoTo ACCEPTED + telemetry cũ". Robot im lặng thì không có stream mới để so, mốc 600
giây chưa tới, nên không điều kiện nào thoả. `RobotDisconnected` hiện chỉ xuất hiện cho GoTo **chưa từng được giao**.

### Tác động
- Operator không biết robot mất kết nối trong tối đa 10 phút.
- **Tạm dừng** vẫn trả 200: `PauseTourLegCommandHandler.cs:30` chỉ kiểm tra `tour.IsOnALeg`, tạo lệnh Cancel cho một
  robot không còn nhận lệnh. Operator tưởng robot đã dừng.
- **Bỏ qua** trả 409 mà không nói lý do thật.
- An toàn vật lý dựa hoàn toàn vào việc robot tự dừng khi mất heartbeat, phần này **chưa có bằng chứng phần cứng** (M2.3).

### Phát hiện mới: chỉ thêm cảnh báo thì Tour sẽ kẹt
Giả sử đã thêm watchdog: Tour chuyển `NEEDS_ASSISTANCE(RobotDisconnected)`, lệnh vẫn `ACCEPTED`. Khi robot quay lại:

- `ReportCommandResultCommandHandler.cs:45-46`: kết quả chỉ được áp vào Tour khi
  `tour.OperationalStatus == Normal`. Tour đang cần hỗ trợ, nên robot báo gì thì **lệnh** đổi trạng thái, còn **Tour
  giữ nguyên** lý do `RobotDisconnected`.
- `Tour.CanRetryAssistance` (`backend/src/SmartCampus.Domain/Entities/Tour.Behavior.cs:174-179`): với
  `RobotDisconnected`, Thử lại chỉ chấp nhận GoTo **EXPIRED và chưa giao**. GoTo này đã giao.
- `CanSkipStop` (dòng 151) = `CanAdvance || CanRetryLeg` → cũng không.
- `CanContinueAfterRestart` (dòng 159, ADR-0087) chỉ nhận lý do `BackendRestarted`.
- Reconcile chỉ nhận lệnh `UNKNOWN`.

| Robot quay lại và báo | Lệnh | Tour | Operator làm được gì |
|---|---|---|---|
| `ARRIVED` | ARRIVED | Vẫn `RobotDisconnected`, chưa mở điểm dừng | **Chỉ Kết thúc sớm** |
| `FAILED` / `CANCELLED` | FAILED / CANCELLED | Vẫn `RobotDisconnected` | **Chỉ Kết thúc sớm** |
| Bridge khởi động lại (stream mới) | UNKNOWN `STREAM_CHANGED` | Vẫn `RobotDisconnected` | Đối soát |
| Không bao giờ quay lại | UNKNOWN sau 600 giây | Vẫn `RobotDisconnected` | Đối soát hoặc Kết thúc sớm |

Đây đúng là tình huống ADR-0087 vừa giải cho `BackendRestarted` (sự cố thật trên EC2 ngày 05/12): kết quả robot đã lưu
nhưng Tour không dùng được, Operator chỉ còn Kết thúc sớm.

### Hướng sửa đề xuất
Làm **cả hai phần** trong cùng một thay đổi:

1. **Watchdog trong bộ quét có sẵn.** Điều kiện: Tour `RUNNING` + `NORMAL`; GoTo của chặng hiện tại
   (`tour.CurrentLegId == command.LegId`) đang `ACCEPTED`; có snapshot telemetry và `now - snapshot.ReceivedAt >`
   ngưỡng. Hành động: `tour.RequireAssistance(RobotDisconnected)` + một `TourEvent` mới (ví dụ `ROBOT_DISCONNECTED`),
   **không** đổi lệnh. Không có snapshot (backend vừa khởi động) thì không kết luận gì. `ListDueRobotCommandsQuery`
   phải đưa cả lệnh thoả điều kiện này vào danh sách đến hạn.
2. **Mở đường phục hồi theo mẫu ADR-0087** cho lý do `RobotDisconnected`, dựa vào trạng thái đã lưu của GoTo chặng
   hiện tại:
   - GoTo `ARRIVED` → **Tiếp tục** (áp việc đến nơi lúc này, giống `continue-after-restart`);
   - GoTo `FAILED` / `CANCELLED` / `REJECTED` → **Thử lại chặng** / Bỏ qua (thêm vào `CanRetryAssistance`, như
     `IsResumableCommand` của `BackendRestarted`), vẫn cần telemetry tươi và các kiểm tra di chuyển;
   - `ACCEPTED` → chờ; `UNKNOWN` → Đối soát (giữ nguyên).
   Cách gọn nhất là mở rộng `CanContinueAfterRestart` và `CanRetryAssistance` để nhận cả `RobotDisconnected`, và đổi
   tên endpoint/nút cho đúng nghĩa (hoặc thêm endpoint `continue` chung).
3. **Tạm dừng khi telemetry cũ:** nên trả 409 kèm lý do thay vì 200.

### Quyết định cần chốt
1. **Ngưỡng mất kết nối.** `MaxTelemetryAge` = 2 giây quá nhạy cho watchdog (mạng giật là báo). Đề xuất cấu hình riêng
   `FleetCommands:DisconnectAfterSeconds` (~10 giây), hoặc dùng lại ngưỡng "disconnected >5s" của Twin trong scope.
2. **Đường phục hồi** theo mẫu ADR-0087: cần addendum ADR-0042. ADR-0087 đang **Proposed** dù đã merge (#613), cũng cần
   chủ dự án chấp nhận.

### Test cần viết
Cạnh `backend/tests/SmartCampus.IntegrationTests/TourFailurePathsSqlTests.cs`, dùng `TimeProvider` giả:
telemetry cũ + GoTo ACCEPTED → `NEEDS_ASSISTANCE(RobotDisconnected)`, lệnh vẫn ACCEPTED; telemetry tươi → không đổi;
không có snapshot → không đổi; sau đó robot báo ARRIVED → Tiếp tục mở điểm dừng; robot báo FAILED → Thử lại được.
Báo cáo khi xong: **READY FOR HARDWARE TEST** (robot tự dừng khi mất heartbeat không kiểm được bằng script).

---

## MED-2 · Representative cấp lại mã Staff đã thu hồi — **đã sửa**

### Đã sửa thế nào trên `main`
- **ADR-0083 (#589):** `ManageInvitationCommand.cs:34-35`: Representative gọi `reissue` hoặc `revoke` → **403**
  "Chỉ Staff được thu hồi hoặc cấp mã mới. Liên hệ Staff nếu mã bị lộ." Representative chỉ còn gửi mã và gửi lại email.
- **ADR-0086 (#608, #611, #614):** Representative bấm **"Yêu cầu cấp mã mới"**, chọn lý do từ danh sách
  (`CODE_LEAKED`, `DEVICE_CONFLICT`, `CODE_NOT_WORKING`, `OTHER`). Yêu cầu lưu trong `AuditLogs`, không đổi schema.
  Staff thấy yêu cầu ở dòng và ở hàng việc trang chủ, bấm "Duyệt và cấp mã mới" hoặc "Từ chối".
  Representative gọi `/reissue-request/reject` → 403; Staff gọi `/reissue-request` → 403.

Kịch bản QA (Representative tự mở lại mã Staff đã thu hồi) **không còn tái hiện được**.

### Khe nhỏ còn lại
- `InvitationPolicy.CanReissue` (`backend/src/SmartCampus.Application/Features/Invitations/InvitationPolicy.cs:28`)
  vẫn không xét `RevokedAt`. `ReissueRequestCommand.cs:60` dùng hàm này, nên Representative **gửi được yêu cầu** cho
  một dòng Staff đã thu hồi.
- Hàng việc Staff ở trang chủ (`GetReissueRequestsQuery.cs:10-11`, `ReissueRequestItem`) **không có `RevokedAt`**:
  Staff duyệt từ hàng việc sẽ không thấy dòng đó đã bị thu hồi, và duyệt thì mã hoạt động lại. (Bảng lời mời của Staff
  thì có hiện "Đã thu hồi mã".)
- Duyệt đổi email (`ReviewRosterEmailChangeCommand.cs:88-89`) cũng cấp lại mã cho dòng đã thu hồi.

Đây đều là quyết định của Staff, nên không phải lỗi phân quyền. Đề xuất: thêm `revokedAt` vào `ReissueRequestItem` và
hiện "Dòng này đã bị thu hồi" trên hàng việc và trên màn duyệt đổi email. Nếu muốn chặt hơn: không cho gửi yêu cầu khi
dòng đã bị thu hồi (cần chốt: Representative có được xin mở lại không).

---

## MED-3 · Khoá đăng nhập toàn hệ thống khi bảng đếm đầy

### Triệu chứng
QA gửi ~10.000 username rác từ ~345 IP (29 request/IP, dưới mức 30/phút/IP) trong 10,9 giây. Ngay sau đó tài khoản
thật từ IP mới đăng nhập → **429**. Kẻ tấn công lặp lại mỗi phút là giữ khoá liên tục.

### Luồng code trên `main` (không đổi)
- `LoginCommand.cs:28`: `attempts.Enter(normalizedUsername)` chạy **trước** khi tra user. Username không tồn tại cũng
  chiếm một ô.
- `backend/src/SmartCampus.Application/Features/Auth/LoginAttemptGate.cs`: singleton, mỗi username (SHA-256) một cửa
  sổ 1 phút tối đa 10 lần; dọn cửa sổ hết hạn mỗi 10 giây; **dòng 30**: username mới + bảng đã có 10.000 mục →
  `throw Limited()`. Message tiếng Anh (dòng 39).
- `ChangePasswordCommand.cs:55` dùng cùng gate (`change-password:{userId}`), nên khi bảng đầy **đổi mật khẩu cũng 429**.
- Lớp trước: limiter `AccountLogin` 30 request/phút **theo IP**, sau refactor #585 nằm ở
  `backend/src/SmartCampus.Api/Composition/ApiRateLimitingExtensions.cs:29`, phân vùng theo `RemoteIpAddress`
  (dòng 59). Deploy không có reverse proxy (`backend/docs/api-documentation.md:100`), nên IP là IP thật.

### Nguyên nhân gốc
Giới hạn bộ nhớ đúng, nhưng khi đầy thì gate **từ chối mọi username mới** (fail-closed toàn cục) thay vì chỉ ảnh hưởng
kẻ tấn công.

### Điều kiện tấn công
~167 request/giây phân trên ≥334 IP. Nếu server nhận IPv6, một máy có cả dải /64 nên đổi IP gần như miễn phí.

### Hướng sửa
| Phương án | Cách làm | Đánh đổi |
|---|---|---|
| A. Fail-open khi đầy | Bảng đầy thì không theo dõi username mới, chỉ còn limiter IP | Đơn giản; lúc bị tấn công thì brute-force theo tài khoản chỉ còn limiter IP chặn |
| B. Bỏ mục cũ nhất | Đầy thì bỏ cửa sổ cũ nhất | Kẻ tấn công có thể đẩy bộ đếm của nạn nhân ra để reset, nhưng mỗi lần cần ~10.000 request |
| C. Chỉ đếm khi sai mật khẩu của user có thật | `Enter` chỉ kiểm tra; ghi lần sai sau khi xác minh thất bại | Username rác không chiếm ô; cần cẩn thận lộ thời gian (dò username) |
| D. Kết hợp | C + A hoặc C + B, thêm limiter theo dải /64 cho IPv6 | Tốt nhất, sửa nhiều nhất |

Đề xuất tối thiểu: **A hoặc B** + message tiếng Việt; ghi phần IPv6 vào backlog.

### Test cần viết
Unit test `LoginAttemptGate` với `TimeProvider` giả: lấp 10.000 username → username thật mới vẫn vào được; một username
vẫn bị chặn ở lần 11 trong 1 phút; sau 1 phút được lại.

---

## MED-4 · Viewer bị khoá 15 phút nhưng UI báo "đợi một phút"

### Luồng code trên `main` (không đổi)
- Cùng endpoint vào Tour có **hai nguồn 429**:
  1. Limiter `InvitationJoin` 60 request/phút/IP (`ApiRateLimitingExtensions.cs:28`), body `code = RATE_LIMITED`,
     message "Đợi một phút rồi thử lại" — đúng là 1 phút.
  2. `InvitationCodeGuard.EnsureNotLocked`
     (`backend/src/SmartCampus.Application/Features/Invitations/InvitationCodeGuard.cs:20-28`): 5 lần sai trong 10 phút
     → khoá cặp (mã, IP) 15 phút; body `code = INVITATION_CODE_LOCKED`, message tiếng Việt có số phút còn lại.
- `GlobalExceptionHandler.cs:89-92`: 429 chỉ trả `message` + `errors.code`, không có `retryAfterSeconds`.
- Web: `web/src/features/student/invitation/StudentInvitationPage.tsx:81` gom **mọi** 429 thành một câu cố định
  "Đợi một phút rồi thử lại", bỏ qua code và message. Trong khi nhánh 409 ngay trên (`conflictMessage`) đã đọc
  code/message của server.

### Tác động
Viewer thử lại sau 1 phút vẫn bị khoá, tưởng mã sai hoặc hệ thống lỗi, có thể nhờ Representative gửi yêu cầu cấp mã
mới không cần thiết (nay phải qua Staff duyệt theo ADR-0086, nên càng tốn công).

### Hướng sửa (chỉ web)
Nhánh 429: đọc `errors.code` bằng helper `conflict(error)` có sẵn; nếu `INVITATION_CODE_LOCKED` thì hiện `message` của
server, ngược lại giữ câu 1 phút. Tuỳ chọn: thêm `retryAfterSeconds` vào body 429 ở backend để UI đếm ngược.

### Test cần viết
Vitest trong `StudentInvitationPage.test.tsx`: 429 `INVITATION_CODE_LOCKED` hiện câu "khoảng 15 phút" của server;
429 `RATE_LIMITED` hiện câu 1 phút.

---

## MED-5 · Tour READY nhận thuyết minh dài hơn thời gian dừng

### Đường chính đã chặn (addendum ADR-0076, #616)
- `SaveRouteRevision.cs:135-141`: mọi lần lưu phiên bản tuyến bị từ chối 409 `DWELL_SHORTER_THAN_NARRATION` nếu một
  điểm dừng ngắn hơn thuyết minh ước lượng (`Routes:NarrationCharsPerSecond` = 10 ký tự/giây).
- "Cập nhật thuyết minh" (`RefreshTourNarration.cs:73-83`): nếu bản tuyến mới nhất chưa mang thuyết minh mới thì lưu lại
  bản đó qua đúng `SaveRouteRevisionCommand`, trong một transaction. Kịch bản QA 02/12 (dwell 20 giây, thuyết minh
  ~145 giây) giờ nhận **409**, Tour giữ thuyết minh cũ.
- `TourReadiness.cs:46` vẫn kiểm tra khi chuyển READY, cho phiên bản lưu trước addendum.

### Khe còn lại
1. **Bản tuyến lưu trước addendum.** Khi bản mới nhất đã mang thuyết minh mới nhất (`plan.LatestNarrationCurrent`),
   handler **không lưu lại** (bỏ qua nhánh dòng 73) nên không kiểm tra dwell; dòng 93 chỉ gọi
   `RequireSchedulableRevisionAsync`. Tour READY chuyển thẳng sang bản đó.
2. **Đổi tốc độ đọc sau READY.** Giảm `Routes:NarrationCharsPerSecond` làm ước lượng dài ra, không có gì kiểm tra lại.
3. **Start không kiểm tra dwell.** `TourStartPreflight.cs:57-58` chỉ gọi `RequireSchedulableRevisionAsync`, không gọi
   `TourReadiness.DwellShorterThanNarration` (dòng 68).
4. `TourPreparation.cs:50`: `CanRefreshNarration` vẫn đúng ở READY và refresh không chạy lại readiness.

Khe 1 chỉ xảy ra với dữ liệu lưu trước 06/12, nên mức độ **LOW**.

### Hướng sửa
- **A (đề xuất).** Thêm `TourReadiness.DwellShorterThanNarration` vào Start preflight: một blocker mới, bao được cả 4 khe.
- B. Refresh khi READY thì đưa Tour về SCHEDULED. Không bao khe 2.
- C. Refresh luôn kiểm tra dwell trên bản đích. Không bao khe 2.

Cần ghi vào ADR-0076 (đang **Proposed**) vì thêm một điều kiện Start.

### Test cần viết
Tour READY trên bản tuyến có dwell ngắn (chèn thẳng DB để mô phỏng dữ liệu cũ) → Start 409 với blocker
`DWELL_SHORTER_THAN_NARRATION`, không tạo lệnh robot.

---

## Thứ tự sửa đề xuất (trên nhánh tách từ `main`)

1. **MED-4**: nhỏ, chỉ web, không cần quyết định.
2. **MED-3**: một file backend, không cần quyết định nghiệp vụ.
3. **MED-1**: sau khi chốt ngưỡng và đường phục hồi; gồm cả watchdog lẫn mở đường phục hồi; kết thúc ở READY FOR
   HARDWARE TEST.
4. **MED-5**: cùng lúc chủ dự án chấp nhận ADR-0076.
5. **MED-2 (khe nhỏ)**: thêm `revokedAt` vào hàng việc Staff.

Lưu ý: nhánh hiện tại `feature/thanh/fe-digital-twin-live` cũ hơn `main` 50 commit; sửa lỗi nên tạo nhánh mới từ `main`
(ví dụ `feature/thanh/be-med-fixes`) để không phải giải xung đột.
