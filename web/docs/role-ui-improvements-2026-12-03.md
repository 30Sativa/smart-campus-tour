# Đề xuất cải thiện giao diện theo role (03/12/2026)

Tài liệu này rà lại giao diện hiện tại của sáu nhóm người dùng và đề xuất cách sắp xếp lại thông tin và thao tác trên từng màn. Nó bổ sung, không thay thế, ba tài liệu đã có:

- [`ui-guidelines-audit-2026-12-02.md`](ui-guidelines-audit-2026-12-02.md): lỗi theo Web Interface Guidelines (Đợt 1 đã làm).
- [`design-critique-2026-12-02.md`](design-critique-2026-12-02.md): ngữ pháp thao tác (mục 3) và phê bình theo khu vực (mục 4).
- [`redesign-plan-2026-12-02.md`](redesign-plan-2026-12-02.md): hướng thiết kế, hệ chuyển động, lộ trình P0 đến P7.

Phần mới ở đây là góc nhìn **dashboard-designer**: mỗi màn trả lời câu hỏi gì, cho ai, bao lâu xem một lần, con số nào cần mốc so sánh và giờ cập nhật, nút chính nằm đâu. Các quy tắc "một màu nhấn, một nút đặc cho mỗi màn, nhãn là động từ cộng đối tượng" lấy từ taste-skill và critique mục 3, không nhắc lại chi tiết.

## 0. Phạm vi, cách làm, giới hạn

- **Đọc code:** toàn bộ màn của `/staff/*`, `/staff/manage/*`, `/technical/*`, `/admin/*`, `/dai-dien/*`, `/tour/*` theo working tree ngày 03/12 (gồm cả thay đổi chưa commit). Số dòng `file:line` tính từ `web/src/`.
- **Xem bằng mắt:** chỉ các màn mở được khi không có backend: đăng nhập, `/tour`, màn nhập mã Học sinh (trạng thái không kiểm tra được lời mời). Ảnh Học sinh trong `web/.hallmark/shots` chụp ngày 18/11, dùng làm tham khảo bố cục, có thể đã cũ.
- **Không xem được:** mọi màn console có dữ liệu. Các nhận xét về chúng dựa trên code, cần chụp lại khi có backend (giống nghiệm thu P5).
- Đây là đề xuất. Nhãn nghiệp vụ phải khớp `docs/requirements/`; mục nào đụng phạm vi nghiệp vụ được ghi rõ ở mục 9.

## 1. Tóm tắt

### 1.1 Lỗi cần sửa trước, không cần chờ thiết kế

| # | Lỗi | Chỗ | Vì sao gấp |
|---|---|---|---|
| L1 | Nút "Chạy thử thuyết minh" dẫn tới link hỏng: `StaffNarrationRehearsalPage` có trong code nhưng router không khai báo, nên `/staff/manage/pois/thu-thuyet-minh` rơi vào `pois/:poiId` và mở form POI với mã "thu-thuyet-minh" | `routes/staff/manage/StaffManagePoisPage.tsx:125`, `app/router/index.tsx:276-289` | Nút chết trên màn có thật. File đang có thay đổi chưa commit, có thể đang làm dở |
| L2 | Giám sát robot vẫn in số CPU, RAM, nhiệt độ, cảm biến, ROS 2 khi báo cáo Mini PC đã cũ hơn 60 giây, chỉ làm mờ `opacity-75` và có Note | `routes/technical/TechnicalMonitoringPage.tsx:31`, `:98` | Trái `web/AGENTS.md` mục 1: "Mini PC numbers are never printed for a stale or missing report". **Đã sửa 03/12** theo quyết định của chủ dự án: báo cáo cũ thì ẩn số |
| L3 | Hộp xác nhận "Cấp và gửi" và "Gửi lại" lời mời hiện nút đỏ vì `ConfirmationDialog` của Đại diện mặc định `tone = 'danger'` và `InvitationPanel` không truyền `tone` | `features/registrations/invitations/InvitationPanel.tsx:83`, `features/representative/components/RepUi.tsx:101` | Thao tác bình thường trông như xoá, người dùng ngại bấm |
| L4 | Nút chính của Học sinh là nền xanh rất nhạt `#edf3fb`, chữ `#4a6fa5` (`--st-primary: var(--rep-accent)`) | `features/student/tokens.css:9` | Nút "Vào Tour", "Thử lại", "Bật tiếng" không nổi trên nền; đã thấy trên màn nhập mã |
| L5 | Banner mất mạng của Học sinh nằm dưới header (z 20 so với 40) | `features/student/invitation.css:18`, `student.css:12` | Lúc cần báo nhất thì bị che |
| L6 | Pill kết nối của Staff ẩn dưới `md` | `features/staff/StaffShell.tsx:108-116` | Trên điện thoại người vận hành không biết đang mất kết nối |

### 1.2 Năm vấn đề lặp lại ở mọi role

