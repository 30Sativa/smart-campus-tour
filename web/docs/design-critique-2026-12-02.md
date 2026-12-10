# Phê bình thiết kế và kế hoạch nâng cấp giao diện (02/12/2026)

Trạng thái: đề xuất, chưa đổi mã. Mỗi giai đoạn ở mục 7 là một thay đổi riêng, có ảnh chụp trước/sau ở 375/800/1440px và `scripts/verify web` xanh.

## 0. Phạm vi, phương pháp, giới hạn

- **Phạm vi:** toàn bộ `web/`:
  - trang công khai và đăng nhập
  - Học sinh, Đại diện
  - Staff vận hành, Staff chuẩn bị Tour
  - Kỹ thuật, Admin
- **Phương pháp:**
  - Khung `design-critique` (Anthropic knowledge-work-plugins): ấn tượng 2 giây, khả dụng, thứ bậc thị giác, nhất quán, accessibility, điểm tốt, ưu tiên.
  - "Sàn thẩm mỹ" và danh sách từ chối của `scroll-craft` (nateherkai), dùng cho trang cuộn công khai. Tóm tắt các điều cấm:
    - Trang phải có một đỉnh cảm xúc.
    - Không bộ đếm "01 / 06", không eyebrow ở mọi section, không dòng "cuộn xuống".
    - Không dashboard giả dựng bằng div, không số liệu bịa.
    - Không chữ gradient, glow, kính trang trí.
    - Hero tối đa 2 dòng tiêu đề, phụ đề tối đa 20 chữ.
  - Đối chiếu với sản phẩm và bài viết bên ngoài ở mục 6.
- **Không lặp lại:** lỗi accessibility và chống mất dữ liệu đã có trong `web/docs/ui-guidelines-audit-2026-12-02.md` (Đợt 1 đến 4). Tài liệu này dẫn chiếu tới đó và chỉ tập trung vào **phong cách** và **cách đặt thông tin, nút thao tác**.
- **Giới hạn:**
  - Backend không chạy khi rà. Các console được đánh giá qua mã nguồn (kiểm kê bố cục có dẫn `file:dòng`) và ảnh chụp có sẵn (`.hallmark/after/*`, `.hallmark/before/*`), không render với dữ liệu thật.
  - Trang chủ ở 375px: tiêu đề hero vẫn đang dịch chuyển sau 6 giây khi chụp, có thể do khung trình duyệt bị ẩn làm đứng animation. **Cần kiểm lại** trên máy thật trước khi coi là lỗi.

## 1. Ấn tượng chung (2 giây)

**Console (Staff, Kỹ thuật, Admin)**
- Điểm tốt: sạch, dịu mắt, chữ tiếng Việt rõ, trạng thái luôn có nhãn chữ.
- Vấn đề lớn nhất: **mọi thứ nặng ngang nhau**.
  - Một màn thường có 3 đến 4 nút tô đầy cùng lúc.
  - Có 6 kiểu ô số liệu (KPI) và 7 kiểu tab/bộ lọc.
  - Nút chính nằm ở 5 vị trí khác nhau tùy loại trang.
  - Kết quả là mắt không biết nhìn đâu trước, và người vận hành phải đọc mới biết bấm gì.

**Đại diện và Học sinh**
- Là một hệ thiết kế riêng (CSS `--rep-*`, `--st-*`): nhã hơn console nhưng lệch chuẩn.
- Nút "chính" của Học sinh là màu nhạt chữ xanh, yếu hơn cả nút phụ của console.

**Trang công khai**
- Nhiều công phu (video, 3D, chuyển động).
- Nhưng gom gần đủ các mục trong danh sách từ chối của scroll-craft: bộ đếm "01 / Hành trình", eyebrow ở mọi section, khung trình duyệt và bản đồ giả dựng bằng div, trạng thái tự chạy vòng trông như dữ liệu thật.
- Năm section cao ngang nhau và không có đỉnh.

**Cơ hội lớn nhất:** một **ngữ pháp thao tác** chung (mục 3) cùng việc gộp các primitive trùng lặp (mục 7, G1). Hai việc này làm cả hệ thống "bình tĩnh" lại mà không phải vẽ lại từng màn.

## 2. Hướng thiết kế: "bình tĩnh, rõ việc"

Tinh thần: công cụ vận hành kiểu Linear (2026) cho console, và một câu chuyện cuộn có một đỉnh cho trang công khai.

Nguyên tắc chung:
1. Không phải phần tử nào cũng nặng như nhau. Nội dung đứng trước, khung (sidebar, header) lùi lại.
2. Màu chỉ dành cho hai việc: **hành động chính** (một màu nhấn) và **mức độ nghiêm trọng** (tone trạng thái).
3. Mỗi màn trả lời một câu hỏi vận hành trước, rồi mới tới chi tiết.

### 2.1 Màu

