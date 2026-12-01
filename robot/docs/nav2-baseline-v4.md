# Nav2 Baseline V4: chờ đường rồi tự đi tiếp, khởi động và dừng êm hơn (2026-12-01)

**Mức:** development baseline, opt-in qua profile `NAV2_PARAMS=nav2_params_v4.yaml`.
- Mặc định của launcher vẫn là V2.
- **Chưa kiểm trên robot thật.** Mục 5 là cách nghiệm thu.
- V3 giữ nguyên và bị khoá bằng hash (`nav2-baseline-v3.md`), dùng để đối chứng và rollback.

## 1. Định nghĩa

| Thành phần | V3 | **V4** |
|---|---|---|
| File | `robot_control/config/nav2_params_v3.yaml` | `robot_control/config/nav2_params_v4.yaml` |
| `controller_server.failure_tolerance` | 0.3 s | **5.0 s** |
| `velocity_smoother.max_accel` (thẳng) | 0.50 m/s² | **0.35 m/s²** |
| `velocity_smoother.max_decel` (góc) | −1.20 rad/s² | **−0.80 rad/s²** |
| `velocity_smoother.max_decel` (thẳng) | −0.50 m/s² | −0.50 m/s² (giữ: quãng phanh không dài thêm) |
| `planner_server.GridBased.tolerance` | 0.25 m | **0.50 m** |
| Cây BT | `navigate_*_v3.xml` | giống V3 |
| Mọi tham số khác | — | **giống hệt V3** (test kiểm từng khoá) |

Đi kèm, ngoài file tham số Nav2 (áp cho mọi chế độ, cả lái tay):

| Thành phần | Trước | **Nay** |
|---|---|---|
| `mode_manager` `output_rate_hz` (`robot_control/config/mode_manager.yaml`) | 20 Hz | **50 Hz** |
| `stm32_bridge` `send_rate_hz` (mặc định trong `stm32_bridge.launch.py`) | 20 Hz | **50 Hz** |

`velocity_smoother` vẫn 20 Hz. Test kiểm hai timer phía sau chạy ít nhất gấp đôi nó.

## 2. Lỗi gốc (đo trên robot 30/11/2026)

Nguồn: bag `runs/20261130_180735_real_test` và log `runs/20261130_180812_nav`, runtime `987494ef26`, Nav2 V2.
18 goal: 12 đạt, 6 ABORTED. Không có goal nào CANCELED.

**Hành vi:**
- 5/6 ABORTED đi cùng một đường:
  1. RPP báo "collision ahead" (người đứng ở POI hoặc cắt ngang, có lần là vết cũ của camera bản cũ);
  2. sau 0.3 s controller bỏ cuộc (patience);
  3. BT vào recovery: xoá costmap, Wait 5 s, lặp 4 lần;
  4. ABORTED sau 30–83 s, có lần chỉ cách POI 0.3 m.
- Robot đứng yên suốt lúc đó, không thử lại đường nào trong 5 s mỗi lần Wait.

**Chuyển động:** chuỗi lệnh có ba timer 20 Hz nối nhau, không đồng bộ:

```
RPP 10 Hz → velocity_smoother 20 Hz → mode_manager 20 Hz → stm32_bridge 20 Hz → firmware (đặt tần số STEP ngay)
```

| Tầng | Bước v lớn nhất | Gia tốc p95/max (m/s²) | Jerk p95/max (m/s³) |
|---|---|---|---|
| smoother | 25 mm/s | 0.14 / 0.54 | 2.5 / 10 |
| mode_manager | **50 mm/s** | 0.13 / **1.1** | 3.8 / **25** |
| bánh (encoder) | 38 mm/s | 0.31 / 0.77 | 7.6 / 14 |

- Timer cùng tần số trôi so với smoother. Có lúc nó bỏ một bước rồi gửi bước gấp đôi.
- Bánh bám lệnh sát (sai 2–4 mm/s, trễ khoảng 100 ms). Giật là do lệnh, không do motor hay driver.

## 3. Vì sao chọn cách này