1. **Quá nhiều nút đặc.** Staff Tổng quan có thể tới khoảng 7 nút đặc (`DayTours.tsx:103`, `OverviewPage.tsx:176`), khung duyệt đăng ký có 1 + N + M, hộp chi tiết robot có "Trả robot" hai lần. Mắt không biết bấm đâu trước.
2. **Thao tác phá huỷ trông như thao tác thường.** "Ngừng sử dụng" robot, tuyến, bản đồ; "Xoá điểm" POI; "Cấp lại" sát "Thu hồi"; "Hủy đăng ký" chen giữa panel Thao tác. Ngược lại, thao tác bình thường lại hiện đỏ (L3).
3. **Con số không có mốc và không có giờ.** Phần lớn KPI không có so sánh, mục tiêu hay ngưỡng; StartCheck, Lịch, Robot, Phân tích không ghi "cập nhật lúc". Ngoại lệ tốt: WorkQueue (mục tiêu 2 ngày làm việc), Dashboard Technical (FleetHealth và cột Mini PC).
4. **Mỗi trang một kiểu cho cùng một việc.** 3 kiểu nút làm mới, 3 kiểu ô số liệu (`StatTile`, `SummaryTile`, `KpiTile`) cộng 2 bản tự viết, 3 kiểu bộ lọc, 2 component `EmptyState`, 2 bộ primitive song song (`TechnicalUi`, `AdminUi`), loading lúc `LoadingPanel` lúc `<p>`.
5. **Nhãn một nghĩa nhiều chữ, một chữ nhiều nghĩa.** "Mở Tour" vừa là đi tới trang kiểm tra vừa là bắt đầu Tour; "Xem / Mở / Xem chi tiết / Thông tin Tour / Chi tiết Tour"; "Duyệt" và "Chấp nhận"; "Lưu, chưa gửi kiểm" và "Lưu, chưa gửi kiểm chứng"; "Xoá" và "Xóa".

## 2. Quy tắc chung đề xuất (áp cho mọi console)

Bổ sung cho critique mục 3, theo dashboard-designer.

### 2.1 Mỗi màn ghi rõ bốn điều trước khi vẽ

Người dùng, câu hỏi màn trả lời, nhịp xem, hành động có thể làm. Bảng ở đầu mỗi role bên dưới là bản ghi này. Màn không có hành động nào thì không cần KPI to, chỉ cần danh sách.

### 2.2 Dòng độ tươi dùng chung

Mọi màn đọc dữ liệu tự làm mới có **một** dòng ngay dưới tiêu đề, cùng một component:

```
Cập nhật lúc 14:32 · tự làm mới 15 giây        [Tạm dừng] [Làm mới]
```

- Khi lần tải gần nhất lỗi mà còn dữ liệu cũ: dòng chuyển tông cảnh báo, ghi "Không cập nhật được từ 14:32", nút "Thử lại".
- Một kiểu nút làm mới (secondary sm, icon cộng chữ "Làm mới"), một kiểu bật/tắt ("Tự làm mới 15 giây"). Thay ba kiểu hiện có ở `TechnicalDashboardPage.tsx:141-153`, `TechnicalMonitoringPage.tsx:175-182`, `AdminInfrastructurePage.tsx:50-74`, `TechnicalRobotsPage.tsx:106`.
- Spinner luôn có `motion-reduce` (đang thiếu ở Monitoring và Infrastructure).
- Màn người dùng cần đọc kỹ (Phân tích, Lịch sử, Audit) không tự làm mới, chỉ có nút "Làm mới".

### 2.3 Ba tầng số liệu

| Tầng | Dùng cho | Component | Bắt buộc |
|---|---|---|---|
| L1 | 3 đến 4 con số trả lời câu hỏi của màn | `StatStrip`/`StatTile` (gộp `SummaryTile`, `KpiTile`, `KpiRow` và hai bản tự viết vào đây) | Có mốc: mục tiêu, ngưỡng, hoặc "so với tuần trước". Không có mốc thì chuyển xuống L2 |
| L2 | Biểu đồ, phân bố | `Charts.tsx` | Tiêu đề nói kết luận ("3 Tour bị hủy tuần này, cao nhất 4 tuần") chứ không chỉ tên số |
| L3 | Bảng chi tiết | bảng hiện có | Bấm được từ L1 để lọc |

Ô L1 bấm được để lọc thì có `aria-pressed` và cùng một kiểu (Route catalog, POI Technical, Route tests đang dùng ba kiểu).

### 2.4 Từ vựng thao tác

Dùng bảng động từ chuẩn ở critique mục 3.3, thêm:

| Ý định | Nhãn | Thay cho |
|---|---|---|
| Xem một bản ghi trong danh sách | Xem {đối tượng} (ví dụ "Xem Tour") | Xem, Mở, Xem chi tiết, Thông tin Tour |
| Duyệt một dòng | Chấp nhận / Từ chối | Duyệt (ở đổi email) |
| Ngừng dùng một tài nguyên | Ngừng sử dụng, nút danger, trong vùng nguy hiểm | nút secondary trên header |
| Xoá | Xóa (một cách viết) | Xoá |
| Nhập dữ liệu từ file | Nhập {n} dòng | Nhập |

### 2.5 Chỗ đặt nút

Như critique mục 3.2, nhấn lại ba điều agents tìm thấy chưa làm ở đâu cả:

- **Thanh lưu dính đáy** cho mọi form dài hơn một màn: Tạo Tour, Sửa Tour, form POI, wizard tuyến, đăng ký đoàn. Hiện không form nào có.
- **Chặn rời trang khi chưa lưu** (`UnsavedChangesGuard`) thêm cho Tạo Tour, Sửa Tour, ô soạn thuyết minh, đăng ký đoàn. Hiện chỉ có POI form và Route form.
- **Nút theo dòng là secondary**, kể cả khi dòng đang chờ xử lý. Trạng thái chờ thể hiện bằng badge, không bằng màu nút. Áp cho `DayTours.tsx:103`, `StaffManageRegistrationsPage.tsx:82`, `TechnicalPoisPage.tsx:121`, `TechnicalRouteTestsPage.tsx:110`, `RouteRerunSection`, `ReviewDrawer.tsx:159-160`.

