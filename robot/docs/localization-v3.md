# Localization V3 (candidate): AMCL tin LiDAR hơn ở hành lang dài

**Trạng thái: READY FOR HARDWARE TEST. Chưa deploy, không phải mặc định.** Launch
mặc định vẫn là V1 (`localization_params.yaml`); `robot nav` dùng V2 (khoá profile
`LOCALIZATION_PARAMS`, `robot/docs/localization-v2.md` §6b). Thử V3:
`LOCALIZATION_PARAMS=localization_params_v3.yaml`. V3 chỉ là một file tham số AMCL
mới, `robot/ros2_ws/src/robot_navigation/config/localization_params_v3.yaml`.
Không đổi code, launch, Nav2, firmware hay `odom_linear_scale`.

Bằng chứng duy nhất là **mô phỏng** (06/12/2026). Chưa có replay trên bag thật và
chưa chạy trên robot.

## 1. Bối cảnh

Robot chạy V1 trên map `tang-1-khu-1-v1`. AMCL vẫn lệch theo chiều dọc ở đoạn
hành lang dài, nơi hai bên tường giống nhau. Ở đoạn này LiDAR không cho biết
robot đang ở đâu theo chiều dọc, nên AMCL phải dựa vào odom
(`robot/docs/localization-v2.md` §1).

Một lệch yaw cố định của LiDAR (khoảng 1°) **không** cộng dồn theo quãng đường:
AMCL hấp thụ nó thành một sai số hướng cố định. Lệch dọc đến từ hành lang suy
biến, cộng với hệ số quãng đường của odom.

## 2. Nội dung V3

V3 giống hệt `localization_params_v2.yaml`, chỉ khác các khoá sau:

| Khoá | V1 | V2 | V3 | Lý do |
|---|---|---|---|---|
| `update_min_d` / `update_min_a` | 0.25 / 0.20 | 0.10 / 0.10 | 0.10 / 0.10 | (từ V2) cập nhật dày hơn |
| `alpha3` | 0.2 | 0.2 | **0.06** | Hạt ít bị kéo giãn theo chiều dọc khi đi thẳng |
| `laser_max_range` | 15.0 | 15.0 | **25.0** | Dùng được tường cuối hành lang và hốc cửa ở xa |
| `max_beams` | 60 | 60 | **150** | Nhiều tia trúng mép hốc cửa, cạnh tường hơn |
| `z_hit` / `z_rand` | 0.5 / 0.5 | 0.5 / 0.5 | **0.85 / 0.15** | Tin scan khớp map hơn nhiễu |
| `sigma_hit` | 0.2 | 0.2 | **0.1** | Mô hình đo hẹp hơn |

Recovery (`recovery_alpha_slow/fast`) đã bật từ V1, V3 giữ nguyên.

## 3. Phương pháp mô phỏng

Mô phỏng chỉ phần localization, chạy trên miniPC J5005 ở domain 88 với
`ROS_LOCALHOST_ONLY=1`, sim time ×2. Các lượt chạy tuần tự, không đụng stack đang
chạy trên robot.

- **AMCL thật:** `nav2_amcl`, `nav2_map_server` và `nav2_lifecycle_manager` của
  Humble, namespace `/robot_01`. Params là bản copy của file V1/V2/V3, chỉ sửa
  `use_sim_time` và `yaml_filename`.
- **Thế giới:** hành lang 40 m × 2.9 m. Có 4 vật cản 0.4 × 0.4 m **không có trên
  map**. Map PGM 0.05 m được vẽ từ phần tường.
  - `doors`: hốc cửa (0.9 m × 0.25 m) giống hệt nhau, cứ 4 m một hốc.
  - `plain`: tường trơn, 12 m mới có một hốc. Biến thể này gần với đoạn
    "dài và nhìn giống nhau" ngoài thực tế.
- **LiDAR:** 1440 tia 360°, ray-cast từ pose **thật**, 10 Hz.
  - Nhiễu tầm đo 1 cm + 0.5 %.
  - Từ 12 m, xác suất mất tia tăng dần tới 80 % ở 25 m.
- **Odom:** tích phân từ chuyển động thật, nhiễu quãng đường 1 %, nhiễu quay
  0.5 %, trôi yaw 0.3°/phút.
  - Hệ số `1.0`: odom đúng.
  - Hệ số `0.957`: odom đo thiếu 4.5 %, đúng mức `localization-v2.md` từng
    ước lượng.
- **Tuyến:** đi từ x = 1.5 tới x = 38 m ở 0.2 m/s, có lắc nhẹ ngang. Quay đầu 180°
  rồi đi về điểm xuất phát.
  - Pose đầu đúng (σ 5 cm).
  - Mỗi lượt khoảng 382 s sim.
- **Đo:** pose AMCL (`map→odom` ∘ odom) so với pose thật, ở 5 Hz.
- **Ma trận:** 2 thế giới × 3 cấu hình × 2 hệ số odom × 3 seed = 36 lượt, không
  lượt nào lỗi. AMCL theo kịp ở ×2 (không trễ thời gian thực; số lần cập nhật như
  nhau giữa các seed).

## 4. Kết quả (trung bình 3 seed, đơn vị m)

`dọc p95` = p95 của |sai số dọc hành lang|. Sai số ngang ≤ 0.04 m ở mọi lượt.

**Hành lang `plain` (tường trơn):**

