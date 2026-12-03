# Rà soát bố cục theo Web Interface Guidelines, 02/12/2026

Trạng thái: **kế hoạch, chưa sửa mã**. Mọi đường dẫn tính từ gốc repo.

## Cách rà

- Bộ quy tắc: Vercel Web Interface Guidelines (skill `web-design-guidelines`,
  commit `434b7f9`). Các nhóm quy tắc: accessibility, focus, form, animation,
  typography, nội dung, hình ảnh, hiệu năng, điều hướng và trạng thái URL,
  touch, safe area, theme, i18n, hover và anti-pattern.
- Đọc mã nguồn, không chụp màn hình. Lớp dùng chung (`web/src/components/ui/`,
  `web/src/index.css`, `web/index.html`, các shell) do người rà đọc trực tiếp.
  Sáu khu do sáu lượt rà song song: Public/Auth, Học sinh, Đại diện,
  Vận hành, Chuẩn bị Tour (`/staff/manage`), Kỹ thuật và Quản trị.
- Đã đối chiếu lại tận dòng một số kết luận mức Cao (cảnh báo LiveOperations,
  "Tích tất cả", fullscreen của học sinh, chỗ dùng `UnsavedChangesGuard`).
  Các mục khác cần xem lại dòng mã khi bắt tay sửa vì mã có thể đã đổi.
- Bỏ qua các mục đã có trong `web/docs/ui-consistency-audit-2026-11-28.md`
  và `web/docs/staff-ui-review-2026-11-02.md`.

### Quy tắc dự án được ưu tiên hơn bộ quy tắc Vercel

| Vercel khuyên | Dự án dùng (theo `web/AGENTS.md`) |
|---|---|
| Title Case cho tiêu đề và nút | Viết hoa đầu câu tiếng Việt |
| `Intl.DateTimeFormat` theo locale máy | Mọi ngày giờ qua `web/src/components/ui/date-time.ts`, múi Asia/Ho_Chi_Minh |
| Dùng dấu gạch dài khi cần | Không dùng em/en dash trong chữ hiển thị, ô trống ghi `-` |
| Màu tùy ý | Một bảng màu chung, `text-muted` thay `#94a3b8` |

Các quy tắc còn lại của Vercel (dấu `…`, `tabular-nums`, focus-visible, aria-live,
URL giữ trạng thái, xác nhận thao tác nguy hiểm, `touch-action`, safe area) không
xung đột với dự án và được áp dụng.

## Điểm tốt nên giữ

- `web/index.html`: `lang="vi"`, không khóa zoom, có `theme-color`, preload ảnh hero, preconnect font.
- `web/src/index.css` tôn trọng `prefers-reduced-motion`.
- Menu tài khoản ở `ConsoleHeader.tsx`: phím mũi tên, Escape, trả focus đúng.
- Drawer và ConfirmationDialog: focus vào panel, Escape đóng, trả focus khi đóng.
- Khu Đại diện: có skip link, focus ring rõ, nhãn form đầy đủ, bộ lọc nằm trong URL,
  bảng chuyển sang thẻ dưới 600px, dialog có bẫy focus.
- Vận hành: Lịch, Tổng quan và Phân tích tương tác đã giữ trạng thái trong URL;
  `VotePanel.tsx:232` đã dùng `role="timer"` đúng cách.

## A. Lớp dùng chung (sửa một lần, có lợi cho mọi role)