| Vai trò | Hiện trạng | Đề xuất |
|---|---|---|
| Màu nhấn console | Tài liệu `web/AGENTS.md` ghi `#2563eb`. Mã dùng `#2d719e` (`components/ui/ui-classes.ts:5`). Còn sót `#2563eb` (TourStepper, wizard tuyến, StatTile `info`, SchedulePage, focus ring Kỹ thuật), `#3b82f6` (danh sách POI) và `#2d78a9` (nút ghost) | Chốt **một** màu. Khuyến nghị `#2d719e`, vì nó đã là thực tế ở console, Đại diện và Học sinh. Cập nhật `web/AGENTS.md` theo màu đã chốt (mục A13 của audit). Thay mọi màu xanh còn lại bằng token |
| Nút chính của Học sinh | `--st-primary` trỏ tới `--rep-accent` (nền nhạt `#edf3fb`, chữ `#4a6fa5`) | Nút đầy `#2d719e` chữ trắng như mọi nơi khác. Nền nhạt chỉ dùng cho trạng thái được chọn |
| Màu nhấn trang công khai | Teal `#0a6d80`, cộng thêm lime ở các số bước 01/02/03 | Một màu nhấn duy nhất. Hoặc giữ teal và bỏ lime, hoặc chuyển sang cùng họ màu với console để đăng nhập, công khai và Học sinh liền mạch (chủ dự án quyết, mục 8) |
| Nền console | `#f4f7fb` có vệt radial (`ui-classes.ts:65`); `softConsoleMain` ép panel bo 15px, không viền, có bóng | Nền phẳng, panel có viền `#e2e8f0` và `shadow-xs` như AGENTS quy định. Bỏ vệt radial vì là trang trí, không mang nghĩa |
| Sidebar | Cùng độ đậm với nội dung | Làm dịu chữ và icon của mục không chọn (kiểu Linear), mục đang chọn giữ đậm |

Token theo vai trò đã có đề xuất trong `web/docs/design-tokens.md`. Giai đoạn G1 thực hiện bước 1 và 2 của tài liệu đó.

### 2.2 Chữ

- Tối đa 2 họ chữ: Be Vietnam Pro và một họ monospace cho mã, số hiệu robot.
- Thang chữ console, giữ theo AGENTS và thêm quy tắc:
  - Tiêu đề trang 24/28px.
  - Tiêu đề panel 15px semibold.
  - Thân 14px, nhãn 12 đến 13px.
  - **Số liệu KPI 28px, `tabular-nums`, tracking −0.02em.**
- Chữ càng lớn thì tracking càng chặt. Đoạn văn dài giới hạn 45 đến 75 ký tự mỗi dòng (`max-w-prose`).
- Eyebrow của `PageHeader`: AGENTS nói đây là nhãn viết hoa duy nhất, nhưng mã không viết hoa (`ConsolePrimitives.tsx:49`). Chọn một trong hai rồi sửa nốt bên còn lại. Khuyến nghị giữ chữ thường và sửa AGENTS, vì đó là cách ít ồn hơn.

### 2.3 Khoảng cách, độ sâu, chuyển động

- **Khoảng cách:** lưới 4px.
  - Khoảng trên tiêu đề lớn hơn khoảng dưới, để tiêu đề thuộc về nội dung bên dưới nó.
  - Panel đệm 16px (mobile) và 20px (desktop).
- **Độ sâu:** đúng 3 tầng.
  - Nền.
  - Panel: viền cộng `shadow-xs`.
  - Lớp phủ (drawer, dialog, menu): bóng lớn.
  - Không có tầng thứ tư như "thẻ trong thẻ".
- **Chuyển động:** giữ quy tắc hiện có (150 đến 300ms, chỉ opacity/transform).
  - Thêm: dialog hiện từ scale 0.95, nhấn nút scale 0.97 đến 0.98.
  - Stagger 30 đến 60ms chỉ ở lần tải đầu, không chạy lại khi dữ liệu cập nhật.
- **Icon:** Lucide 16px một màu. Bỏ nền màu sau icon khi icon chỉ để trang trí.

### 2.4 Kích thước nút

`buttonClass('lg')` hiện **cao bằng** `md` (`min-h-10`), chỉ khác bo góc (`ui-classes.ts:20-22`). Đề xuất:
- `lg` cao 48px, chữ 15px.
- Chỉ dùng `lg` cho đúng một hành động lớn trên màn: lệnh kế tiếp ở điều hành trực tiếp, "Mở Tour" ở kiểm tra trước giờ chạy.

## 3. Ngữ pháp thao tác: đặt thông tin và nút ở đâu

Phần này là trọng tâm của đề xuất. Mọi trang đi theo các quy tắc sau.

### 3.1 Quy tắc chung

1. **Một nút tô đầy trong một vùng nhìn.** Ngoại lệ duy nhất là dialog mở trên trang. Mọi hành động khác là secondary hoặc ghost.
2. **Một ý định, một tên.** Hiện có "Mở điều hành", "Mở Tour", "Mở trang chuẩn bị Tour" cho các bước gần nhau. Chuẩn hóa thành danh sách động từ ở mục 3.3.
3. **Nút phá hủy không bao giờ đứng cạnh nút chính cùng độ nặng.** Chúng nằm ở một trong ba chỗ: "vùng nguy hiểm" cuối trang chi tiết, menu "Thao tác khác" của hàng, hoặc footer dialog (bên trái, tách xa nút xác nhận).
4. **Một kiểu nguy hiểm.** Hiện có ba kiểu: `buttonClass('danger')`, secondary viền đỏ tự chế (`TourActions.tsx:52`), và secondary thường ("Ngừng sử dụng" ở `StaffManageRouteDetailsPage.tsx:112`). Chỉ dùng `danger`.
5. **Hành động theo trạng thái đứng gần trạng thái.** Badge trạng thái nằm cạnh tiêu đề, còn "bước tiếp theo" nằm ngay dưới hoặc bên phải tiêu đề, không chìm giữa trang.

### 3.2 Theo loại trang

