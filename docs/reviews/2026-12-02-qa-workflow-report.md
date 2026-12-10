# Báo cáo QA toàn bộ workflow theo role — 02/12/2026

> Phạm vi: chạy thật backend (API `:5297`, DB riêng `SmartCampusQa_20261202`), robot emulator (HTTPS Fleet Sync + lệnh M2), console presence (SignalR), web (`:5197`) trên trình duyệt; kết hợp đọc code để tìm nguyên nhân gốc.
> Role: **Admin, Technical Staff, Staff (Operator/Staff phụ), Representative, Viewer (cá nhân + phòng chung)**.
> Đây là báo cáo kiểm thử, **không sửa code, không commit**. Mọi đường dẫn tính từ gốc repo.
> Ngày 02/12 đã **kiểm tra lại runtime** toàn bộ lỗi HIGH/MED trên môi trường QA local. Script `h/*.py` nằm ngoài repo (thư mục QA tạm `C:/tmp/qa/h`), không commit.

## 0. Tóm tắt điều hành

| Mức | Số lỗi | Nội dung chính |
|---|---|---|
| **HIGH** | 1 | **Đã sửa (chưa commit)** · End Early khi đang có lệnh Cancel mở → **409 `TOUR_CONCURRENT_CHANGE`** (“tải lại và thử lại”, thử lại bao nhiêu lần cũng vậy), Tour kẹt RUNNING tới khi robot ACK |
| **MED** | 6 | Robot mất kết nối không bị đẩy NEEDS_ASSISTANCE khi GoTo đang ACCEPTED; Rep cấp lại được mã Staff đã thu hồi; DoS đăng nhập toàn cục; Viewer báo sai thời gian khoá (1 phút so với 15 phút); READY Tour vẫn refresh narration mà không kiểm tra dwell; 2 test web không hermetic làm `scripts/verify web` đỏ |
| **LOW** | ~30 | Thông báo tiếng Anh lọt ra UI, code/message lệch nhau, trạng thái “stale” sau khi Tour kết thúc, wording UI |
| **DOC** | 6 | Mâu thuẫn giữa ADR, gap register và scope |
| **ENV/VERIFY** | 7 | Verify trên Windows dễ vỡ, test phụ thuộc đường dẫn artifacts, lỗ hổng NuGet |

Đã chạy khoảng **450 ca API** (happy + unhappy) và khoảng **35 màn hình UI**. Mọi guard quyền (403), concurrency (rowVersion/409 STALE), idempotency (requestId/Idempotency-Key) đều **PASS**, trừ các mục nêu bên dưới.

**Chưa kiểm được:** AI Q&A happy path (ai-assistant không chạy trong QA → 503), gửi email thật (QA không có SMTP), video livestream thật, robot thật/Nav2.

---

## 1. Lỗi cần sửa — xếp theo mức độ

### HIGH-1 · End Early bị chặn khi leg đang có Cancel mở (Pause chưa được robot xác nhận)
- **Trạng thái: ĐÃ SỬA (02/12, chưa commit).**
  - `EndTourEarlyCommandHandler.StopLegAsync` dùng lại Cancel đang mở của Pause (`LockOpenCancelAsync`); chỉ tạo Cancel mới khi leg chưa có. Event `LEG_CANCEL_REQUESTED` trỏ tới Cancel đó.
  - Test mới `backend/tests/SmartCampus.IntegrationTests/TourDemoFlowSqlTests.cs` → `EndingWhileAPauseWaitsForTheSilentRobot_ReusesItsOpenCancel`: **đỏ trên code cũ, xanh sau khi sửa**. Test kiểm tra Tour CANCELLED, chỉ có một Cancel, robot cần kiểm tra, và kết quả CANCELLED đến muộn không ghi PAUSED.
  - Chạy lại runtime trên QA (`h/p34_high1_fixed.py`): Pause khi robot im lặng → End Early **200**, Tour CANCELLED. Robot ACK muộn → GoTo CANCELLED, Cancel đóng, không có sự kiện PAUSED, robot `needsInspection=true` (đúng ADR-0043 D13; đã release inspection để dọn).
