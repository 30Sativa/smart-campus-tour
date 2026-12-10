# robot_navigation

Localization (map_server + AMCL) và navigation trên **map đã lưu** cho AMR.
Package này bổ sung phase "chạy production" sau khi đã build map bằng
`robot_control`.

## Workflow tổng thể (3 bước)

```
BƯỚC 1 — BUILD MAP (chọn 1 trong 2 case, đều dùng slam_toolbox):

  Case A: map unknown, tự khám phá (kiểu robot hút bụi)
    ros2 launch robot_control auto_explore.launch.py          # robot thật
    ros2 launch robot_control sim_auto_explore.launch.py      # Gazebo

  Case B: điều khiển tay, quét build map
    ros2 launch robot_control manual_mapping.launch.py        # robot thật
    ros2 launch robot_control sim_manual.launch.py            # Gazebo

BƯỚC 2 — LƯU MAP (khi map trong RViz đã kín):
    ros2 run nav2_map_server map_saver_cli -f \
        /maps/campus_map
    # tạo /maps/campus_map.yaml + /maps/campus_map.pgm trên volume host
    # ./robot_maps:/maps; không lưu map robot thật vào source/image.

BƯỚC 3 — NAVIGATE trên map đã lưu (KHÔNG chạy SLAM nữa):
    ros2 launch robot_navigation navigation.launch.py \
        robot_id:=robot_01 \
        map:=/maps/campus_map.yaml \
        enable_camera:=false                                 # robot thật
    # enable_camera:=true khi camera đã calibrate xong (Phase 2 mục 3).
    # Sau khi lên: PHẢI đặt "2D Pose Estimate" trong RViz. AMCL không tự
    # đoán robot đang ở gốc map.
    ros2 launch robot_navigation localization.launch.py \
        robot_id:=robot_01 map:=/maps/campus_map.yaml        # AMCL standalone
    ros2 launch robot_navigation sim_navigation.launch.py    # Gazebo (map co san)
    # Gui goal: RViz "Nav2 Goal", hoac bus_manager (/go_to_stop).
    # RViz KHONG tu mo; them rviz:=true neu muon xem.

LUU Y robot that: KHONG co map mac dinh. Quen map:= se bao loi ro rang roi dung.
       Sim thi da co san maps/warehouse_12x12 (khop world Gazebo), khong can map:=.
```

## Launch files

| File | Mục đích |
|---|---|
| `localization.launch.py` | map_server + AMCL + lifecycle manager; standalone cần truyền `map:=...` |
| `navigation.launch.py` | Robot thật: bringup + LiDAR + AMCL + Nav2 trên map đã lưu |
| `sim_navigation.launch.py` | Gazebo: mode_manager + relay + AMCL + Nav2 trên map đã lưu |
| `remote_rviz.launch.py` | Laptop: relay TF + adapter scan visualization; thêm `rviz:=true` để mở RViz |

Cờ chung: `rviz:=true` mở RViz (mặc định tắt); `camera_enable_color:=true` bật
RGB cho Phase 4 (mặc định tắt để tiết kiệm băng thông USB). `enable_camera` mặc
định false — chỉ bật Astra sau khi mount đã được hiệu chuẩn; bộ
`camera_x/y/z/roll/pitch/yaw` **phải** là số Phase 2 đã hiệu chỉnh.

## Nav2 baseline (A→B trên robot thật)

**Baseline tạm thời: cả 4 sonar OFF trong Nav2.**
`robot/ros2_ws/src/robot_control/config/nav2_params.yaml` loại `sonar_layer`
khỏi danh sách `local_costmap.plugins` và giữ block của nó với `enabled: false`.
LiDAR và depth giữ nguyên. Bridge vẫn publish Range để quan sát; đây không phải
lệnh tắt nguồn cảm biến. **Không nạp lại `sonar_layer`**: nguyên nhân gốc và lý do
nằm ở `robot/docs/sonar-perception.md` mục 2. Sonar vào navigation bằng đường khác,
tuỳ chọn: `sonar_mode:=shadow|enforce` (Nav2 `collision_monitor` giữa controller và
velocity_smoother, không costmap, không huỷ goal; ADR-0069). Mặc định `off` = baseline.

### Remote RViz trên laptop (workaround/debug)

**Trạng thái:** relay TF đã hardware regression PASS theo người vận hành;
adapter scan mới bên dưới **READY FOR HARDWARE TEST**, validation còn pending.

Trong A/B test trên routed Wi-Fi, `/tf` ở MiniPC vẫn đều nhưng subscriber
RELIABLE trên laptop có lúc stall nhiều giây. BEST_EFFORT ở laptop rồi relay
local sang RELIABLE đã giải quyết stall/`queue is full` trong regression đó.
RViz vẫn có thể treo khi bật LiDAR sau vài phút, kể cả với llvmpipe hoặc
Local Costmap BEST_EFFORT + VOLATILE. Lúc treo, process còn sống, CPU thấp,
main thread nằm ở `futex_wait_queue`. GDB theo báo cáo người vận hành:

