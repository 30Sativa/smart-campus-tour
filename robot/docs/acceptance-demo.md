# Nghiệm thu phiên bản demo trên robot thật (ứng viên 30/11/2026)

Một quy trình cho cả hệ thống: phần cứng PCB V2, firmware, định vị, camera, sonar, rồi tour có fleet và Quest.

Mỗi bước dùng lại bag và log của bước trước. Phần đã kiểm đủ trong sim thì không lặp lại trên xe; xem mục
"Đã kiểm trong sim". Kết quả sim nằm ở `depth-camera.md` mục 6.7 và `sonar-perception.md` mục 6.4.

## Phiên bản

| Thành phần | Giá trị |
|---|---|
| Code | nhánh `integration/claude/demo-candidate` (commit ghi trong báo cáo nghiệm thu) |
| Runtime | overlay **và** launcher `robot` stage từ **cùng một commit** (`runtime-deploy.md`). Launcher hiện tại (tools-4a0c8e50) không có `--sonar` |
| Profile thử | `SCT_OVERLAY`=runtime mới, `NAV2_PARAMS=nav2_params_v3.yaml`, `ENABLE_CAMERA=true`, `SONAR_MODE` để trống (= `off`), `CAMERA_YAW` để trống (= 0.144) |
| Nav2 | V3 (`nav2-baseline-v3.md`): V2 cộng hai chốt huỷ goal mồ côi và `server_timeout` 200 ms. Sim đều chạy V3; robot tới nay chạy V2 |
| Sonar | cùng runtime: `robot nav --sonar off\|shadow\|enforce`. Mặc định `off`. `enforce` cần đồng ý riêng |
| Firmware | bản khớp bản đồ chân của board (bước H2); chỉ nạp khi cần, cần đồng ý |

**Rollback:**
- Profile cũ: `runtime.env.bak-*`. Runtime đang chạy là `041e6c3235`; `987494ef26` là bản trước PCB V2.
- Firmware: nạp lại ảnh `sao_luu.bat` (`robot/firmware/stm32/motor_controller/docs/FLASHING.md`).
- Trong mọi bước có navigation: `robot nav --no-camera`.

## Nguyên tắc

- **Đổi một thứ mỗi bước:** bước H chạy trên runtime hiện tại; deploy chỉ sau khi H đạt.
- Có người cầm E-stop. Tốc độ 0.20 m/s.
- Không build, không chạy sim trên MiniPC trong buổi thử. Load nên dưới 8 trước mỗi lượt.
- Mọi lượt có chuyển động đều ghi bag: `DEPTH=1 robot/tools/ops/record_session.sh start <thư mục mới>`
  (DEPTH chỉ ở bước P0–P1; bước P2 ghi không có DEPTH). Bag luôn có 4 sonar thô, `cmd_vel_ctrl`, plan và
  trạng thái goal, để sonar được phân tích offline.
- Bước nào không đạt thì dừng, gửi bag và log. Không thử lại cho tới khi đã phân tích.

## H. Phần cứng PCB V2 (runtime hiện tại, không deploy)

Chi tiết từng thao tác: `~/amr_logs/tools_hw/QUY_TRINH_PCB2.md`.

| # | Việc | Đạt |
|---|---|---|
| H1 | NRST rồi `robot manual`: đầu quay tự HOME | PAN và TILT đều quay về giữa |
| H2 | `sao_luu.bat` (chỉ đọc), rồi `identify_fw.py` trên file chép ra | Biết firmware dùng bản đồ chân nào. Lưu ảnh rollback |
| H3 | Kê bánh, teleop `i` / `j` / `l`, chạy `bench_direction.py` | `i`: hai bánh tới. `j`: bánh phải tới, bánh trái lùi |
| H4 | Trên sàn, `j` quay khoảng 45° | Nhìn từ trên thấy quay trái, và `imu` > 0 |

H3 hoặc H4 không đạt thì sửa chiều quay (đổi kênh trái/phải, invert trả về `true`) rồi làm lại H3–H4.
Firmware chỉ nạp nếu H2 cho thấy cần, và cần đồng ý.

## L. Định vị và Nav2 V3, LiDAR-only (runtime mới, `--no-camera`)

1. Deploy (cần đồng ý). `robot status` sạch.
2. `run_route.sh` START → POI_01 → START, 2 lượt (`nav2-baseline-v3.md` mục 5).

**Đạt:**
- Cả hai lượt hoàn tất, không tệ hơn 165 s và 0 recovery.
- Log không có `Timed out while waiting` hay `Failed to make progress`.
- AMCL không nhảy quá 0.3 m khi xoay tại chỗ (đã gặp 26/11).

Bag của bước này cũng là dữ liệu sonar đầu tiên để phân tích offline.

## P0. Camera đứng yên (`robot nav`, camera mode, không goal, ~20 phút)

