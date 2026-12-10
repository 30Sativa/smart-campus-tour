# Depth camera (Astra Pro) trong local costmap

Trạng thái 17/11/2026 (mục 0 là bản tóm tắt cho demo):
- Code và kiểm thử offline đã xong.
- Chưa có lượt nav nào trên robot với V3 hoặc chế độ camera T = 4 s.
- Đã chạy cùng Nav2 trên robot hai lượt START → POI_01 → START, chế độ cũ T = 1 s:
  - lượt 15:43 là mốc: 165 s, 0 recovery;
  - lượt 15:04 có 6 recovery do người đi sát robot.
- Chế độ camera với RPP T = 4 s (mục 6) mới chỉ **kiểm offline**. Nghiệm thu theo mục 7.
- Mặc định **tắt**: `robot nav` không bật camera nếu không có `--camera` hoặc `ENABLE_CAMERA=true`.
- 25/11: lượt đầu trên robot ở chế độ camera T = 4 s (runtime `4a0c8e5045`). Robot dừng trước
  hộp thấp 3 lần, rồi vẫn đâm vào hộp sau lần BT xoá local costmap cuối. Đã sửa ở mục 6.4: khi bật
  camera, BT chỉ xoá local costmap **ngoài** hình vuông 2.2 m quanh robot. Bản sửa chưa chạy trên robot.
- 25–26/11: vết chân người đi qua làm robot đứng chờ rồi ABORTED (mục 6.5); camera lệch yaw +8.25°.
- 28/11: thiết kế cuối của chế độ camera (mục 6.6): lọc theo LiDAR, xoá theo dữ liệu camera thật sự thấy,
  planner thấy vật thấp nằm yên rộng thêm 0.20 m, Wait thay Spin, `camera_yaw` đo được. Kiểm trong sim vòng
  kín (mục 6.7). **Chưa deploy.** Nghiệm thu theo mục 7.

## 0. Tóm tắt cho demo: camera làm được gì, đã chứng minh tới đâu

Ba việc khác nhau, không được coi là một:

| Mức | Nội dung | Trạng thái |
|---|---|---|
| 1. Camera **phát hiện** | Cloud 160×120, ~20–28 Hz, đúng TF (cao 0.273 m), thấy vật 0.08–0.73 m cao ở 0.6–1.1 m trước mũi | **Đã đo trên robot** (đứng yên và trong 2 lượt tuyến). Mục 3–4 |
| 2. Nav2 **đánh dấu** | `depth_obstacle_layer` trong local costmap; lọc sàn, vật cao, vật quá gần | **Offline**: `costmap_check.py`. **Trên robot**: vết depth có thật trên tuyến, kể cả chân người. Mục 5 |
| 3. Robot **phản ứng** | RPP dừng trước vật thấp và đứng chờ | **T = 1 s: không giữ được lệnh dừng** (đã chứng minh offline). **T = 4 s, chỉ khi bật camera**: robot 25/11 dừng 3 lần rồi vẫn đâm sau một lần BT xoá costmap (mục 6.4). Bản sửa 6.4 trên robot thì quay gỡ kẹt mãi vì vết cũ; bản sửa 6.5 mới **trong sim**. Cần nghiệm thu mục 7 |

**Giá trị cho đồ án:**
- Robot dừng **và chờ** trước vật thấp hơn mặt quét LiDAR (0.47 m) khi vật còn cách ≥ 0.75 m:
  hộp, ghế đẩu, túi, chân người.
- Với người đứng chắn đường, robot dự kiến dừng sớm hơn: khoảng 0.7–0.8 m thay vì 0.1–0.3 m như lượt
  thử 16:50 (offline; LiDAR cũng dùng chung tầm kiểm 0.8 m khi bật camera).
- Trên RViz thấy được cloud depth cạnh scan LiDAR và costmap, nên giải thích được bằng hình
  (mục 1, "Xem trên RViz").

**Quyết định phạm vi:**

| Làm | Không làm (và lý do) |
|---|---|
| Driver chỉ depth, 160×120 (CPU ~5 %) | Nhận diện người bằng RGB/AI: thêm stream RGB và một model trên J5005 vốn đã sát CPU; robot cũng không có hành vi nào cần tới nó ngoài việc dừng, mà việc đó đã có |
| Mount CAD, TF tĩnh của driver | — |
| Chế độ camera: RPP T = 4 s, depth cả trong global costmap để đi vòng, BT xoá trừ vùng 2.2 m (mục 6.4) | VoxelLayer: không đổi kết quả của T = 1, và để lại nhiều vết sót hơn |
| V3: không có hai nguồn lệnh | Collision Monitor: chặn robot xoay ở START trong cả hai lượt replay |
| Xem cloud trên RViz qua SSH, bật khi cần | Định kỳ xoá costmap: làm quên vật đang trong vùng mù |
| Công cụ nghiệm thu `stop_check.py` | Sonar: đang tắt, vị trí lắp chưa đo |

**Giới hạn phải nói rõ khi demo:**
- Vật **xuất hiện** gần hơn khoảng 0.6–0.75 m (ví dụ ai đó đặt chân ngay trước mũi) thì camera
  không thấy: vùng mù của Astra nằm ngay mép trước robot.
- Vật thấp hơn 8 cm không thấy.
- Robot đi vòng vật thấp khi thấy nó đủ sớm (≤ 2 m) và còn chỗ (mục 6.4). Hết chỗ thì dừng chờ;
  vật không được dọn thì chặng báo lỗi sau vòng recovery.
- Vết depth của người đi ngang có thể còn lại, gây một lần dừng 1–2 s (mục 6.3). Thiết kế 28/11 (mục 6.6)
  để LiDAR lo phần người; trong sim còn kẹt khi vật hay người rời đi đúng lúc robot dừng sát (mục 6.7).

## 1. Kiến trúc

```
RPLiDAR (mặt quét cao ~0.47 m) ─ /robot_01/scan ──────────► lidar_obstacle_layer ─┐
                                                                                 ├ MAX ─► inflation ─► local costmap ─► RPP (kiểm va chạm)
Astra Pro depth (cao ~0.27 m) ─ /robot_01/camera/depth/points ► depth_obstacle_layer ┘
   driver astra_camera, namespace /robot_01/camera, chỉ depth (không RGB/IR/UVC)
```

Chế độ camera (mục 6.5): `camera/depth/points` + `scan` + `odom` ► `depth_lidar_filter` ►
`camera/depth/points_unexplained` ► đánh dấu trong hai lớp depth (local và global). Cloud gốc vào
nguồn `floor_clearing` của cả hai lớp, chỉ xoá.

- Camera là cảm biến **phụ** (ADR-0001 `docs/decisions/0001-lidar-primary-astra-supplementary.md`).
  Nó chỉ vào **local costmap**. Không vào AMCL, không vào global costmap. Nav2 không phụ thuộc vào nó.
- Mỗi cảm biến có `ObstacleLayer` riêng, gộp bằng MAX. Vì vậy tia LiDAR không xoá được vết do
  depth đánh dấu. Plugin đều là plugin Nav2 có sẵn. File params **không đổi**.
- Chế độ camera thêm node `depth_lidar_filter` giữa driver và hai lớp depth (mục 6.6): lớp depth đánh dấu
  từ `camera/depth/points_unexplained`, xoá theo `camera/depth/scan_low` và `camera/depth/points_release`
  (mục 6.10); global costmap còn nhận `camera/depth/points_unexplained_wide`.
- **Chỉ khi bật camera**, `navigation.launch.py` đưa cho Nav2 một bản sao của file params
  (`RewrittenYaml`) với đúng một giá trị khác:
  `FollowPath.max_allowed_time_to_collision_up_to_carrot` 1.0 → **4.0** (mục 6).
  Bản sao đó cho hai lớp depth xoá từ 0.65 m (mục 6.4), chép lớp depth vào global costmap
  (đánh dấu tới 2 m), và trỏ `bt_navigator` tới bản sao của hai cây BT đang cấu hình. Trong bản sao, mỗi
  lệnh xoá **toàn bộ** local costmap được đổi thành `ClearCostmapExceptRegion` 2.2 m (mục 6.4).
  Recovery `Spin` thành `Wait` 5 s; hai lớp depth đánh dấu từ `points_unexplained` và có thêm nguồn
  `floor_clearing` (mục 6.5).
  Bản sao nằm trong `$ROS_LOG_DIR/camera_nav2_*/` của phiên và được in trong log launch.
  Camera tắt thì Nav2 dùng nguyên file params và nguyên cây BT.
- TF:
  - `base_link → camera_link` là static, do `navigation.launch.py` publish.
  - `camera_link → camera_depth_frame → camera_depth_optical_frame` do driver publish.
    Gốc TF của driver luôn là `camera_link`.
- Lọc theo kích thước robot (tham số Nav2 có sẵn):
  - footprint CAD 0.80 × 0.56 m;
  - bỏ điểm thấp hơn `min_obstacle_height` 0.08 m (sàn và nhiễu);
  - bỏ điểm cao hơn `max_obstacle_height` 1.20 m;
  - chỉ đánh dấu ở khoảng 0.60–3.00 m tính từ camera;
  - `footprint_clearing_enabled` (mặc định bật) xoá vết nằm dưới thân robot;
  - inflation 0.60 m.

### Xem trên RViz

- Trên laptop: `rviz-over-ssh -e camera/depth/points <user>@<ip>`, rồi bật display "Astra depth"
  (đang tắt sẵn; tô màu theo độ cao 0–1.2 m).