- **Role:** Staff (Operator). **Đã tái hiện runtime 2 lần** (lần chạy chính và lần kiểm tra lại `h/p30_repro.py high1`).
- **Tái hiện:**
  1. Tour RUNNING, robot đang đi (GoTo ACCEPTED).
  2. Operator bấm **Tạm dừng**. Server tạo lệnh `Cancel`; robot im lặng, chưa ACK.
  3. Operator bấm **Kết thúc sớm**.
- **Kết quả:** HTTP **409** `TOUR_CONCURRENT_CHANGE`, message “Dữ liệu Tour hoặc danh mục liên quan đang thay đổi. Tải lại và thử lại.”. Tour vẫn RUNNING. Tải lại rồi thử lại vẫn 409. Chỉ khi robot ACK lệnh Cancel thì End Early mới trả 200.
- **Đính chính:** bản trước của báo cáo ghi **500**. Thực tế `backend/src/SmartCampus.Infrastructure/Persistence/EfTourManagementTransaction.cs:20-28` bắt SQL 2601/2627 (vi phạm unique) và đổi thành 409 `TOUR_CONCURRENT_CHANGE`. Lỗi vẫn còn nguyên, chỉ khác là hiện ra dưới dạng một 409 gây hiểu nhầm thay vì 500.
- **Nguyên nhân:** `backend/src/SmartCampus.Application/Features/Tours/Commands/EndTourEarly/EndTourEarlyCommandHandler.cs:78-86`. `StopLeg` luôn gọi `RobotCommand.CancelOf(goTo, …)` mà không kiểm tra leg đã có Cancel mở chưa, nên chạm index unique `UX_RobotCommands_OneOpenCancelPerLeg` (`backend/src/SmartCampus.Infrastructure/Persistence/ApplicationDbContext.cs:778`).
- **Hệ quả:** đây đúng là tình huống khẩn cấp (robot không phản hồi). Operator không kết thúc được Tour, và message còn bảo “tải lại và thử lại” khiến Operator thử vô ích.
- **Gợi ý sửa:**
  - Trong `StopLeg`, nếu đã có Cancel mở cho `goTo.LegId` thì dùng lại lệnh đó (không `Add`) và vẫn ghi event.
  - Bổ sung test integration: Pause (robot im lặng) → End Early → 200, Tour ENDED_EARLY.
  - Cân nhắc không gộp mọi vi phạm unique vào `TOUR_CONCURRENT_CHANGE`: một vi phạm lặp lại tất định không phải xung đột đồng thời.

### MED-1 · Robot offline khi GoTo đã ACCEPTED không chuyển NEEDS_ASSISTANCE (ADR-0042)
- **Role:** Staff. **Đã tái hiện runtime:** tắt emulator lúc robot đang đi. Sau 40s rồi 64s, Tour vẫn `NORMAL` và lệnh vẫn `ACCEPTED`. **Kiểm tra lại** (`h/p30_repro.py med1`): robot ngừng gửi telemetry **120s**, Tour vẫn `NORMAL/ACCEPTED` suốt thời gian đó. Tour chỉ leo thang khi hết `LegResultTimeout` (600s) hoặc khi stream đổi.
- **Nguyên nhân:** `backend/src/SmartCampus.Application/Features/Tours/RobotCommandTimeouts.cs:49-52`. Lý do `RobotDisconnected` chỉ được gán cho lệnh **hết hạn trước khi accept**. Nhánh “đã accept + telemetry không còn tươi” không có cơ chế giám sát riêng.
- **Hệ quả liên quan:**
  - Trong lúc offline, **Tạm dừng** trả 200 “Leg pause requested”: lệnh được xếp hàng cho một robot đã chết.
  - **Bỏ qua** trả 409 `TOUR_STATE_INVALID`.
  - Operator không có tín hiệu nào cho thấy robot mất kết nối.
- **Gợi ý sửa:** thêm watchdog theo `RobotPresence.LastSeenAt` (ngưỡng heartbeat của ADR-0042). Khi Tour RUNNING/NORMAL và GoTo ACCEPTED mà telemetry quá hạn, gọi `RequireAssistance(RobotDisconnected)`. Viết test với `TimeProvider` giả.