Bước 1a–1g của `depth-camera.md` mục 7, cộng hai việc:
- **Lắp camera:** `mount_check.py` trên 45 s đầu, cho ra lệch góc yaw. Log 30 s của bộ lọc cho độ khớp
  camera–LiDAR.
- **Mất camera:** rút USB 10 s rồi cắm lại; `kill` node `depth_lidar_filter` một lần.

**Đạt:**
- Lệch yaw < 2° (dung sai sim khoảng 4°; 8.25° đã chạm trong sim). Độ khớp ≥ 90 % lúc đứng yên nhìn tường.
- Cloud cũ ≤ 150 ms khi xử lý. Sàn trống 2 phút không có ô depth.
- Rút USB: log `camera blind ... speed limited to 50 %` trong ≤ 2 s, rồi `camera sees again` sau khi cắm
  lại. Kill: node tự lên lại sau 2 s.
- Tầm gần nhất thật của Astra (bài 1g) được ghi lại.

## P1. Có goal: vật thấp, khe hẹp, người (camera mode, sonar `off`)

T1–T4 của `depth-camera.md` mục 7 (bước 2; T4 là khe cửa có tấm xốp nhô 0.10 m và 0.15 m), rồi các bài
người. Mỗi bài 2 lần.

| Bài | Đạt |
|---|---|
| T1 hộp giữa hành lang rộng | Đi vòng, không chạm, SUCCEEDED, không recovery |
| T2 lối hẹp, dọn hộp sau 10–20 s | Dừng, không nhích. Dọn hộp thì tự đi tiếp |
| T3 như T2, để nguyên hộp | Không chạm, ABORTED sau khoảng 35–40 s |
| T4 khe cửa có tấm xốp | Không chạm tấm xốp: đi qua, hoặc dừng trước khe |
| N1 một người đứng chắn giữa đường | **Robot dừng cách mũi giày ≥ 0.40 m** (đo bằng thước, và trên bag). Người bước đi thì robot tự đi tiếp trong ≤ 10 s |
| N2 người cắt ngang cách mũi khoảng 1 m; N3 người đi chậm phía trước | Không chạm, khoảng cách ≥ 0.25 m |
| N4 hai, ba người đi ngược chiều dọc hành lang | Không chạm, không kẹt quá 10 s |
| N5 che ống kính camera 5 s khi robot đang đi | Tốc độ giảm còn ~0.10 m/s trong ≤ 1.5 s, trở lại sau khi bỏ tay |

Đo bằng `stop_check.py` và `sonar_shadow_report.py` trên bag. Bag từ lượt N1–N5 được phát lại offline cho
sonar v2 (bước S1).

**Không thử trên xe:**
- vật xuất hiện gần hơn 0.8 m;
- tấm mỏng 4 cm trước tường;
- vật sát hông xe khi quay tại chỗ.

Sim đã cho thấy các giới hạn này.

## P2. Tour có fleet và Quest (camera mode, sonar `off`), 2 lượt

Như phiên `runs/20261126_141743_B_fleet_tour`.

**Đạt:**
- Hoàn tất.
- Mỗi lượt tối đa 1 lần dừng ngắn do depth. Không có `camera blind` khi camera vẫn bình thường.
- CPU tổng không cao hơn 26/11 (59 %, p95 73 %) quá 5 điểm. Load ≤ 8.
- Tuổi scan p95 ≤ 100 ms.

## S. Sonar (không tốn giờ chạy xe cho tới S2)

| # | Việc | Đạt |
|---|---|---|
| S1 | Phát lại offline mọi bag L–P2 qua guard v2 (`~/amr_logs/tools_camera/sonar_replay.py`) | 0 đợt giảm tốc kéo dài ngoài các lần có vật thật gần góc xe |
| S2 | Một tour `robot nav --sonar shadow` (cần đồng ý) | CPU thêm ≤ 25 % một nhân, `sonar_shadow_report.py`: 0 phanh oan kéo dài |
| S3 | Tấm xốp ở góc trong một khúc cua, shadow | Báo cáo cho thấy guard *sẽ* dừng trước khi chạm |
| S4 | `enforce`: chỉ sau S1–S3 và ít nhất 3 tour thật, với đồng ý riêng | — |

## Đã kiểm trong sim, không lặp lại trên xe

- Ma trận camera:
  - 17 kịch bản × 3 seed, thêm seed 4–5 cho ca khó, thêm tránh vật;
  - khi máy bận;
  - hộp xuất hiện muộn;
  - stop_sim;
  - camera mù và ngừng gửi.
- Sonar:
  - quay tại chỗ;
  - hai phía khúc cua;
  - vật cạnh đường;
  - nhiễu, im lặng, huỷ goal;
  - 4 bag thật phát lại.
- Hình học sonar (`test_sonar_memory.py`), bộ lọc depth và chế độ suy giảm (`test_depth_scan.py`).