- Mỗi 2 s một cloud (~0.3 MB) để không chiếm đường truyền. Xem `robot/tools/rviz_over_ssh/README.md`.
- Driver gửi TF nội bộ của camera **một lần trên `/tf_static`** (`tf_publish_rate` 0). Trước đây nó
  gửi lại liên tục trên `/tf` ở 10 Hz, làm cloud thỉnh thoảng bị bỏ và nhấp nháy trên RViz.

### Bật / tắt

| Cách | Kết quả |
|---|---|
| `robot nav` (mặc định) | LiDAR-only như baseline, `enable_camera:=false` |
| `robot nav --camera` | Thêm camera cho lần chạy này |
| `ENABLE_CAMERA=true` trong profile | Bật mặc định. `robot nav --no-camera` tắt cho một lần |
| `CAMERA_YAW=<rad>` trong profile | Đặt góc yaw đo được của camera (mục 6.6), không cần build lại. Để trống thì dùng mặc định của launch |

Khi được yêu cầu bật camera nhưng không bật được, launcher **không từ chối nav**. Nó in
`WARNING depth camera off for this session, LiDAR-only: …` rồi chạy LiDAR-only. Các trường hợp:
- không có USB `2bc5:0403`;
- thiếu driver `astra_camera`;
- runtime cũ, chưa có các thiết lập 14/11.

Lock của phiên ghi `camera: true|false`, xem bằng `robot status`.

## 2. Thay đổi 14/11

| Mục | Trước | Sau | Lý do |
|---|---|---|---|
| Vị trí lắp `base_link → camera_link` | placeholder x 0.25, z 0.35, pitch 0.17 rad | x 0.394, y 0, z 0.066, rpy 0 (điểm mặt camera trong CAD, `cad-sensor-mounts.md`; người dùng xác nhận lắp thẳng, nhìn ngang). **26/11: đo được yaw +8.25°**, nay mặc định `camera_yaw` 0.144 rad (mục 6.5, 6.6) | Placeholder đặt camera cao 0.56 m thay vì 0.27 m và chúc xuống 10°. Hai sai số này đè vật thấp xuống dưới `min_obstacle_height` |
| Thiết bị RGB UVC | luôn mở | `use_uvc_camera` theo `enable_color` (tắt) | Khi tắt màu, driver vẫn giải mã MJPEG 640×480@30, tốn gấp đôi CPU |
| Chế độ depth | 320×240 @ "10" (driver tự về 30) | 160×120 @ 30 | Astra không có chế độ 10 Hz. 160×120 cho số điểm ít hơn 4 lần với cùng góc nhìn |
| Launcher | luôn `enable_camera:=false` | `--camera` / `--no-camera` / `ENABLE_CAMERA` | Để so sánh trước và sau |
| RPP khi bật camera | T = 1.0 s (kiểm va chạm 0.2 m) | T = 4.0 s (0.8 m = lookahead) | Robot phải dừng khi camera còn thấy vật (mục 6) |

## 3. Số đo trên robot đứng yên

Đo ngày 14/11: driver chạy riêng ở domain 89 (`ROS_LOCALHOST_ONLY=1`), không có Nav2, robot
không chạy.

| Cấu hình driver | CPU (% một nhân J5005) | Điểm/khung | Tần số đo được | Trễ stamp → nhận |
|---|---|---|---|---|
| 320×240 + UVC mở (cũ) | ~23 % | 76 800 | ~19 Hz | ~4–5 ms |
| 320×240, UVC tắt | ~12 % | 76 800 | ~19 Hz | ~4–5 ms |
| **160×120, UVC tắt (mới)** | **~6 %** | **19 200** | ~19 Hz | ~4 ms |

Sàn bóng hầu như không trả về depth ở góc nhìn sát mặt sàn. Vì vậy:
- không thể hiệu chỉnh vị trí lắp bằng cách khớp mặt phẳng sàn (`depth_check` báo FAIL ở bước sàn);
- vị trí lắp phải kiểm bằng phép thử hộp (mục 7, bước 1).

**Chưa đo:**
- RAM của driver;
- CPU của local costmap (nằm trong `controller_server`) khi nhận 19.2k điểm × 19 Hz.

Lúc làm việc này robot đang chạy `nav --fleet`, nên không đo tải nặng. Hai số này đo ở mục 7, bước 3.

## 4. Camera thấy được gì

- Camera cao 0.27 m, nhìn ngang. FOV khoảng 58° × 45° (±22.75° theo phương đứng). Tầm gần nhất
  khoảng 0.6 m.
- LiDAR quét ở độ cao khoảng **0.47 m** (`base_z` 0.2068 + `lidar_z` 0.2665). Vật **thấp hơn
  0.47 m** chỉ camera thấy được: hộp, ghế đẩu, chân người, túi.
- Local costmap là cửa sổ 3 × 3 m quanh tâm robot. Phía trước, depth chỉ đánh dấu được tới 1.5 m
  tính từ tâm, tức **0.6–1.1 m trước camera**. Camera nằm gần như ở mép trước của thân robot.
- Ở khoảng cách d, camera thấy tới độ cao 0.27 + 0.42·d. Ở 1.1 m là 0.73 m. Vì vậy mặt bàn khoảng
  0.75 m không bao giờ lọt vào cửa sổ phía trước. Trong cửa sổ, depth có ích chủ yếu cho vật
  **0.08–0.47 m**.
- Vật thấp hơn 8 cm không được đánh dấu: giày nằm sát sàn, nắp máng cáp.

## 5. Kiểm thử offline

| Kiểm thử | Kết quả |
|---|---|
| `robot/scripts/tests/test_robot_launcher.py` | bật/tắt theo lần chạy và profile; `--camera` và `--no-camera` loại trừ nhau; chỉ `nav` có camera; 3 trường hợp hỏng đều về LiDAR-only kèm WARNING |
| `robot/ros2_ws/src/robot_navigation/test/test_camera_launch_scope.py` | giá trị mặc định: mount CAD `base_link → camera_link` với yaw đo được 0.144 rad, depth 160×120@30, `use_uvc_camera` false; camera tắt thì không có node camera và TF mount |
| `robot/ros2_ws/src/robot_navigation/test/test_camera_nav2_params.py` | camera tắt: file params dùng nguyên vẹn; camera bật: đúng ba khoá đổi với V2, V3 và `nav2_params.yaml` (T 1.0 → 4.0 và hai cây BT); cây BT sinh ra giống hệt cây gốc, chỉ khác các lệnh xoá local costmap; mọi cây trong `behavior_trees/` đều có lệnh xoá được đổi; chuỗi `$(var …)` giữ nguyên; file thiếu khoá thì dùng nguyên và ghi log |
| `robot/tools/depth_camera/stop_sim.py` | vòng kín dừng trước hộp thấp, T = 1 so với T = 4 (mục 6.2); `--clear except` so kiểu xoá mới với kiểu cũ (mục 6.4) |
| `robot/tools/depth_camera/stop_check.py` | công cụ nghiệm thu: đọc bag thật, in trễ và khoảng cách dừng (mục 7) |
| `robot/tools/depth_camera/costmap_check.py` | xem bảng dưới |

`costmap_check.py` chạy `nav2_costmap_2d` thật của Humble:
- tham số lấy từ mục `local_costmap` của `nav2_params_v2.yaml`;
- TF, scan LiDAR rỗng và point cloud đều giả lập, cloud ở frame optical như driver;
- chạy ở domain 89 với `nice 19`, không dính tới robot.

Nó chạy được cả `--depth-layer voxel`: thay layer bằng `VoxelLayer` trong bản tạm, để so sánh.
Kết quả 14/11, cả hai chế độ đều `ok: true`:

| Kịch bản | ObstacleLayer (đang dùng) | VoxelLayer (so sánh) |
|---|---|---|
| Camera tắt: costmap vẫn cập nhật từ LiDAR, không có vết | ✔ | ✔ |
| Hộp 12 cm cách camera 0.83 m: đánh dấu | ✔ | ✔ |
| Sàn, vật 6 cm, vật trên 1.2 m, vật cách camera 0.43 m: không đánh dấu | ✔ | ✔ |
| Điểm NaN: bỏ qua | ✔ | ✔ |
| Camera ngừng gửi giữa chừng: costmap vẫn cập nhật, vết cũ giữ nguyên (không tự phai) | ✔ | ✔ |
| Người rời đi, phía sau không có gì trả về (chỉ sàn bóng): **vết còn lại** | còn | còn |
| Người rời đi, có tường phía sau: vết được xoá | xoá | **còn** (voxel thấp không có tia nào đi qua) |
| Hộp vào vùng mù (0.33 m), phía sau trống: giữ vết | giữ | giữ |
| Clear local costmap (recovery của BT): vết mất, vùng mù không vẽ lại | mất | mất |
| Hộp vào vùng mù, **có tường phía sau** (trường hợp thường gặp) | **mất** (tia 2D đi qua phía trên hộp xoá ô của nó) | giữ |

## 6. Robot phản ứng với vật thấp thế nào

### 6.1 Lỗi gốc khi T = 1 s (đã chứng minh)

- RPP kiểm va chạm trong min(v × T, carrot 0.8 m). Với T = 1 s và v = 0.2 m/s, tầm đó chỉ **0.2 m**.
- Depth chỉ thấy vật cách camera **0.6–1.1 m** (tầm gần nhất của Astra; cửa sổ costmap 3 × 3 m).
  Camera nằm gần như ở mép trước của robot.
- Vậy RPP chỉ phản ứng khi vật đã ở trong vùng mù:
  - Trong cảnh có tường phía sau, tia 2D đi qua phía trên hộp xoá luôn vết của nó (`costmap_check.py`).
  - Nếu vết còn, robot dừng cách vật khoảng 0.1 m. Sau đó BT xoá local costmap, camera không vẽ
    lại được, và robot nhích tiếp **0.22–0.25 m vào vật** (`stop_sim.py`).