### MED-2 · Representative cấp lại được mã mà Staff đã thu hồi
- **Role:** Representative × Staff. **Đã tái hiện cả API lẫn UI; kiểm tra lại runtime (`h/p31_inv.py`) vẫn lỗi**: Rep reissue mã Staff vừa thu hồi → 200, `revokedAt` về null, mã mới join được (đã thu hồi lại để trả trạng thái).
- **Tái hiện:**
  1. Staff thu hồi mã (200).
  2. Ở tab “Lời mời” của Rep, dòng hiện “Đã thu hồi mã” nhưng nút **“Thu hồi và cấp mã mới” vẫn bật**.
  3. `POST /api/registrations/{id}/invitations/{inv}/reissue` → 200, `revokedAt=null`, `accessVersion=2`.
  4. Mã mới join được.
- **Nguyên nhân:**
  - `backend/src/SmartCampus.Application/Features/Invitations/InvitationPolicy.cs:28-31`: `CanReissue` không kiểm tra `RevokedAt`.
  - `backend/src/SmartCampus.Application/Features/Invitations/InvitationIssuer.cs:54` đặt `RevokedAt = null`.
  - Luồng chấp nhận đổi email trên dòng đã thu hồi cũng làm “sống lại” mã.
- **Hệ quả:** lệnh thu hồi của Staff (ví dụ khi phát hiện lạm dụng) bị vô hiệu hoá ngay bởi Rep.
- **Gợi ý sửa:**
  - Lưu người/role thu hồi (`RevokedByRole`), hoặc chặn hẳn `CanReissue` khi `RevokedAt != null` với caller là Representative.
  - Web: ẩn hoặc tắt nút, kèm tooltip lý do.
  - Cần chốt nghiệp vụ: Staff thu hồi có phải chặn cứng không? Nếu doc chưa nói rõ, ghi vào gap register.

### MED-3 · DoS đăng nhập toàn cục khi bảng đếm đầy
- **Role:** mọi người (Anon). **Đã tái hiện runtime** (`h/p32_dos.py`):
  - Gửi khoảng 10.000 username rác từ ~345 IP loopback (`127.0.x.y`, 29 request/IP để không chạm limiter 30/phút/IP) trong **10,9 giây**.
  - Ngay sau đó, `qa-admin` (tài khoản thật, IP mới, chưa từng thử sai) đăng nhập → **429** `RATE_LIMITED` “Too many login attempts…”.
  - Đăng nhập trở lại được sau khoảng 1 phút; kẻ tấn công lặp lại mỗi phút là giữ khoá liên tục.
  - Ngoài đời cần vài trăm IP (limiter `Program.cs:142-144` tính theo `RemoteIpAddress`, deploy Kestrel nhận HTTPS trực tiếp nên IP thật được giữ). Với botnet/proxy xoay vòng, việc này không khó.
- **Nguyên nhân:** `backend/src/SmartCampus.Application/Features/Auth/LoginAttemptGate.cs:11,30`. Khi đã có `MaximumAccounts = 10_000` cửa sổ đếm, **mọi username mới** đều bị 429. Kẻ tấn công chỉ cần gửi khoảng 10k username rác mỗi phút là khoá đăng nhập của cả hệ thống.
- **Thông báo tiếng Anh:** `LoginAttemptGate.cs:39` có message tiếng Anh “Too many login attempts…”. UI đang tự dịch nên chỉ là LOW.
- **Gợi ý sửa:**
  - Khi đầy, dọn các cửa sổ hết hạn hoặc LRU-evict thay vì từ chối.
  - Thêm rate limit theo IP ở tầng middleware.
  - Đổi message sang tiếng Việt.

### MED-4 · Viewer bị khoá 15 phút nhưng UI bảo “đợi một phút”
- **Role:** Viewer. **Đã tái hiện UI; kiểm tra lại runtime (`h/p31_inv.py`, 6 lần nhập sai) vẫn lỗi.**
- **Server trả:** `{"message":"Bạn đã nhập sai mã quá nhiều lần. Vui lòng thử lại sau khoảng 15 phút.","errors":{"code":"INVITATION_CODE_LOCKED"}}`
- **UI hiện:** “Bạn đã thử quá nhiều lần. Đợi một phút rồi thử lại.”
- **Nguyên nhân:** `web/src/features/student/invitation/StudentInvitationPage.tsx:80` bỏ qua code và message của server.
- **Gợi ý sửa:** với `INVITATION_CODE_LOCKED`, hiển thị message của server (hoặc tính từ `retryAfterSeconds`). Viết test vitest cho cả hai nhánh 429.