| Loại trang | Thứ tự từ trên xuống | Nút chính | Nút phụ và nguy hiểm |
|---|---|---|---|
| **Danh sách** (Tài khoản, Robot, Bản đồ, Tuyến, POI, Lịch sử) | Header, rồi dải số liệu (nếu có, tối đa 4 ô), rồi thanh công cụ (tìm kiếm bên trái, bộ lọc, số dòng bên phải), rồi bảng/thẻ, rồi phân trang | Header phải: một nút tô đầy "Tạo …" | Tối đa một secondary ở header. Mỗi hàng có tối đa một nút ghost/secondary, các việc còn lại vào menu "⋯". **Không đặt nút nguy hiểm trên mọi hàng** |
| **Hàng đợi việc** (Đăng ký chờ xét, Ghi kết quả chạy thử, Xác minh POI) | Như danh sách, nhưng mặc định lọc "cần xử lý" và đếm ở tab | Mở chi tiết hoặc drawer để xử lý; nút tô đầy nằm trong drawer | Hàng dùng nút secondary "Xét duyệt" và badge "Cần xử lý" để gây chú ý, không dùng nút tô đầy theo hàng |
| **Chi tiết** (Tour, Tuyến, Đăng ký) | Quay lại, rồi tiêu đề và badge, rồi **thanh "Bước tiếp theo"** (một câu cộng một nút), rồi các khối thông tin, rồi **vùng nguy hiểm** ở cuối | Trong thanh "Bước tiếp theo" (hoặc header phải nếu trang không có thanh này) | "Sửa" là secondary ở header. Hủy và Ngừng sử dụng nằm ở vùng nguy hiểm |
| **Form và wizard** (POI, Tuyến, Tạo/Sửa Tour, Đăng ký đoàn) | Header, rồi bước (nếu có), rồi nội dung, rồi **thanh hành động dính đáy** | Phải của thanh dính: "Tiếp" hoặc "Gửi" | Trái của thanh: "Quay lại". "Lưu nháp" là secondary đứng trước nút chính. "Hủy" là ghost ở cực trái |
| **Tổng quan vận hành** (`/staff`, Bảng điều khiển Kỹ thuật) | Dải "mọi thứ có bình thường không" một dòng, rồi **danh sách ngoại lệ** có nút xử lý ngay tại chỗ, rồi việc hôm nay, rồi phân tích (thu gọn hoặc trang riêng) | Không có nút tô đầy cố định; nút chính là hành động của ngoại lệ đầu tiên | "Tạo Tour" là secondary ở header |
| **Điều hành trực tiếp** | Thanh tiêu đề (tên Tour, trạng thái, **người đang vận hành**, độ tươi dữ liệu), rồi **rail hành động** theo trạng thái, rồi camera và bản đồ, rồi các tab phụ | Một nút `lg` duy nhất cho lệnh kế tiếp | Tạm dừng và Đối soát dùng một kiểu cảnh báo chung. Kết thúc sớm giữ riêng, cạnh khối robot (đã đúng) |
| **Dialog và drawer** | Tiêu đề, nội dung, footer | Footer phải | "Hủy" đứng trước nút chính. Xác nhận phá hủy dùng `ConfirmationDialog` `tone="danger"` |

### 3.3 Động từ chuẩn

| Ý định | Nhãn | Không dùng |
|---|---|---|
| Vào màn điều hành của Tour đang chạy | Mở điều hành | Mở Tour, Vào Tour |
| Vào màn chuẩn bị của Tour chưa chạy | Chuẩn bị Tour | Mở trang chuẩn bị Tour |
| Bắt đầu Tour sau kiểm tra | Bắt đầu Tour | Mở Tour |
| Lưu không gửi | Lưu nháp | Lưu, chưa gửi kiểm |
| Gửi cho người khác kiểm | Gửi kiểm | Gửi kiểm chứng tuyến |

Bảng này là đề xuất. Nhãn chính thức phải khớp với quy trình nghiệp vụ trong `docs/requirements/`; khi đổi nhãn phải sửa cả test đang khớp theo tên nút.

## 4. Phê bình theo khu vực

Mức độ: 🔴 nghiêm trọng (làm sai việc hoặc chậm việc), 🟡 vừa, 🟢 nhỏ.

### 4.1 Khung console chung (sidebar, header, primitive)

**Khả dụng**

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| 7 kiểu tab/bộ lọc: FilterChips, pill POI, StageTabs, segmented (Lịch, Tuyến, Bản đồ, Đại diện), tab gạch chân (form POI, Đại diện), FilterChips dùng làm tab (Phân tích, Đăng ký), tab icon của Học sinh | 🟡 | Gộp còn 3 loại, mỗi loại một nghĩa: **FilterChips** lọc dữ liệu, **Tabs** gạch chân đổi khu vực nội dung trong trang, **Segmented** đổi cách xem (Tuần/Ngày/Danh sách, Thẻ/Bảng) |
| Cùng một cặp "Đang dùng / Ngừng sử dụng" nhưng Robot dùng FilterChips (`TechnicalRobotsPage.tsx:101`), Bản đồ dùng segmented tự chế (`TechnicalMapsPage.tsx:58`) | 🟡 | Đều là lọc, nên dùng FilterChips |
| 3 kiểu nút làm mới cho cùng một tính năng: Dashboard Kỹ thuật tự chế, Giám sát dùng `secondary sm`, Hạ tầng Admin lại khác | 🟢 | Một `RefreshControl` gồm "Cập nhật lúc …", công tắc tự làm mới và nút làm mới |
| Trạng thái tải ở mọi trang Kỹ thuật là một `<p>` có spinner thay vì `LoadingPanel` | 🟢 | Dùng `LoadingPanel` hoặc skeleton cùng hình dạng với nội dung |

