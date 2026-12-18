# Đồng bộ Report 3 / Report 5: chạy thử tuyến đi tiếp khi một chặng lỗi nhẹ (18/12/2026)

Gửi người giữ Report 3 (SRS) và Report 5 (kiểm thử). Quyết định: mục 7 của
`docs/decisions/0098-route-test-by-real-robot-run.md` (luật chốt 18/12/2026). Schema v1.41.

Luật đã chốt 18/12:

- Một chặng lỗi **nhẹ** thì chặng đó FAIL, robot đi tiếp chặng sau từ chỗ đang đứng.
- Lỗi **nặng** thì dừng cả lần chạy.
- Tuyến chỉ PASS khi **một** lần chạy đi đủ mọi chặng và không chặng nào FAIL; có ≥1 chặng FAIL thì lần chạy `Failed`,
  tuyến chưa đạt, chạy lại không giới hạn. Không gộp hai lần chạy thành một PASS.
- Trạng thái kiểm của POI giữ nguyên khi tuyến chưa đạt; ngưỡng 0,7 m không đổi.

## Report 3

### BR-55 (viết lại): lần chạy thử đi hết tuyến và gom lỗi

> Khi chạy thử tuyến, robot đi lần lượt mọi chặng theo thứ tự mặc định. Một chặng mà robot báo đã tới nhưng lệch quá
> ngưỡng (0,7 m), hoặc robot báo không tới được vì Nav2 không lập/đi được đường, là **lỗi nhẹ**: chặng đó ghi FAIL (lệch
> bao nhiêu, hoặc mã lỗi của robot) và robot đi tiếp chặng sau từ chỗ đang đứng, đích của chặng sau giữ nguyên. Hết tuyến,
> lần chạy `Passed` (và tuyến PASS) chỉ khi mọi chặng `Arrived`; có ít nhất một chặng FAIL thì lần chạy `Failed`, kèm danh
> sách điểm lỗi (tên điểm, lý do, độ lệch, điểm robot đi tới từ đó). Tuyến chỉ đạt bằng một lần chạy sạch; chạy lại không
> giới hạn số lần. Tuyến chưa đạt không đổi trạng thái kiểm của POI.

### BR-56 (viết lại): lỗi nặng dừng lần chạy

> Lần chạy thử dừng ngay, trạng thái `Aborted` kèm lý do, khi: hết thời gian chờ kết quả chặng (`TIMEOUT`); mất kết nối
> với robot, tức robot không hỏi lệnh quá 30 giây hoặc đổi luồng lệnh (`DISCONNECTED`); Technical Staff bấm Hủy
> (`CANCELLED`); robot báo dừng khẩn cấp hoặc lỗi an toàn (`ESTOP`). Chặng đang đi ghi FAIL với lý do đó, các chặng sau
> giữ "Chưa đi"; lần chạy không có kết quả "N điểm lỗi" vì chưa đi hết tuyến.

### FR (hợp đồng API)

- `GET /api/technical/route-revisions/{id}/test-runs` và `GET /api/technical/route-test-runs/{runId}`: mỗi lần chạy trả
  thêm `abortReason` (`TIMEOUT | DISCONNECTED | CANCELLED | ESTOP | null`) và `failedStops`
  `[{ legIndex, poiRevisionId, proposalId, poiName, fromPoiName, reason, offsetM }]`; mỗi chặng trả thêm `failureCode`
  (`DEVIATED`, mã Nav2 của robot, hoặc lý do dừng). `status` có thêm `Aborted`; `Cancelled`/`TimedOut` chỉ còn ở lần chạy cũ.
- `POST /api/technical/route-test-runs/{runId}/cancel` kết thúc lần chạy `Aborted` với `abortReason = CANCELLED`.
- Mỗi lần đổi chặng máy chủ đẩy `RouteTestRunUpdated` qua `TechnicalStaffHub`.

### Use case (Technical Staff, trang chạy thử tuyến)