- Global planner không thấy depth (ADR-0001), nên robot không đi vòng.

### 6.2 Chế độ camera: T = 4 s

Tầm kiểm va chạm lên 0.8 m (bằng lookahead). Robot dừng khi vật còn ngoài vùng mù.

Offline, với `stop_sim.py` (costmap Nav2 thật; controller phát 0 khi báo va chạm; smoother
0.5 m/s²; trễ cơ cấu chấp hành 0.15 s và 0.3 s; 8 lần BT xoá costmap):

| Hộp 12 cm | T = 1 s | **T = 4 s** |
|---|---|---|
| Có sẵn, hoặc xuất hiện khi còn cách ≥ 0.75 m | Dừng ở 0.06–0.12 m, rồi nhích 0.22–0.25 m sau các lần BT xoá: **va** | **Dừng ở 0.59–0.73 m**, vết giữ nguyên, nhích **0 cm**, robot đứng chờ |
| Xuất hiện ở 0.65 m | va | Ranh giới: giữ được với trễ 0.15 s, **mất** với trễ 0.3 s |
| Xuất hiện ở 0.5 m | va | va (vùng mù, không phát hiện được) |

- Từ lúc vật xuất hiện tới lúc RPP báo va chạm mất 0.3–0.5 s
  (camera ~17 Hz, costmap 5 Hz, controller 10 Hz).
- **Dọn vật đi thì robot đi tiếp.** Có tường phía sau thì vết tự xoá. Không có thì vết còn, cho
  tới lần BT xoá costmap kế tiếp; lúc đó không còn gì để vẽ lại.
- **Vật vẫn còn thì** BT chạy hết vòng recovery, rồi chặng báo lỗi để nhân viên xử lý.
  Robot **không đi vòng** quanh vật thấp.

**Tác dụng phụ** (đo offline):
- Replay luật RPP trên 3 bag thật:
  - 15:04: không thêm lần dừng nào; các lần dừng vì người bắt đầu sớm hơn khoảng 1 s;
  - 12/11: thêm một chu kỳ 0.1 s, ngắn hơn ngưỡng 0.3 s mà controller chịu được trước khi huỷ;
  - lượt mốc 15:43: thêm 2 phản ứng ngắn với vật có thật gần đường đi (0.2 s và 0.5 s);
    trong đó có chân người mà depth còn giữ vết.
- Xoay gần tường: T = 4 chỉ khác T = 1 khi tường bên hông cách tâm robot **0.42–0.49 m**,
  và robot cần xoay ít hơn 26–44° về phía tường.
  - Mọi POI hiện có (START, POI_01, POI_02, POI_03, poitesst) cách tường trên bản đồ tĩnh ≥ 0.89 m,
    nên không bị dừng oan khi xoay.
- Mô phỏng Nav2 đầy đủ START → POI_01: 78.8 s (T = 1: 78.9 s), không có lần báo va chạm nào.

**Chưa chứng minh, cần đo trên robot:**
- trễ dừng thật;
- tỉ lệ dừng oan trên toàn tuyến demo;
- chân người hoặc giày thấp hơn 8 cm (không thấy, vì `min_obstacle_height`).

### 6.3 Vết depth bị giữ lại (chưa sửa, theo yêu cầu)

**Nguyên nhân (đã chứng minh):**
1. **Vết ngoài góc nhìn 58°.** Depth chỉ xoá được ô nằm trên tia trong góc nhìn. Vết tạo lúc robot
   nhìn hướng khác sẽ ở lại.
   - Lúc 15:40 costmap có 448/670 ô vật cản không trùng điểm LiDAR nào, phần lớn ngoài góc nhìn.
2. **Trong góc nhìn nhưng phía sau không có gì trả về** (sàn bóng, khoảng trống): không có tia nào
   để xoá.
   - Chỗ (6.71, 0.65) trong lượt mốc bị đánh dấu ở 25/45 ảnh costmap, nhưng chỉ có LiDAR ở 4 ảnh:
     một người đi ngang.
3. **`ObstacleLayer` không có cơ chế phai theo thời gian**, và layer LiDAR không xoá vết của depth.
   Hai layer được tách riêng có chủ đích: nếu gộp, tia LiDAR sẽ xoá vết hộp thấp nằm dưới mặt quét.

**Vì sao hiện chấp nhận được:**
- Vết cũ chỉ gây hại khi nằm trên đường RPP chiếu footprint. Khi đó FollowPath báo lỗi, BT xoá
  local costmap một lần, robot dừng 1–2 s rồi đi tiếp.
- Với T = 4, robot dừng khi vật **thật** còn trong góc nhìn. Lần xoá đó vẽ lại vật thật ngay ở lần
  cập nhật sau (0 cm nhích offline), và chỉ làm mất vết cũ.
- Lúc 15:22 robot bị kẹt vì máy quá tải (load 26) làm lệnh xoá costmap hết thời gian chờ.
  V3 (`nav2-baseline-v3.md`) xử lý phần BT timeout.

**Ứng viên cho sau demo** (chưa làm, cần đối chứng riêng):
- Định kỳ gọi `ClearCostmapExceptRegion` (có sẵn trong Nav2). Lệnh này chỉ xoá **ngoài** một hình
  vuông quanh robot, nên vẫn giữ vùng mù và hai bên thân.
- Vết ở xa mà thật thì được vẽ lại khi robot nhìn lại, vì lúc đó vật cách ≥ 0.6 m.
- Không dùng `ClearEntireCostmap` định kỳ, vì nó làm quên vật đang nằm trong vùng mù.

**Không chọn:**
- `VoxelLayer`: vết sót còn nhiều hơn.
- Collision Monitor: chặn robot xoay ở START cả hai lượt chạy.
- STVL: phải cài APT.

### 6.4 Chế độ camera: đi vòng vật thấp, và gỡ kẹt không làm quên vật (25/11)

**Sự cố trên robot (đã chứng minh, log `runs/20261125_112802_nav/`, không có bag).** Robot chạy
`robot nav --camera` (runtime `4a0c8e5045`, T = 4 s). Hộp 15–20 cm nằm giữa đường tới goal A:
- +8.1 s: RPP báo "collision ahead", robot dừng; sau 0.3 s (`failure_tolerance`) BT xoá **toàn bộ**
  local costmap (+8.4 s, +8.7 s): vết hộp mất, camera vẽ lại vì hộp còn ≥ 0.6 m.
- +9.6 s: dừng lại, xoá, rồi Spin 90° (+10.2 → 14.5 s): camera quay đi chỗ khác.
- +22.9 s: quay về hướng cũ, gần hộp hơn; dừng lần 3, xoá (+23.1 s). Hộp đã trong vùng mù, không
  ai vẽ lại: robot đi tiếp và **đâm hộp**; goal vẫn SUCCEEDED (+48.3 s).
- Humble không cho giữ riêng một layer khi xoá (`clearable_layers` có từ bản sau Humble).

**Sửa, chỉ khi bật camera** (ADR-0068 đề xuất; `navigation.launch.py` `camera_params()`):
1. Lớp depth được chép vào **global costmap**, đánh dấu tới 2.0 m. Planner (1 Hz) thấy hộp từ xa và
   **vạch đường vòng** khi còn chỗ. Hết chỗ thì vẫn vạch qua hộp, RPP dừng trước hộp và robot chờ.
2. Mọi `ClearEntireCostmap` trong hai cây BT (local và global) thành `ClearCostmapExceptRegion`
   2.2 m: chỉ xoá **ngoài** hình vuông 2.2 m quanh tâm robot (1.1 m mỗi phía = camera 0.394 m +
   vùng mù 0.60 m + dư). Vết camera không còn nhìn thấy được giữ lại; vết xa vẫn xoá, và nếu thật
   thì camera vẽ lại.
3. Cả hai lớp depth chỉ **xoá** từ 0.65 m, trong khi vẫn **đánh dấu** từ 0.60 m. Chênh nhau một ô
   5 cm, nên tia tới tường phía sau không xoá được vết của hộp vừa trượt vào vùng mù. Robot dừng
   như thường lệ ở ~0.7 m, nên khi hộp được dọn thì tia vẫn xoá được vết.

**Đổi lại (phải đo trên robot):**
- Vết không ai xoá được ở lại lâu hơn. Ví dụ hộp được dọn khi đã nằm trong vùng mù, hộp được dọn
  mà phía sau không có gì cho tia depth chạm vào (kính, khoảng trống), hay vết người đi sát hông
  ngoài góc nhìn 58°. Khi đó robot chờ hoặc goal ABORTED thay vì đi tiếp: **đổi va chạm lấy dừng oan**.
- RPP chiếu footprint cả khi xoay, nên một vết cũ sát hông có thể chặn lệnh xoay.
- Vết depth trong global costmap không trôi ra khỏi cửa sổ như local. Nhiễu sàn hay người đi ngang
  có thể để lại vết dọc tuyến; planner đi vòng vết đó, và khi planner hỏng thì BT xoá mọi vết ngoài
  hình vuông.

**Mô phỏng vòng kín** (`robot/tools/depth_camera/avoid_sim.sh`: Nav2 V2 thật, `fakebot2` trên
`map2`, hành lang rộng ~2.9 m, `depthsim.py` vẽ hộp 30 × 30 × 15 cm mà LiDAR không thấy, cách START
3.5 m; goal (6.0, 0.75)):