**Nhất quán**

| Thành phần | Vấn đề | Đề xuất |
|---|---|---|
| Ô số liệu | 6 kiểu: TodaySummary, `dl` của Phân tích, ô tuyến bấm được, StatTile/StatStrip, SummaryTile, FleetHealth | Còn 2: `StatStrip` (dải nhiều số) và `FigureCard` (một con số lớn cộng thanh phân đoạn, như FleetHealth). Ô bấm được để lọc dùng chung một kiểu có trạng thái chọn |
| EmptyState | Hai bản: `components/ui/EmptyState.tsx` và `AdminUi.tsx:85` (icon và cỡ chữ khác nhau) | Giữ bản `components/ui`, xóa bản Admin |
| Panel báo lỗi | `AdminErrorPanel`, `StaffUi` ErrorPanel (nút thử lại tự chế), `<p>` đỏ ở Kỹ thuật | Một `ErrorPanel` trung tính trong `components/ui` có nút "Thử lại" secondary |
| Header trang | Console dùng `PageHeader`; Điều hành trực tiếp có h1 riêng 22px; Đại diện không có eyebrow; quay lại khi là link, khi là nút secondary ("Về chi tiết Tour") | Mọi trang console dùng `PageHeader` (`back`, `badge`, `action`). Điều hành trực tiếp dùng biến thể gọn của chính nó |
| Bo góc | `panelClass` rounded-xl, `cardClass` rounded-2xl, `softConsoleMain` ép 15px | Một bo cho panel (16px như AGENTS), 12px cho nút/ô nhập, 8px cho mục danh sách |
| Tiêu đề cột bảng | Vai trò và Nhật ký kiểm toán tự đặt `th` riêng (`RolesPage.tsx:94`, `AdminAuditLogsPage.tsx:48`) | Dùng `thClass` |

**Thứ bậc thị giác**
- Đập vào mắt trước: header frosted và chỉ báo kết nối màu đỏ khi mất kết nối (ảnh `review-overview-1440.png`). Điều này **đúng** khi mất kết nối thật.
- Trong nội dung, các nút tô đầy rải rác thu hút mắt hơn dữ liệu.
- Sidebar có 4 nhóm in hoa (VẬN HÀNH, TOUR & ĐĂNG KÝ, …) nặng ngang nội dung. Nên làm dịu như mục 2.1.

**Điểm tốt**
- `PageHeader`, `PanelHead`, `FilterChips`, `ConfirmationDialog` và `notify()` đã là nền móng tốt; chỉ cần mọi trang dùng chúng.
- Trạng thái luôn in nhãn chữ, không chỉ dựa vào màu.

### 4.2 Staff: Tổng quan (`/staff`)

**Khả dụng**

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Có thể thấy từ 4 nút tô đầy trở lên cùng lúc: "Tạo Tour" ở header, "Mở điều hành" ở mỗi Tour đang chạy (`OverviewPage.tsx:176`), nút chính trên mỗi hàng READY/RUNNING (`DayTours.tsx:103`), và công tắc "Chỉ Tour tôi vận hành" chuyển màu chính khi bật | 🔴 | Chỉ ngoại lệ đầu tiên hoặc Tour đang chạy của chính người dùng mới có nút tô đầy. Hàng khác dùng secondary. Công tắc dùng kiểu chọn của FilterChips |
| Biểu đồ đứng **trên** danh sách Tour hôm nay và hàng đợi việc | 🟡 | Theo nguyên tắc "thời gian thực trước, phân tích sau": việc hôm nay và ngoại lệ lên trên, biểu đồ xuống cuối hoặc thu gọn (hoặc chuyển hẳn sang "Phân tích tương tác") |
| 4 thẻ KPI tự chế với màu slate/sky riêng (`OverviewCharts.tsx:115`) | 🟢 | `StatStrip` |

**Bố cục đề xuất**
1. Dải trạng thái một dòng: số Tour đang chạy, robot sẵn sàng/tổng, cảnh báo đang mở, kết nối trực tiếp.
2. "Cần xử lý ngay": yêu cầu hỗ trợ và Tour bị chặn. Mỗi mục có robot, Tour, vị trí, thời điểm, mức độ, cùng 1 đến 2 nút xử lý tại chỗ.
3. Tour của tôi hôm nay, rồi Tour khác hôm nay, rồi sắp tới.
4. Hàng chờ chuẩn bị.
5. Biểu đồ (thu gọn).

### 4.3 Staff: Điều hành trực tiếp

**Khả dụng**

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Thẻ "Tình hình hiện tại" có thể chứa nhiều nút tô đầy: một nút lg chính cộng các nút chính phụ (`LiveOperationsPage.tsx:269-270`) | 🔴 | **Rail hành động**: đúng một nút `lg` cho lệnh kế tiếp theo trạng thái; các hành động còn hợp lệ là secondary dưới nó; mỗi nút có một dòng "vì sao bị khóa" khi disabled (đã có cơ chế `frozen`, chỉ đổi hình thức) |
| Tạm dừng và Đối soát được tô bằng secondary viền đỏ tự chế (`TourActions.tsx:52`) | 🟡 | Một kiểu "cảnh báo" (viền và chữ amber) cho hành động gián đoạn nhưng không phá hủy. Màu đỏ chỉ dành cho Kết thúc sớm |
| Không thấy rõ **ai đang vận hành** và lệnh robot đang ở trạng thái nào nếu không mở `<details>` "Chi tiết kỹ thuật" | 🟡 | Đưa lên thanh tiêu đề: "Vận hành bởi …" và trạng thái lệnh hiện tại (đã gửi / robot đã nhận / đang chạy / hoàn thành), có nhãn chữ. Đây là khuyến nghị nhất quán của các tài liệu giám sát AMR (mục 6) |
| Camera, bản đồ và danh sách điểm dừng bị chia ở hai cột theo các cách khác nhau | 🟢 | Cột trái: camera, rồi bản đồ cùng điểm dừng. Cột phải: rail hành động, robot, rồi các tab (bình chọn, đầu camera, trò chuyện), rồi Kết thúc sớm |