### MED-5 · Tour READY vẫn refresh narration mà không chạy lại kiểm tra dwell và narration
- **Role:** Staff. **Đã tái hiện runtime** (`h/p33_med5.py`):
  1. Tour READY, điểm dừng “Sân bóng” dwell 20 giây.
  2. Staff1 soạn thuyết minh 1.441 ký tự cho POI, Staff2 duyệt (200).
  3. `POST /api/staff/manage/tours/{id}/narration/refresh` khi READY → **200**, Tour vẫn **READY**.
  4. `GET` tour: `permissions.readyBlockers` đã có `DWELL_SHORTER_THAN_NARRATION` (“dừng 20 giây, ngắn hơn … 145 giây”), nhưng state không đổi.
  5. **Start → 200**, Tour RUNNING với thuyết minh 145 giây ở điểm dừng 20 giây. (Đã End Early và trả thuyết minh ngắn để dọn.)
- **Nguyên nhân:**
  - `backend/src/SmartCampus.Application/Features/Tours/TourPreparation.cs:50`: `CanRefreshNarration` vẫn đúng ở trạng thái READY.
  - `TourNarrationRefresh` không chạy lại readiness.
  - `TourStartPreflight` không có `DWELL_SHORTER_THAN_NARRATION`.
- **Hệ quả:** narration dài hơn dwell vẫn được Start (vi phạm FR-29, commit `6047f30c`).
- **Mâu thuẫn tài liệu:** ADR-0067 vs ADR-0076 (đang Proposed). Xem DOC-1.
- **Gợi ý sửa:** tuỳ quyết định ADR, chọn một trong hai:
  - Khi refresh ở READY thì đưa Tour về SCHEDULED.
  - Thêm check dwell vào Start preflight.

### MED-6 · `scripts/verify web` đỏ trên máy dev có `web/.env.local`
- Vitest: 1785 pass, **2 fail** ở `StudentInvitationPage.test.tsx` (ADR-0070 talk tab, ADR-0065 vote).
- **Kiểm tra lại:** chạy riêng file → 2 fail/54 pass (nhận `https://localhost:7092/api/student/tours/.../talk` thay vì `/api/student/tours/.../talk`). Chạy lại với `VITE_API_BASE_URL=` rỗng → **56/56 pass**, xác nhận nguyên nhân là env, không phải lỗi logic.
- **Nguyên nhân:** hai test so URL tương đối `/api/student/tours/...`, nhưng `VITE_API_BASE_URL` trong `.env.local` biến URL thành `https://localhost:7092/...`.
- **Gợi ý sửa:** stub env trong test (`vi.stubEnv`) hoặc so khớp theo hậu tố đường dẫn, giống các test khác đang làm.
- Theo AGENTS.md, không được báo DONE khi verify đỏ, nên mục này cần sửa trước.

---

### LOW — Backend