```text
VisualizationManager::onUpdate -> Executor::execute_subscription
-> LaserScan callback -> TFFrameTransformer / TFWrapper::waitForTransform
-> tf2_ros::Buffer::waitForTransform -> BufferCore::addTransformableRequest
```

Evidence định vị UI bị block trong đường LaserScan/TF transform request;
chưa đủ chứng minh mutex owner, toàn bộ chuỗi deadlock hoặc lỗi của một phiên
bản TF2 cụ thể. Đây không phải bằng chứng publisher `/scan` hay Nav2 bị lỗi.

Chỉ chạy launch này **trên cùng laptop với RViz**:

```text
MiniPC /tf --BEST_EFFORT qua mạng--> laptop tf_rviz_relay
          --RELIABLE--> /robot_01/tf_rviz --> RViz
                                     \--> scan_rviz adapter (TF buffer riêng)
MiniPC /tf_static --------------------------> RViz (giữ nguyên)
                 \-------------------------> scan_rviz adapter (giữ nguyên)
MiniPC /robot_01/scan --BEST_EFFORT--> scan_rviz adapter
                     --BEST_EFFORT--> /robot_01/scan_rviz (PointCloud2, frame map)
                                     --> RViz PointCloud2 (Fixed Frame map)
```

Adapter lookup `target_frame <- scan.header.frame_id` tại chính
`scan.header.stamp` với timeout **0**. Thiếu TF, extrapolation, frame không
kết nối hoặc stamp 0: bỏ scan ngay, không retry/chờ/queue và không dùng TF
latest. Range không finite hoặc ngoài `[range_min, range_max]` bị loại;
output chỉ có XYZ FLOAT32 trong frame đích, giữ nguyên stamp scan. Một rigid
transform dùng cho cả scan tại timestamp tia đầu, **không deskew từng tia**
theo `time_increment`, không giữ intensity hoặc cấu trúc beam của LaserScan.
Đây là cloud visualization, không dùng cho localization hoặc navigation.