**Điểm tốt**
- Kết thúc sớm đã tách khỏi bước tiến, có ghi chú rõ đây không phải dừng khẩn cấp. Giữ nguyên.
- Đã hiện độ tươi dữ liệu cạnh tiêu đề.
- "Tích tất cả" ở phần xác nhận tại chỗ được **giữ nguyên** theo quyết định ngày 02/12/2026; chủ dự án tự bỏ sau khi kiểm thử xong.

### 4.4 Staff: Kiểm tra trước giờ chạy, Lịch, Lịch sử, Phân tích, Robot, Digital Twin

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Kiểm tra trước giờ chạy có **hai** nút tô đầy cho cùng một mục tiêu: header (`StartCheckPage.tsx:79`) và khung bên dính (`:149`) | 🔴 | Giữ nút trong khung bên dính (gần danh sách kiểm tra). Bỏ nút ở header hoặc hạ xuống ghost |
| Lịch: ô tìm kiếm tự chế thay vì `SearchField` (`SchedulePage.tsx:194`); mỗi ô trong lưới tuần có nút "Tạo Tour" | 🟡 | Dùng `SearchField`. Trong ô chỉ hiện "+" khi rê chuột hoặc focus, nhãn đầy đủ nằm trong `aria-label` |
| Phân tích: wrapper ẩn eyebrow và ép mọi `<p>` về `text-xs` (`EngagementPage.tsx:52`); FilterChips dùng làm tab | 🟡 | Bỏ ép cỡ chữ. Dùng Tabs cho các góc nhìn (Tổng quan / Điểm tham quan / Tour) |
| Phân tích: bảng POI 8 cột | 🟢 | Ở dưới `xl`, mỗi hàng thành thẻ với 3 số chính, phần còn lại nằm trong "Chi tiết" |
| Lịch sử, Robot, Digital Twin | 🟢 | Đã gần chuẩn; chỉ cần áp quy tắc hàng (mục 3.2) |

### 4.5 Staff: Chuẩn bị Tour (`/staff/manage/*`)

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Nút lưu/gửi nằm ở 3 kiểu: cuối form không dính (POI `:383`), hàng phải không dính (wizard tuyến `:454`), nút tự chế `tour-create-primary` (`CreateTourForm.tsx:295`) | 🔴 | Một `ActionBar` dính đáy dùng chung (mục 3.2, Form và wizard). Wizard dài không còn phải cuộn tới cuối mới thấy "Tiếp" |
| Chi tiết tuyến có tới 4 nút ở header; "Ngừng sử dụng" là secondary thường (`StaffManageRouteDetailsPage.tsx:112`) | 🟡 | Header: "Sửa" và một hành động chính theo trạng thái. "Ngừng sử dụng" chuyển xuống vùng nguy hiểm như chi tiết Tour |
| Chi tiết Tour đặt nút chính trong `TourReadyPanel` giữa trang | 🟡 | Biến `TourReadyPanel` thành thanh "Bước tiếp theo" ngay dưới header. Vùng nguy hiểm cuối trang đã đúng, nên làm mẫu cho các trang chi tiết khác |
| Danh sách đăng ký: nút tô đầy trên mỗi hàng SUBMITTED (`StaffManageRegistrationsPage.tsx:76`); drawer xét duyệt có cả thanh hàng loạt và nút theo hàng, đều chính/nguy hiểm | 🟡 | Hàng: secondary "Xét duyệt" cùng badge. Trong drawer: thanh hàng loạt chỉ hiện khi đã chọn dòng; nút theo hàng là ghost "Duyệt" / "Từ chối" |
| Danh sách POI: pill trạng thái tự chế; màu `#3b82f6`; nút "Danh sách" của bản đồ chuyển sang màu chính khi mở | 🟢 | FilterChips; token màu; nút bật/tắt dùng kiểu được chọn của Segmented |
| Danh mục tuyến: 4 ô KPI bấm được kiểu riêng, "Xóa bộ lọc" là link gạch chân | 🟢 | Ô lọc dùng chung kiểu với Kỹ thuật (mục 4.1); "Xóa bộ lọc" là nút ghost trong thanh công cụ |
| Sửa Tour: nút secondary "Về chi tiết Tour" thay cho `back` | 🟢 | `PageHeader back` |

### 4.6 Kỹ thuật

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Xác minh POI và Chạy thử tuyến: hành động theo hàng lúc là nút chính, lúc là secondary (`TechnicalPoisPage.tsx:114,120`; `TechnicalRouteTestsPage.tsx:98`) | 🟡 | Quy tắc hàng đợi việc (mục 3.2) |
| Khóa MiniPC: "Cấp khóa" (chính) và "Thu hồi" (nguy hiểm) đứng sát nhau (`RobotCredentialPanel.tsx:72`) | 🟡 | Tách "Thu hồi" xuống một hàng riêng có mô tả hậu quả |
| Bảng điều khiển không có nút chính, chỉ có link "Giám sát ›" lặng | 🟢 | Đúng với trang chỉ đọc. Nên làm "Việc cần xử lý" theo mẫu ngoại lệ có nút tại chỗ |