| # | Vị trí | Vấn đề | Gợi ý |
|---|---|---|---|
| L1 | Validators (FluentValidation) | Thông báo tiếng Anh lọt ra ngoài: `'Request Reason' must not be empty.`, `'School Name' must not be empty.`, `'Access Code' must not be empty.`, reason của release-inspection và reconcile (reconcile còn bị **lặp** message), vote validator. Top-level `"One or more validation errors occurred."` cũng là tiếng Anh. | Đặt `WithMessage` tiếng Việt hoặc dùng `ValidatorOptions.LanguageManager` vi |
| L2 | POI pose validation | Ô bị chiếm hoặc ngoài map → **400 tiếng Anh** (`POI coordinates land in an occupied cell.`); clearance → **422 tiếng Việt**; camera → 422. Status code và ngôn ngữ không nhất quán. | Thống nhất 422 + `errors.code` + tiếng Việt |
| L3 | `NotFoundException` (deployment-check, POI verification, route test-run) | Body 404 lệch: `message: "Physical robot"`, `errors.code: "NOPE"` (tham số bị truyền nhầm vị trí). | Sửa thứ tự tham số, message tiếng Việt |
| L4 | POI verification với robot chưa kết nối | `errors.code = MAP_NOT_DEPLOYED` nhưng message là “Robot QA-R2 chưa xác nhận kết nối.” Route test-run trả đúng `ROBOT_CONNECTION_UNCONFIRMED`. | Dùng cùng một code |
| L5 | POI/Route submit 2 lần, STALE | 409 không có code, message tiếng Anh (“already submitted”, “The proposal changed since it was loaded...”). | Thêm code, message tiếng Việt |
| L6 | `CreateAccountCommandHandler.cs:29-34` | Trùng username → 409 không có code, message tiếng Anh hiển thị nguyên văn trên UI (`accounts/errors.ts:52`; test đang assert câu tiếng Anh). | Thêm `USERNAME_TAKEN` |
| L7 | `technical-format.ts:141-151` | `errorText` hiển thị raw message tiếng Anh cho `CREDENTIAL_ALREADY_ACTIVE`, `CREDENTIAL_NOT_ACTIVE`, `CREDENTIAL_REQUEST_REPLAYED`, `MAP_CHECKSUM_MISMATCH`, `ROUTE_NOT_SUBMITTED`, `RecordPoiVerificationCommand.cs:63,65`. | Map code sang tiếng Việt |
| L8 | `PoiNarrationRules.cs:30` | `fallbackVideoUrl = "javascript:alert(1)"` được chấp nhận (200) và **lưu** vào `PoiNarrationRevisions`, dù comment nói trường này bị bỏ qua. Hiện chưa render ở đâu, nhưng sẽ thành XSS nếu sau này render. | Validate `https:` hoặc bỏ trường |
| L9 | Tour COMPLETED (F, S, V) | `execution.currentStep` giữ `OBSERVING` / `RETURNING_TO_END`, `endReason = null` dù Tour F kết thúc bằng LAST_POI. UI có thể hiện bước cũ. | Reset step khi kết thúc, ghi `endReason = COMPLETED/LAST_POI` |
| L10 | Sau End Early (Tour Q) | Join mới → 409 `INVITATION_IN_USE` “Nhờ đại diện cấp mã mới”, refresh → `RECONNECT_WINDOW_EXPIRED`: gây hiểu nhầm, đáng ra phải là `TOUR_ENDED`. Trong khi đó mã **chưa dùng** thì join 200 rồi UI báo “đã kết thúc sớm”, không nhất quán. | Kiểm tra trạng thái Tour trước khi kiểm tra session |
| L11 | `StaffToursController.cs:176,180` Lock/Unlock stop | Không có RequestId/RowVersion, nên double-click → 409 `STOP_LOCK_INVALID`. Web `operation-errors.ts` dùng message chung, đè lý do của server (ví dụ “không phải operator”). | Idempotency + hiển thị message server |
| L12 | Lock stop | Lock xoá phiếu bầu, Unlock không khôi phục. Cần xác nhận đây là hành vi mong muốn và ghi vào ADR-0065. | — |
| L13 | Retry leg | Retry không giới hạn số lần; scope ghi “one state-appropriate recovery attempt”. Xem DOC-3. | — |
| L14 | `TOUR_CAPACITY_EXCEEDED` khi Rep **sửa** đăng ký | Message “chỉ còn N chỗ” không tính chỗ Rep đang giữ, nên Rep tưởng chỉ thêm được 1 dòng dù lưu được 2. | Tính `remaining + ownHeld` |
| L15 | READY trên Tour CANCELLED | Trả `READY_PRECONDITION_FAILED` kèm danh sách nhiễu (`RESERVATION_MISSING`, `NO_ACCEPTED_ROWS`) thay vì một lỗi `TOUR_LOCKED`. | Kiểm tra state trước |
| L16 | `EfRepresentativeRepository.cs:~120` | `CanRequestEmailChange` vẫn true khi đang có yêu cầu chờ, nên bấm vào sẽ nhận 409 `EMAIL_CHANGE_PENDING`. | Trả false khi pending |
| L17 | `RegistrationDraftWriter.cs:24` | Message `ROW_NOT_OWNED` lộ chữ “RowId”. | Viết lại message |
| L18 | Account writes | Deactivate/Reactivate/Update/ChangePassword/UpdateMyProfile/SetMyAvatar không dùng `AccountVersion.NextStamp` (ADR-0058). | — |
| L19 | `LoginCommand.cs:103` | Thời gian phản hồi khác nhau giữa user tồn tại và không tồn tại → có thể dò username. | Luôn hash giả |
| L20 | `RecordMapDeploymentCommand.cs:44` | Hash idempotency tính trên RobotCode chưa trim. | — |
| L21 | `GlobalExceptionHandler` | Unique-violation ngoài transaction Tour chưa map → 500 (ví dụ CreateAccount đồng thời). Trong transaction Tour thì `EfTourManagementTransaction` đã đổi thành 409 (xem HIGH-1). | Map → 409 kèm code riêng |
| L22 | AutoAdvance | Chỉ nằm trong bộ nhớ, mất khi restart, không có audit. | — |
| L23 | Presence | SignalR của console rớt khi access token hết hạn. Move preflight báo `operatorConsoleConnected=false` trong khi tour detail `operatorDisconnectedSince=null`: hai tín hiệu mâu thuẫn. | Client reconnect bằng token mới; thống nhất nguồn |