## 3. Staff vận hành (`/staff/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Nhân viên vận hành trong ca, không có nền robot | "Bây giờ có gì cần tôi làm?" và "Robot đang ở đâu, bấm gì tiếp?" | Trực tiếp khi có Tour chạy, vài lần mỗi giờ khi không | Mở điều hành, bắt đầu Tour, chuyển điểm, kết thúc sớm, đối soát |

Đây là loại **real-time monitoring** (dashboard-designer): 10 đến 20 tín hiệu, làm mới liên tục, màu chỉ dành cho việc cần xử lý.

### 3.1 Tổng quan `/staff`

**Hiện tại:** PageHeader, khối "Bây giờ", **biểu đồ 7 ngày và donut** (`OverviewPage.tsx:127`), rồi mới tới Tour hôm nay, sắp tới, hàng chờ, báo cáo robot. KPI TodaySummary tự viết, không mốc (`OverviewCharts.tsx:115-131`).

**Đề xuất:**

```
┌ Tổng quan ca · Thứ Tư 03/12      Cập nhật 14:32 · tự làm mới   [Xem lịch] [Tạo Tour] ┐
├──────────────────────────────────────────────────────────────────────────────┤
│ ! 1 Tour cần hỗ trợ: Tour 09:00, robot R1 dừng 4 phút          [Mở điều hành] │  ← chỉ hiện khi có
├──────────────┬──────────────┬──────────────┬─────────────────────────────────┤
│ Đang chạy 1  │ Sắp mở 2     │ Đăng ký chờ 5│ Robot sẵn sàng 2/3              │  ← L1, có mốc
│ R1, điểm 3/5 │ gần nhất 15' │ 2 quá 2 ngày │ R3 báo cáo cũ                   │
├──────────────┴──────────────┴──────┬───────┴─────────────────────────────────┤
│ Tour hôm nay (bảng, nút theo dòng  │ Việc cần làm (hàng chờ, có hạn 2 ngày)  │
│ là secondary "Chuẩn bị Tour" /     │ Báo cáo robot                           │
│ "Mở điều hành")                    │                                         │
├────────────────────────────────────┴─────────────────────────────────────────┤
│ Sắp tới (7 ngày)                    Biểu đồ 7 ngày, donut (gập được, L2)     │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Một nút đặc: "Tạo Tour". Tour đang chạy dùng Alert (danger) khi cần hỗ trợ, ngoài ra là secondary.
- Biểu đồ xuống cuối: người vận hành mở trang để làm việc, không phải để xem xu hướng.
- Toggle "Chỉ Tour tôi vận hành" dùng `FilterChips` thay cho `buttonClass(primary|ghost)` (`:116`).
- WorkQueue báo lỗi bằng `ErrorPanel` thay cho `<p>` (`WorkQueue.tsx:130`); "Thu gọn/Mở" đổi thành "Ẩn hàng chờ/Hiện hàng chờ".

### 3.2 Điều hành trực tiếp `/staff/live/:id`

**Hiện tại:** h1 tự viết (`LiveOperationsPage.tsx:110-119`), SituationCard có 2 nút primary lg trở lên (`:269-270`), danger tự chế bằng `!border-[#c9534a]` (`TourActions.tsx:52`), trạng thái lệnh nằm trong `<details>`. Độ tươi đã tốt.

**Đề xuất:**

```
┌ Tour 09:00 · Đang chạy · người vận hành Lan      Cập nhật 14:32:05 ┐
├──────────────────────────────────────┬─────────────────────────────┤
│                                      │ Tình huống                  │
│ Camera robot                         │ Đang tới điểm 3/5 Thư viện  │
│                                      │ Lệnh: Đi tới điểm 3, đã nhận│
│                                      │ [ Chuyển điểm tiếp ] (lg)   │ ← 1 nút đặc
│                                      │ Thử lại chặng · Tạm dừng    │ ← secondary
├──────────────────────────────────────┤ Robot R1 · pin 64% · 2 giây │
│ Tuyến (metro) │ Bản đồ               │ Bình chọn / Đầu camera / Nói│
│               │                      │ ── Vùng nguy hiểm ──        │
│               │                      │ Kết thúc sớm (danger)       │
└──────────────────────────────────────┴─────────────────────────────┘
```

- **Action rail bên phải** (critique 3.2): một nút lg đặc là bước tiếp theo đúng của trạng thái hiện tại; các nút còn lại secondary; "Kết thúc sớm", "Đối soát" dùng `buttonClass('danger')` trong vùng nguy hiểm cuối rail.
- **Lệnh hiện tại ra khỏi `<details>`**: dòng "Lệnh: … đã nhận / đang chờ robot / lỗi" là thông tin quyết định, phải nhìn thấy mà không cần mở.
- Header dùng `PageHeader`.
- `animate-pulse` khi đang phát giọng thêm `motion-reduce` (`TourTalkPanel.tsx:134`).
- "Xem chi tiết" (`OperationParts.tsx:265,369`) đổi thành nhãn có đối tượng.

### 3.3 Kiểm tra trước khi bắt đầu `/staff/tours/:id/start`

Critique 4.4 về hai nút đặc ở header: **đã sửa**. Còn:

- Nút "Mở Tour" trùng tiêu đề trang: đổi tiêu đề thành "Kiểm tra trước khi bắt đầu", nút thành "Bắt đầu Tour".
- Thêm dòng độ tươi (mục 2.2), vì kết quả kiểm tra dựa trên báo cáo robot.
- Mobile: cột phải xuống cuối nên nút chính ở đáy trang. Đề xuất thanh dính đáy chứa "{passed}/{counted} đạt" và "Bắt đầu Tour".
- "Tự canh chỉnh đầu camera" chuyển sang secondary, để "Bắt đầu Tour" là nút đặc duy nhất.

### 3.4 Lịch Tour, Lịch sử, Robot, Digital Twin, Phân tích

| Màn | Câu hỏi | Giữ | Sửa |
|---|---|---|---|
| Lịch `/staff/schedule` | Tuần này robot nào chạy Tour nào | Nút "+" trong ô đã thành icon có aria-label (critique **đã sửa phần lớn**) | Ô tìm kiếm dùng `SearchField` (`SchedulePage.tsx:203-206`); toggle Tuần/Ngày/Danh sách dùng một segmented chung (đang tự viết ở đây, `TourListPanel.tsx:51`, `FleetTwin.tsx:103-109`); link "Xem đăng ký" trong drawer phải lọc theo Tour; view Danh sách dùng `EmptyState` chung thay bản AdminUi |
| Lịch sử `/staff/history` | Buổi nào đã xong, đã hủy | Dùng đúng primitive | Thêm khoảng thời gian cho KPI ("30 ngày qua"); ô "Đã hủy" chỉ tô cảnh báo khi vượt ngưỡng, không phải mọi lần > 0; link "Xem" thành "Xem Tour" |
| Robot `/staff/robot` | Robot nào đang kết nối | | "Lần đồng bộ gần nhất" in thêm tuổi và ngưỡng ("2 phút trước, cũ"); bỏ "Mở Digital Twin" lặp trên từng dòng, giữ một nút ở header |
| Digital Twin | Robot thật đang ở đâu | Banner mô phỏng rõ ràng, tự tắt khi có Tour (tốt) | Heading aside bỏ viết hoa (`:171`); `segButton`, `twinIconButton` gộp vào segmented chung |
| Phân tích `/staff/engagement` | POI hay buổi nào cần cải thiện | Thông báo dữ liệu bị cắt | Bỏ wrapper ép `[&_p]:text-xs` và ẩn eyebrow (`EngagementPage.tsx:52`); KPI dùng `StatStrip` có "so với kỳ trước"; FilterChips làm tab đổi thành tab thật; bảng POI 8 cột và bảng dừng 9 cột (`min-w-[960px]`) gộp cột phụ xuống dòng dưới ở `< xl` như cách Maps đã làm; bỏ token `--eg-*` riêng |

### 3.5 Khung Staff

- Không có trang Cảnh báo; cảnh báo chỉ ở chuông. Chấp nhận được nếu chuông có "Xem tất cả" dẫn tới Tổng quan đã lọc. Không thêm trang mới chỉ để có trang (AGENTS: không điều hướng chết).
- Pill kết nối hiện ở mọi kích thước (L6), dưới `md` thu thành chấm có nhãn ẩn cho trình đọc màn hình.
- Heading nhóm sidebar bỏ viết hoa (`GroupedSidebar.tsx:70`); logo xoay khi hover bỏ (`StaffShell.tsx:100`).
- Nút "Đánh dấu đã đọc" dùng `buttonClass` (`StaffBell.tsx:119-122`).

## 4. Staff chuẩn bị Tour (`/staff/manage/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Staff chuẩn bị, làm việc theo đợt, nhập liệu nhiều | "Việc chuẩn bị nào còn thiếu để Tour sẵn sàng?" | Vài lần mỗi ngày, mỗi lần làm lâu | Tạo, sửa, gửi kiểm, duyệt, chốt |

Đây là màn **form và hàng chờ**, không phải dashboard. Ưu tiên: lưu an toàn, nút đúng chỗ, bước tiếp theo rõ.

### 4.1 Chi tiết Tour

**Hiện tại:** TourReadyPanel nằm giữa trang (`StaffManageTourDetailPage.tsx:122`), tối đa khoảng 3 nút đặc từ ba panel, Tour tạo nhanh có hai lối hủy ("Hủy Tour ngay" trong QuickTourShare và "Hủy Tour" trong vùng nguy hiểm). Vùng nguy hiểm ở cuối trang: **đúng**, giữ.

**Đề xuất:**

```
┌ TourStepper ────────────────────────────────────────────────────────┐
│ Tour 09:00 Thứ Năm · Đã lên lịch                       [Sửa Tour]   │
├─────────────────────────────────────────────────────────────────────┤
│ Bước tiếp theo: Chốt Tour. Còn thiếu: thuyết minh điểm 2   [Chốt Tour]│ ← thanh next-step, 1 nút đặc
├─────────────────────────────────────────────────────────────────────┤
│ Thông tin · Sức chứa và người vận hành · Tuyến · Thuyết minh        │ ← nút trong panel đều secondary
│ ── Vùng nguy hiểm ── Hủy Tour (một lối duy nhất)                    │
└─────────────────────────────────────────────────────────────────────┘
```

- "Sao chép link" và "Cập nhật lời thuyết minh mới" thành secondary.
- Bỏ "Hủy Tour ngay" trong QuickTourShare, giữ một lối hủy.
- Thời lượng điểm dừng in cùng một định dạng ở chi tiết và form (`formatMinutesSeconds`).

### 4.2 Tạo và Sửa Tour

- `CreateTourForm.tsx:295-299` dùng `.tour-create-primary` tự viết và hàng nút không dính: đổi sang `buttonClass`, đưa hàng nút vào thanh dính đáy, thêm `UnsavedChangesGuard`.
- `create-tour.css` đặt `html, body {overflow-x: clip}` toàn cục và radius control 7px: gỡ phần toàn cục, đưa radius về 12px của console. AGENTS cấm file CSS riêng cho console; file này là ngoại lệ cần thu hồi dần.
- Sửa Tour có hai vùng lưu (form và panel sức chứa). Đề xuất: panel sức chứa chỉ ở trang chi tiết, trang Sửa chỉ sửa thông tin Tour. Back dạng text (`StaffManageTourEditPage.tsx:253`) thay bằng `PageHeader back`.

### 4.3 Đăng ký và khung duyệt

**Hiện tại:** mỗi dòng SUBMITTED có nút đặc (`StaffManageRegistrationsPage.tsx:82`); FilterChips không có số; bộ lọc `tourId` từ URL không hiện ra; trong drawer thanh hàng loạt hiện sẵn, mỗi dòng có "Chấp nhận" đặc và "Từ chối" đỏ.

**Đề xuất:**

- Danh sách: FilterChips có số ("Chờ duyệt 5"); khi có `tourId` hiện chip "Tour 09:00 ×"; nút dòng secondary "Xem đăng ký".
- Drawer:

```
┌ Đoàn THPT A · Chờ duyệt                                        ✕ ┐
│ 12 chờ · 30 đã chấp nhận · 2 đã từ chối   (bấm để lọc)            │
│ [Danh sách] [Đổi email] [Thông tin đăng ký]                        │
│ ☐ Nguyễn A  a@...  Cá nhân        Chờ        ⋯ (Chấp nhận/Từ chối) │
│ ...                                                                 │
├────────────────────────────────────────────────────────────────────┤
│ Đã chọn 3   [Từ chối 3] [Chấp nhận 3]                              │ ← chỉ hiện khi đã chọn, dính đáy
└────────────────────────────────────────────────────────────────────┘
```

- Thao tác theo dòng vào menu "⋯" hoặc hai nút secondary nhỏ; màu đỏ chỉ ở nút xác nhận trong hộp từ chối.
- Phần đổi email dùng cùng nhãn "Chấp nhận/Từ chối" (`EmailChangeRequests.tsx:40-41`).
- Tab dùng component tab chung, bỏ `#2563eb` (`ReviewDrawer.tsx:25,145,154`).

### 4.4 POI

- Danh sách: pill trạng thái tự viết có số (`StaffManagePoisPage.tsx:144-150`) là ý đúng; đưa nó thành `FilterChips` có số để mọi nơi dùng. Toggle "Danh sách" không đổi primary/secondary theo trạng thái, dùng nút icon có `aria-pressed`. Màu ghim chọn `#3b82f6` về token.
- Popup: "Xoá điểm" dùng variant danger và đặt cuối, cách xa nút chính; "Ngưng dùng" và "Dùng lại" thống nhất thành "Ngừng sử dụng" và "Dùng lại".
- Form POI: loading và lỗi dùng `SkeletonRows`/`AdminErrorPanel` có thử lại thay cho `<p>` (`StaffManagePoiFormPage.tsx:195-196`). Action bar dính đáy (`:383-405`). Ô soạn thuyết minh có guard riêng.
- Sửa L1 (link chạy thử thuyết minh).

### 4.5 Tuyến

- Danh mục: 4 KPI tile tự viết với số padStart "05" (`StaffManageRouteCatalogPage.tsx:85-91`) đổi sang `StatTile` bấm được, in số thường. Bộ lọc lưu vào URL để quay lại không mất. "Xóa bộ lọc", "Thử lại" dùng nút ghost thay chữ gạch chân.
- Chi tiết: header hiện có 4 nút và một đoạn giải thích dài (`StaffManageRouteDetailsPage.tsx:112`). Đề xuất header chỉ "Sửa tuyến"; thanh next-step chứa "Gửi kiểm" (đặc) hoặc "Tạo Tour từ tuyến này"; "Cập nhật map mới nhất" vào panel Bản đồ; "Ngừng sử dụng" vào vùng nguy hiểm cuối trang. Loading/lỗi dùng primitive có thử lại.
- Wizard: stepper tự viết với `#2563eb` (`StaffManageRouteFormPage.tsx:313-320`) gộp với stepper chung; hàng nút dính đáy (`:454-470`), thứ tự "Quay lại" trái, "Tiếp" phải, "Hủy bỏ" là link ghost.

## 5. Technical Staff (`/technical/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Kỹ thuật viên robot và hạ tầng | "Robot nào có vấn đề, vì sao, và tôi cần chuẩn bị gì?" | Liên tục khi chạy thử, vài lần mỗi ngày khi không | Đăng ký robot, cấp khóa, gán bản đồ, ghi kết quả kiểm POI và tuyến |

Đây là **real-time monitoring** cộng **hàng chờ kiểm chứng**.

### 5.1 Dashboard

Làm tốt nhất trong các console: FleetHealth có số lớn kèm mẫu số ("2/3 robot trực tuyến"), cột Mini PC chỉ hiện badge khi không LIVE, pin cũ in xám kèm "(cũ)". Giữ bố cục. Sửa nhỏ:

- Loading dùng `LoadingPanel` thay `<p>` (`TechnicalDashboardPage.tsx:156`).
- Nút làm mới icon tự viết đổi sang dòng độ tươi chung.
- Link "Mở" thành "Giám sát R1".

### 5.2 Giám sát robot

- L2 đã sửa (03/12): khi `STALE`, panel Mini PC, Cảm biến, ROS 2 giữ badge "Dữ liệu cũ" và chỉ in câu "Không hiển thị số liệu vì báo cáo đã cũ"; Note đầu trang ghi giờ báo cáo cuối.
- Khi chưa chọn robot, dùng `EmptyState` có danh sách robot để chọn thay vì một dòng `<p>` (`:194-196`).
- Ô chọn robot nên đọc và ghi `?robot=` (đã có trong URL) và nằm cạnh tiêu đề.

### 5.3 Robots, khóa robot

- Hộp chi tiết robot: một nút đặc là bước tiếp theo (`TechnicalRobotsPage.tsx:254-261`); bỏ nút "Trả robot" thứ hai trong phần kiểm tra (khoảng `:506`) và Link primary trong `ReturnStrip`. "Cho phép điều phối" chỉ đặc khi nó chính là bước tiếp theo.
- "Ngừng sử dụng" robot: variant danger, vào cuối hộp (khoảng `:429`). Hộp xác nhận đã đúng.
- Khóa robot (`RobotCredentialPanel.tsx:73-74`): "Cấp lại" và "Thu hồi" tách nhau, "Thu hồi" ở dưới cùng có khoảng cách. Hộp hiện secret một lần dùng tông của `Notice` thay `amber-*`/`emerald-800`.

### 5.4 Bản đồ, POI, Nhập POI, Kiểm tuyến

- Bản đồ: bảng gộp cột ở `< xl` là mẫu tốt, áp cho các bảng rộng khác. Lỗi tải thêm nút thử lại (`TechnicalMapsPage.tsx:65`). "Ngừng sử dụng phiên bản này" dùng variant danger thay `!text-[#b23e31]` (`MapVersionTable.tsx:109-111`).
- POI và Kiểm tuyến: nút dòng đều secondary "Ghi kết quả"; hàng chờ sắp theo thời gian chờ; tile lọc dùng `StatTile` bấm được chung. `RouteRerunSection` cũng secondary. Hai `Note` giải thích quy tắc (`TechnicalRouteTestsPage.tsx:121-124`) đổi sang tông info, vì danger/ok khiến chúng giống cảnh báo.
- Nhập POI: nút "Nhập" thành "Nhập {n} điểm"; loading/empty dùng primitive.

### 5.5 Chuông Technical

Khi tải lại lỗi mà còn dữ liệu cũ, chuông phải nói "Không cập nhật được từ 14:32" (hiện vẫn hiện danh sách cũ im lặng, `TechnicalBell.tsx`). Màu xám `#6b7280`/`#111827` về bộ slate.

## 6. Admin (`/admin/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Quản trị hệ thống | "Ai có quyền gì, ai đã làm gì, hạ tầng có ổn không?" | Không thường xuyên, mỗi lần một việc cụ thể | Tạo, sửa, vô hiệu hóa tài khoản; thu hồi khóa robot; khóa lịch |

Đây là **màn quản trị**, không cần KPI L1 trừ Infrastructure.

| Màn | Sửa |
|---|---|
| Tài khoản | "Vô hiệu hóa" ra khỏi từng dòng, vào menu "⋯" hoặc hộp Sửa (`AccountTable.tsx:59-70`); empty state không lặp nút "Tạo tài khoản" khi header đã có (`AdminAccountsPage.tsx:68`); pill vai trò dùng tông chung |
| Vai trò | Ba `SummaryTile` (`RolesPage.tsx:73-82`) không giúp quyết định gì trên màn chỉ đọc, bỏ hoặc đổi thành một dòng chữ; `th` dùng `thClass`; ô có/không dùng tông `ok/muted` chung |
| Khóa robot | Lịch sử lên trước; "Thu hồi khẩn cấp" thành nút danger ở header mở hộp thoại nhập mã robot và lý do (`AdminRobotCredentialsPage.tsx:60-74`); phân trang dùng `Pagination` |
| Audit log | Trang sạch nhất, giữ. `th` dùng `thClass` |
| Lịch vận hành | Menu ô lịch tự viết với `#2563eb`, `#e5e7eb` về token; hộp cảnh báo trong dialog dùng `Notice` |
| Hạ tầng | Dòng độ tươi chung ở header (hiện `collectedAt` nằm trong mô tả panel EC2, `:160`); 4 `KpiTile` CPU, RAM, ổ đĩa, CSDL có ngưỡng màu và mốc ("ngưỡng 80%"); banner viết tay `#fde68a`, `#f5c8c2` dùng `Notice`; spinner thêm `motion-reduce` |

Chung cho Admin và Technical: gộp `AdminUi.EmptyState` vào `components/ui/EmptyState`, `Notice` hai bản thành một, focus ring `#2563eb` (`ViewDetailButton`, header sort, segmented upload) về ring chung.

## 7. Đại diện trường (`/dai-dien/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Giáo viên đại diện, dùng thỉnh thoảng, không quen phần mềm | "Đoàn của tôi đã đăng ký xong chưa, ai đã nhận lời mời?" | Vài lần trước mỗi buổi | Đăng ký, sửa danh sách, gửi lại lời mời |

Ưu tiên: chữ đủ to, một việc mỗi màn, nút chính luôn thấy trên điện thoại.

### 7.1 Hệ nút và chữ

- `--primary` và `--dark` giống hệt nhau (`representative.css:35-37`): bỏ `--dark`, mọi chỗ dùng `--primary`.
- Sửa L3: `ConfirmationDialog` của Đại diện mặc định `tone = 'primary'`, chỉ thao tác thu hồi, hủy mới truyền `danger`.
- Chữ 10 đến 11px (`approved-layout.css:13,55,102,132,169,183,240-280`, nút trong bảng 11px `!important`) nâng lên tối thiểu 13px; đây là người dùng không chuyên, thường dùng điện thoại.
- Bỏ hiệu ứng nút nhích lên 2px khi rê chuột (`:31`), theo lớp hover/nhấn ở redesign plan 4.6.

### 7.2 Màn

| Màn | Sửa |
|---|---|
| Tổng quan | Trên điện thoại, "Buổi kế tiếp" lên đầu (hiện rơi xuống dưới Lịch). "Việc cần làm" có số và hạn ("3 lời mời chưa gửi, buổi còn 2 ngày") |
| Danh sách buổi | Ảnh thẻ là ảnh mẫu xoay vòng (`TOUR_IMAGES`), thêm chú thích "Ảnh minh họa" như dạng figure đã có, hoặc dùng ảnh bìa thật của Tour khi có. Nút "Tìm kiếm" bỏ, tìm khi gõ |
| Chi tiết buổi | Nút "Đăng ký đoàn" dính đáy trên điện thoại (hiện ở cuối nội dung). "RouteMap" thực chất là danh sách, đổi tên phần thành "Các điểm tham quan" |
| Đăng ký 3 bước | Thanh nút dính đáy; bước 1 chỉ một nút đặc: chọn tệp là secondary, "Dùng danh sách này" là đặc, "Tiếp tục" khóa cho tới khi xác nhận tệp; chặn rời trang và chặn chuyển bước khi tệp chưa xác nhận; lỗi ở Callout đầu form phải nhận focus và cuộn tới; thêm `autoComplete`, `inputMode` cho email, điện thoại; ngữ cảnh Tour hiện gọn ở `< 960px` thay vì ẩn |
| Chi tiết đăng ký | Panel Thao tác có một nút chính theo trạng thái ("Gửi lời mời" khi đã duyệt, "Sửa đăng ký" khi đang chờ); "Hủy đăng ký" xuống vùng nguy hiểm cuối trang (`RegistrationDetailContent.tsx:83-84`); bỏ `h1` thứ hai (`:60`) |
| Lời mời | Tự làm mới 5 giây khóa nút mỗi lần tải (`InvitationPanel.tsx:46,65,79`): bỏ khóa theo `isFetching`, chỉ khóa khi đang gửi; nhịp làm mới 15 đến 30 giây; nhãn "Dịch vụ chấp nhận gửi" đổi thành "Đã gửi đi (chưa biết đã nhận)" |
| Hồ sơ | Bỏ nút "Đăng xuất" đỏ cạnh tên, đã có trong menu tài khoản |
| Khung | Bỏ `key={location.pathname}` để không remount cả trang mỗi lần chuyển tab (`RepresentativeShell.tsx:90`) |

## 8. Học sinh và điểm xem chung (`/tour/*`)

| Người dùng | Câu hỏi | Nhịp | Hành động |
|---|---|---|---|
| Học sinh trên điện thoại hoặc laptop; một phòng xem chung qua máy chiếu | "Robot đang ở đâu, đang nói gì, tôi hỏi gì được?" | Trực tiếp suốt buổi, 30 đến 60 phút | Vào buổi, hỏi AI, bình chọn, rời buổi |

Học sinh là **màn xem**, không phải dashboard. Video và thuyết minh là trung tâm; mọi thứ khác phụ.

### 8.1 Đã thấy khi mở trang

- `/tour` không có mã: một câu và một link trên nền trống. Đề xuất thêm minh hoạ email mẫu chỉ chỗ link và một dòng "Hỏi đại diện trường để gửi lại lời mời".
- Màn nhập mã khi không kiểm tra được lời mời: thông báo lỗi "Chưa kiểm tra được lời mời / Thử lại" và ô nhập mã hiện cùng lúc, nút "Vào Tour" nhạt và khóa. Đề xuất: khi không kiểm tra được thì chỉ hiện trạng thái lỗi có một nút "Thử lại" đặc; ô nhập mã chỉ hiện khi kiểm tra xong.

### 8.2 Đang xem

**Hiện tại:** lưới video 1.65fr và panel tab cố định `min-height: 540px; contain: size` (`student-live.css:14-15`), 4 tab chữ nhỏ, bình chọn nằm trong tab Hướng dẫn viên và chỉ còn icon 18px khi ở tab khác (`StudentLiveView.tsx:413`), không có bản đồ 2D (`showMap={false}`).

**Đề xuất (desktop):**

```
┌ CampusTour · Trực tiếp                               Rời buổi xem ┐
├ Điểm 1/3 Thư viện ●──○──○──◎  còn khoảng 5 phút                    ┤
├──────────────────────────────────────────┬────────────────────────┤
│                                          │ ┌ Bình chọn: điểm tiếp?┐│ ← khi có phiếu, nổi lên đầu
│ Video                                    │ └ còn 0:24  [A] [B]    ┘│
│ Phụ đề thuyết minh                       │ Thuyết minh │ Hỏi AI │ …│
│                                          │ (cao theo video, cuộn) │
└──────────────────────────────────────────┴────────────────────────┘
```

- Khi có phiếu bình chọn, thẻ bình chọn nổi lên đầu cột phải bất kể đang ở tab nào, có đếm ngược. Bình chọn có thời hạn, không được giấu sau tab.
- Panel phải cao theo video thay vì cố định 540px; ở `≤ 959px` panel theo chiều cao còn lại của màn hình thay vì 440px và 580px.
- Nút chính đặc thật (L4): `--st-primary` dùng màu nhấn đậm, giữ `--rep-accent` cho nền phụ.
- "Rời buổi xem" hỏi xác nhận khi Tour đang chạy.
- Bỏ nút đổi sáng/tối (`StudentHeader.tsx:36-41`) cho tới khi có token tối cho Học sinh.
- Pill giọng hướng dẫn viên nhấp nháy vô hạn (`student.css:70-76`) đổi thành chấm tĩnh có chữ "Đang nói".
- `view.isError` cần hiện trạng thái lỗi (`StudentInvitationPage.tsx:164-174`); ô nhập AI và trò chuyện không `disabled` khi đang gửi để không mất chữ đang gõ.

### 8.3 Điểm xem chung (máy chiếu)

Hiện chỉ khác câu chữ. Một phòng nhìn màn hình từ xa 3 đến 8 mét cần:

- Thang chữ lớn: thuyết minh và tiêu đề điểm tối thiểu 24px ở 1080p, phụ đề như chế độ toàn màn hình (`clamp(18px, 2.4vw, 32px)`).
- Bố cục toàn chiều rộng: video lớn, dưới là thuyết minh và tiến trình; Hỏi AI thu thành nút mở khi người phụ trách cần.
- Bình chọn hiện to giữa khung khi có phiếu, ghi "một phiếu cho cả phòng".

Đây là thay đổi bố cục, không đổi nghiệp vụ: dòng điểm xem chung đã có trong phạm vi (ADR-0010).

### 8.4 Phòng chờ và kết thúc

Phòng chờ đúng việc (không cần hành động chính). Sửa `toLocaleTimeString` (`WaitingRoomAssistant.tsx:33`) sang `date-time.ts`. Màn kết thúc: nút "Rời phòng tham quan" dùng nút chính đã sửa.

## 9. Lộ trình

Gắn vào dãy P của redesign plan mục 6. Mã R ở đây để tham chiếu.

| R | Nội dung | Thuộc P | Phụ thuộc |
|---|---|---|---|
| **R0** | Sửa L1 đến L6 | P1 (an toàn) | L2 đã xong |
| **R1** | Primitive dùng chung: dòng độ tươi, một kiểu nút làm mới, một `StatTile` (gộp 5 bản), segmented chung, tab chung, stepper chung, gộp `EmptyState`/`Notice` của AdminUi, `LoadingPanel` thay `<p>`, focus ring chung, xoá màu `#2563eb`/`#3b82f6` viết cứng | P3 | P0 (màu nhấn) |
| **R2** | Ngữ pháp thao tác: nút theo dòng secondary, phá huỷ vào vùng nguy hiểm, thanh lưu dính, `UnsavedChangesGuard` thêm 4 chỗ, từ vựng mục 2.4 | P4 | R1 |
| **R3** | Màn trọng tâm: Staff Tổng quan (3.1), Điều hành trực tiếp (3.2), Học sinh đang xem và máy chiếu (8.2, 8.3) | P5 | R2 |
| **R4** | Màn còn lại theo role: Chi tiết Tour, khung duyệt đăng ký, Tuyến, Robot Technical, Admin, Đại diện | P5 đến P7 | R2 |

Mỗi R tách PR theo khu vực. Đổi nhãn phải sửa cả test đang tìm nút theo tên.

**Tiến độ R1 (03/12):** đã gộp `EmptyState` và `Notice` của AdminUi cùng `Note` của TechnicalUi vào `components/ui/Notice.tsx` và `EmptyState.tsx`; `AdminErrorPanel` và `ErrorPanel` của Staff dùng `LoadErrorPanel`; nút làm mới dùng `RefreshButton`/`AutoRefreshToggle` (Điều hành trực tiếp đổi "Tải lại" thành "Làm mới"); Lịch Tour, nhóm Tour, khung duyệt đăng ký và hai Digital Twin dùng `Segmented`; thanh lưu dính của Tạo Tour, Sửa Tour và Tuyến dùng `ActionBar` (POI giữ thanh riêng vì bố cục hai cột); nút thoát hộp thoại không ghi "Hủy" nữa (ba hộp thoại đổi thành "Quay lại" như `ConfirmationDialog`; các hộp thoại ghi "Đóng" giữ nguyên). Còn lại của R1: dòng độ tươi, gộp `StatTile`, stepper chung, xoá màu viết cứng.

## 10. Cần chủ dự án quyết

1. **L2:** đã chốt 03/12: ẩn số khi báo cáo cũ, giữ nguyên quy tắc trong `web/AGENTS.md`.
2. **Trang Cảnh báo:** giữ cảnh báo chỉ trong chuông và Tổng quan, hay cần màn riêng? Tài liệu này đề xuất giữ như hiện tại.
3. **Bản đồ 2D cho Học sinh:** đang tắt (`showMap={false}`). Bật lại là thay đổi phạm vi hiển thị, cần đối chiếu `docs/requirements/`.
4. Các câu đã treo ở redesign plan mục 7 (màu nhấn, eyebrow) vẫn áp dụng; không hỏi lại ở đây.

## 11. Nguồn

- Skill dashboard-designer: bốn câu hỏi trước khi thiết kế, ba tầng KPI, bố cục chữ F, dòng "cập nhật lúc", màu đỏ chỉ cho vấn đề thật, không tự làm mới màn cần đọc kỹ.
- Skill design-critique: khung ấn tượng đầu, dùng được, thứ bậc, nhất quán, tiếp cận.
- taste-skill (quy tắc hệ thống) và gsap-skills qua redesign plan mục 2 và 4.
- Bốn lượt rà code theo role ngày 03/12, kiểm lại trực tiếp L1, L2, L3, L4 trong code.
- Ảnh `web/.hallmark/shots` (18/11) và ba màn mở được trên máy ngày 03/12.