**Điểm tốt**
- FleetHealth với một số lớn "x/y" và thanh phân đoạn là ô số liệu rõ nhất toàn hệ thống. Nên làm mẫu `FigureCard`.
- Modal robot chỉ hiện **một** "bước tiếp theo" (`TechnicalRobotsPage.tsx:255`). Đúng tinh thần rail hành động, nên nhân rộng.

### 4.7 Admin

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Tài khoản: nút nguy hiểm "Khóa" trên **mọi** hàng (`AccountTable.tsx:66`) | 🔴 | Hàng: "Sửa" (ghost) cộng menu "⋯" chứa "Khóa tài khoản", mở `ConfirmationDialog`. Không đổi nghiệp vụ, chỉ đổi vị trí |
| Khóa robot: panel "Thu hồi khẩn cấp" đứng **trên** lịch sử (`AdminRobotCredentialsPage.tsx:60`) | 🟡 | Đây là trang tra cứu; chuyển hành động khẩn cấp thành nút nguy hiểm ở header phải, mở dialog. Lịch sử là nội dung chính |
| Vai trò: 3 `SummaryTile` cộng bảng tự đặt `th` | 🟢 | `StatStrip`, `thClass` |
| Trạng thái trống của Tài khoản lặp lại nút chính "Tạo tài khoản" khi header đã có | 🟢 | Ở trạng thái trống, ẩn nút header để còn một nút chính |

### 4.8 Đại diện (`/dai-dien/*`)

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Hai kiểu nút `dark` và `primary` hiển thị **giống hệt** (`representative.css:35`) nhưng trang dùng lẫn | 🟡 | Bỏ `dark` |
| Chi tiết đăng ký: panel "Thao tác" có "Sửa", "Hủy đăng ký" (nguy hiểm), "Xem buổi" mà không có hành động chính | 🟡 | Thanh "Bước tiếp theo" theo trạng thái (ví dụ "Gửi lời mời", "Bổ sung danh sách"); "Hủy đăng ký" xuống vùng nguy hiểm |
| `InvitationPanel` có hai hệ nút: Đại diện dùng `repButton`, Staff dùng `buttonClass` (`InvitationPanel.tsx:71,92`) | 🟢 | Hệ quả của hai hệ thiết kế; giải quyết ở G1 khi `--rep-*` trỏ về token chung |
| Nút cao 44px so với 40px ở console | 🟢 | Hợp lý cho người dùng ngoài trường (vùng chạm lớn); giữ, nhưng ghi thành quy ước |

**Điểm tốt**
- Header ngang không sidebar hợp với người dùng thỉnh thoảng mới vào.
- Chi tiết Tour có khung bên dính với **một** nút chính.
- Form đăng ký có footer "Quay lại" trái / "Gửi" phải. **Lấy đây làm chuẩn `ActionBar` cho cả console.**

### 4.9 Học sinh (`/tour`)

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Nút chính là nền nhạt (`--st-primary` là `--rep-accent`) | 🔴 | Nút đầy màu nhấn; học sinh cần biết ngay chỗ bấm (nhập mã, gửi câu hỏi, bình chọn) |
| Panel tab bên phải cao cố định 540px, 5 tab icon (Thuyết minh, Bản đồ 2D, Hỏi AI, Hướng dẫn viên, Lộ trình); bình chọn không có tab, chỉ là badge trên tab trò chuyện | 🟡 | Khi có bình chọn đang mở, hiện nó **trên** video như một thanh nổi có thời hạn. Đây là khoảnh khắc tương tác quan trọng nhất của buổi xem, không nên giấu sau badge. Panel cao theo video (`aspect`), không cố định |
| Chế độ màn hình chung (máy chiếu) chỉ khác ở câu chữ trong panel | 🟡 | Bố cục riêng: video lớn, chữ thuyết minh to, ẩn Hỏi AI và tab cá nhân (đã có ý tưởng "chế độ chữ to" ở Đợt 3 của audit) |
| Phòng chờ không có hành động chính | 🟢 | Đúng: chỉ chờ. Có thể làm đếm ngược thành tâm điểm lớn hơn, bớt khối phụ |
| Có nút đổi giao diện tối nhưng token `--rep-*` ghi "chỉ sáng" | 🟢 | Hoặc bỏ nút, hoặc khai báo token tối cho `--st-*` và kiểm tương phản |

**Tham chiếu:** WMU tổ chức tour ảo **trực tiếp** do sinh viên dẫn và trả lời câu hỏi. Đó chính là trải nghiệm mà màn này phục vụ. Vì vậy video, lời thuyết minh và hỏi đáp phải là ba thứ nổi nhất, theo đúng thứ tự đó.

### 4.10 Đăng nhập và 404