### LOW — Web/UI

| # | Màn hình | Vấn đề |
|---|---|---|
| U1 | Rep › Lời mời | Nút bị tắt (“Gửi lại email”, “Thu hồi mã”) không có tooltip lý do; chữ “Thu hồi và cấp mã mới” bị cắt ở 1024px |
| U2 | Rep › Dashboard | Tour bị **kết thúc sớm giữa chừng** vẫn hiển thị “2 buổi bị Đại học FPT hủy”, sai ngữ nghĩa |
| U3 | Staff › Live (Tour đã xong) | Danh sách tuyến không đánh dấu điểm đã thăm/bỏ qua/khoá (ví dụ Phòng Lab bị khoá, chưa thăm); panel “Bầu chọn: Chưa có bầu chọn” vẫn hiện sau khi xong; cột tuyến hẹp nên chữ xuống dòng xấu |
| U4 | Staff › Live (Tour kết thúc sớm) | Text chung chung “Nếu robot còn đang đi… nếu đứng yên đã được trả”, không nói trường hợp nào đã xảy ra và không hiện lý do |
| U5 | `StudentInvitationPage.tsx:72` | Mọi 409 lạ đều thành “mã đang dùng ở thiết bị khác” |
| U6 | `tour-vote/vote.ts:~100` | 403/429 bị map thành “Kiểm tra kết nối” |
| U7 | Login | Đang đăng nhập mà mở `/login` thì không redirect; khi refresh token bị thu hồi (do đăng nhập ở nơi khác, một phiên mỗi tài khoản) thì bị đá về `/login` mà không có thông báo |
| U8 | `web/src/api/contracts/representative.ts` | Mock service cũ, route sai; type `RosterEmailChange` thiếu `expiresAt` |
| U9 | Admin › Hạ tầng | Gọi máy dev là “Máy chủ AWS EC2”; RAM “Không đo được”; liệt kê cả adapter ảo (INFO) |

### INFO (không bắt buộc sửa)
- Mã mời chưa dùng vẫn join được Tour đã kết thúc (sau đó UI báo đúng là đã kết thúc).
- `FleetUpdated` đẩy `operationalState: "Unknown"` cho robot đang chạy Tour.
- `displayName` `<img src=x onerror=…>` được lưu nguyên. React có escape, nhưng **cần kiểm tra template email**.
- Không có endpoint DELETE Tour (405); trường `canDelete` luôn false.
- Trạng thái tổng của đăng ký là APPROVED dù còn một dòng PENDING, nên UI phải hiện trạng thái theo dòng (hiện đã làm đúng).
- Viewer heartbeat 5s và limit 60 req/phút/IP: phòng chung sau NAT có thể dính 429. Nên thử tải.
- `reservation.releasedAt` vẫn null sau khi Tour chạy xong (theo thiết kế).

---

## 2. Mâu thuẫn tài liệu (cần chủ sở hữu quyết định, không tự sửa)

| # | Mâu thuẫn |
|---|---|
| DOC-1 | ADR-0067 (refresh narration trước Start) vs ADR-0076 (Proposed): READY có được refresh không, có phải kiểm tra lại dwell không (MED-5) |
| DOC-2 | ADR-0073 cho Staff dự phòng End Early khi Operator mất kết nối, trong khi `docs/requirements/srs-v02-backend-gap-register.md` dòng 73 vẫn ghi pending. Code đang làm theo ADR-0073 (`OPERATOR_STILL_CONNECTED` đã PASS) |
| DOC-3 | `campus-tour-scope` ghi “one recovery attempt”, code cho Retry không giới hạn |
| DOC-4 | `campus-tour-scope.md:95` ghi “measured duration”, ADR-0035 dùng estimated |
| DOC-5 | RecordRouteTestRun: code chấp nhận Staff bất kỳ, scope ghi “assigned Operator” |
| DOC-6 | Gap register dòng 72 (notices deferred) đã cũ: audit đã ghi `TOUR_CANCEL_NOTICE_REQUESTED` |