| # | Mức | Vấn đề | File | Đề xuất |
|---|---|---|---|---|
| A1 | Cao | Không có skip link ở shell Vận hành, Quản trị, Kỹ thuật và trang chủ. Người dùng bàn phím phải tab qua cả sidebar ở mỗi trang | `web/src/features/staff/StaffShell.tsx:120`, `web/src/features/administration/AdminShell.tsx:56`, `web/src/features/technical/TechnicalShell.tsx:58` | Tách skip link của `RepresentativeShell.tsx:67` thành component `SkipLink` trong `components/ui` rồi dùng ở mọi shell |
| A2 | Cao | Drawer, ConfirmationDialog có `aria-modal="true"` nhưng không bẫy focus, không khóa cuộn nền | `web/src/components/ui/Drawer.tsx`, `ConfirmationDialog.tsx` | Thêm bẫy focus vào `useOverlay`, `inert` cho nền, `overscroll-behavior: contain` cho panel |
| A3 | Cao | Đổi trang chỉ đổi `document.title`, không chuyển focus, không thông báo cho trình đọc màn hình | `web/src/components/ui/use-page-title.ts` | Sau khi đổi route, đưa focus vào `h1` (tabIndex -1) hoặc thông báo tiêu đề qua vùng aria-live |
| A4 | Cao | Viền focus của ô nhập quá mờ (`focus:ring-[#5b9dc9]/15`) | `web/src/components/ui/ui-classes.ts` (`inputClass`) | Dùng `focus-visible:ring-2` đậm (tối thiểu 3:1 so với nền), thống nhất một màu ring |
| A5 | Trung bình | Chữ phụ trong sidebar dưới ngưỡng tương phản 4.5:1 (nhãn nhóm 10px `#86a7ba`, tên khu `#879faf`, vai trò `#94a3b8`); nút đóng drawer không có focus ring | `web/src/components/ui/ConsoleSidebar.tsx:63,66,72,113` | Đổi sang `text-muted`, nhãn nhóm tối thiểu 11px, thêm `focus-visible:ring` |
| A6 | Trung bình | Toast tự mang `role` và được mount cùng nội dung, trình đọc màn hình có thể bỏ qua | `web/src/components/ui/Toaster.tsx` | Một vùng `aria-live="polite"` cố định, lỗi dùng vùng `assertive` riêng |
| A7 | Trung bình | Nút số trang 28px không có focus ring; nút xóa ô tìm kiếm không có focus ring; ô tìm kiếm thiếu `name`, `autoComplete="off"`, `spellCheck={false}`; LoadingPanel thiếu `role="status"` | `web/src/components/ui/ConsolePrimitives.tsx` | Sửa trong primitive, mọi trang hưởng theo |
| A8 | Trung bình | `UnsavedChangesGuard` nằm trong `features/administration`, nên form đăng ký của Đại diện và form Tour chưa dùng | `web/src/features/administration/UnsavedChangesGuard.tsx` | Chuyển sang `components/ui`, rồi gắn vào các form ở mục B và E |
| A9 | Trung bình | Sao chép vào clipboard luôn báo thành công kể cả khi lỗi (4 chỗ) | xem mục F | Hook `useCopyToClipboard` dùng chung, báo lỗi thật và có phương án chọn chữ thủ công |
| A10 | Trung bình | Danh sách phân trang nhảy về skeleton mỗi lần đổi trang, mất focus | các trang Quản trị, Kỹ thuật | `placeholderData: keepPreviousData` cho các query danh sách |
| A11 | Thấp | Có `viewport-fit=cover` nhưng không chỗ nào dùng `env(safe-area-inset-*)` | `web/index.html`, `web/src/index.css` | Thêm padding safe area cho header dính, thanh điều khiển video, sheet di động |
| A12 | Thấp | Thiếu `scroll-padding-top` cho header dính và `touch-action: manipulation` | `web/src/index.css` | Thêm ở `html` |
| A13 | Thấp | Lệch giữa tài liệu và mã: `web/AGENTS.md` ghi màu chính `#2563eb`, mã dùng `#2d719e`; focus ring trộn `#5b9dc9` và `#2563eb` | `web/AGENTS.md`, `ui-classes.ts` | Chốt một màu rồi cập nhật tài liệu cho khớp (không đổi màu giao diện nếu chưa có quyết định) |

