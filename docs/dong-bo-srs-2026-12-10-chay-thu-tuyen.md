# Đồng bộ Report 3 / Report 5: chạy thử tuyến bằng robot (10/12/2026)

Gửi người làm Report 3 (SRS) và Report 5 (kiểm thử). Quyết định: `docs/decisions/0098-route-test-by-real-robot-run.md`
(trưởng nhóm, 10/12/2026). Schema v1.34.

## Report 3

- **BR-31/BR-32 không đổi.** Viewer vẫn bầu điểm tiếp theo trên tuyến "Cho Viewer chọn điểm tiếp theo" như ADR-0065.
- **Quy tắc PASS mới của tuyến.** Một phiên bản tuyến đạt khi robot thật đi trọn tuyến một lần theo thứ tự mặc định
  (từ vị trí hiện tại về điểm bắt đầu S, rồi S → POI 1 → … → POI n → S, kể cả tuyến kết thúc ở POI cuối) và máy chủ đo
  mỗi lần tới điểm lệch không quá 0,7 m (cùng ngưỡng với kiểm POI). Không còn tick tay, ảnh, Staff đi cùng hay ma trận chặng;
  tuyến bình chọn cũng chỉ cần lần chạy này.
- Bỏ ghi kết quả chạy thử bằng tay: endpoint cũ trả 410 `ROUTE_TEST_MANUAL_RETIRED`; kết quả cũ vẫn đọc được và vẫn có hiệu lực.
- Điều kiện bắt đầu (409): `ROUTE_NOT_SUBMITTED`, `ROUTE_ALREADY_PASSED`, `POI_NOT_VERIFIED`, `NO_READY_ROBOT`, `NAV_OFF`,
  `ROBOT_HELD_FOR_TOUR`, `ROBOT_BUSY`.
- Tuyến mất PASS khi lưu phiên bản mới đổi thứ tự/POI/điểm bắt đầu, hoặc khi một POI của tuyến có phiên bản mới đổi tọa độ
  (cùng quy tắc làm POI về "chờ kiểm").
- Mọi chặng robot đã đi (chạy thử và Tour) được ghi làm bằng chứng cộng dồn, chỉ để xem, không chặn Tour.

## Report 5: các test tự động

Unit (`backend/tests/SmartCampus.UnitTests/RouteRobotTestRunTests.cs`):

| Test | Kiểm |
|---|---|
| `ArrivalTolerance_DefaultsTo07Metres_SharedByPoiCheckAndRouteTest_HeadingOnlyRecorded` | ngưỡng 0,7 m, góc chỉ ghi |
| `LegPlan_StartsWithTheApproachToS_VisitsEveryStopInDefaultOrder_AndReturnsToS` | dãy chặng, chặng tiếp cận |
| `Start_RefusesWithEach409Code_ThenQueuesTheApproachGoTo` | từng mã 409 (kể cả `POI_NOT_VERIFIED`), lệnh ROUTE_TEST đầu tiên |
| `Run_ArrivesLegByLeg_ThenWritesTheRoutePassAsRobotRun` | chuyển trạng thái, PASS `ROBOT_RUN` |
| `DeviationAtAMiddleLeg_FailsTheRun_EarlierLegsStayArrived_AndNoPassIsWritten` | lệch ở chặng giữa |
| `DeviationOnTheApproach_FailsTheRun_RobotDidNotReachS` | lệch ở chặng tiếp cận |
| `FailedMapMismatchAndTimeout_EndTheRun` | FAILED, MAP_MISMATCH, quá giờ + Cancel |
| `Cancel_StopsAnOpenRun_WithACancelByTarget_AndRefusesAClosedOne` | huỷ lượt chạy |
| `ARobotRunPass_IsThePassOfAVotingRoute_WhileAnOldManualRunStillNeedsItsLegs` | PASS robot cho tuyến bình chọn |
| `ANewRevision_OrAPoiThatMoved_IsNotPass` | phiên bản mới / POI đổi tọa độ |
| `ATourGoToThatArrives_IsLegEvidence_CountedPerRevisionLeg` | bằng chứng cộng dồn từ Tour |

SQL (`backend/tests/SmartCampus.IntegrationTests/RouteRobotTestRunSqlTests.cs`, SQL Server thật):

| Test | Kiểm |
|---|---|
| `TheManualRecordEndpoint_IsGone_AndWritesNothing` | 410 (không cần SQL) |
| `ARobotRun_DrivesEveryLegInDefaultOrder_WritesTheRoutePass_AndATourCanBeCreatedOnIt` | poll/kết quả từng chặng → PASS → tạo Tour |
| `ALegThatDeviates_FailsTheRun_KeepsTheEarlierLegs_AndWritesNoPass` | một chặng lệch → FAIL |
| `ATourGoToThatArrives_WritesLegEvidence_AndTheRevisionCountsIt` | GoTo TOUR tới nơi → `RobotLegEvidence` |

Luồng HTTP đầy đủ: `BusinessFlowIntegrationTests.VersionedMapPoiRouteChain_RecordsSimulatedEvidence_AndSchedulesATour`
(410 cho endpoint cũ, rồi robot giả lập chạy thử tuyến qua `/api/fleet/commands/v1`).

Các test dùng robot giả lập, không phải lần chạy trên robot thật; cần một lần chạy thật trước khi nghiệm thu.