Các mục PENDING (F-14, branch cutoff, YAML/frame mapping, fallback video pause dwell theo ADR-0075, AI busy queue W5) **không được coi là lỗi**. Admin truy cập các trang ngoài phạm vi đều được chuyển về `/admin/accounts`, đúng với F-14.

---

## 3. Môi trường và verify

1. `backend/scripts/verify` trên Windows: `python3` trỏ vào alias của Windows Store, nên `test-base-image-resolution.py` gọi bash → python3 thì fail. `SMARTCAMPUS_PYTHON` chỉ giải quyết một phần.
2. Backend tests: 7 unit + 3 integration fail khi build ra `--artifacts-path` bên ngoài repo vì chúng dò ngược từ `AppContext.BaseDirectory` (`TourShiftsConfigurationTests`, `RobotDiagnosticsTests`, `PoiCaptureFileParserTests`, `DeploymentComposeTests`). Build trong repo thì pass.
3. `web/scripts/verify` dùng `npm ci` → EPERM khi vite dev server đang chạy (khoá native binary).
4. `ai-assistant` verify in ra `UnicodeEncodeError cp1252` (vẫn pass). Nên đặt `PYTHONIOENCODING=utf-8`.
5. `digital-twin`: `FleetEmulator.Tests` không discover được test nào. `Microsoft.AspNetCore.SignalR.Common 10.0.11` dính **NU1903 (high vulnerability)**, cần nâng phiên bản.
6. `RegistrationLocalCommand.cs:24`, `StudentAiLocalCommand.cs:39` đọc schema v1.1, trong khi app cần v1.26.
7. Build backend `-warnaserror`: OK.
8. **Test SQL đỏ sẵn (phát hiện khi verify bản sửa HIGH-1):** 30 ca `PoiImportSqlTests` fail cả trên code HEAD. Parser báo `DUPLICATE_KEY: Khóa '5' bị lặp` trong khi test mong `FRAME_MISMATCH` hoặc nhập thành công. **Đã tìm ra nguyên nhân và sửa (chưa commit):** lỗi nằm ở test, không ở parser. Helper `File(...)` trong `backend/tests/SmartCampus.IntegrationTests/PoiImportSqlTests.cs` nội suy `decimal` x/y theo culture hiện tại. Máy dev đặt locale Windows `vi-VN` (`sDecimal = ,`), nên `1.5m` thành `1,5` và YAML `{ x: 1,5, y: 1,5, ... }` sinh khóa `5` hai lần → `DUPLICATE_KEY`/`UNKNOWN_FIELD`. Parser vốn đã đọc số bằng `InvariantCulture`; CI chạy culture invariant/en-US nên không thấy. Sửa: tạo phần `pose` bằng `string.Create(CultureInfo.InvariantCulture, ...)`. Sau sửa: 41/41 `PoiImportSqlTests` pass trên máy `vi-VN`. Chạy lại toàn bộ (build `-warnaserror` 0 warning; unit 860/860; integration có SQL 755/759 trong lượt đầy đủ). 3 ca `DeploymentComposeTests` chỉ đỏ vì lượt đó build ra `--artifacts-path` ngoài repo; build mặc định thì pass. `RobotIntegritySqlTests.Readiness_ConcurrentMoveAndDeploymentCheck_...` fail 1 lần khi máy tải nặng, chạy lại thì pass. Ca này nên theo dõi như flake cùng loại với FleetSync. Ngoài ra `FleetSyncTests.SyncEndpoint_AuthenticatesRobotAndReconcilesWithoutTelemetryWrites` flaky về thời gian khi máy tải nặng (chạy riêng thì pass).
9. Kết quả bộ test backend sau khi sửa HIGH-1 (restore `--locked-mode`, build `-warnaserror`, unit, integration, SQL): chỉ còn các ca ở mục 8; toàn bộ test Tour/End Early/Pause/Dispatch đều pass.

---

## 4. Bảng PASS theo role (tóm tắt)