| Phát hiện | Mức | Đề xuất |
|---|---|---|
| Đăng nhập còn badge "Dữ liệu nghiệp vụ mẫu" dù fixture đã bỏ (AGENTS mục Business fixtures) | 🟡 | Bỏ badge (thông tin sai) |
| Tên thương hiệu không thống nhất: CampusTour, Smart Campus Tour, SMARTBUS | 🟡 | Chốt một tên (mục 8) |
| Thẻ kính mờ trên ảnh | 🟢 | Nền đặc `--lp-surface` dễ đọc hơn và đúng tinh thần "không kính trang trí" |
| 404: chữ `#0b1519` trên nền `#2d719e`, tương phản khoảng 3.5:1, dưới mức 4.5:1 cho chữ thường | 🟡 | Chữ trắng (khoảng 5.3:1) hoặc nút secondary. Kiểm lại nếu audit chưa ghi |

## 5. Trang công khai qua lăng kính scroll-craft

Hiện trạng đo ở 1440px: tổng cao 5885px, gồm 6 khối.

| Khối | Cao | Ghi chú |
|---|---|---|
| hero | 900 | |
| `#quy-trinh` | 1125 | |
| `#trai-nghiem` | 889 | |
| `#gioi-thieu` | 1007 | |
| `#cong-nghe` | 928 | |
| CTA | 600 | |

Phông là Be Vietnam Pro cùng monospace hệ thống.

### 5.1 Đối chiếu danh sách từ chối

| Mục từ chối | Hiện trạng | Đề xuất |
|---|---|---|
| Bộ đếm "01 / 06" | "01 / Hành trình", "02 / Góc nhìn học sinh", "03 / Digital Twin", "04 / Công nghệ · mô hình 3D" và lồng "01 / QUAN SÁT" | Bỏ số. Tiêu đề section tự nói được thứ tự |
| Eyebrow ở mọi section (tối đa 1 trên 3) | Mỗi section một eyebrow; eyebrow ở section tối gần như không đọc được | Giữ eyebrow ở hero, bỏ phần lớn ở chỗ khác |
| Dòng nhắc cuộn | "Cuộn để khám phá" ở hero | Bỏ; nửa dưới hero hé lộ section kế tiếp là đủ gợi cuộn |
| Dashboard giả dựng bằng div | Khung trình duyệt và bản đồ mini dựng bằng div (`lp3-mini-map`), `CyclingStatus` tự đổi giá trị mỗi 2.8 giây như dữ liệu trực tiếp (`JourneyParts.tsx:105`) | Thay bằng **ảnh chụp màn hình thật** của trang Học sinh và Digital Twin, ghi chú "Ảnh chụp giao diện". Bỏ giá trị chạy vòng, vì nó trái cả quy tắc "không dữ liệu giả" của AGENTS |
| Minh họa clay/low-poly mặc định | Minh họa campus isometric kiểu clay ở `#quy-trinh` | Dùng **bản render thật từ mô hình 3D campus** của Digital Twin; dự án đã có, và đây là thứ không trang nào khác có |
| Hai màu nhấn | Teal cộng lime ở số bước lớn | Một màu nhấn (mục 2.1) |
| Kính trang trí, glow | Nav blur (chức năng, chấp nhận được); `text-shadow` trên chữ phủ video (`landing.css:716,723`) | Thay `text-shadow` bằng lớp scrim gradient dưới chữ |
| Hero | Tiêu đề 2 dòng "Khám phá campus từ bất cứ đâu.", có CTA | Đạt. Kiểm lại ở 375px (mục 0) |

### 5.2 Cấu trúc đề xuất: một đỉnh

**Ngữ pháp:** "filmic one-shot" có một **đỉnh được thiết kế**. Năm section cao gần bằng nhau hiện tại không có đỉnh.

**Động tác chữ ký:** đường đi của robot tự vẽ qua các điểm dừng trên ảnh campus thật khi người xem cuộn. Dự án đã có `JourneyRouteOverlay`; đây là thứ riêng của sản phẩm này.

**Đường cảm xúc:**
1. **Hero (yên):** video campus, tiêu đề 2 dòng, một nút chính "Đăng ký cho trường" và một link phụ.
2. **Cách hoạt động (tăng dần):** 3 bước ngắn trên một hàng; không số lớn, không thẻ đều nhau.
3. **Đỉnh (một màn ghim):** robot đi qua 3 điểm dừng. Mỗi điểm hiện đúng một khung giao diện thật của học sinh: video, bản đồ 2D, hỏi AI riêng. Khi bật giảm chuyển động, phần này thành 3 hình tĩnh xếp dọc.
4. **Cho nhà trường và nhân viên (hạ):** Digital Twin và an toàn vận hành, một ảnh thật và 3 dòng.
5. **CTA:** một câu, một nút.

**Kiểm "nheo mắt":** nheo mắt nhìn từng màn, phải thấy đúng một khối nổi nhất.

## 6. Tham khảo