## B. Đại diện (`/dai-dien/*`)

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Form đăng ký nhiều bước không chặn rời trang khi đang nhập dở | `web/src/routes/representative/RepRegisterPage.tsx:63-174` |
| Cao | Lỗi hiện ở Callout đầu trang, không cuộn tới, không focus; lỗi theo trường từ server chỉ hiện ở bước 0 | `RepRegisterPage.tsx:132,141,145` |
| Trung bình | File Excel đã chọn nhưng chưa xác nhận bị bỏ âm thầm khi chuyển bước | `ExcelUploader` |
| Trung bình | Hai nút chính cạnh tranh trên cùng một bước | `RepRegisterPage.tsx` |
| Trung bình | Ô liên hệ thiếu `autoComplete`, `inputMode`, `spellCheck`; ô đổi email dùng `autoComplete="email"` nên trình duyệt điền email của chính Đại diện | form liên hệ, `RegistrationEmailChanges` |
| Trung bình | Bảng lời mời poll 5 giây và khóa nút trong lúc `isFetching` | `InvitationPanel.tsx:46` |
| Trung bình | `key={pathname}` làm trang remount, quay lại từ chi tiết mất vị trí cuộn | `RepresentativeShell.tsx:90` |
| Trung bình | Dưới 960px ẩn hẳn phần ngữ cảnh Tour | `approved-layout.css:228` |
| Thấp | Thông báo hủy và đổi email dùng Callout thay vì `notify()`; `viewer-presence.ts` và AccountSettings không qua `date-time.ts`; trang chi tiết có hai `h1`; chữ 10-11px trên mobile | `RegistrationDetailContent.tsx:60` và các file nêu trên |

## C. Học sinh (`/tour`)

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Toàn màn hình hỏng trên iPhone (không có `webkitEnterFullscreen`) và không nghe `fullscreenchange`, nên trạng thái nút sai khi thoát bằng Esc | `web/src/features/student/components/StudentVideoPlayer.tsx:165-171` |
| Cao | Ở toàn màn hình thanh điều khiển bị cắt | `student.css:48-58` |
| Cao | Banner mất mạng nằm dưới header dính | `student.css:12`, `invitation.css:36` |
| Cao | Không có bố cục điện thoại xoay ngang; khung chat cố định 580px | `student-live.css:81-85`, `student-talk.css:13` |
| Trung bình | Lỗi tải `view.isError` không hiện gì | `StudentInvitationPage.tsx:164-172` |
| Trung bình | Ô hỏi AI và trò chuyện bị `disabled` khi gửi, bàn phím điện thoại tự đóng | ô nhập AI và Talk |
| Trung bình | Tab AI đang ẩn không thông báo có câu trả lời, không có dấu chưa đọc | khu AI |
| Trung bình | Phòng chiếu chung: phụ đề 14px, nhãn 11-12px, không có chế độ chữ to cho máy chiếu | CSS học sinh |
| Trung bình | "Rời buổi xem" không hỏi xác nhận | nút rời |
| Thấp | `aria-label` của TalkAudioButton đè trạng thái hiển thị; heading nhảy cấp (h1 sang h3/h4); `toLocaleTimeString` ở `WaitingRoomAssistant.tsx:33`; "Đã phát" hiện cả khi thuyết minh bị chặn; nhãn hướng dẫn đè lên badge; không có safe area | các file nêu trên |