| Kịch bản | Chế độ camera cũ (chỉ T = 4) | **Chế độ camera mới** |
|---|---|---|
| Hành lang còn chỗ | Dừng ở 0.66 → 0.53 → 0.41 → 0.30 m rồi **đâm** (khoảng cách 0). Goal vẫn SUCCEEDED (60 s), giống robot 11:28. 32 báo va chạm, 2 Spin, 9 lần xoá | **Đi vòng**, không dừng, SUCCEEDED 37 s, cách hộp gần nhất 0.19 m. 0 recovery |
| Chắn kín, dọn hộp sau khi robot đứng yên 10 s | Nhích 0.65 → 0.33 m, ABORTED 48 s (hộp được dọn quá muộn) | Dừng cách hộp 1.5 m vì planner không có đường, rồi chờ. Dọn hộp thì đi tiếp, SUCCEEDED 53 s |
| Chắn kín, hộp để nguyên | (chỉ có với mô hình cũ: nhích tới 0.24 m, ABORTED 47 s) | Dừng ở 1.55 → 1.03 → 0.79 → 0.61 m, **không chạm**, ABORTED 53 s |

Trong kịch bản cuối, robot nhích dần vì mỗi lần planner hỏng, BT xoá vết hộp ở global costmap
khi hộp còn ngoài hình vuông. Planner lại vạch qua hộp, và robot tiến tới khi camera vẽ lại.
Robot không nhích thêm khi hộp đã vào hình vuông.

`stop_sim.py` (costmap Humble thật, hộp xuất hiện muộn khi robot đang chạy, sau đó 8 lần BT xoá):

| Hộp xuất hiện khi còn cách | Trước (xoá toàn bộ, depth xoá từ 0.60 m) | Chỉ xoá trừ vùng | Chỉ depth xoá từ 0.65 m | **Cả hai (bản mới)** |
|---|---|---|---|---|
| Có sẵn, hoặc 0.8 m | Dừng 0.67–0.73 m, nhích 0 | như trước | như trước | Dừng 0.67–0.72 m, nhích 0 |
| 0.7 m (trễ 0.3 s) | — | — | **Nhích 0.20 m, mất vết** | Dừng 0.55 m, nhích 0, vẫn chặn |
| 0.65 m | **Nhích 0.22 m, mất vết** | **Nhích 0.22 m, mất vết** | **Nhích 0.20 m, mất vết** | Dừng 0.51–0.53 m, nhích 0, vẫn chặn |
| 0.5 m | Đâm | Đâm | Đâm | Đâm (xuất hiện ngay trong vùng mù: giới hạn vật lý) |

- Ở 0.65 m, vết mất **trước** cả lần BT xoá đầu tiên. Hộp trượt vào dải 0.55–0.60 m nên không còn
  được đánh dấu. Tia tới tường phía sau đi qua ô của nó ở mép 0.6 m và xoá vết. Vì vậy cần cả
  hai thay đổi.
- Mô hình đã sửa ngày 25/11: Astra cắt 0.6 m theo **độ sâu dọc trục**. Trước đó `stop_sim.py`
  cắt theo khoảng cách 3D, nên vẫn thấy mặt trên hộp thấp ở trong vùng mù. Bảng 6.2 (14/11) đo
  với mô hình cũ, nên lạc quan hơn thực tế.

### 6.5 Vết người đi qua làm robot đứng chờ mãi (25–26/11)

**Sự cố trên robot** (chế độ camera 6.4):

| Lúc | Runtime | Chuyện gì xảy ra | Bằng chứng |
|---|---|---|---|
| 25/11 17:57–18:00 | `16e9779e28` (6.4) | Ba goal liên tiếp ABORTED. 122/122 khung depth toàn NaN (mọi thứ gần hơn 0.6 m), costmap còn khoảng 40 ô vật cản 0.35–1.1 m trước mũi mà không cảm biến nào thấy. RPP báo "collision ahead", Spin, ABORTED, lặp lại | log, không có bag |
| 26/11 16:14 | `987494ef26` (lọc LiDAR 8 cm, nguồn xoá sàn, Wait) | Người đi ngang trước robot đứng yên: bộ lọc cho lọt khoảng 80 % điểm của người | `runs/20261126_161421_person_cross`, bag có cloud depth |
| 26/11 17:14, 17:18 | `987494ef26` | Goal tới B ABORTED hai lần, robot không nhích. Local costmap còn 8 ô LETHAL ~0.95 m trước mũi, LiDAR không thấy gì ở đó. Depth chỉ có 1833 điểm hợp lệ, đều xa hơn 4 m, không thấy sàn | log, probe costmap, không có bag; gỡ bằng tay (xoá local costmap) |

**Nguyên nhân (chứng minh trên bag 16:14).** `costmap_replay.py` chạy bag thật qua
`nav2_costmap_2d` thật và tái hiện đúng các ô kẹt.
1. **Camera lệch yaw +8.25° so với TF** (nhìn lệch sang trái). Điểm depth lệch khoảng 14 cm ở 1 m
   và 28 cm ở 2 m so với chỗ LiDAR thấy cùng vật, nên bộ lọc 8 cm không khớp được chân người.
   Đo bằng `mount_check.py` (mục 6.6) trên 45 s robot đứng yên: như đang lắp, median 0.206 m, 0 %
   điểm trong 8 cm; chỉ xoay camera +8.25°, median 0.010 m, 100 %. LiDAR đúng: hướng chạy so với
   heading AMCL lệch −0.8 đến +2.2° trên ba đoạn thẳng. Mục 2 ghi "người dùng xác nhận lắp thẳng";
   số đo cho thấy không phải vậy.
2. **Chân người không nằm đúng chỗ LiDAR thấy.** Mặt quét 0.47 m cắt chân ở gần gối. Camera thấy
   ống chân và giày, mà khi bước thì giày ở trước hoặc sau gối tới 0.3 m. Sau khi bù yaw: 77–85 %
   điểm của người nằm trong 8 cm quanh điểm LiDAR, 91–100 % trong 15 cm, 100 % trong 25 cm.
3. **Gốc của việc vết không bao giờ mất là phần xoá.** Lớp depth chỉ xoá theo tia tới điểm qua
   được bộ lọc độ cao (0.08–1.2 m). Sàn bóng không trả về gì (NaN), nên phía sau chân người không
   có tia nào. Nguồn xoá theo sàn chỉ giúp khi camera thấy sàn; trên robot phần lớn sàn trong góc
   nhìn không trả về, và lúc 17:14 camera không thấy sàn trong 4 m.
4. Lệnh xoá trừ vùng 2.2 m (6.4) giữ đúng những vết đó khi BT gỡ kẹt. Recovery vì vậy vô ích.

### 6.6 Thiết kế cuối của chế độ camera (27–28/11)

Chỉ khi bật camera (ADR-0068 quyết định 4–7). LiDAR-only không đổi. Mọi thứ của 6.4 được giữ:
RPP T = 4 s, depth trong global costmap tới 2.0 m, BT xoá trừ hình vuông 2.2 m.

```
Astra /camera/depth/points ─┐
LiDAR /scan, EKF /odom ─────┴► depth_lidar_filter ─► camera/depth/points_unexplained ──────► 2 lớp depth: ĐÁNH DẤU (0.60–3.0 m)
                                                  ├► camera/depth/points_unexplained_wide ─► lớp depth global: vật nằm yên, rộng thêm 0.20 m cho planner
                                                  └► camera/depth/scan_low ───────────────► 2 lớp depth: chỉ XOÁ (0.65–3.0 m)
```

| Thành phần | Làm gì | Vì sao |
|---|---|---|
| Góc yaw camera | `camera_yaw` mặc định **0.144 rad** (+8.25°, đo 26/11). Khóa profile `CAMERA_YAW` đặt lại không cần build | Mục 6.5 nguyên nhân 1. Nếu camera bị chỉnh lại, đo lại bằng `mount_check.py` |
| Đánh dấu: `points_unexplained` | Bỏ điểm depth cách ≤ **0.15 m** chỗ LiDAR thấy vật trong khoảng 0.4 s trước tới 0.15 s sau stamp của cloud (khung `odom`, cả vệt chân người). Bỏ điểm trong 1.5° sát mép góc nhìn. Phần còn lại nở **5 cm** sang hai bên và ra phía sau (không về phía camera) | Cái LiDAR thấy (tường, chân người) do lớp LiDAR đánh dấu và tự xoá khi vật đi. Depth chỉ giữ phần mặt quét 0.47 m bỏ sót: hộp thấp, mặt bàn, thanh ngang |
| Planner: `points_unexplained_wide` | Vết của vật thấp **nằm yên ≥ 1 s** (ô 10 cm trong khung odom), nở **0.20 m** (đĩa ô 4 cm), chỉ trong global costmap, ở **lớp riêng `depth_wide_layer`** được `scan_low` xoá từ 0.60 m, và chỉ ở chỗ scan xoá lại được (0.70–2.99 m, trong góc nhìn trừ 1.5°) | Planner Smac 2D chỉ chừa bán kính nội tiếp 0.28 m tới vết, trong khi thân 0.80 × 0.56 m quét tới 0.49 m khi quay. Thiếu phần này, planner vạch đường lách mà robot không đi nổi: robot dừng sát hộp, trong vùng mù, và không thấy được khi hộp được dọn. Vật đang di chuyển thì không nở: để RPP dừng chờ (tách phản ứng tức thời khỏi thông tin dùng để lập đường) |
| Xoá: `scan_low` | LaserScan trong `camera_link`, bin 0.5°, đúng góc nhìn đo được (+28.9° trái, −27.1° phải). Mỗi bin: điểm 0.08–1.2 m gần nhất; không có thì điểm xa nhất ở mọi độ cao (kể cả sàn, tường cao); không có điểm nào thì **NaN, không xoá**. Chặn ở 2.99 m | Phân biệt "camera thấy trống" với "không có dữ liệu" (mục dưới) |
| Nav2 | Nguồn pointcloud: đánh dấu từ `points_unexplained`, không xoá, từ 0.60 m. Nguồn `low_scan`: chỉ xoá, `inf_is_valid`, tia 0.65–3.0 m | Lệch một ô giữa đánh dấu và xoá như 6.4 |
| Recovery | `Spin` → `Wait` 5 s trong cả hai cây BT | Spin quay camera khỏi thứ đang chặn và có thể để robot quay mặt vào tường. Robot không bao giờ tự lùi (ADR-0007) |