| Nguồn | Rút ra cho dự án |
|---|---|
| [Linear: Behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh) | Không phải phần tử nào cũng nặng ngang nhau; sidebar lùi lại; gom hành động vào một chỗ cố định ở header; bớt icon; viền nhạt (mục 2, 3) |
| [Fuselab: Warehouse robotics fleet dashboard design](https://fuselabcreative.com/warehouse-robotics-fleet-dashboard-design/) | Màn chính chỉ 4 đến 5 tín hiệu; danh sách ngoại lệ ở trên; cảnh báo có thứ bậc; khôi phục bằng nút ngay tại chỗ; bản đồ không phải trung tâm của màn tổng quan (mục 4.2, 4.3) |
| [AMR operations: remote monitoring](https://dev.to/richard_minsoogo/amr-operations-deployment-and-mlops-ch03-remote-monitoring-en-lg1) | Chỉ báo độ tươi dữ liệu; vòng đời cảnh báo; luôn hiện ai đang điều khiển và trạng thái lệnh; tách màn thời gian thực khỏi màn phân tích (mục 4.3, 4.2) |
| [WMU: Virtual Options](https://wmich.edu/visit/virtual-tours) | Tour ảo trực tiếp do sinh viên dẫn, có hỏi đáp, kèm bản ghi xem lại: gần nhất với mô hình CampusTour (mục 4.9) |
| [UA Little Rock: new virtual campus tour (13/10/2026)](https://ualr.edu/news/2026/10/13/ua-little-rock-launches-new-virtual-campus-tour/) | Tour tự khám phá; kết thúc bằng lời mời đặt lịch tham quan trực tiếp. Gợi ý cho màn kết thúc của Học sinh |
| [design-critique skill](https://github.com/anthropics/knowledge-work-plugins/blob/main/design/skills/design-critique/SKILL.md) | Khung phê bình ở mục 1 và 4 |
| [scroll-craft](https://github.com/nateherkai/scroll-craft) | Danh sách từ chối và sàn thẩm mỹ ở mục 2 và 5 |

## 7. Kế hoạch theo giai đoạn

Các giai đoạn G không thay thế Đợt 1 đến 4 của audit. G1 gộp mục A7 và A13 của Đợt 4. Mỗi giai đoạn có thể chia nhiều PR theo khu vực.

| Giai đoạn | Nội dung | Phụ thuộc | Tiêu chí xong |
|---|---|---|---|
| **G0. Quyết định** | Chủ dự án chốt các câu ở mục 8; cập nhật `web/AGENTS.md` (màu chính, eyebrow, ngữ pháp thao tác mục 3) | Không | AGENTS khớp quyết định |
| **G1. Nền tảng primitive** (không đổi bố cục) | Token `@theme` (bước 1 và 2 của `design-tokens.md`); `buttonClass('lg')` cao thật; một kiểu `danger` và một kiểu "cảnh báo"; một `EmptyState`, một `ErrorPanel`, `LoadingPanel` cho Kỹ thuật; `Tabs` và `Segmented` cạnh `FilterChips`; `StatStrip` và `FigureCard`; `RefreshControl`; `ActionBar` dính đáy; `RowActions` (menu "⋯"); `--rep-*` và `--st-*` trỏ về token chung, nút chính Học sinh tô đầy | G0 | Ảnh trước/sau từng console; test primitive mới; verify xanh |
| **G2. Áp ngữ pháp thao tác** | Theo mục 3 và các bảng 🔴/🟡 ở mục 4, chia theo khu vực: (a) Admin và Kỹ thuật (Tài khoản, khóa robot, hàng đợi việc, bộ lọc Bản đồ); (b) Chuẩn bị Tour (`ActionBar`, vùng nguy hiểm, Đăng ký); (c) Staff vận hành (Tổng quan, Kiểm tra trước giờ chạy, Lịch, Phân tích); (d) Đại diện | G1 | Mỗi trang tối đa một nút tô đầy trong vùng nhìn; không nút nguy hiểm theo hàng; test cập nhật theo nhãn mới |
| **G3. Màn trọng tâm** | Tổng quan Staff theo bố cục mục 4.2; rail hành động và thanh tiêu đề (người vận hành, trạng thái lệnh) ở Điều hành trực tiếp; Học sinh: bình chọn nổi trên video, panel theo tỉ lệ video, bố cục máy chiếu | G2(c) | Render bằng dữ liệu thật (backend chạy) và chụp các trạng thái: chờ, đang đi, tại điểm dừng, bình chọn, mất kết nối |
| **G4. Trang công khai** | Mục 5: bỏ bộ đếm, eyebrow thừa, dòng nhắc cuộn; thay mock div và `CyclingStatus` bằng ảnh thật; render campus 3D thay minh họa clay; một màu nhấn; một đỉnh ghim có phiên bản giảm chuyển động; đăng nhập bỏ badge mẫu, thẻ nền đặc | G0 (màu, tên); cần ảnh chụp thật từ một buổi chạy | Kiểm "nheo mắt"; 375/800/1440px; giảm chuyển động; Lighthouse không tụt |
| **G5. Đánh bóng** | Sidebar dịu; nền phẳng; icon một màu; chuyển động vào/nhấn; rà nhãn theo mục 3.3 | G2 | Rà toàn bộ ảnh chụp một lượt |

Ước lượng tương đối: G1 và G2 là phần lớn công sức, vì chạm nhiều file và test theo nhãn. G3 cần backend chạy để kiểm bằng mắt. G4 độc lập với console và có thể làm song song.

## 8. Cần chủ dự án quyết

1. **Màu chính console:** `#2d719e` (đang dùng trong mã) hay `#2563eb` (đang ghi trong AGENTS)? Khuyến nghị `#2d719e`.
2. **Trang công khai:** giữ teal `#0a6d80` riêng cho marketing, hay dùng chung họ màu với console?
3. **Tên thương hiệu:** CampusTour, Smart Campus Tour hay tên khác? (SMARTBUS cần bỏ.)
4. **Biểu đồ ở Tổng quan Staff:** thu gọn cuối trang, hay chuyển hẳn sang "Phân tích tương tác"?
5. **Ảnh thật cho trang công khai:** có thể chụp từ một buổi chạy thử (video robot, trang Học sinh, Digital Twin) không? G4 phụ thuộc vào việc này.
6. **Eyebrow của `PageHeader`:** viết hoa như AGENTS, hay giữ chữ thường như mã hiện tại?