## D. Vận hành (`/staff/*`, trừ `/staff/manage`)

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Banner dữ liệu cũ là `role="alert"` chứa bộ đếm giây, trình đọc màn hình đọc lại mỗi giây | `web/src/routes/staff/LiveOperationsPage.tsx:190-192` |
| Cao | Thẻ tình huống là `role="status"`/`alert` chứa đếm ngược dừng chân, cũng đọc lại mỗi giây | `LiveOperationsPage.tsx:251,256` |
| Trung bình | "Tích tất cả" tích một lần cả bốn xác nhận an toàn trước khi robot đi | `web/src/features/staff/operations/TourActions.tsx:187` |
| Trung bình | Công tắc tự đi tiếp áp dụng ngay, không xác nhận, không có chữ "Đang lưu…"; ExecutionPanel luôn ghi "Tour không tự đi tiếp" kể cả khi bật | `TourActions.tsx:219-221`, `OperationParts.tsx:94` |
| Trung bình | Nút "Đi tới {POI}" và nút xuất phát `whitespace-nowrap`, tên POI dài tràn cột 380px và màn điện thoại | `TourActions.tsx:49-56,198` |
| Trung bình | Phiếu bầu khẩn tự chuyển tab, nếu đang gõ ở Trò chuyện thì mất focus | `live/ControlTabs.tsx:30-35` |
| Trung bình | Bàn điều khiển đầu robot: giữ lâu trên tablet bôi chọn chữ và mở menu; bàn phím chỉ bấm từng bước | `live/HeadControlPanel.tsx:118-121` |
| Trung bình | Chú thích bản đồ nhỏ nằm trong Link có `aria-label`, trình đọc màn hình không đọc được chú thích | `live/LiveMiniMap.tsx:59` |
| Trung bình | Nút gợi ý nhanh gửi tới mọi người xem chỉ bằng một cú bấm | `live/TourTalkPanel.tsx:58-60` |
| Trung bình | Digital Twin: chỉ xoay, zoom bằng chuột; camera bay và bám theo bỏ qua reduced motion; "Toàn màn hình" không có ngữ nghĩa dialog | `web/src/features/digital-twin/TwinScene.tsx:150-189,375`, `web/src/features/staff/components/FleetTwin.tsx:99,121` |
| Trung bình | Dưới 768px mất hẳn chỉ báo kết nối hub | `StaffShell.tsx:106-114` |
| Trung bình | Từ 768 đến 1023px Lịch vẫn dựng bảng tuần 720px, mỗi cột ngày khoảng 78px | `web/src/routes/staff/SchedulePage.tsx:86,257` |
| Trung bình | Lịch sử Tour giữ tab, tìm kiếm, trang trong `useState`; quay lại từ chi tiết bị reset | `web/src/routes/staff/TourHistoryPage.tsx:21-23` |
| Trung bình | Giờ ở VotePanel và TourActions không qua `date-time.ts` | `VotePanel.tsx:237`, `TourActions.tsx:240` |
| Thấp | `useNow(1000)` ở gốc trang render lại cả console mỗi giây; chip đếm giây thiếu `tabular-nums`; tin nhắn tự cuộn xuống cả khi đang đọc tin cũ; StartCheck chỉ 2 cột từ `xl` nên nút "Mở Tour" bị đẩy xuống; trạng thái robot, Tour, điểm dừng là chữ màu thay vì `StatusBadge`; "Đang tải..." ba dấu chấm; en dash ở `TourActions.tsx:104` và `StaffProfilePage.tsx:105` | các file nêu trên |

## E. Chuẩn bị Tour (`/staff/manage/*`)

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Đổi bản đồ xóa hết điểm dừng và tư thế mà không hỏi | `RouteForm` `chooseMap` (:239-244) |
| Cao | Bước tư thế tuyến không có ô nhập số x/y/yaw, bàn phím không có cách đặt điểm | `RouteForm` PoseStep (:525-537) |
| Cao | PoiPosePicker không đặt hay chỉnh điểm được bằng phím mũi tên; ghim SVG `focus:outline-none` không có thay thế | `PoiPosePicker.tsx:252-258`, `StaffManagePoisPage.tsx:416` |
| Cao | Form tạo và sửa Tour không chặn rời trang khi nhập dở (form POI và tuyến đã có) | `CreateTourForm`, `TourForm` |
| Trung bình | Lỗi tải không có nút thử lại | `RouteDetails:236`, `PoiForm:196`, `RouteForm:277` |
| Trung bình | Nút lưu bị disabled mà không có lỗi theo trường, không focus lỗi đầu tiên | các form manage |
| Trung bình | Bước wizard, bộ lọc danh mục và bộ lọc POI không nằm trong URL | các trang manage |
| Trung bình | "Bỏ video" không hỏi xác nhận | `FallbackVideoField:80` |
| Trung bình | TourForm dùng giờ máy qua `admin-format.ts` | `TourForm` |
| Thấp | Ô nhập số của POI bị giấu trong `<details>`; TourStepper chỉ phân biệt trạng thái bằng màu; ReviewDrawer dùng tab giả; `RouteStopsEditor.tsx` là mã chết; en/em dash trong option; cột phụ dính của Create Tour không có max-height | các file nêu trên |