| Cấu hình | Odom | Trung vị | dọc p95 | Max | % thời gian > 0.5 m | Yaw p95 | CPU AMCL |
|---|---|---|---|---|---|---|---|
| V1 | đúng | 0.18 | 0.35 | 0.43 | 0 | 1.4° | ~9.3 % một core |
| V2 | đúng | 0.04 | 0.13 | 0.23 | 0 | 0.8° | ~9.8 % |
| **V3** | đúng | **0.02** | **0.08** | 0.13 | 0 | 0.6° | ~12.7 % |
| V1 | thiếu 4.5 % | 0.53 | **1.04** | 1.15 | **51 %** | 1.6° | ~9.5 % |
| V2 | thiếu 4.5 % | 0.17 | 0.37 | 0.47 | 0 | 0.9° | ~9.7 % |
| **V3** | thiếu 4.5 % | 0.17 | **0.32** | 0.39 | 0 | 0.6° | ~12.9 % |

**Hành lang `doors` (hốc cửa mỗi 4 m):**

| Cấu hình | Odom | Trung vị | dọc p95 | Max | Yaw p95 |
|---|---|---|---|---|---|
| V1 | đúng | 0.08 | 0.17 | 0.20 | 1.6° |
| V2 | đúng | 0.03 | 0.08 | 0.12 | 0.9° |
| V3 | đúng | 0.02 | 0.05 | 0.07 | 0.6° |
| V1 | thiếu 4.5 % | 0.27 | 0.45 | 0.54 | 1.8° |
| V2 | thiếu 4.5 % | 0.10 | 0.19 | 0.26 | 0.9° |
| V3 | thiếu 4.5 % | 0.09 | 0.15 | 0.19 | 0.6° |

CPU AMCL tính bằng giây CPU trên khoảng 191 s thực mỗi lượt. Ở `doors`: V1 khoảng
14.3 s, V2 khoảng 15.5 s, V3 khoảng 20 s.

## 5. Đọc kết quả

1. **Phần lớn cải thiện đến từ V1 → V2** (`update_min_d/a` 0.10). Khi odom thiếu
   4.5 % ở hành lang trơn, V1 tái hiện đúng triệu chứng ngoài thực tế: lệch dọc
   tới khoảng 1 m, nửa thời gian lệch quá 0.5 m. V2 giữ p95 ở 0.37 m.
2. **V3 cải thiện thêm so với V2, nhưng mức cải thiện nhỏ.**
   - Odom thiếu: dọc p95 0.32 so với 0.37 m. Khoảng dao động giữa các seed của
     hai bên chồng lên nhau (V3 0.27–0.38, V2 0.36–0.40).
   - Odom đúng: 0.08 so với 0.13 m.
   - Yaw p95 thấp hơn (0.6° so với 0.9°).
3. **V3 không làm tệ hơn khi odom sai hệ số.** Đây là lo ngại khi giảm `alpha3`,
   nhưng mô phỏng không thấy hồi quy.
4. **Hệ số odom quan trọng hơn mọi tham số AMCL.** Cùng một cấu hình, odom đúng
   cho sai số nhỏ hơn odom thiếu 4.5 % khoảng 3–4 lần. Đo và đặt đúng
   `odom_linear_scale` (`localization-v2.md` §5) đáng làm trước V3.
5. **Chi phí:** CPU AMCL tăng khoảng 30 % so với V2 (khoảng +3 điểm % của một
   core trên J5005), chủ yếu do `max_beams` 150.

## 6. Giới hạn

- Thế giới là hành lang tổng hợp, không phải map thật. Kết quả chỉ dùng để **so
  sánh tương đối** giữa các cấu hình, không phải độ chính xác tuyệt đối trên robot.
- Lỗi odom trong mô phỏng là hệ số cố định cộng nhiễu trắng. Odom thật có thể
  trượt bánh, lệch theo sàn, hoặc có hệ số thay đổi theo đoạn đường.
- Mô hình LiDAR không có phản xạ kính, tia đi xuyên, người đi lại hay vật động.
  `z_rand` thấp hơn (V3) có thể kém bền hơn khi có nhiều vật không có trên map.
  Mô phỏng chỉ có 4 vật cản tĩnh.
- Chưa replay V3 trên bag thật (cách làm của V2) và chưa chạy V3 trên robot.
- Chưa tách xem khoá nào của V3 đóng góp bao nhiêu.
- Harness mô phỏng **chưa nằm trong repo**.

## 7. Thử trên robot (sau khi được cho phép)

Thay `localization_params_file` của lệnh Nav2 hiện tại bằng file V3. Các tham số
khác giữ nguyên.

```bash
localization_params_file:="$(ros2 pkg prefix robot_navigation)/share/robot_navigation/config/localization_params_v3.yaml"
```

File phải có trong overlay đang chạy. Overlay hiện tại chưa có file này; xem
`robot/docs/runtime-deploy.md`.

**Kiểm:**
- `ros2 param get /robot_01/amcl alpha3` trả về 0.06;
- AMCL không cảnh báo thiếu scan;
- CPU AMCL nằm trong mức trên.

**Đạt khi:** chạy cùng tuyến hành lang dài, có tham chiếu (vạch thước hoặc POI đã
biết), lệch dọc ở đích và trong hành lang nhỏ hơn V1/V2 cùng ngày.

**Theo dõi:**
- AMCL "dính" sai vị trí khi có đông người hoặc nhiều vật lạ, do `z_rand` thấp;
- pose giật khi đi qua vùng kính.

**Quay lại:** launch với file V1 hoặc V2.