**Admin**
- Tạo tài khoản 4 role. Chặn tạo trùng (kể cả khác hoa/thường), role sai, role Viewer, mật khẩu yếu, username lạ, fullName dài.
- Sửa và reset mật khẩu với rowVersion; rowVersion cũ → 409.
- Vô hiệu hoá thì token cũ chết ngay. Không tự vô hiệu hoá được chính mình. Kích hoạt lại được.
- Khoá ca: ca sai, không lý do, ngày quá khứ, khoá trùng, idempotent đúng/sai payload.
- Audit log và hạ tầng hiển thị được. Không thực hiện được End Early/Retry (đúng F-14).

**Technical Staff**
- Đăng ký robot (chặn trùng và ký tự lạ). Credential một lần.
- Upload map: chặn path traversal, gói lỗi, upload trùng; retry cùng requestId.
- Gán map: chặn rowVersion sai và `MAP_AREA_ALREADY_ASSIGNED`.
- Fleet sync: sai secret, header lệch, `reportedAt` lệch, seq lùi.
- Deployment check theo đúng trình tự (FAIL/PASS, sha sai, thiếu evidence).
- Release inspection. 5 màn UI không lỗi.

**Staff / Operator**
- POI: pose, clearance, camera; narration không được tự duyệt.
- Route: legs đủ, test-run theo đúng thứ tự.
- Tour: tạo, sức chứa 1–20, `SHIFT_BLOCKED`, READY blockers, hủy và khoá.
- Duyệt từng dòng đăng ký, thu hồi mã.
- Chạy Tour: phòng chờ, Start, Next, auto-advance, LAST_POI, OVER_DWELL.
- Lỗi điều hướng: FAILED → NEEDS_ASSISTANCE → Retry; REJECTED; STREAM_CHANGED → Reconcile.
- Skip, End Early (Operator; Staff phụ khi Operator còn kết nối → 409).
- Vote: lock/unlock, `ALL_REMAINING_STOPS_LOCKED`.
- 12 màn UI Staff không lỗi console.

**Representative**
- Đăng ký 1–10 dòng; chặn email trùng (không phân biệt hoa/thường), rowNumber trùng, `ROW_NOT_OWNED`, `REGISTRATION_EXISTS`.
- Rep khác nhận 404. Idempotency-Key replay. `TOUR_CAPACITY_EXCEEDED`.
- Gửi email có cooldown 60s; STALE.
- Thu hồi mã thì session đóng ngay; cấp lại thì mã cũ chết.

**Viewer**
- Kiểm tra Origin, mã rỗng/sai/sai Tour, chuẩn hoá chữ thường và khoảng trắng.
- Thiết bị thứ hai → `INVITATION_IN_USE`. Rời rồi vào lại được.
- Sai cùng một mã 5 lần → khoá 15 phút.
- Vote cá nhân và phòng chung. Thấy lý do khoá điểm.
- Sau khi kết thúc, mọi thao tác → 409. UI “đã kết thúc sớm” hiển thị đúng.

---

## 5. Thứ tự sửa đề xuất
1. **HIGH-1** (End Early bị chặn 409 khi Cancel đang mở): nhỏ, dễ sửa, ảnh hưởng an toàn vận hành.
2. **MED-1** (watchdog robot offline): an toàn vận hành, đúng phạm vi ADR-0042.
3. **MED-2** (cấp lại mã đã bị Staff thu hồi): quyết định nghiệp vụ rồi sửa `InvitationPolicy.CanReissue` và UI.
4. **MED-6** (verify web đỏ) và **MED-4** (thông báo 15 phút): sửa web nhanh.
5. **MED-3** (DoS đăng nhập), **MED-5** (chờ chốt ADR-0076).
6. Gom các LOW tiếng Anh/code lệch vào một task “error contract tiếng Việt” (L1–L7, U5–U6).

---

## Phụ lục — trạng thái môi trường QA để lại
- QA API `:5297`, emulator, presence bot (qa-staff1) và web preview `:5197` (`.claude/launch.json` cấu hình `qa-web-5197`, file chưa track, **chưa commit**) vẫn đang chạy. DB QA riêng: `SmartCampusQa_20261202`.
- Script và log: `C:\tmp\qa\` (`h/*.py`, `findings.md`, `api.log`). Tài khoản QA (`qa-*`) chỉ tồn tại trong DB QA.
- Không đụng tới vite `:5173` và backend `:7092` của bạn.