- Dãy điểm hiện ✓ (đã tới) / ✕ (lệch "lệch · 0,90 m" hoặc "không tới được") / Đang đi / Chưa đi, và vẫn theo robot sau ✕.
- Lần chạy `Failed`: khối "Tuyến chưa đạt · N điểm lỗi", mỗi điểm có tên (liên kết sang trang POI), lý do, độ lệch,
  "từ <điểm trước>", gợi ý "Kiểm lại POI <B> theo hướng <A> → <B>", và nút "Chạy lại".
- Lần chạy `Aborted`: "Đã dừng: quá giờ / mất kết nối / đã hủy / e-stop" và nút "Chạy lại".
- Lịch sử: Đạt / Không đạt (N điểm lỗi) / Đã dừng (lý do).

## Report 5: test case cho 5 nhánh

| # | Nhánh | Đầu vào | Kỳ vọng | Test tự động |
|---|---|---|---|---|
| TC-RT-01 | Lệch quá ngưỡng (nhẹ) | chặng 2 `ARRIVED` lệch 0,9 m | chặng 2 `Deviated` (`DEVIATED`, ghi `RobotLegEvidence` Within=false); chặng 3–4 vẫn chạy; lần chạy `Failed`, `failedStops` 1 mục | unit `LegTwoDeviated_LegsThreeAndFourStillRun_TheRunFails_WithOneFailedStop`; SQL `ALegThatDeviates_TheRobotDrivesOn…` |
| TC-RT-02 | Nav2 không tới được (nhẹ) | chặng 2 `FAILED` `NAV2_ABORTED` | chặng 2 `Failed` có `failureCode`; chặng 3–4 vẫn chạy; lần chạy `Failed`, 1 điểm lỗi | unit `LegTwoFailedByNav2_…`; SQL `ANav2Failure_…` |
| TC-RT-03 | Quá giờ / mất kết nối (nặng) | chặng 2 quá `LegResultTimeout`; hoặc robot im 30 s / đổi luồng | lần chạy `Aborted` `TIMEOUT`/`DISCONNECTED`, GoTo đang mở được `Cancel`, chặng 3–4 `Pending` | unit `LegTwoTimedOut_AbortsTheRun_LaterLegsStayPending_AndCancelsTheGoTo`, `ASilentRobotOrANewStream_AbortsTheRun_Disconnected`; SQL `ALegPastItsTime_AbortsTheRun…` |
| TC-RT-04 | E-stop (nặng) | `FAILED`/`REJECTED` mã e-stop/an toàn | lần chạy `Aborted` `ESTOP`, kể cả khi trước đó đã có lỗi nhẹ | unit `EStop_AbortsTheRun_WithReasonEStop_AfterEarlierLightErrors`; SQL `AnEStop_AbortsTheRun_WithReasonEStop` |
| TC-RT-05 | Đi sạch | mọi chặng `ARRIVED` trong ngưỡng | lần chạy `Passed`, tuyến PASS (`RouteTestRuns` `ROBOT_RUN`) | unit `Run_ArrivesLegByLeg_ThenWritesTheRoutePassAsRobotRun`; SQL `ARobotRun_DrivesEveryLegInDefaultOrder_…` |

Thêm: Hủy → `Aborted` `CANCELLED` (`Cancel_AbortsAnOpenRun_WithACancelByTarget_AndRefusesAClosedOne`); lệch ở chặng tiếp cận
là lỗi nhẹ (`DeviationOnTheApproach_IsALightError_TheRunGoesOnAndFails`); sai bản đồ vẫn kết thúc `Failed` ngay
(`MapMismatch_StillEndsTheRunFailedAtOnce`).

Web (`web/src/features/technical/RouteRobotTestPanel.test.tsx`, nhóm "a light error fails its point and the robot drives
on"): ✕ giữa dãy và chặng sau vẫn "Đang đi"; khối điểm lỗi với liên kết POI, "từ", gợi ý và "Chạy lại"; lần chạy `Aborted`
với từng lý do.

Kiểm thử tay bắt buộc (READY FOR HARDWARE TEST): tuyến 3 POI, dời POI 2 lệch 1 m, chạy thử → ✕ ở POI 2, robot vẫn đi POI 3
rồi về S, kết quả "Tuyến chưa đạt · 1 điểm lỗi".