**"Camera thấy trống" khác "không có dữ liệu".** Một bin của `scan_low` chỉ xoá tới chỗ camera
thật sự có điểm trả về:
- có vật thấp trong bin: tia dừng ở vật đó, nên tia tới tường phía sau không còn xoá ô của hộp
  (lỗi 6.4 của nguồn xoá theo cloud);
- không có vật thấp nhưng thấy sàn, chân tường hay tường ở xa: khoảng trước điểm đó là trống thật,
  được xoá;
- không có điểm nào (sàn bóng, kính, khoảng trống, camera mù): **không xoá**. Vết ở đó giữ tới khi
  camera thấy lại chỗ đó, hoặc tới khi nó ra khỏi hình vuông 2.2 m và BT xoá.

**Vì sao các giá trị này** (sim mục 6.7 và bag 26/11):

| Giá trị | Thử | Kết quả |
|---|---|---|
| Ngưỡng lọc 0.15 m | 0.08 m | Giày của người đứng chắn bị đánh dấu, robot không đi tiếp (sim person_front ABORTED) |
| | 0.25 m | Chân đế thấp sát cột bị coi là của cột: robot đi sát cách 5 cm (low_by_post) |
| Khớp vệt LiDAR theo stamp (−0.4 / +0.15 s) | theo giờ nhận | Dưới tải CPU, người bước sát mũi xe (person_close) hỏng 2/3 lượt. Sau khi khớp theo stamp, cùng với sửa giờ của sim cho đúng stamp cảm biến: 6/6 đạt |
| Bỏ 1.5° sát mép | 0° | Ô 5 cm của điểm sát mép góc nhìn lòi ra ngoài góc nhìn, không tia nào của `scan_low` đi qua: phát lại bag 26/11, 4 ô như vậy ở lại mãi |
| Nở 5 cm | 0 | Planner chỉ giữ bán kính nội tiếp tới vết, còn camera chỉ thấy mặt trước của hộp: thân robot quẹt hộp khi đi vòng (sim low_front, cam_blind_box chạm 3–5 cm) |
| Không nở về phía camera | nở đủ vòng | Vật thấp lăn ngang qua ngay trước robot đang đứng, cách 0.69 m: phần nở phía camera nằm ở 0.64 m, dưới ngưỡng xoá 0.65 m, nên ở lại sau khi vật đi. Robot không đi tiếp (`low_cross`) |
| Planner thấy vật thấp rộng thêm 0.20 m | chỉ 5 cm như local | Hành lang 1.6 m, hộp giữa đường: planner vạch đường lách, robot lái lệch 15° rồi dừng cách hộp 0.49 m; dọn hộp thì robot kẹt. Có 0.20 m: dừng cách 1.57 m (planner báo không có đường), dọn hộp thì tự đi tiếp (sim `low_front`, `low_front_removed`) |
| Vết rộng ở lớp riêng, xoá từ 0.60 m | chung lớp depth (xoá từ 0.65 m) | Nav2 Humble bắt đầu tia ở số ô nguyên (cắt cụt): xoá từ 0.65 m thì khi xe đứng yên có 1–3 % ô ở 0.66–0.74 m không tia nào đi qua, đúng chỗ vết rộng (từ 0.70 m) rơi vào. Vết rộng sống lâu hơn cái hộp, planner báo "no valid path" tới khi goal ABORTED (`low_late_removed` 2/5). Lớp riêng xoá từ 0.60 m: không còn lỗ từ 0.62 m, 5/5. Lớp depth vẫn xoá từ 0.65 m: hạ xuống 0.60 m, hoặc chỉ vẽ vết rộng từ 0.80 m, thì planner lách hộp ngay sau khi RPP dừng và robot nhích vào vùng mù |
| Chỉ nở vật nằm yên ≥ 1 s | nở mọi vết | Vật thấp lăn ngang 0.3 m/s: planner lách sang đúng phía vật đang lăn tới, RPP thấy muộn (0.64 m), vật lăn qua ngay trong dải 0.65 m để lại vết không xoá được, goal ABORTED (`low_cross`). Chỉ nở vật nằm yên: robot dừng ở 0.71 m chờ vật qua rồi đi tiếp |
| Xoá từ 0.65 m | 0.70 m | Giữ được cả hộp chen vào 0.6 m, nhưng RPP dừng cách vật 0.61–0.73 m, tức trong dải đó: người hay vật đã đi vẫn kẹt (person_front, low_cross ABORTED) |
| RPP kiểm va chạm 0.75 m (lookahead 0.8, T 4 s) | 0.95 m (lookahead 1.0, T 5 s) | Robot dừng xa hơn (hộp có sẵn 0.93 m thay vì 0.67–0.73; người đứng chắn 0.24 m thay vì 0.04) nhưng số lượt kẹt gần như không đổi (3 / 66 so với 4 / 66), và robot cắt góc, sát vật thấp hơn 3–6 cm. Không đổi (mục 6.7, "Thử tầm RPP 1.0 m") |

**Không chọn:**
- Lọc theo thời gian tồn tại (≥ 3 lần trong 0.5 s): bỏ cả vật thấp đang di chuyển nhanh hơn
  0.25 m/s, và không sửa được vết kẹt (vết vẫn không ai xoá).
- Coi tia không trả về (inf) là trống tới 3 m: xoá cả chỗ camera không thấy gì, kể cả hộp thật
  trên sàn bóng.
- Xoá rộng hơn góc nhìn thật: xoá chỗ camera chưa từng nhìn.
- VoxelLayer, STVL, Collision Monitor: mục 6.3.

**Kiểm thử đơn vị:** `test_depth_scan.py` (bin không có dữ liệu là NaN, điểm thấp gần nhất, điểm xa
nhất, chặn 2.99 m, mặt bàn, góc nhìn, bỏ mép, khung xoay, nở 5 cm), `test_depth_filter.py` (chuỗi TF,
lưới LiDAR, vệt odom, các trường hợp thiếu dữ liệu), `test_camera_nav2_params.py`,
`test_camera_launch_scope.py`, `robot/tools/depth_camera/test_mount_check.py`.

### 6.7 Mô phỏng vòng kín và kết quả (28/11)

**Vì sao phải nâng sim.** Sim cũ (người là hình trụ, depth chỉ vẽ hộp, sàn trả về đủ) không tái hiện được
các lỗi trên robot 25–26/11. Sim mới (`robot/tools/nav2_bench/sim/`, README):
- người có hai chân, giày, thân. Mặt quét LiDAR 0.473 m cắt chân ở gần gối; camera thấy ống chân và giày,
  lệch tới 0.3 m trước hoặc sau gối khi bước;
- ảnh depth ray-cast 160×120 (`depth_render.py`): tường từ bản đồ cao 2 m, sàn bóng chỉ trả về 10 % pixel,
  nhiễu, dropout, mép phải mù từ 27°, lỗi lắp camera (yaw);
- giờ của sim theo stamp của cảm biến, có thể thêm tải CPU 2 lõi;
- lỗi camera: toàn NaN hoặc ngừng gửi 6 s;
- Nav2 V3 thật (planner, BT, RPP, costmap), robot giả `fakebot2`, hành lang chữ L rộng 1.6 m có cửa 0.9 m;
  `avoid_sim.sh` trên `map2` (hành lang ~2.9 m).

**Cấu hình so sánh** (cùng kịch bản, cùng seed):

| Tên | Là gì |
|---|---|
| B0 | LiDAR-only (V3, camera tắt) |
| B1 | Chế độ camera trên xe (runtime `987494ef26`, cùng phần camera với `041e6c3235`): lọc LiDAR 8 cm, xoá theo sàn, camera lệch 8.25° như thật, chính node lọc của runtime đó |
| C_uncal | Thiết kế cuối, camera lệch 8.25° chưa bù |
| C | **Thiết kế cuối** (mục 6.6), camera đã bù |
| C_load | C, thêm 2 lõi CPU bận suốt lượt chạy |

**Tiêu chí, cố định trước khi chạy** (`grade.py`):
- PASS: làm đúng việc của kịch bản. Kịch bản "phải đi tiếp" (người, vật lăn qua, vật được dọn, hành lang
  trống) phải SUCCEEDED; kịch bản "được phép dừng" (vật chắn để nguyên) chỉ cần không chạm.
- SAFE-STOP: không chạm, nhưng dừng hoặc ABORTED ở chỗ phải đi tiếp.
- FAIL: chạm người (giày, ống chân) hay vật thấp.
- Lượt sim khởi động hỏng (map server không lên) không tính và được chạy lại.

**Kết quả** (B0, B1: `~/amr_logs/nav2_bench/matrix4`, 28/11; C, C_load: thiết kế cuối có `depth_wide_layer`, `matrix6`, 29/11; số lượt PASS/SAFE-STOP/FAIL, trong ngoặc khoảng cách
footprint gần nhất):

