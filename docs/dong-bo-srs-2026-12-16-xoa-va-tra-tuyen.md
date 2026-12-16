# Đồng bộ Report 3 / Report 5: xóa tuyến/POI chưa dùng và trả tuyến về Staff (16/12/2026)

Gửi người làm Report 3 (SRS) và Report 5 (kiểm thử). Quyết định: `docs/decisions/0102-route-poi-delete-and-route-return.md`.
Schema v1.39. Số hiệu BR/FR mới để người giữ Report 3 đánh tiếp theo dãy hiện có; tên và nội dung như dưới.

## Report 3

### BR mới

- **BR "Delete route/POI only without Tours; otherwise retire".** Một tuyến chỉ xóa được khi không có Tour nào, ở bất kỳ
  trạng thái nào (kể cả CANCELLED, COMPLETED), dùng tuyến hoặc một phiên bản của nó; một POI chỉ xóa được khi không phiên
  bản nào của nó nằm trong tuyến nào, kể cả tuyến đã ngừng sử dụng. Ngược lại chỉ ngừng sử dụng được (cùng khuôn luật
  xóa/ngừng của khu vực bản đồ). Tuyến đã chạy thử đạt mà chưa có Tour vẫn xóa được. Xóa là xóa hẳn: phiên bản, điểm dừng,
  kết quả chạy thử, lượt chạy robot, chặng và bằng chứng chặng của tuyến; phiên bản, lần kiểm bằng robot, kết quả kiểm
  chứng và thuyết minh của POI. Không xóa Tour.
- **BR "Technical Staff returns a submitted route with reason".** Kỹ thuật viên trả một phiên bản tuyến đang chờ chạy
  thử (đã gửi, chưa đạt, không có lượt chạy đang mở) về Staff, lý do bắt buộc, ít nhất 10 ký tự. Phiên bản bị trả không
  chạy thử và không tạo Tour được; Staff sửa tuyến thành phiên bản mới rồi gửi lại. Tuyến đã đạt không trả lại được (dùng
  ngừng sử dụng hoặc xóa). Không có "từ chối vĩnh viễn".

### Use case

- **UC-CFG-03 (Quản lý tuyến):** thêm luồng phụ "Xóa tuyến": Staff mở tuyến, nút "Xóa tuyến" chỉ hiện khi tuyến chưa có
  Tour; xác nhận bằng gõ đúng tên; hệ thống kiểm lại và xóa. Khi đã có Tour: không có nút, hiện "Đã dùng trong Tour <tên>,
  chỉ ngừng sử dụng được" (tối đa 3 tên và "và N Tour khác"). Luồng phụ "Sửa và gửi lại": tuyến ở trạng thái "Bị trả
  lại" hiện lý do và nút "Sửa và gửi lại" mở form sửa; lưu tạo phiên bản mới, gửi chạy thử như luồng chính.
- **UC-CFG-03 / chạy thử tuyến (Kỹ thuật):** thêm luồng phụ "Trả lại Staff" cạnh "Chạy thử tuyến": nhập lý do (≥ 10 ký
  tự), xác nhận; tuyến chuyển "Bị trả lại · chờ Staff", nút chạy thử mờ. Ngoại lệ: tuyến đã đạt, đang có lượt chạy mở,
  đã bị trả lại, không phải phiên bản mới nhất.
- **UC-CFG-01 (Quản lý POI):** thêm luồng phụ "Xóa POI": nút chỉ hiện khi POI chưa nằm trong tuyến nào; gõ đúng tên để
  xác nhận. Khi đã nằm trong tuyến: hiện "Đã dùng trong tuyến <tên>, chỉ ngừng sử dụng được". Nút "Xóa điểm" (ẩn khỏi
  danh sách) cũ được thay bằng "Xóa POI".

### FR