- **`failure_tolerance` 5 s:**
  - Trong lúc chờ, controller vẫn tính và gửi lệnh 0.
  - BT vẫn replan 1 Hz. Hễ đường trống, hoặc planner tìm được đường vòng, robot đi tiếp ngay mà không qua recovery.
  - Chỉ khi bị chặn liên tục 5 s mới vào recovery.
  - Bị chặn mãi thì mới ABORTED. Thời gian tuỳ trường hợp:
    - planner vẫn thấy đường nhưng RPP bị chặn: 106 s (V3: 36 s);
    - POI bị người chiếm: 150 s (V3: 77 s);
    - vật chắn kín đường nên planner hết đường: vẫn khoảng 33 s như V3, vì planner hỏng không qua `failure_tolerance`.
  - Robot không tự bỏ POI, và lý do vẫn là ABORTED.
  - Thời gian này = 7 lượt × (2 × 5 s + recovery). Muốn ngắn hơn thì giảm `number_of_retries` của cây BT. Đó là thay đổi riêng, cần quyết định nghiệp vụ.
- **Timer 50 Hz:**
  - Mỗi bước 20 Hz của smoother được gửi đi trong ≤ 20 ms. Không còn bỏ bước rồi nhảy đôi.
  - Trễ trung bình giảm khoảng 30 ms, nên phản ứng dừng và E-stop nhanh hơn, không chậm đi.
  - Không đổi code, firmware hay giao thức: firmware nhận CMD bất kỳ lúc nào, watchdog 300 ms, FB vẫn 50 Hz.
- **Smoother giữ 20 Hz:** smoother 50 Hz cùng timer 50 Hz lại trôi như cũ. Sim có bước nhảy 4 lần bước 7 mm/s.
- **Tăng tốc 0.35:** bước lệnh còn 17.5 mm/s mỗi 50 ms. Giảm tốc thẳng giữ −0.5, nên quãng phanh không dài thêm.
- **Giảm tốc góc −0.8:** dừng quay êm hơn. Từ 0.45 rad/s robot quay thêm khoảng 2.4° (góc xe quét thêm khoảng 2 cm).
- **Tolerance planner 0.5:**
  - Người đứng ngay trên POI làm ô goal không tới được. Với 0.25, planner bỏ cuộc lúc robot còn cách khoảng 2 m và robot đứng chờ ở đó.
  - Với 0.5, robot tiến tới cách người khoảng 0.55 m rồi chờ. Người đi thì về đích ngay. Người đứng mãi thì ABORTED.
  - Cái giá: controller xét tới đích theo điểm cuối của đường. Một POI đặt lọt vào vật cản nay tính là tới khi cách nó ≤ 0.5 m (trước là 0.25 m).

**Đã thử, không chọn** (sim, `~/amr_logs/nav2_bench/motion`, `motion2`):
- **Cây BT "giữ đường tới khi hết hạn, bị chặn hoặc goal đổi"** (`IsPathValid` + `PathExpiringTimer`, có và không có `SmoothPath`):
  - Mục đích: tránh hai tuyến thay nhau mỗi lần replan. Ngày 30/11, robot đã xoay −301° trong 14 s vì chuyện đó.
  - Ở camera mode nó **kẹt**: person_close và low_cross ABORTED.
  - Lý do: robot giữ đường cũ tới khi bị chặn sát mũi. Vết gần camera được giữ có chủ đích (`depth-camera.md`), nên không thoát ra được. V3 replan mỗi giây nên vòng qua từ sớm.
  - `SmoothPath` còn làm cắt góc sát vật thấp hơn 4 cm.
- **Giới hạn jerk:** Nav2 Humble không có. Muốn có phải viết node mới, hoặc nội suy trong firmware (cần nạp). Chỉ cân nhắc nếu sau V4 encoder vẫn cho thấy giật.

## 4. Kiểm thử offline

| Kiểm thử | Kết quả |
|---|---|
| `robot_control/test/test_nav2_baseline_v4_contract.py` | Hash V4; V4 khác V3 đúng 4 khoá; giảm tốc thẳng giữ −0.5; hai cây BT là của V3; mode_manager và bridge ≥ 2 × tần số smoother |
| Sim vòng 3 (`~/amr_logs/nav2_bench/motion3`, `cmp_all.txt`) | Bảng dưới |