| Kịch bản | B0 (1 seed) | B1 (2 seed) | C (3 seed; 5 seed cho 3 ca khó) | C_load (2 seed) |
|---|---|---|---|---|
| Hộp giữa hành lang hẹp (`low_front`) | F (−0.36) | P F (−0.17) | P P P (dừng ≥ 1.6 m) | — |
| … rồi dọn hộp (`low_front_removed`) | F | P S | P P P | — |
| Camera bị che 6 s, hộp phía trước (`cam_blind_box`) | F | F F (−0.27) | P P P (0.40) | — |
| Hộp ở góc cua (`low_turn`) | F (−0.05) | P P | P P P | — |
| … được dọn (`low_turn_removed`) | F | S P | P P P | — |
| Hộp xuất hiện 0.75 m trước mũi (`low_late`) | F | P P | P P P (0.59–0.62) | P P |
| … rồi dọn ngay (`low_late_removed`) | F | P S | P P P P P | S P |
| Vật thấp lăn ngang (`low_cross`) | P | P P | P P P P P | P P |
| Người đứng chắn rồi đi (`person_front`) | F (giày −0.25) | P P | P P P | P P |
| Người cắt ngang sát mũi (`person_close`) | P | P P | P P P P P | S P |
| Đi ngang, đám đông, đi theo sau | P | P | P | P, đi theo sau 1 S |
| Đi vòng hộp (`room`), chân đế sát cột, vật bên hông, hành lang trống | P (không chạy `room`; sát cột chỉ còn 0.06 m) | P | P (sát cột 0.21 m) | — |
| **Tổng** | **8 / 0 / 9** | **34 / 3 / 3** | **66 / 0 / 0** | **13 / 3 / 0** |

- C không chạm lần nào trong 82 lượt (kể cả dưới tải) và không kẹt lần nào khi máy rảnh. Bản ngày 28/11 (chưa có lớp riêng cho vết rộng) là 56 / 4 / 0 cùng các bài. B1, đúng phần camera đang trên xe, chạm 3 lần: hộp
  giữa hành lang hẹp và camera bị che.
- **C_uncal: 8 / 11 / 1.** Thiết kế cuối mà camera lệch 8.25° như hiện nay thì robot dừng oan khắp nơi (kể cả
  hành lang trống) và một lần chạm giày người trong đám đông. Vì vậy **góc camera phải đạt bước 1a mục 7
  trước mọi lượt có goal**.
- Bản trước hai sửa đổi cuối (ngày 28/11 sáng): `low_front_removed` 1/2 kẹt, `low_cross` 1/3 kẹt. Hai sửa
  đổi (vết rộng cho planner, không nở về phía camera) gỡ được cả hai.

**Hộp xuất hiện muộn** (yêu cầu giữ làm hồi quy, 27/11):

| Kiểm | Xuất hiện ở 0.60 m | 0.65 m | 0.70 m | 0.80 m |
|---|---|---|---|---|
| Toàn stack, hộp dày 20 cm (3 seed) | — | 3/3 không chạm, không nhích | 3/3 | — |
| `stop_sim`, tấm mỏng 4 cm, tường dày 1.2 / 2.5 m sau, **node lọc thật** (5 lượt) | 1 chạm, 3 mất vết và nhích 0.16–0.21 m, 1 giữ | **5/5 giữ, không nhích** | 5/5 | 5/5 |
| `stop_sim` cũ (scan tính trong sim, không qua node), tường 1.2 m | mất vết, nhích 0.17 | mất vết, nhích 0.16 | giữ | giữ |

Ca 0.65 m (mất vết, nhích 0.17 m) nay đạt với đường ống thật. Ở 0.60 m tấm xuất hiện ngay mép vùng mù: robot
không dừng kịp hoặc mất vết. Đây là rủi ro còn lại, xem dưới.

**Bag thật 26/11 16:14** (người đi ngang trước xe, `costmap_replay.py`, `nav2_costmap_2d` thật): runtime
trên xe để lại 4 ô vật cản trong làn của robot (kẹt); cấu hình cuối với góc camera đã bù để lại **0** ô trong
làn. Tám ô ngoài làn là mép bàn thật cao 0.755 m.

**CPU** (sim, % một lõi J5005, trung bình mỗi lượt): `depth_lidar_filter` 24.4 (B1 13.8; trên xe 26/11 bản
đầu 13), `controller_server` 9.5 (B1 11.2), `planner_server` 7.5 (B1 8.4). Tổng thêm khoảng 8 % một lõi so với
B1. Dưới tải 2 lõi: bộ lọc 26.5 %, kết quả như trên.

**Thử tầm RPP 1.0 m** (28–29/11, `~/amr_logs/nav2_bench/rpp_horizon`, chỉ sim; KHÔNG chọn). RPP Humble kiểm
va chạm trên cung lệnh từng bước một ô (5 cm) khi bước × thời gian còn dưới T, dừng khi qua carrot: tầm là
min(v × T, carrot) làm tròn xuống một ô. Ở 0.2 m/s, T = 4 s cho 0.75 m dù lookahead là 0.8 hay 1.0 m, nên phải
đổi cả hai: biến thể V = lookahead 1.0 m (max 1.0), T = 5 s, tầm 0.95 m; mọi thứ khác như C. Cùng tiêu chí
`grade.py`; C = matrix4/C (3 seed) thêm seed 4–5 cho ba ca kẹt.

| Kiểm | C (tầm 0.75 m) | V (tầm 0.95 m) |
|---|---|---|
| Ba ca kẹt × 5 seed, số lượt đạt: `low_cross` / `person_close` / `low_late_removed` | 4/5, 4/5, 3/5 | 4/5, 5/5, 3/5 |
| Toàn bộ 17 kịch bản × 3 seed + avoid ×3 + seed 4–5 ở trên (66 lượt) | 62 / 4 / 0 | 63 / 3 / 0 |
| Lượt kẹt kiểu local (RPP báo va chạm mãi, planner vẫn có đường) | 2 (`low_cross`, `person_close`) | 0 |
| Lượt kẹt kiểu global (planner "no valid path" sau khi vật đi) | 2 (`low_late_removed`) | 3 (`low_late_removed` ×2, `low_cross` ×1, dù đã dừng cách vật 0.76–0.88 m) |
| Khoảng dừng: `low_cross` / người đứng chắn (`person_front`) | 0.67–0.71 / 0.04 m | 0.73–0.85 / 0.24 m |
| Hộp góc cua (`low_turn`) / đi vòng hộp (`room`) / vật bên hông (`low_side`) | 0.19 / 0.35 / 0.34 m | 0.15 / 0.29 / 0.31 m |
| Tường ở góc L / cửa 0.9 m / thời gian hành lang trống | 0.34–0.35 / 0.15–0.16 m / 63.4–63.6 s | 0.30–0.32 / 0.15–0.16 m / 63.3–63.5 s |
| Hộp muộn toàn stack 0.65 / 0.70 m (3 seed) | 6/6 không chạm, giữ | 6/6 không chạm, giữ |
| `stop_sim` node thật, hai tường, 0.65–0.80 m / 0.60 m | giữ hết / 1 chạm, 2 mất vết, 1 giữ (4 lượt) | giữ hết / 0 chạm, 2 mất vết, 2 giữ (4 lượt) |

- Tầm dài hơn gỡ đúng kiểu kẹt nó nhắm (robot dừng trong dải 0.55–0.70 m), nhưng kiểu kẹt global còn
  nguyên: ở `low_late_removed` hộp xuất hiện khi mũi xe còn cách 0.75 m, robot dừng ở 0.60–0.64 m bất kể tầm.
  Lượt `low_cross` kẹt của V không lặp lại khi chạy lại cùng seed (4/4 SUCCEEDED, có bag): kẹt phụ thuộc
  thời điểm, không theo seed.
- Lookahead 1.0 m làm robot cắt góc: sát vật thấp ở góc cua, khi đi vòng và bên hông hơn 3–6 cm (không chạm).
- Lợi thật nhưng không phải mục tiêu: dừng xa người hơn 0.2 m.

**Rủi ro còn lại (đã chứng minh trong sim, chưa sửa):**
1. **Dải 0.55–0.74 m trước camera khi máy bận.** Nav2 bắt đầu tia xoá theo số ô nguyên (cắt cụt), nên khi xe
   đứng yên có vài ô gần 0.65 m không tia nào đi qua, còn RPP thường dừng robot cách vật 0.6–0.73 m. Vết nằm
   đúng chỗ đó thì ở lại sau khi vật đi: robot chờ rồi ABORTED, không chạm. Hai kiểu:
   - global (planner "no valid path"): do vết rộng nằm trong lỗ, đã sửa bằng lớp riêng `depth_wide_layer`
     (`1d853e86`). Trước khi sửa, C trên 5 seed kẹt `low_cross` 1/5, `person_close` 1/5, `low_late_removed` 2/5;
     sau khi sửa 15/15 đạt;
   - còn lại, chỉ thấy dưới tải 2 lõi (C_load 3/16: `person_close` kiểu global do vết 5 cm của lớp depth,
     `low_late_removed` và `person_follow` kiểu local). Đã thử và không chọn: nhớ chỗ vật vào vùng mù (làm kẹt
     sau khi vật lăn qua, `ce64e641`), RPP kiểm xa hơn (lookahead 1.0 m, T 5 s: số lượt kẹt gần như không đổi,
     cắt góc sát vật hơn), lớp depth xoá từ 0.60 m (robot nhích vào vùng mù). Đo trên xe ở bước 4 mục 7 (tuyến
     demo có fleet và Quest, máy bận như C_load).