`PointCloud2` Humble vẫn dùng TF message filter, nên chỉ đổi loại display
không đủ. Cloud phải có `header.frame_id` **bằng** Fixed Frame của RViz.
Trong [BufferCore Humble](https://github.com/ros2/geometry2/blob/humble/tf2/src/buffer_core.cpp),
`addTransformableRequest` trả ngay khi target == source, trước mutex request.
Default adapter/config remote đều dùng `map`, tránh request transform giữa
hai frame cho LiDAR trong UI. Đây là workaround có mục tiêu, không phải sửa
TF2 hay bảo đảm mọi display khác không thể block.

Trên laptop ROS 2 Humble, từ repo root, build/source package mới. Dependency
thêm là package ROS chuẩn `tf2_ros_py`, `sensor_msgs`, `sensor_msgs_py`,
`std_msgs`; cần RViz và `nav2_rviz_plugins` như viewer hiện có:

```bash
source /opt/ros/humble/setup.bash
cd robot/ros2_ws
colcon build --symlink-install --base-paths src/robot_navigation
source install/setup.bash
ros2 launch robot_navigation remote_rviz.launch.py robot_id:=robot_01 rviz:=true
```

Dùng cùng ROS domain/discovery với robot như môi trường remote debug đã hoạt
động; launch không cấu hình network, systemd hoặc Tailscale. Không source
`robot/scripts/source-minipc` trên laptop vì script đó nạp môi trường MiniPC.
Nếu robot không namespace, bỏ `robot_id:=robot_01`: output là `/tf_rviz` và
`/scan_rviz`. `robot_id` namespace scan input, hai output và topic RViz;
TF input robot vẫn global, không prefix frame ID. `use_sim_time:=true` chỉ
dùng khi debug simulation có `/clock`. Mặc định `rviz:=false` chạy hai helper
thôi, theo quy ước launch headless của repo.

Config remote mặc định:
`robot/ros2_ws/src/robot_navigation/rviz/remote_navigation.rviz` (LiDAR cloud
ON, Fixed Frame `map`). Adapter lấy `target_frame: map` từ
`robot/ros2_ws/src/robot_navigation/config/scan_rviz.yaml`. Trước khi AMCL có
initial pose/`map -> odom`, scan có thể bị drop hết; đặt `2D Pose Estimate`
đúng vị trí thật, không thêm static `map -> odom` để che lỗi.

Layout remote lưu docking bằng `Window Geometry / QMainWindow State` của
Qt 5 / RViz2 Humble: `Displays` và `Navigation 2` bên trái, bản đồ ở giữa,
`Views` bên phải. Sau khi build/source bằng lệnh trên, mở launch, đóng rồi
mở lại cùng lệnh để xác nhận layout được giữ trên laptop; `Astra depth`
phải vẫn OFF. Test Qt offscreen kiểm tra restore và save/restore, chưa thay
cho kiểm chứng GUI RViz thực tế hoặc bảo đảm mọi phiên bản Qt/RViz khác.
Nếu cần chỉnh docking cho phiên bản khác, mở bản sao config trong RViz,
kéo panel và dùng **File → Save Config**, rồi chỉ chép giá trị
`QMainWindow State` về config remote để giữ nguyên Displays/topic/QoS/camera.

Để debug trong `odom`, chuẩn bị bản config RViz với Fixed Frame `odom` và
bản params với `target_frame: odom`, rồi truyền **cả hai**:

```bash
ros2 launch robot_navigation remote_rviz.launch.py robot_id:=robot_01 rviz:=true \
  rviz_config:=/path/to/remote_odom.rviz scan_params_file:=/path/to/scan_odom.yaml
```

Không chỉ đổi Fixed Frame trong UI khi adapter đang chạy: mismatch sẽ đưa
LiDAR vào đường TF request cũ. Custom config phải dùng PointCloud2 topic
`scan_rviz`, không bật lại LaserScan topic `scan`.

Relay chuyển nguyên `TFMessage`, không sửa timestamp/frame/transform, dùng
KEEP_LAST depth 100 và VOLATILE ở cả hai đầu (depth dynamic TF của Humble).
Chỉ RViz và adapter trong launch riêng được remap `/tf`; `/tf_static` đi trực
tiếp như cũ. Scan/cloud dùng KEEP_LAST depth 1, BEST_EFFORT, VOLATILE; không
giữ backlog scan. Không include bringup/Nav2, không đổi `/scan`/`/tf` gốc,
không tăng queue RViz và không tự bật helper trong runtime MiniPC. AMCL/Nav2/
costmap vẫn đọc `/robot_01/scan` trực tiếp. Config navigation gốc không đổi.
Dừng launch là bỏ workaround. Chỉ chạy một instance cho mỗi output; các
topic ROS output vẫn có thể được máy khác trong domain subscribe.

Test package sau build/source (từ `robot/ros2_ws`):

```bash
colcon test --packages-select robot_navigation
colcon test-result --test-result-base build/robot_navigation --verbose
```

Hardware checklist (chưa thực hiện cho adapter mới):

1. Giữ runtime native trên MiniPC như cũ; trên laptop dừng viewer/relay cũ,
   chạy launch mới. TF relay phải tiếp tục regression PASS. Với Discovery
   Server, graph CLI có thể không đầy đủ; xem
   `robot/docs/network-ros-discovery.md` trước khi kết luận endpoint thiếu.
2. Xác nhận cloud có frame `map`, stamp nguồn scan; LiDAR display là
   PointCloud2 đọc `/robot_01/scan_rviz`, Fixed Frame `map`. Scan phải khớp map
   sau initial pose. Chạy ít nhất 20–30 phút, kiểm tra UI vẫn tương tác được,
   rồi bật từng display khác để phân biệt trigger.
3. Trước khi có TF, hoặc thử bản adapter params với frame chưa tồn tại:
   không có cloud mới, UI vẫn responsive, `/robot_01/scan` và Nav2 trên MiniPC
   vẫn hoạt động. Khôi phục config/TF: chỉ scan mới được vẽ, không replay
   backlog. Có thể dùng `ros2 topic echo /robot_01/scan_rviz sensor_msgs/msg/PointCloud2
   --qos-reliability best_effort --once` để kiểm tra header khi graph thiếu.
4. Nếu còn treo, lấy backtrace tất cả thread và ghi các display đang bật.
   Nếu scan drop liên tục: kiểm tra tuổi TF, clock và frame chain; không dùng
   latest TF hoặc timeout dài để che lỗi. Chuyển động nhanh có thể làm cloud
   lệch vì không deskew; adapter không sửa clock lệch, TF thiếu hay outage.

### RViz Nav2 và bật/tắt hiển thị từng sensor

Mở riêng RViz sau khi build/source package trên máy có desktop:

```bash
# Robot chạy robot_id:=robot_01 (cách chạy chuẩn):
ros2 run rviz2 rviz2 -d "$(ros2 pkg prefix --share robot_navigation)/rviz/navigation.rviz" \
  --ros-args -r __ns:=/robot_01
# Robot chạy không namespace (robot_id:=''): bỏ dòng --ros-args.
```

Hoặc thêm `rviz:=true` vào lệnh launch navigation hiện tại. RViz vẫn OFF mặc định.
Layout có map, global/local costmap, footprint, LiDAR, depth, AMCL particles,
global path, RPP transformed path, TF và công cụ Nav2 Goal.
Trong **Displays → Sonar - display only**, bốn mục Front Left / Front Right /
Rear Left / Rear Right có màu riêng và đều bỏ tick sẵn. Tick từng mục để xem
Range khi test lại; các checkbox chỉ thay đổi hiển thị, không đổi costmap,
publisher hay nguồn điện sensor. TF cũng có thể bật riêng để kiểm tra hướng.

Mọi topic trong file là **tên tương đối** (`map`, `scan`, `initialpose`, ...),
resolve theo namespace của RViz: `__ns:=/robot_01` → `/robot_01/map`,
`/robot_01/initialpose`; không namespace → `/map`. Panel Navigation 2 cũng gửi
`navigate_to_pose` trong cùng namespace. Một file dùng cho mọi robot, không cần
sửa tay topic. `rviz:=true` trong `navigation.launch.py` tự gắn namespace theo
`robot_id`. TF vẫn global (`/tf`), Fixed Frame vẫn là `map`.
Dropdown chọn topic của RViz đưa ra tên tuyệt đối; nếu chọn rồi Save Config thì
gõ lại dạng tương đối (test contract sẽ báo nếu file có topic bắt đầu bằng `/`).

Các mô tả sonar bên dưới chỉ áp dụng khi layer được bật lại sau kiểm chứng.

```
Goal / tour waypoint
   │
   ▼
BT Navigator  ── navigate_to_pose_no_backup.xml (KHÔNG auto BackUp)
   ├── Planner Server      : nav2_smac_planner/SmacPlanner2D
   ├── Controller Server   : RegulatedPurePursuitController (RPP)
   └── Behavior Server     : Spin / Wait / DriveOnHeading / BackUp*
   │
   ▼
Velocity Smoother ─► cmd_vel_nav ─► ModeManager ─► cmd_vel ─► STM32 ─► motors
```

`*` BackUp vẫn được **load** để test tay qua action interface, nhưng BT mặc
định **không bao giờ gọi** nó. Lý do trong
[ADR-0007](../../../../docs/decisions/0007-smac2d-rpp-no-autonomous-reverse.md).

Tham số ở `robot_control/config/nav2_params.yaml`. Những chỗ ghi
`TUNE ON HARDWARE` là chỗ cần chỉnh sau khi có số liệu chạy thật — đừng chỉnh
trước.

Baseline thử nghiệm có giám sát: tiến RPP/smoother `0.24 m/s`, quay căn hướng
RPP và recovery/smoother cùng trần `0.45 rad/s`; gia tốc tăng tốc góc giữ
`0.50 rad/s²`. Giữ wheel cap `250 mm/s`: mức tiến/quay riêng đạt được về
lệnh, nhưng vừa tiến vừa quay có thể bị bridge scale cả cặp bánh. Cách nạp, xác nhận
Kết quả trên xe: ở 0.24 m/s bridge phải scale 39–50 % cặp lệnh bánh, nên robot thật
chạy Nav2 V2 (0.20 m/s). Cách launch baseline hiện hành:
[robot/docs/robot-baseline-2026-11-02.md](../../../docs/robot-baseline-2026-11-02.md).

### RPP làm gì và KHÔNG làm gì

RPP bám global path và collision-check cung đường tới lookahead carrot bằng
**local costmap**.

RPP **không phải** local trajectory planner kiểu DWB. Nó không tự tìm đường
vòng. Hệ quả trực tiếp:

| Vật cản | Ai thấy | Hành vi baseline |
|---|---|---|
| LiDAR thấy | global + local costmap | Planner replan vòng qua **nếu còn chỗ** |
| Chỉ depth camera thấy | local costmap thôi | Robot **dừng / nav fail**. KHÔNG đảm bảo tự vòng |
| Chỉ sonar thấy | không costmap nào; `sonar_mode:=enforce` mới có tác dụng | collision_monitor **giảm tốc / dừng chờ** nếu lệnh đang chạy sẽ chạm điểm sonar trong 1.5 s; goal không bị huỷ. Mặc định `off`: không tác dụng |

Yêu cầu tối thiểu của baseline là **phát hiện + dừng an toàn**, không phải tự
vòng. Muốn robot tự vòng vật chỉ camera thấy thì phải đưa depth vào global
costmap — đó là một architectural decision riêng, không nằm trong baseline này
(global costmap không cuộn, mà camera chỉ xoá được trong nón ~58° của nó, nên
vết đánh dấu sẽ đóng băng vĩnh viễn vào map).

### Costmap — sensor nào chịu trách nhiệm gì

```
global_costmap                      local_costmap
├── static_layer   (saved map)      ├── lidar_obstacle_layer  (LaserScan)
├── obstacle_layer (LiDAR ONLY)     ├── depth_obstacle_layer  (PointCloud2)
└── inflation_layer                 ├── sonar_layer           (OFF, không load)
                                    └── inflation_layer
```

LiDAR là **nguồn vật cản động duy nhất** của global costmap.

LiDAR và depth nằm ở **hai ObstacleLayer riêng**, không chung một layer. Lý do:
tia raytrace clearing của LiDAR đi ngang qua phía trên một cái thùng thấp và
xoá luôn vết mà camera vừa đánh dấu. Tách layer + `combination_method: 1`
(Maximum) nghĩa là mỗi layer giữ lưới riêng rồi ghi vào master bằng MAX, nên
LiDAR không xoá được vết của depth.

**Tách layer KHÔNG giải quyết hết stale depth obstacles.** Depth layer vẫn chỉ
clear được trong nón camera, nên vật đã bị dọn đi trong lúc robot quay mặt chỗ
khác sẽ còn nguyên vết cho tới khi robot quay lại nhìn. Phải test thật —
acceptance test D bên dưới.

Chế độ camera (`robot nav --camera`, ADR-0068) thêm node `depth_lidar_filter`:
lớp depth chỉ đánh dấu điểm depth **không** nằm cách ≤ 8 cm chỗ LiDAR vừa thấy
vật (0.4 s gần nhất, khung odom), nên vết người, tường, cột chỉ nằm ở lớp LiDAR
và được LiDAR tự xoá. Nguồn `floor_clearing` (chỉ xoá, dùng cả điểm sàn) xoá vết
khi camera thấy sàn phía sau, từ 0.65 m. Recovery Spin thành Wait 5 s.
`robot/docs/depth-camera.md` mục 6.5.

### Sonar — giới hạn, đọc kỹ trước khi tin

Thiết kế hiện tại, số liệu vùng phủ và quy trình nghiệm thu: `robot/docs/sonar-perception.md`.
Các ý dưới đây là lịch sử thời `sonar_layer` (26/08–23/09) và vẫn đúng về phần cứng.

4 × SR04T gắn chéo ra 4 góc thân xe. Chúng bù đúng một trường hợp: vật **thấp**
và **gần hơn 0.85 m**, chỗ Astra đã mù còn LiDAR thì raytrace vượt qua.

KHÔNG được coi đây là bảo vệ 360°:

- Pose sonar trong `sensors.xacro` là **schematic, chưa đo**, chưa calibrate.
- Có vùng mù: chính giữa phía trước, chính giữa phía sau, sát mặt sensor, và
  vùng thân xe quét qua khi robot **xoay tại chỗ**.
- `no_readings_timeout` **không phải** watchdog từng sensor.
  `RangeSensorLayer` trên Humble giữ **một** `last_reading_time_` chung cho cả
  4 topic, nên chỉ cần 1 sonar còn sống là cả layer vẫn được coi là "current"
  dù 3 cái kia đã chết. Không có tín hiệu health per-sensor ở bất kỳ đâu trong
  stack này.
- `mode_manager` **không đọc sonar**. Không có gì dừng robot theo sonar ngoài
  chuỗi costmap → RPP collision check.
- Sonar sau (sonar3/sonar4) **không** đủ để coi reverse tự động là an toàn.
  Đó là lý do `allow_reversing: false` và BT không gọi BackUp.

### Camera tắt (`enable_camera:=false`)

Nav2 vẫn launch bình thường, local costmap chạy bằng LiDAR trong baseline sonar OFF.
Cơ chế: `depth_obstacle_layer.pointcloud.expected_update_rate: 0.0` — layer
không bao giờ tự đánh dấu stale khi topic không có publisher, nên lifecycle
không fail và navigation không bị chặn. Không cần rewrite parameter lúc launch.

### ModeManager KHÔNG phải collision monitor

`nav2_collision_monitor` **chưa** được wire vào. ModeManager chỉ có manual
override, E-stop, và timeout — nó **không** là bộ giám sát va chạm độc lập.
Baseline đầu tiên bù bằng: tốc độ thấp, khu vực test có kiểm soát, và **có
người giám sát**.

Collision Monitor là phase sau, khi AMCL ổn / Smac path ổn / RPP A→B ổn /
local sensors đã verify. Khi làm, nên đặt safety filter sao cho **cả manual và
Nav2** đều được bảo vệ, chứ không chỉ đường Nav2.

## TF ownership

```
map
└── odom                      ← AMCL
    └── base_footprint        ← EKF (robot_localization)
        └── base_link         ← robot_state_publisher
            ├── lidar_link
            ├── camera_link / optical frames   ← orbbec_bringup
            ├── imu_link
            └── sonar1..4_link
```

Mỗi transform có **đúng một** chủ. `stm32_bridge` chạy với `publish_tf:=false`
để không tranh `odom -> base_footprint` với EKF. Nav2 dùng `base_footprint` làm
`robot_base_frame` ở mọi chỗ.

**Launch scope của Astra.** ROS 2 include không tự cô lập launch arguments;
`DeclareLaunchArgument` chỉ đặt default khi context chưa có giá trị. Trước đây
include STM32 trong `manual_mode.launch.py` làm `publish_tf=false` rò tới
`astra_pro.launch.py`, khiến default camera `true` không được áp dụng.
Include STM32 hiện có `GroupAction(scoped=True)` riêng. Include camera trong
navigation cũng có scope riêng và truyền rõ `publish_tf=true` qua
`orbbec_with_mount.launch.py` tới driver. Camera không ghi đè các argument
chung như `rviz` ở launch cha; `enable_camera=false` vẫn không chạy camera
hay mount TF. Driver vendor và quyền sở hữu TF odometry không đổi.

**Nav2 namespace + TF.** `nav2_bringup/navigation_launch.py` trên Humble remap
`/tf -> tf` trong mọi node. Khi push namespace, cái đó thành `/robot_01/tf`,
trong khi AMCL / EKF / robot_state_publisher vẫn broadcast lên `/tf` global →
Nav2 sẽ thấy cây TF rỗng. Các launch file ở đây chèn
`SetRemap('/tf', '/tf')` + `SetRemap('/tf_static', '/tf_static')` để vô hiệu
hoá remap của Nav2, giữ **một** cây TF global như trước.

Topic namespace-ready **không đồng nghĩa** multi-robot TF isolation. Chạy
nhiều robot chung một ROS domain vẫn cần chiến lược prefix/frame isolation
riêng ở phase multi-robot — xem `docs/architecture.md` mục 2.1.

## Odometry thực tế (không tô hồng)

```
STM32 STEP-derived wheel odometry ─┐
                                   ├─► EKF ─► odom -> base_footprint
BNO085 orientation yaw ────────────┘
```

- Wheel odom là **suy ra từ số STEP đã phát**, KHÔNG phải encoder feedback thật.
  HBS57H đóng vòng encoder bên trong nó; ROS không đọc vị trí encoder. Trượt
  bánh hay chuyển động không nằm trong STEP count thì odom sai, EKF không sửa
  hết được.
- IMU fuse **orientation yaw** của BNO085 (`imu0_config` chỉ bật field 5),
  ở chế độ relative. Firmware **không** publish raw gyro yaw-rate, nên đừng ghi
  ở đâu là đang fuse gyro.
- EKF fuse từ `wheel/odom`: `vx`, ràng buộc nonholonomic `vy = 0`, và `vyaw`
  suy ra từ bánh.
- Sửa sai số toàn cục là việc của AMCL qua `map -> odom`.

## Initial pose (AMCL) — robot thật KHÔNG tự đoán

`set_initial_pose` mặc định **false** trên robot thật.

Map origin `[0, 0, 0]` chỉ nói góc dưới-trái của file PGM nằm ở đâu trong frame
`map`. Nó **không** nói robot đang đứng ở đó. Seed AMCL ở (0,0,0) khi robot ở
chỗ khác cho ra một `map -> odom` **sai một cách tự tin**: particle cloud trông
chụm, RViz trông hợp lý, và robot đâm vào bức tường cách chỗ nó tưởng 4 m.

Robot thật chờ initial pose trên:

```
/robot_01/initialpose        (frame_id PHẢI là "map")
```

gửi từ RViz **"2D Pose Estimate"**, hoặc từ `pose_bootstrap` (`auto_initial_pose:=true`,
`robot nav --auto-pose`): node này chỉ gửi một pose sau khi scan LiDAR hiện tại khớp map ở đó
tốt và duy nhất, bắt đầu từ pose lưu lần trước và các điểm đỗ của map. Không thì để đặt tay.
Xem `robot/docs/auto-initial-pose.md`.

**Đã gửi initialpose ≠ đã localize đúng.** Luôn verify runtime: scan có trùng
tường trên map đã lưu không, `map -> odom` có ổn định khi chạy và khi xoay không.

Gazebo (`sim_navigation.launch.py`) truyền `set_initial_pose:=true` vì ở đó
robot thật sự spawn đúng gốc world mà map sim được ghi từ đó.

## Footprint / inflation

- Cả local/global costmap dùng cùng **polygon chữ nhật**, không cấu hình
  `robot_radius`. Source of truth:
  `robot/ros2_ws/src/robot_description/urdf/common_properties.xacro`, được
  collision box trong `robot/ros2_ws/src/robot_description/urdf/robot.urdf.xacro`
  sử dụng: dài `0.802199951`, rộng `0.562799988` m, tâm XY
  `(0, 0.000049973)`. Giữ offset Y của CAD để không thu nhỏ một cạnh.
- Trong `base_footprint`, X hướng trước, Y hướng trái; `base_joint` chỉ dịch Z,
  không xoay trục. Thứ tự điểm ngược chiều kim đồng hồ: trước-trái → sau-trái
  → sau-phải → trước-phải. Humble đọc `footprint` dưới dạng **chuỗi**:

  ```yaml
  footprint: "[[0.4010999755, 0.281449967], [-0.4010999755, 0.281449967], [-0.4010999755, -0.281350021], [0.4010999755, -0.281350021]]"
  footprint_padding: 0.0
  ```

  Padding bằng 0 để dùng đúng envelope, thay default Humble 0.01 m. Những chữ
  số thêm giữ phép tính CAD, không khẳng định độ chính xác đo xe tới nanomet.
- Collision primitive của bánh chính, caster và LiDAR nằm trong box XY này;
  `camera_assembly.stl` cũng nằm trong envelope (X tối đa khoảng 0.39535 m).
  Sonar chỉ có visual, chưa có collision geometry; yaw và ánh xạ kênh vẫn
  provisional theo `robot/docs/cad-sensor-mounts.md`. Chưa có bằng chứng về
  collision envelope nhô ra ngoài chassis để tăng footprint hay thêm margin.
- Giữ `inflation_radius: 0.60` và `cost_scaling_factor: 3.0` ở cả hai costmap.
  Humble tính inscribed radius từ khoảng cách gốc frame tới cạnh gần nhất
  (~0.28135 m); inflation radius phải bao inscribed radius. Khoảng 0.60 m đo
  **từ vật cản**, là phạm vi cost field, không phải clearance cố định quanh
  chassis. Chuyển polygon tự làm thay đổi vùng cost inscribed và gradient;
  chưa tune lại tham số inflation hay RPP.
- **Giới hạn planner giữ nguyên:** SmacPlanner2D Humble kiểm tra cost tại tâm,
  không kiểm tra polygon theo từng yaw. RPP kiểm tra polygon trên local
  costmap; global path vẫn có thể đưa ra góc/lối mà controller từ chối.
  Inflation không thay thế việc kiểm tra các góc khi xoay tại chỗ.
- **READY FOR HARDWARE TEST:** dùng launch hiện có với map đã lưu:

  ```bash
  ros2 launch robot_navigation navigation.launch.py robot_id:=robot_01 map:=/maps/campus_map.yaml rviz:=true
  ```

  Thay map bằng file thực trên miniPC, chạy trong ROS runtime đã build bản sửa.
  Kiểm tra `footprint` và `footprint_padding` trên cả
  `/robot_01/local_costmap/local_costmap` và `/robot_01/global_costmap/global_costmap`.
  Trong RViz, local/global `published_footprint` phải cùng chữ nhật đúng thân
  xe (topic dùng frame odom/map, cần TF để so sánh), không còn circle gần 0.98 m.
  Thử đi thẳng, xoay tại chỗ và gần góc/cửa với người giám sát/E-stop.
  Theo dõi góc thân quét vào vật cản, polygon lệch trục, RPP dừng dù planner có
  path, và khoảng cách/tốc độ thực khi gradient inflation thay đổi.
  Không thu nhỏ footprint để ép robot qua lối hẹp; chỉ cập nhật envelope khi
  có số đo nhô ra ngoài CAD được xác nhận.

## Nav2 namespace — root cause của lỗi cũ

Triệu chứng cũ với `robot_id:=robot_01`:

```
controller_server: No critics defined for FollowPath
```

`nav2_bringup/launch/navigation_launch.py` trên Humble dùng `namespace`
**chỉ** cho `RewrittenYaml(root_key=...)` và cho tên composition container.
Không Node nào nhận `namespace=`, và không có `PushRosNamespace`. Nên:

- node lên ở **root**: `/controller_server`, `/planner_server`, …
- còn YAML đã rewrite thì khai báo tham số cho `/robot_01/controller_server`

Không khớp gì cả → mọi Nav2 server khởi động với **tập tham số rỗng** → gặp
goal đầu tiên là chết, dù `FollowPath` nằm sờ sờ trong `nav2_params.yaml`.
Với `robot_id:=''` thì `RewrittenYaml` bỏ qua root key, nên bug chỉ hiện khi
có namespace.

Fix: `PushRosNamespace(robot_id)` bọc GroupAction của Nav2. Sau fix phải thấy:

```
/robot_01/controller_server   /robot_01/bt_navigator
/robot_01/planner_server      /robot_01/waypoint_follower
/robot_01/smoother_server     /robot_01/velocity_smoother
/robot_01/behavior_server
```

Giữ `use_composition:=false`. `SetRemap` chỉ tới được plain `Node` action;
composable node bỏ qua nó, và khi đó Nav2 publish thẳng vào `cmd_vel`,
**bypass ModeManager và E-stop**.

### Costmap sensor topic phải đi qua `$(var robot_ns)`

Costmap plugin subscribe trên **node costmap**, mà namespace của nó là
`<robot_ns>/local_costmap` (Costmap2DROS tự push sub-namespace). Nên một tên
tương đối `scan` ở đó resolve thành `<robot_ns>/local_costmap/scan` — không ai
publish. Nav2 upstream giải quyết bằng cách hardcode `/robot1/scan` trong
multirobot params; ở đây dùng `$(var robot_ns)/scan` để khỏi nhét robot id vào
file config. Launch file nào include `navigation_launch.py` với
`nav2_params.yaml` này **phải** `SetLaunchConfiguration('robot_ns', ...)` trước.

## Chuỗi cmd_vel (đừng phá)

```
controller_server ─┐
behavior_server   ─┴─► cmd_vel_ctrl ─► velocity_smoother ─► cmd_vel_nav
                                                                 │
teleop ─► cmd_vel_manual (ưu tiên override khi explore) ─────────┤
                                                                 ▼
                                                        mode_manager ─► cmd_vel
                                                                 │
                                                                 ▼
                                                           stm32_bridge
```

`cmd_vel_ctrl` là tên nội bộ của Nav2 sau khi remap. **Đừng** remap
`cmd_vel_smoothed` về `cmd_vel_nav` mà vẫn để `cmd_vel` trỏ vào đó —
`velocity_smoother` sẽ publish đúng lên topic nó đang subscribe (vòng lặp), và
`cmd_vel_nav` có hai publisher tranh nhau, làm hỏng luôn watchdog `nav_timeout`
của mode_manager.

Nav2 **không** được bypass ModeManager. Không publish thẳng controller output
vào STM32.

## Cảm biến vật cản (Phase 3)

```
RPLiDAR /scan                -> local costmap + global costmap
Astra   /camera/depth/points -> local costmap CHỈ (depth_obstacle_layer)
4x SR04T /ultrasonic/sonarN/range -> RViz khi bật display; sonar_layer hiện OFF
```


`navigation.launch.py` tắt camera mặc định (`enable_camera:=false`) để giữ baseline LiDAR-only. Bộ số

`navigation.launch.py` tắt camera mặc định (`enable_camera:=false`). Chỉ bật
`enable_camera:=true` sau khi đã hiệu chuẩn vị trí gắn camera. Bộ số

`camera_x/y/z/roll/pitch/yaw` **phải** là kết quả hiệu chỉnh của Phase 2 —
xem `docs/phase2-perception.md` mục 3. Sai pitch là sàn biến thành tường.

Kiểm chứng camera có thực sự đóng góp: `ros2 run orbbec_bringup costmap_contrib`.
Chi tiết trong `docs/phase3-nav2.md`.

## Tuning nhanh

- Odom trượt nhiều → tăng `alpha1..alpha4` trong `config/localization_params.yaml`.
- Bị "lost" giữa chừng → `recovery_alpha_slow: 0.001`, `recovery_alpha_fast: 0.1`
  đã bật recovery re-seeding; có thể tăng `max_particles`.
- LiDAR A3M1: `laser_max_range: 15.0` (spec 25 m trên bề mặt trắng, ~10 m vật
  tối) — khớp với costmap trong `robot_control/config/nav2_params.yaml`
  (raytrace 15 / obstacle 12). Đổi LiDAR thì sửa cả hai chỗ.
- Robot cắt cua → tăng `FollowPath.lookahead_dist`. Robot lượn rộng trong hành
  lang → giảm. Giữ guard baseline: không xuống dưới khoảng cách tới góc xa
  nhất của footprint (~0.490 m).
- Planner từ chối lối hẹp → giảm `GridBased.cost_travel_multiplier`, rồi mới
  tới `inflation_radius`.

## Acceptance tests trên robot THẬT — chưa cái nào chạy

Tier 1/2 (`bash scripts/verify robot`) chỉ chứng minh **config** nói đúng thứ
mình nghĩ. Nó không chứng minh gì về hành vi. Danh sách dưới đây là việc phải
làm trên xe thật, có người giám sát, tay đặt sẵn E-stop.

**A. AMCL**
1. Đặt "2D Pose Estimate" trong RViz.
2. Scan phải chồng khớp tường trên map đã lưu.
3. Chạy tới lui + xoay tại chỗ; `map -> odom` phải đủ ổn định, particle hội tụ.

**B. A→B không vật cản**
1. Smac sinh được path.
2. RPP bám path tới goal.
3. Không dao động, không oscillation quanh path.
4. `ros2 topic info /robot_01/cmd_vel_nav` — đúng **một** publisher.

**C. Vật cản LiDAR thấy**
1. Vật hiện trên cả global và local costmap.
2. Planner replan vòng qua nếu còn chỗ; nếu không thì dừng/fail an toàn.

**D. Vật thấp chỉ depth thấy**
1. Chỉ hiện trên local costmap.
2. Robot **dừng trước khi va**. Tự vòng KHÔNG phải yêu cầu của baseline.
3. Dọn vật đi → vết phải được clear khi robot quay mặt lại nhìn.
4. Thử: quay robot ra chỗ khác rồi dọn vật — xem vết có bị đóng băng không.
5. Rút camera giữa chừng → navigation phải tiếp tục bằng LiDAR (sonar hiện OFF).

**E. Sonar** (quy trình đầy đủ cho `sonar_mode`: `robot/docs/sonar-perception.md` mục 8)
1. Test **từng** sonar một, riêng lẻ (che tay trước từng cái, xem `ros2 topic echo`).
2. Đo vùng mù chính giữa phía trước.
3. Đo vùng mù chính giữa phía sau.
4. Đo khoảng mù near-field (sát mặt sensor).
5. Kiểm tra cross-talk / nhiễu giữa 4 cái khi cùng bật.
6. Ghi lại pose đo được và cập nhật `sensors.xacro`.

**F. Reverse**
- `allow_reversing` và auto BackUp **vẫn tắt** cho tới khi E xong và rear
  coverage được ghi nhận bằng số đo thật.

**G. Camera tắt**
```
ros2 launch robot_navigation navigation.launch.py   robot_id:=robot_01 map:=/maps/campus_map.yaml enable_camera:=false
```
Nav2 phải lên đủ lifecycle, local costmap vẫn chạy bằng LiDAR (sonar hiện OFF).

**H. E-stop / manual override**
1. Teleop khi đang chạy nav → manual chiếm quyền, Nav2 goal bị cancel.
2. Gọi E-stop service → `cmd_vel` về 0 và giữ 0 cho tới khi reset.

Chỉ khi A–H xong mới được nói baseline "DONE". Trước đó là
**READY FOR HARDWARE TEST**.