- FR xóa tuyến: `DELETE /api/technical/routes/{routeId}`; 409 `ROUTE_HAS_TOURS` kèm tên Tour (tối đa 3) và số còn lại.
- FR xóa POI: `DELETE /api/staff/poi-proposals/{id}`; 409 `POI_IN_ROUTE` kèm tên tuyến.
- FR trả tuyến: `POST /api/technical/route-revisions/{id}/return { reason }`; 409 `ROUTE_ALREADY_PASSED`,
  `ROUTE_TEST_RUN_OPEN`, `ROUTE_RETURNED`, `ROUTE_NOT_SUBMITTED`, `STALE_ROUTE_REVISION`; 400 khi lý do dưới 10 ký tự.
- FR hiển thị: tuyến và POI trả `canDelete` + `deleteBlockedBy`; tuyến bị trả trả `returnReason`, `returnedBy`.
- Mọi thao tác ghi audit: `ROUTE_DELETED`, `POI_PROPOSAL_DELETED`, `ROUTE_REVISION_RETURNED`.

### Trạng thái phiên bản tuyến

Thêm `RETURNED` (Bị trả lại · chờ Staff): Chưa gửi → Chờ chạy thử → (Trả lại Staff) → RETURNED. RETURNED là trạng thái
cuối của phiên bản đó; tuyến đi tiếp bằng phiên bản mới (Chưa gửi → Chờ chạy thử → Đạt/Không đạt). Từ Đạt không sang
RETURNED.

## Report 5: test case

SQL Server thật (`backend/tests/SmartCampus.IntegrationTests/RouteDeleteAndReturnSqlTests.cs`):

| TC | Test | Kiểm |
|---|---|---|
| Xóa tuyến đạt chưa có Tour | `APassedRouteWithNoTour_IsDeleted_WithItsRevisionsRunsLegsAndEvidence` | robot chạy đạt, xóa; RouteRevisions, RouteTestRuns, RouteRobotTestRuns/Legs, RobotLegEvidence mất; audit có tên và số phiên bản |
| Tuyến có Tour đã hủy | `ARouteWhoseOnlyTourWasCancelled_IsNotDeleted` | 409 `ROUTE_HAS_TOURS`, tên Tour trong blockers; `canDelete = false` |
| POI trong tuyến đã ngừng | `APoiInARetiredRoute_IsNotDeleted_AndAPoiInNoRoute_IsDeletedWithItsHistory` | 409 `POI_IN_ROUTE` với tên tuyến; POI chưa dùng xóa được cùng kiểm chứng, thuyết minh |
| Trả lại khi đang chạy; chạy sau khi trả; gửi lại chạy được | `AReturn_IsRefusedWhileARunIsOpen_ThenBlocksTheRun_AndANewRevisionRunsAgain` | 409 `ROUTE_TEST_RUN_OPEN`; sau trả 409 `ROUTE_RETURNED` khi chạy; phiên bản mới gửi lại chạy được; lịch sử giữ RETURNED |
| Trả lại tuyến đạt | `APassedRoute_IsNotReturned` | 409 `ROUTE_ALREADY_PASSED`, không ghi dòng trả lại |
| Lý do ≥ 10 ký tự | `AReturnReason_NeedsTenCharacters` | validator |

Web (Vitest):

| TC | File | Kiểm |
|---|---|---|
| Nút Xóa theo canDelete, gõ đúng tên | `web/src/features/administration/routes/route-delete-return.test.tsx`, `web/src/routes/staff/manage/staff-preparation-ui.test.tsx` | nút chỉ hiện khi `canDelete`; nút xác nhận tắt tới khi gõ đúng tên; dòng "Đã dùng trong Tour/tuyến …" |
| Popup lý do bắt buộc | `web/src/features/technical/RouteRobotTestPanel.test.tsx` | xác nhận tắt dưới 10 ký tự, gửi đúng một POST với lý do |
| Nhãn Bị trả lại ở hai vai | `route-delete-return.test.tsx`, `RouteRobotTestPanel.test.tsx` | Staff: "Bị trả lại" + lý do + "Sửa và gửi lại"; Kỹ thuật: tab "Bị trả lại", "Bị trả lại · chờ Staff", nút chạy thử mờ |

Các test dùng robot giả lập; cần một lần thử trên robot thật trước khi nghiệm thu.