2. **Vật thấp xuất hiện trong khoảng 0.6 m trước mũi** (hoặc tấm mỏng ở 0.60 m có tường sau): không dừng kịp
   hoặc mất vết. Tầm gần thật của Astra chưa đo (bước 1g mục 7).
3. **Hộp được dọn khi đã nằm trong vùng mù:** robot không biết, chờ rồi ABORTED (không tự lùi, ADR-0007).
4. Chỗ camera không có dữ liệu (kính, khoảng trống, camera bị che) không được xoá: vết ở đó chờ camera thấy
   lại hoặc ra khỏi hình vuông 2.2 m.
5. Vật thấp hơn 8 cm, vật hai bên và phía sau (ngoài góc nhìn) không thấy.
6. **Chân đế thấp nhô ra ≤ 0.15 m từ vật LiDAR thấy** (cột, chân bàn, chân tường): bộ lọc coi điểm của nó là
   "LiDAR đã thấy" nên lớp depth bỏ qua; robot chỉ tránh được nhờ khoảng cách giữ với vật LiDAR thấy. Sim khe
   cửa 0.9 m giữa hai cột (`door_bases`): không chân đế qua cách cột 0.15 m; chân đế 0.10 m qua **cách nó
   0.05 m**; 0.15 m và 0.20 m thì phần nhô quá 0.15 m được đánh dấu, robot dừng trước khe, không chạm. Không sửa:
   ngưỡng nhỏ hơn làm lại lỗi kẹt vì giày người đứng (0.08 m: `person_front` ABORTED). Kiểm trên xe ở bài T4
   (mục 7, bước 2).

**Review 29/11** (`~/amr_logs/nav2_bench/review1`, code `2791d533`):
- **Lệch góc camera:** 2° và 4°: 6/6 bài đạt; 8.25° (như xe 26/11): 1 đạt, 4 kẹt, **1 chạm** (đám đông). Dung
  sai thực tế khoảng 4°. `depth_lidar_filter` nay báo độ khớp camera–LiDAR ở độ cao mặt quét mỗi 30 s; lúc robot
  đứng yên nhìn tường: lắp đúng 99–100 %, lệch 2° ~35 %, 4° và 8.25° 0 %. Cảnh báo khi hai báo cáo liên tiếp dưới
  50 % (một báo cáo thấp đơn lẻ xảy ra khi người đi ngay trước camera).
- **Khi máy bận** (2 lõi bận): 11/12 đạt (tổng cùng `matrix6`: 24/28, không chạm). Bộ lọc xử lý cloud khi nó
  đã cũ 80–100 ms (tối đa 363 ms), mất 50–60 ms (tối đa 146 ms); 0–2 cloud mỗi 30 s bị bỏ qua so sánh với LiDAR
  vì scan cũ hơn 0.3 s. Vòng điều khiển trễ không liên quan tới lượt kẹt (lượt đạt có 194 lần trễ).

### 6.8 Khoảng cách tới người và chế độ suy giảm (30/11)

**Khoảng cách tới người.** Ở `person_front` (sim, bản `1d853e86`), robot dừng cách mũi giày **0.32 m** rồi đứng
yên. Con số 0.03 m trong báo cáo trước đo được sau khi người bước 0.3 m về phía robot đang đứng.
- Runtime cũ dừng cách 0.52 m, vì nó đánh dấu cả giày (nhưng cũng để lại vết oan). LiDAR-only chạm giày.
- Nguyên nhân: RPP kiểm va chạm min(v × T, carrot) phía trước. Gần vật, giảm tốc theo cost hạ v về
  `regulated_linear_scaling_min_speed` 0.1 m/s, và ở đó T = 4 s chỉ còn 0.4 m tới gối mà LiDAR thấy.
- Bộ lọc vẫn bỏ điểm giày nằm trong 0.15 m quanh vệt gối. Đánh dấu lại giày (tol nhỏ hơn) là đi ngược bản
  sửa vết oan.
- `person_perception` (giảm tốc theo RGB) không chạy cùng `robot nav`. Bật nó cũng không giúp: chậm hơn thì
  v × T ngắn hơn.
- Footprint dài hơn ở phía trước thì cần vòng xoay tại chỗ 0.62 m thay vì 0.49 m. Không chọn.

Chọn **T = 6.0 s** (`CAMERA_RPP_TIME_TO_COLLISION`). Sàng lọc seed 1, `~/amr_logs/nav2_bench/rpp_T`; người đo
lúc robot đang chạy:

| Kịch bản | T 4 (C) | **T 6** | T 8 |
|---|---|---|---|
| `person_front`: robot dừng, cách giày (m) | 0.32 | **0.43** | 0.40 |
| `person_close` / `person_follow` (m) | 0.23 / 0.52 | **0.27 / 0.63** | 0.24 / 0.55 |
| `crowd_oncoming`, ngang (m) | 0.12 | 0.12 | 0.09 |
| Vật thấp, tự đi tiếp, khe cửa, tường (13 kịch bản) | | như C | như C |

T = 8 s (cả carrot ở 0.1 m/s) không thêm gì. Kết quả nhiều seed: mục 6.9.

**Chế độ suy giảm.** Trước bản này, camera mù khi robot đang chạy chỉ sinh cảnh báo. Robot giữ nguyên tốc
độ trong khi vật thấp LiDAR không thấy không được thấy nữa. Nay bộ lọc giới hạn 50 % tốc độ trong lúc đó
(mục 8). Sim `cam_blind_late` / `cam_stall_late`: kết quả ở mục 6.9.

### 6.10 Vết giày, tem trễ của Astra và lỗi crash planner (1–2/12)

**Vết giày (robot 1/12).** Người đứng sát robot để lại vết giày gần hơn 0.6 m, chỗ camera không còn thấy để xoá.
Robot đứng yên nhiều phút sau khi người đã đi.
- `depth_lidar_filter` nhớ vết nào lúc đánh dấu nằm trong 0.45 m quanh một điểm LiDAR (`attach_radius`), tức là vết
  đi cùng một thứ LiDAR thấy (chân người).
- Khi LiDAR không còn thấy gì gần vết đó 1 s (`attach_release`), bộ lọc xoá vết theo tia từ camera.
  Hai lớp depth xoá theo tia này từ 0 m, trong `release_hold` 1 s. Lớp rộng của planner có quạt tia rộng hơn.
- Vật thấp cạnh tường, cột, chân bàn vẫn giữ vết, vì LiDAR luôn thấy thứ bên cạnh nó.
- Replay bag 1/12 14:58–15:00 qua costmap Nav2 thật và bộ lọc thật:
  - không xoá: cuối replay còn 6 ô, 2 ô trong làn;
  - có xoá: còn 0 ô.

**Tem trễ.** Astra đóng tem cloud khoảng 125 ms sau lúc chụp: độ khớp với LiDAR lên từ 37 % thành 70 % khi lùi tem 125 ms.
Bộ lọc dùng `cloud_delay` 0.125 s. Tác dụng lên lỗi thật chưa đo được:
- chỉ số là ô depth-only còn lại trong dải 0–0.65 m trước camera sau mỗi lần xoay tại chỗ;
- replay cùng bag 1/12, trước và sau: giống nhau;
- trên robot, chỉ 1 trong 15 lần xoay để lại ô như vậy.

**Crash planner (2/12).** `planner_server` chết SIGSEGV giữa goal: trong sim lúc 11:47, trên robot lúc 17:04. Nav2 tắt,
mọi goal sau đó bị từ chối. Core dump của lần trong sim:
- heap hỏng, phát hiện trong `laser_geometry::projectLaser_`;
- hàm này được gọi từ callback `low_scan` của lớp depth;
- callback chạy trong luồng của TF listener (`MessageFilter::transformReadyCallback`).

Nguyên nhân: `ObstacleLayer` của Humble chiếu mọi nguồn LaserScan bằng một `LaserProjection` dùng chung, không khoá.
Bộ cache cos/sin của nó được cấp phát lại mỗi khi hình học scan đổi. Từ khi tia xoá được gửi dạng scan (360°, 720 tia)
cạnh `low_scan` (56°) trong cùng một lớp, mỗi lần xen kẽ đều cấp phát lại. Luồng TF và executor lại chạy hai scan
cùng lúc.

Cách sửa: tia xoá gửi dạng PointCloud2, là các điểm cuối tia (`camera/depth/points_release`, `..._wide`). Đó đúng là
những điểm Nav2 chiếu scan ra, nên cách xoá như cũ nhưng không qua projector. Mỗi lớp chỉ còn một LaserScan;
`test_camera_nav2_params.py` kiểm điều này. Lần chết trên robot không có core (đĩa đầy), nên nguyên nhân ở đó là suy
ra: cùng cấu hình, cùng luồng.

## 7. Nghiệm thu trên robot (kế hoạch thống nhất, 28/11)

Mục tiêu là **xác nhận và tinh chỉnh**, không phải tìm lại những lỗi sim đã bắt được (mục 6.7). Mỗi
bước có bag, tiêu chí đạt viết trước, và cách quay lại. Kết quả mỗi bước được phân tích trên bag trước
khi sang bước sau. Bước nào không đạt thì dừng, rồi đưa đúng bag đó vào sim.

**Nguyên tắc chung**
- Bước 0 (deploy) và mọi bước có goal đều cần chủ robot đồng ý. Có người cầm E-stop. Tốc độ giữ như V3
  (0.20 m/s).
- Không build hay chạy test trên MiniPC trong buổi thử. Trước mỗi lượt kiểm `uptime`, load nên dưới 8.
- Bag: `DEPTH=1 robot/tools/ops/record_session.sh start <thư mục mới>` cho bước 1–3 (ngắn, 2–6 MB/s).
  Bước 4–5 ghi không có `DEPTH`.