## F. Kỹ thuật (`/technical/*`)

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Khóa bí mật robot hiện một lần, đóng panel là mất, không cảnh báo | `RobotCredentialPanel.tsx:26,55` |
| Trung bình | Sao chép báo thành công cả khi lỗi | `TechnicalRobotsPage:193-197,371-374`, `TechnicalPoisPage:292-294`, `RobotCredentialPanel:74` |
| Trung bình | Dialog lồng trong dialog | `RobotCredentialPanel:71` |
| Trung bình | Tải bản đồ: đóng được khi đang tải, không có tiến độ, kéo thả bỏ qua `accept`, lỗi tải không có thử lại | `TechnicalMapsPage:129` |
| Trung bình | Vùng thả file nhập POI không có focus ring; nút disabled không giải thích lý do (chưa dùng `SaveBlockedHint`) | trang POI |
| Thấp | Ghi chú dữ liệu cũ ở Giám sát không có aria-live, số liệu thiếu `tabular-nums`; chuông thông báo chỉ dùng màu; bộ lọc, tab, sắp xếp không vào URL; `#94a3b8` ở `Dashboard:124` | các trang Kỹ thuật |

## G. Quản trị (`/admin/*`)

| Mức | Vấn đề | File |
|---|---|---|
| Trung bình | Form tạo tài khoản: `autoComplete="username"` khiến trình duyệt điền tài khoản của chính Admin; không kiểm tra độ dài mật khẩu 12-128 ở client; không focus trường lỗi đầu tiên | `CreateAccountDialog:201` |
| Trung bình | Trang khóa robot: hiện enum thô (ISSUED, ROTATED, REVOKED), em dash, `stamp()` không qua `date-time.ts`, lọc người thao tác phải nhập ID thô, ô lọc không debounce, Enter không làm gì, thu hồi không có toast, phân trang tự viết | `AdminRobotCredentialsPage` |
| Trung bình | Nhật ký, tài khoản, khóa: đổi trang nhảy skeleton (xem A10); bộ lọc không vào URL; bảng nhật ký thành `block` dưới md và mất ngữ nghĩa bảng | các trang danh sách |
| Thấp | Hạ tầng: mốc sao lưu in thô, ô KPI chỉ báo bằng màu, `formatBytes` trả "0 B" khi không rõ, enum tiếng Anh thô; Lịch: ô trống chỉ hiện khi hover; `AdminUi.tsx` có EmptyState trùng và SkeletonRows thiếu role; `/admin` chưa có trang tổng quan | `AdminInfrastructurePage`, `AdminSchedulePage`, `AdminUi.tsx` |

## H. Public và đăng nhập

| Mức | Vấn đề | File |
|---|---|---|
| Cao | Menu di động: không chuyển focus, không bẫy focus, nền không `inert`, không trả focus, không nằm trong `<nav>` | `SiteNav.tsx:183-209` |
| Cao | `.lp-sheet` không có max-height và overflow, điện thoại xoay ngang không bấm được mục cuối | `landing.css:592` |
| Trung bình | Không có skip link; bấm mục neo không chuyển focus, không cập nhật hash; `matchMedia` chỉ đọc một lần lúc mount | `PublicHomePage.tsx:108-117` |
| Trung bình | `<a href="/#cong-nghe">` tải lại toàn trang | `RobotDrivePage:17`, `RobotInsidePage:548,596` |
| Trung bình | Khóa overflow trên màn thấp làm nội dung bị cắt | `home-3d.css:459,982`, `auth.css:39` |
| Thấp | Chữ siêu nhỏ .55-.6rem; IntroVideo `preload="auto"`; vòng lặp AiPreview và CyclingStatus chạy cả khi khuất màn hình; `setParams` ở RobotFlowWorkbench thiếu `replace: true`; tám file section landing không dùng; `...` thay vì `…`; chữ hoa viết cứng trong copy | các file nêu trên |

## Kế hoạch theo đợt

Mỗi đợt là một nhánh `feature/{tên}/fe-...` riêng, có test và `scripts/verify web` đạt,
và có kiểm tra bằng mắt ở 1366px và 375px như lần rà 28/11.

### Đợt 1: an toàn vận hành và accessibility nền (ưu tiên)