**Sim vòng 3:**
- Cấu hình:
  - mode_manager thật trong vòng lặp;
  - mô hình timer bridge (`NAVSIM_BRIDGE_HZ`): sau bridge trễ 0.075 s. Đây là giả định suy từ 0.1 s đo được trên xe.
- Ba nhánh, đều ở camera mode, mỗi nhánh 14 kịch bản × 3 seed:
  - **B3** = robot hôm nay: V3, timer 20/20 Hz;
  - **K** = chỉ chuỗi lệnh: 50/50 Hz, tăng tốc 0.35, giảm tốc góc −0.8;
  - **C** = V4 cùng chuỗi lệnh 50 Hz.
- 39 lượt mỗi nhánh, không tính goal_blocked_long: bài đó ABORTED có chủ đích ở cả ba nhánh.

| | B3 | K | C (V4) |
|---|---|---|---|
| Đạt | 37/39 | 39/39 | 38/39 |
| Lượt có bước lệnh ≥ 50 mm/s | 37/39 | 18/39 | 17/39 |
| Gia tốc thẳng lớn nhất, trung vị / max (m/s²) | 0.61 / 0.80 | 0.50 / 0.75 | 0.50 / 0.70 |
| Jerk p95 khi đổi tốc, trung vị (m/s³) | 3.2 | 2.6 | 2.5 |
| Quãng phanh lớn nhất sau lệnh dừng của RPP | 0.088 m | 0.066 m | 0.067 m |
| Tổng thời gian đứng giữa đường | 215 s | 212 s | **172 s** |
| Tổng góc xoay tại chỗ | 592° | 589° | 587° |
| Người đứng trên POI 20 s rồi đi | 85 s, chờ cách 1.9 m | 85 s, chờ cách 1.9 m | **75 s**, chờ cách 0.54 m |
| Người đứng trên POI mãi | ABORTED 77 s, cách 2 m | ABORTED 77 s | ABORTED **150 s**, cách 0.55 m |

- Thời gian về đích, khoảng hở với người, vật thấp, cửa và tường không đổi giữa ba nhánh.
- **Ca hỏng:**
  - B3: low_cross s2 và low_late_removed s1;
  - C: low_cross s3.
  - Cả ba cùng một cơ chế. Vết vật thấp nằm trong dải 0.60–0.74 m trước camera, nơi Nav2 không có tia xoá (`depth-camera.md`). Không phải do V4: ở C lỗi chỉ kéo dài tới ABORTED, 106 s thay vì 36 s.
- **Còn lại bước 50 mm/s:** chính timer 20 Hz của smoother trễ khi máy tải nặng, lúc đó hai bước ra liền nhau.
- **C:** có một lần đổi hướng lái lúc đi tiếp sau khi người đi qua, gia tốc góc ≤ 0.8 rad/s² theo giới hạn mới. Tổng thời gian xoay tại chỗ không đổi.

**Sim cũ hơn (vòng 1–2, `motion`, `motion2`) có lỗi:** depthsim vẽ theo tư thế cũ 0.3–3 s mà vẫn đóng tem hiện tại. Lỗi sửa ở 2f1303df, a3dce8fc. Vì vậy chỉ dùng chúng cho kết luận định tính, như việc bỏ cây BT "giữ đường".

## 5. Nghiệm thu trên robot

Nằm trong `acceptance-demo.md` (bước L và M). Đo bằng encoder và IMU so với bag 30/11, dùng các script trong
`~/amr_logs/analysis_20261130`: `motion.py`, `behaviour.py`, `goals.py`.

**Rollback:**
- Nav2: đặt lại `NAV2_PARAMS=nav2_params_v3.yaml`.
- Timer 50 Hz: nằm trong `mode_manager.yaml` và launch của bridge. Timer tạo lúc khởi động nên không đổi được lúc chạy; muốn trả về 20 Hz phải chạy lại runtime trước đó.
