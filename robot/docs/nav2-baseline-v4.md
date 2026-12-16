# Nav2 Baseline V4: khởi động và dừng êm hơn, tới POI không xoay về hướng (2026-12-01, sửa 2/12)

**Mức:** development baseline, opt-in qua profile `NAV2_PARAMS=nav2_params_v4.yaml`.
- Mặc định của launcher vẫn là V2.
- **Chưa kiểm trên robot thật.** Mục 5 là cách nghiệm thu.
- V3 giữ nguyên và bị khoá bằng hash (`nav2-baseline-v3.md`), dùng để đối chứng và rollback.

## 1. Định nghĩa

| Thành phần | V3 | **V4** |
|---|---|---|
| File | `robot_control/config/nav2_params_v3.yaml` | `robot_control/config/nav2_params_v4.yaml` |
| `controller_server.failure_tolerance` | 0.3 s | 0.3 s (giữ; 2 s và 5 s đã thử, không chọn: mục 3) |
| `velocity_smoother.max_accel` (thẳng) | 0.50 m/s² | **0.35 m/s²** |
| `velocity_smoother.max_decel` (góc) | −1.20 rad/s² | **−0.80 rad/s²** |
| `velocity_smoother.max_decel` (thẳng) | −0.50 m/s² | −0.50 m/s² (giữ: quãng phanh không dài thêm) |
| `planner_server.GridBased.tolerance` | 0.25 m | **0.50 m** |
| `goal_checker.xy_goal_tolerance` | 0.15 m | **0.25 m** (từ 2/12) |
| `goal_checker.yaw_goal_tolerance` | 0.30 rad | **3.15 rad** = không xoay về hướng POI (từ 2/12) |
| Cây BT | `navigate_*_v3.xml` | giống V3 |
| Mọi tham số khác | — | **giống hệt V3** (test kiểm từng khoá) |

Đi kèm, ngoài file tham số Nav2 (áp cho mọi chế độ, cả lái tay):

| Thành phần | Trước | **Nay** |
|---|---|---|
| `mode_manager` | timer 20 Hz lấy mẫu lại lệnh | **gửi ngay khi nhận lệnh**; timer 20 Hz chỉ lặp lại lệnh, timeout, cổng an toàn |
| `stm32_bridge` | timer 20 Hz gửi CMD | **gửi CMD ngay khi nhận `/cmd_vel`** (kiểm cổng link lúc đó); timer 20 Hz đọc FB, giám sát link, gửi lại lệnh làm keepalive |

`velocity_smoother` vẫn 20 Hz. Từ 1/12 tới 2/12 hai timer chạy 50 Hz; cách đó tốn CPU trên xe nên đã thay (mục 3).
Test kiểm cả hai node gửi khi nhận và timer về 20 Hz.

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

- **`failure_tolerance` giữ 0.3 s:** 2 s và 5 s đã thử trong sim (1/12, `person_follow`).
  - Controller cứ đi tiếp theo các lần replan 1 Hz.
  - Nó lách qua người đi chậm, cách tường 4–5 cm, thay vì chờ.
- **Chuyển lệnh khi nhận (2/12, thay timer 50 Hz):**
  - Timer cùng tần số lấy mẫu lại lệnh thì trôi so với smoother, bỏ một bước rồi gửi bước gấp đôi (mục 2).
  - Timer 50 Hz (1/12) hết nhảy đôi và trễ ít hơn khoảng 30 ms. Nhưng trên xe nó tốn thêm khoảng 23 % một nhân:
    - stm32_bridge 24 → 38 %, mode_manager 8 → 16 % (`proc.csv` 30/11 và 2/12);
    - CPU bận 88 %, bridge 70 lần quá 0.5 s không có `/cmd_vel` trong 13 phút (dừng bánh);
    - một goal bị huỷ vì "STM32 link lost".
  - Nay mỗi node gửi lệnh ngay khi nhận. Mỗi bước smoother tới bánh đúng một lần, sớm hơn khoảng 20 ms, với CPU như cũ.
  - Timer 20 Hz chỉ còn lặp lại lệnh làm keepalive khi chưa có lệnh mới, đưa lệnh về 0 khi hết hạn, và giữ các cổng
    an toàn (E-stop, motion gate, link). Bridge kiểm cổng link ngay lúc gửi: mất FB thì không lọt một CMD nào.
  - Không đổi firmware hay giao thức: firmware nhận CMD bất kỳ lúc nào, watchdog 300 ms, FB vẫn 50 Hz.
- **Không xoay về hướng POI (2/12):**
  - Trên xe, goal hỏng ngay tại POI, robot còn cách đích 0.06–0.20 m: 3/12 goal ABORTED chiều 2/12.
  - Trong dung sai xy, RPP xoay tại chỗ về hướng đích. Ở camera mode nó kiểm cú xoay đó cho 0.45 rad/s × 6 s = 155°.
  - Thân 0.80 × 0.56 m quét vòng tròn bán kính 0.49 m. Khung kính cách tâm 0.47 m (17:24, 53 lần "collision ahead"),
    hoặc người đứng cạnh POI, làm nó từ chối cho tới khi goal ABORTED.
  - V4 bỏ hướng (yaw 3.15 rad) và nhận đích trong 0.25 m (A3 kẹt khi còn 0.2 m). Đầu quay **không** bù độ lệch
    hướng (quyết định của nhóm, 16/12/2026; `head_poi_max_yaw_correction_deg` và code bù đã gỡ khỏi `fleet_bridge`):
    preset của POI tính từ mũi xe lúc dừng. Vì V4 dừng theo hướng xe tới, preset phải đặt theo hướng xe tới POI trên
    tuyến (kiểm bằng lượt "Chạy tới điểm"; đầu cũng quay theo preset ở lượt đó). Đổi tuyến hoặc đổi thứ tự POI thì
    kiểm lại preset. (Bản 03/12/2026 `db7ff3a3` bù tới 180° đã bị ghi đè khi gộp nhánh và nay gỡ hẳn.)
  - Cái giá: xe dừng theo hướng nó tới; POI tính là tới khi cách ≤ 0.25 m (trước 0.15 m).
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
| `robot_control/test/test_nav2_baseline_v4_contract.py` | Hash V4; V4 khác V3 đúng 5 khoá; giảm tốc thẳng giữ −0.5; hai cây BT là của V3; goal checker không xét hướng mà vẫn chốt xy; mode_manager và bridge gửi khi nhận, timer 20 Hz |
| `test_mode_manager.py`, `test_bridge_link_safety.py` | Lệnh đi ra ngay khi tới và timer không gửi lại ngay; E-stop, cổng, timeout, mất link vẫn thắng |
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
- Chuyển lệnh khi nhận nằm trong code của mode_manager và stm32_bridge. Muốn quay lại thì chạy lại runtime trước đó
  (`cdea22cb21`: timer 50 Hz, V4 có xoay về hướng POI).