1. A1 skip link, A2 bẫy focus và khóa cuộn, A3 focus khi đổi route, A4 focus ring ô nhập, A5 tương phản sidebar.
2. D: làm yên các vùng live (banner cũ, thẻ tình huống), chỉ để `useNow` ở các lá đếm ngược.
3. D: bỏ "Tích tất cả", xác nhận công tắc tự đi tiếp và sửa chữ ExecutionPanel, cho nhãn nút POI xuống dòng.
4. F: cảnh báo trước khi đóng panel khóa bí mật robot, A9 hook sao chép báo đúng.
5. H: menu di động của trang chủ (focus, `inert`, max-height).

Hai mục D3 và F4 đụng tới hành vi nghiệp vụ (xác nhận an toàn trước khi robot đi, khóa robot),
nên cần chủ dự án đồng ý trước khi bỏ "Tích tất cả".

Trạng thái 02/12/2026: đã làm mục 1, 4, 5 và phần lớn mục 2, 3. Còn lại:
"Tích tất cả" (`web/src/features/staff/operations/TourActions.tsx`, phần xác nhận tại chỗ trước khi robot đi) giữ nguyên theo quyết định của chủ dự án
ngày 02/12/2026: nút này phục vụ giai đoạn kiểm thử, chủ dự án tự bỏ sau khi kiểm thử xong
(khi bỏ, giữ lại "Bỏ tích tất cả" và sửa test ở `web/src/routes/staff/staff-operations.test.tsx`); việc dời `useNow` xuống các lá đếm ngược
(chỉ để giảm render lại, không đổi những gì trình đọc màn hình nghe) chuyển sang Đợt 4.

### Đợt 2: chống mất dữ liệu trong form

1. A8 chuyển `UnsavedChangesGuard`, gắn vào form đăng ký của Đại diện và form Tour.
2. Mẫu lỗi chung: focus và cuộn tới trường lỗi đầu tiên, hiện lỗi server theo trường ở mọi bước.
3. Xác nhận trước khi đổi bản đồ tuyến, "Bỏ video", "Rời buổi xem", gửi gợi ý nhanh.
4. Sửa `autoComplete` sai ở form tạo tài khoản và đổi email; kiểm tra mật khẩu 12-128 ở client.
5. Ô nhập số x/y/yaw cho bước tư thế tuyến và PoiPosePicker (đường bàn phím).

### Đợt 3: trạng thái URL, bố cục responsive và học sinh di động

1. A10 `keepPreviousData`; bộ lọc, tab, trang vào URL (Lịch sử Tour, Quản trị, Kỹ thuật, Chuẩn bị Tour, Digital Twin `?robot`).
2. Học sinh: fullscreen iPhone, thanh điều khiển khi toàn màn hình, banner mất mạng, bố cục xoay ngang, chế độ chữ to cho máy chiếu, ô nhập không disabled khi gửi.
3. Lịch Vận hành dùng WeekList dưới `lg`; StartCheck 2 cột từ `lg`; chỉ báo kết nối trên mobile.
4. A11 safe area, A12 `scroll-padding-top` và `touch-action`.
5. Digital Twin: nút zoom, xoay, đặt lại góc nhìn; tôn trọng reduced motion; fullscreen có ngữ nghĩa dialog.

### Đợt 4: hoàn thiện

1. Mọi ngày giờ qua `date-time.ts`; bỏ em/en dash; `…` thay `...`; `tabular-nums` cho số đếm và cột ngày.
2. `StatusBadge` cho trạng thái robot, Tour, điểm dừng, khóa; bỏ enum tiếng Anh thô; không chỉ báo bằng màu đơn thuần.
3. A6 vùng toast cố định, A7 primitive (nút trang, ô tìm kiếm, LoadingPanel).
4. Dọn mã chết (`RouteStopsEditor.tsx`, tám section landing) và A13 chốt màu chính trong tài liệu.
5. Hiệu năng trang chủ: video không `preload="auto"`, dừng vòng lặp khi khuất màn hình.

## Ngoài phạm vi

- Không đổi API, schema hay hợp đồng với backend.
- `/admin` chưa có trang tổng quan: đây là tính năng mới, cần yêu cầu riêng, không thuộc đợt sửa giao diện này.