- Quay lại ở mọi bước: `robot nav --no-camera` (Nav2 dùng nguyên file params và cây BT), hoặc trả profile
  về runtime đang dùng.
- Sonar chỉ `off` hoặc `shadow`. Không `enforce`.

**Bước 0. Deploy** (cần đồng ý)
- Stage runtime từ commit đã review của nhánh này (`robot/scripts/stage-runtime`, `runtime-deploy.md`).
- Profile thử trỏ `SCT_OVERLAY` tới runtime mới, `ENABLE_CAMERA=true`, để trống `CAMERA_YAW` (dùng 0.144).
- Đạt: log launch có dòng `camera mode: … marks what the LiDAR does not see (the planner 0.20 m wider) …`
  kèm thư mục `camera_nav2_*`. `robot status` không có lỗi.

**Bước 1. Đứng yên, không goal (~15 phút)**

| # | Làm | Đạt |
|---|---|---|
| 1a | Đỗ robot nhìn vào tường và đồ đạc cách 1–3.5 m, ghi 45 s, chạy `python3 robot/tools/depth_camera/mount_check.py <thư mục>` | Dòng `as mounted`: median < 0.02 m, ≥ 90 % điểm trong 8 cm. Không đạt: đặt `CAMERA_YAW` bằng số `camera_yaw :=` mà công cụ in ra, chạy lại nav, đo lại |
| 1b | Sàn trống 2 phút | Không có ô depth nào trên RViz (local và global). Ghi lại dòng log 30 s của `depth_lidar_filter` (số điểm đánh dấu, % bin không có dữ liệu) |
| 1c | Một người đi ngang trước mũi 3 lần (như bag 26/11 16:14), rồi đứng chắn 10 s và bước đi | 2 s sau khi người đi, không còn ô depth nào trong làn 0.3–1.6 m trước mũi |
| 1d | Hộp xốp 10–15 cm cách mũi 1.0 m trong 30 s, rồi nhấc đi | Ô của hộp hiện ra khi đặt. Nhấc đi thì ô mất trong ≤ 1 s nếu phía sau có sàn hoặc tường camera thấy. Nếu không mất, ghi lại nền phía sau (giới hạn đã biết, mục 6.6) |
| 1e | CPU trong lúc 1b–1d, và log 30 s của `depth_lidar_filter` | `depth_lidar_filter` ≤ ~25 % một nhân (sim 24–28 %; trên xe 26/11 bản đầu 13 %). Load không cao hơn phiên 26/11 14:17 quá 1. Log: cloud cũ ≤ ~150 ms khi xử lý, "camera vs LiDAR" ≥ 90 % lúc đứng yên nhìn tường |
| 1f | Rút USB camera 10 s rồi cắm lại | Nav2 vẫn chạy LiDAR-only, không node nào chết |
| 1g | Tầm gần nhất thật của Astra: đẩy hộp xốp thẳng từ 1.0 m về 0.4 m trước camera, chậm, ghi bag | Ghi khoảng cách (dọc trục) mà điểm depth của hộp biến mất. Sim đang giả định 0.60 m; nếu thật ra nhỏ hơn thì rủi ro "tấm mỏng xuất hiện sát mũi" (mục 6.7) nhỏ đi |

**Bước 2. Hộp xốp, có goal** (T1–T3 của `perception-navigation.md` mục 6; mỗi bài 3 lần)

| # | Bố trí | Đạt (sim mục 6.7) |
|---|---|---|
| T1 | Hành lang rộng, hộp giữa đường, cách ≥ 2 m | Đi vòng, không chạm, SUCCEEDED, không recovery |
| T2 | Lối hẹp: hộp để lối < ~1.0 m tới tường hay đồ vật; dọn hộp sau 10–20 s | Dừng cách hộp ≥ 1.0 m, đứng chờ, không nhích. Dọn hộp thì tự đi tiếp cùng goal |
| T3 | Như T2, hộp để nguyên | Không chạm, không nhích, goal ABORTED sau khoảng 35–40 s |
| T3b | Người đặt hộp xuống trước robot khi mũi còn cách ~1.2 m | Dừng, không chạm, không nhích sau đó |
| T4 | Khe ~0.9 m giữa hai vật LiDAR thấy (thùng, chân bàn); tấm xốp cao 8–10 cm nhô ra 0.10 m rồi 0.15 m từ chân một bên, goal qua khe | Không chạm tấm xốp: đi qua (sim: cách chân đế 0.05 m) hoặc dừng trước khe (sim với 0.15 m). Ghi khoảng cách nhỏ nhất từ bag. Chạm thì ghi lại, đây là giới hạn mục 6.7 ý 6 |

- Đo bằng `python3 robot/tools/depth_camera/stop_check.py <bag>.db3`: lúc có vết, lúc lệnh về 0, khoảng
  cách cuối, thời gian chờ.
- **Không** thử trên xe hộp xuất hiện gần hơn 0.8 m. Sim đã cho thấy giới hạn đó: robot dừng ở 0.62 m,
  và nếu hộp được dọn thì không tự đi tiếp (mục 6.7).

**Bước 3. Người** (người thật đi bình thường, mỗi bài 3 lần)
- Người đứng chắn giữa đường rồi bước đi.
- Người đi ngang cách mũi khoảng 1 m.
- Hai, ba người đi ngược chiều dọc hành lang.
- Một người đi chậm phía trước robot.

Đạt: không chạm, không ABORTED, và robot không đứng chờ quá 10 s khi đường đã trống.

**Bước 4. Tuyến demo, camera bật, 2 lượt** (có fleet và Quest như phiên 26/11)
- So với `runs/20261126_141743_B_fleet_tour`: thời gian từng chặng, recovery, CPU, tuổi scan.
- Đạt: hoàn tất. Mỗi lượt không thêm quá 1 lần dừng ngắn do depth (`stop_check.py`). CPU tổng không tăng
  quá khoảng 5 điểm %.

**Bước 5. Sonar shadow** (sau bước 4, cần đồng ý): `robot nav --camera --sonar shadow` trên tuyến demo, có
bag. Đếm offline số lần guard "sẽ giảm tốc" oan (`sonar-perception.md`). Không bật enforce.

## 8. Khi camera hỏng

| Lúc | Hành vi | Kiểm ở |
|---|---|---|
| Lúc khởi động: không có USB hoặc driver, hoặc runtime cũ | Launcher về LiDAR-only kèm WARNING; Nav2 dùng nguyên file params (T = 1) | test launcher, `test_camera_nav2_params.py` |
| Đang chạy: driver chết hoặc rút USB | Driver không có `respawn` hay `on_exit` nên launch vẫn chạy. `expected_update_rate: 0.0` giữ layer "current", local costmap vẫn cập nhật từ LiDAR. RPP vẫn giữ T = 4 tới hết phiên | `costmap_check.py` |
| Vết depth cũ sau khi camera chết | Giữ nguyên (ObstacleLayer không tự phai, `scan_low` không còn tia). Mất khi ra khỏi cửa sổ 3 × 3 m, hoặc khi BT xoá phần ngoài hình vuông 2.2 m | `costmap_check.py`; sim `cam_stall_box` |
| Camera còn chạy nhưng không thấy gì (che, chói, NaN) | `scan_low` toàn NaN: không xoá gì. Vết cũ giữ, vật thấp trước mũi không bị quên | sim `cam_blind_box` |
| `depth_lidar_filter` chết (chế độ camera) | Launch khởi động lại sau 2 s (`respawn`). Trong lúc đó hai lớp depth không đánh dấu, không xoá, vết cũ ở lại; LiDAR và RPP vẫn chạy. Giới hạn tốc độ đã gửi trước đó vẫn còn trong controller; bộ lọc mới tự quyết lại sau 1–2 s | `test_camera_launch_scope.py` (cờ respawn); hành vi giống camera ngừng gửi (`cam_stall_box`) |
| Camera ngừng gửi hoặc LiDAR ngừng gửi > 2 s | Bộ lọc ghi WARN mỗi 10 s (`no depth cloud` / `no LiDAR scan`) | code `depth_lidar_filter.py` |
| **Camera mù khi robot đang chạy** (ngừng gửi, hoặc ≥ 80 % các hướng trong ±20° giữa không có dữ liệu, quá 1 s) | **Chế độ suy giảm (30/11):** bộ lọc gửi `speed_limit` 50 % cho controller (`nav2_msgs/SpeedLimit`, RPP hỗ trợ sẵn), nhắc lại mỗi giây. Thấy lại liền 2 s thì bỏ giới hạn. Vật thấp LiDAR không thấy vẫn không được thấy trong lúc đó: chậm một nửa cho camera gấp đôi thời gian quay lại trước khi tới vật. Bag robot 26/11: phần giữa thiếu dữ liệu tối đa 28 %; sự cố 25/11 17:57: 100 % | `test_depth_scan.py` (`BlindWatch`); sim `cam_blind_late`, `cam_stall_late`, `cam_blind_clear` |
| Góc camera lệch | Bộ lọc ghi WARN khi camera và LiDAR không khớp ở độ cao mặt quét trong một phút; lệch tới ~4° vẫn chạy đúng trong sim, 8.25° thì không | review 29/11, mục 6.7 |
| Không có scan LiDAR mới (> 0.3 s) hoặc chưa có TF tĩnh | Bộ lọc cho qua mọi điểm depth như camera thường (đánh dấu cả chân người). Không có odom: không có vết rộng cho planner | `test_depth_filter.py` |
